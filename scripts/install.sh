#!/usr/bin/env bash
#
# PasarGuard Manager installer.
#
# The panel is a Python service and a built single-page frontend, and its
# database is a single SQLite file -- so installing it is a download, a
# virtualenv and a systemd unit. There is no database server to set up, no role
# to create, no password to store in a file. Everything the operator is asked
# for -- username, password, port, web path -- is asked once, here, and never
# asked again: the answers end up in the database, which is what an upgrade
# keeps, and the login password can be changed later from the panel or with
# 'pgm password'.
#
# Usage:
#   bash <(curl -Ls https://raw.githubusercontent.com/DrSaeedHub/Pasarguard-Node-Manage/master/scripts/install.sh)
#   bash <(curl -Ls .../install.sh) --non-interactive \
#        --username admin --password '...' --port 8443 --path abc123 --json
#
set -euo pipefail

# ---------------------------------------------------------------- exit codes
readonly EXIT_OK=0
readonly EXIT_NOT_ROOT=10
readonly EXIT_UNSUPPORTED_OS=11
readonly EXIT_NO_SYSTEMD=12
readonly EXIT_PORT_IN_USE=13
readonly EXIT_BAD_ARGUMENTS=14
readonly EXIT_DOWNLOAD_FAILED=15
readonly EXIT_CHECKSUM_FAILED=16
readonly EXIT_SERVICE_FAILED=17
readonly EXIT_NO_CONNECTIVITY=18
readonly EXIT_DEPENDENCY_FAILED=19

readonly SERVICE_NAME="pasarguard-manager"
readonly APP_DIR="/opt/pasarguard-manager"
readonly DATA_DIR="/var/lib/pasarguard-manager"
readonly ENV_PATH="/etc/pasarguard-manager.env"
readonly UNIT_PATH="/etc/systemd/system/pasarguard-manager.service"
# The management CLI, installed beside the panel. It is what an operator gets
# when they run this script again on a host that already has it, and it is the
# only thing on the system that can change the port or reset a password when
# nobody can log in.
readonly CLI_NAME="pgm"
readonly CLI_PATH="/usr/local/bin/pgm"
readonly SUPPORT_DIR="/usr/local/share/pasarguard-manager"
readonly CACHED_INSTALLER="$SUPPORT_DIR/install.sh"
readonly CLI_ENV_PATH="$SUPPORT_DIR/cli.env"

readonly DEFAULT_REPO="DrSaeedHub/Pasarguard-Node-Manage"
readonly DEFAULT_RELEASE_BASE="https://github.com/$DEFAULT_REPO/releases/download"
readonly DEFAULT_INSTALLER_URL="https://raw.githubusercontent.com/$DEFAULT_REPO/master/scripts/install.sh"
readonly ASSET="pasarguard-manager.tar.gz"

# The backend refuses anything shorter, so the installer refuses it too rather
# than creating an account the panel will reject. Twelve is advice, said once
# where the password is chosen and never enforced.
readonly MIN_PASSWORD_LENGTH=6
readonly RECOMMENDED_PASSWORD_LENGTH=12
# SQLAlchemy evaluates `str | None` annotations at import, so the union syntax
# is a runtime requirement and not just a style. 3.10 is where it arrives.
readonly MIN_PYTHON_MINOR=10

# ---------------------------------------------------------------- arguments

USERNAME=""
PASSWORD=""
PORT=""
WEB_PATH=""
BIND_ADDRESS="0.0.0.0"
VERSION="latest"
NON_INTERACTIVE=0
JSON_OUTPUT=0
ASSUME_YES=0
MODE="install"
PURGE_DATA=0
REMOVE_CLI=0
REPO="${PGM_REPO:-$DEFAULT_REPO}"
RELEASE_BASE="${PGM_RELEASE_BASE:-$DEFAULT_RELEASE_BASE}"
INSTALLER_URL="${PGM_INSTALLER_URL:-}"
NO_MENU="${PGM_NO_MENU:-0}"

usage() {
  cat >&2 <<'USAGE'
Install the PasarGuard Manager panel.

  --username <str>     Operator account to create on first run
  --password <str>     Its password (12+ characters recommended)
  --port <int>         Port the panel listens on
  --path <str>         Secret URL prefix the panel is served under ('' for none)
  --bind <ip>          Address to bind (default 0.0.0.0)
  --version <tag>      Release to install (default: latest)
  --non-interactive    Never prompt; every required value must be given
  --json               Print a machine-readable result on stdout
  --yes                Do not ask for confirmation
  --upgrade            Upgrade in place, keeping the database and settings
  --uninstall          Remove the panel
  --purge-data         With --uninstall, also delete the database and its data
  --remove-cli         With --uninstall, also remove the pgm management CLI
  --no-menu            Install even if pgm is present, instead of launching it

  --repo <owner/name>  Repository to install from and check for updates
  --release-base <url> Where release assets live
  --installer-url <u>  Where pgm fetches a fresh copy of this script from
  -h, --help           Show this message

Running this script with no arguments on a host that already has pgm installed
opens pgm instead of reinstalling. Pass --no-menu, or any other flag, to install
regardless. The web path may be empty: --path '' serves the panel at the root.

There is no database to configure: the panel stores everything in one SQLite
file under /var/lib/pasarguard-manager. Backing the panel up is copying that
directory.

Exit codes: 0 ok, 10 not root, 11 unsupported OS, 12 no systemd, 13 port in use,
14 bad arguments, 15 download failed, 16 checksum failed, 17 service failed,
18 no outbound connectivity, 19 a dependency could not be installed.
USAGE
}

# Everything human-readable goes to stderr, so --json can own stdout entirely.
say() { printf '%s\n' "$*" >&2; }
step() { printf '\033[1;34m==>\033[0m %s\n' "$*" >&2; }
warn() { printf '\033[1;33mwarning:\033[0m %s\n' "$*" >&2; }
fail() {
  local code="$1"
  shift
  printf '\033[1;31merror:\033[0m %s\n' "$*" >&2
  exit "$code"
}

require_value() {
  local flag="$1" value="${2-}"
  if [[ -z "$value" || "$value" == --* ]]; then
    usage
    fail "$EXIT_BAD_ARGUMENTS" "$flag requires a value."
  fi
}

# require_present is require_value for a flag whose value may legitimately be
# empty. --path '' is the request to serve the panel at the root, and
# require_value would reject it as a missing value -- which it is not.
require_present() {
  local flag="$1" count="$2"
  if (( count < 2 )); then
    usage
    fail "$EXIT_BAD_ARGUMENTS" "$flag requires a value; pass '' for none."
  fi
}

WEB_PATH_GIVEN=0
ARGUMENT_COUNT=$#

while [[ $# -gt 0 ]]; do
  case "$1" in
    --username) require_value "$1" "${2-}"; USERNAME="$2"; shift 2 ;;
    --password) require_value "$1" "${2-}"; PASSWORD="$2"; shift 2 ;;
    --port) require_value "$1" "${2-}"; PORT="$2"; shift 2 ;;
    --path|--web-path) require_present "$1" "$#"; WEB_PATH="$2"; WEB_PATH_GIVEN=1; shift 2 ;;
    --bind) require_value "$1" "${2-}"; BIND_ADDRESS="$2"; shift 2 ;;
    --version) require_value "$1" "${2-}"; VERSION="$2"; shift 2 ;;
    --repo) require_value "$1" "${2-}"; REPO="$2"; RELEASE_BASE="https://github.com/$2/releases/download"; shift 2 ;;
    --release-base) require_value "$1" "${2-}"; RELEASE_BASE="$2"; shift 2 ;;
    --installer-url) require_value "$1" "${2-}"; INSTALLER_URL="$2"; shift 2 ;;
    --non-interactive) NON_INTERACTIVE=1; shift ;;
    --json) JSON_OUTPUT=1; shift ;;
    --yes|-y) ASSUME_YES=1; shift ;;
    --upgrade) MODE="upgrade"; shift ;;
    --uninstall) MODE="uninstall"; shift ;;
    --purge-data) PURGE_DATA=1; shift ;;
    --remove-cli) REMOVE_CLI=1; shift ;;
    --no-menu) NO_MENU=1; shift ;;
    -h|--help) usage; exit "$EXIT_OK" ;;
    *) usage; fail "$EXIT_BAD_ARGUMENTS" "Unknown argument: $1" ;;
  esac
done

# ---------------------------------------------------------------- checks

[[ $EUID -eq 0 ]] || fail "$EXIT_NOT_ROOT" "This installer must run as root. It installs a system service."

# ------------------------------------------------------- hand over to the CLI
#
# A bare re-run on a host that already has the panel opens pgm rather than
# reinstalling: it is almost always somebody who wants to change the port, reset
# a password or check whether the thing is running. Four conditions, each
# necessary: no arguments, pgm installed, the panel installed, and a terminal to
# draw the menu on.
if (( ARGUMENT_COUNT == 0 )) && [[ "$NO_MENU" != "1" && -x "$CLI_PATH" && -d "$APP_DIR" ]]; then
  if [[ -e /dev/tty ]]; then
    say "The panel is already installed here, so this is opening $CLI_NAME."
    say "To install over it instead, run this script with --no-menu."
    say ""
    exec "$CLI_PATH"
  fi
fi

[[ "$(uname -s)" == "Linux" ]] || fail "$EXIT_UNSUPPORTED_OS" "This panel runs on Linux only."
command -v systemctl >/dev/null 2>&1 || fail "$EXIT_NO_SYSTEMD" "systemd is required and systemctl was not found."
[[ -d /run/systemd/system ]] || fail "$EXIT_NO_SYSTEMD" "systemd is not the running init system."

DOWNLOADER=""
if command -v curl >/dev/null 2>&1; then
  DOWNLOADER="curl"
elif command -v wget >/dev/null 2>&1; then
  DOWNLOADER="wget"
fi

# Fetches a URL to a local path. A file:// source, or a bare absolute path, is
# copied rather than downloaded: it is what makes the whole flow exercisable
# from a build directory without pretending to be a release host.
fetch() {
  local url="$1" destination="$2"
  case "$url" in
    file://*) cp -f "${url#file://}" "$destination" 2>/dev/null ;;
    /*) cp -f "$url" "$destination" 2>/dev/null ;;
    *)
      case "$DOWNLOADER" in
        curl) curl -fsSL --connect-timeout 15 --retry 2 -o "$destination" "$url" ;;
        wget) wget -q --timeout=15 --tries=3 -O "$destination" "$url" ;;
        *) return 1 ;;
      esac
      ;;
  esac
}

# Where one release artefact lives. A directory-served base is
# <base>/<version>/<file>; GitHub Releases serves the moving latest pointer at
# .../releases/latest/download/<file>, with the two segments swapped.
release_url() {
  local file="$1"
  if [[ "$VERSION" == "latest" && "$RELEASE_BASE" == */releases/download ]]; then
    printf '%s/latest/download/%s\n' "${RELEASE_BASE%/download}" "$file"
    return
  fi
  printf '%s/%s/%s\n' "$RELEASE_BASE" "$VERSION" "$file"
}

source_is_remote() {
  case "$RELEASE_BASE" in
    file://*|/*) return 1 ;;
    *) return 0 ;;
  esac
}

# ---------------------------------------------------------------- validation

validate_supplied() {
  if [[ -n "$PASSWORD" ]] && (( ${#PASSWORD} < MIN_PASSWORD_LENGTH )); then
    fail "$EXIT_BAD_ARGUMENTS" "--password must be at least $MIN_PASSWORD_LENGTH characters; the panel refuses anything shorter."
  fi
  if [[ -n "$USERNAME" ]] && (( ${#USERNAME} < 3 )); then
    fail "$EXIT_BAD_ARGUMENTS" "--username must be at least 3 characters."
  fi
  if [[ -n "$PORT" ]]; then
    [[ "$PORT" =~ ^[0-9]+$ ]] || fail "$EXIT_BAD_ARGUMENTS" "--port must be a number."
    (( PORT > 0 && PORT < 65536 )) || fail "$EXIT_BAD_ARGUMENTS" "--port must be between 1 and 65535."
  fi
  if [[ -n "$WEB_PATH" ]]; then
    [[ "$WEB_PATH" =~ ^[A-Za-z0-9._~-]+$ ]] ||
      fail "$EXIT_BAD_ARGUMENTS" "--path may contain only letters, digits, dot, underscore, tilde and hyphen. Pass '' to serve the panel at the root."
  fi
}
validate_supplied

# ---------------------------------------------------------------- helpers

read_env_value() {
  local file="$1" key="$2"
  [[ -f "$file" ]] || return 1
  sed -n "s/^${key}=//p" "$file" | tail -n1
}

random_hex() {
  local bytes="${1:-32}"
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex "$bytes"
  else
    head -c "$((bytes * 2))" /dev/urandom | od -An -tx1 | tr -d ' \n' | cut -c "1-$((bytes * 2))"
  fi
}

port_in_use() {
  local port="$1"
  if command -v ss >/dev/null 2>&1; then
    ss -Hltn "sport = :$port" 2>/dev/null | grep -q . && return 0
    return 1
  fi
  if command -v netstat >/dev/null 2>&1; then
    netstat -ltn 2>/dev/null | awk '{print $4}' | grep -qE "[:.]$port\$" && return 0
    return 1
  fi
  return 1
}

random_port() {
  local candidate
  for _ in $(seq 1 40); do
    candidate=$(( (RANDOM % 20000) + 20000 ))
    if ! port_in_use "$candidate"; then
      printf '%s' "$candidate"
      return 0
    fi
  done
  printf '18080'
}

random_web_path() { random_hex 12; }

prompt() {
  local label="$1" default="$2" answer=""
  read -r -p "$label [$default]: " answer </dev/tty || true
  printf '%s' "${answer:-$default}"
}

prompt_secret() {
  local label="$1" first="" second=""
  while :; do
    read -r -s -p "$label: " first </dev/tty || true
    printf '\n' >&2
    if (( ${#first} < MIN_PASSWORD_LENGTH )); then
      warn "The password must be at least $MIN_PASSWORD_LENGTH characters; $RECOMMENDED_PASSWORD_LENGTH or more is recommended."
      continue
    fi
    read -r -s -p "Confirm password: " second </dev/tty || true
    printf '\n' >&2
    if [[ "$first" != "$second" ]]; then
      warn "The two passwords do not match."
      continue
    fi
    printf '%s' "$first"
    return 0
  done
}

# base_path renders a web path as a URL prefix; the one place that knows an empty
# one means the root, so it never produces the double slash of "$host//".
base_path() {
  if [[ -z "${1-}" ]]; then printf '/'; else printf '/%s/' "$1"; fi
}

VENV_PYTHON="$APP_DIR/.venv/bin/python"

# --------------------------------------------------------------- packages

PACKAGE_MANAGER=""
detect_package_manager() {
  if command -v apt-get >/dev/null 2>&1; then
    PACKAGE_MANAGER="apt"
  elif command -v dnf >/dev/null 2>&1; then
    PACKAGE_MANAGER="dnf"
  elif command -v yum >/dev/null 2>&1; then
    PACKAGE_MANAGER="yum"
  else
    PACKAGE_MANAGER=""
  fi
}

APT_UPDATED=0
install_packages() {
  (( $# )) || return 0
  case "$PACKAGE_MANAGER" in
    apt)
      if (( APT_UPDATED == 0 )); then
        DEBIAN_FRONTEND=noninteractive apt-get update -qq >/dev/null 2>&1 || true
        APT_UPDATED=1
      fi
      DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends "$@" >/dev/null
      ;;
    dnf) dnf install -y -q "$@" >/dev/null ;;
    yum) yum install -y -q "$@" >/dev/null ;;
    *) return 1 ;;
  esac
}

# --------------------------------------------------------------- uninstall

if [[ "$MODE" == "uninstall" ]]; then
  if [[ $ASSUME_YES -eq 0 ]]; then
    if [[ $NON_INTERACTIVE -eq 1 ]]; then
      fail "$EXIT_BAD_ARGUMENTS" "--uninstall without --yes needs a terminal to confirm on."
    fi
    say ""
    say "This removes the PasarGuard Manager panel from this server."
    say "The nodes it installed keep running: they are services on their own servers."
    say ""
    if [[ $PURGE_DATA -eq 0 ]]; then
      say "The database is one file under $DATA_DIR. It holds the accounts, the"
      say "registered panels, the saved node credentials, the port and the web path."
      say "Keep it and installing again brings all of that back, at the same address."
      read -r -p "Delete the panel data? [y/N] " reply </dev/tty || true
      [[ "$reply" =~ ^[Yy]$ ]] && PURGE_DATA=1
    fi
    say ""
    if [[ $PURGE_DATA -eq 1 ]]; then
      say "  data: DELETED"
    else
      say "  data: kept at $DATA_DIR"
    fi
    read -r -p "Continue? [y/N] " reply </dev/tty || true
    [[ "$reply" =~ ^[Yy]$ ]] || { say "Nothing was changed."; exit "$EXIT_OK"; }
  fi

  step "Stopping the service"
  systemctl stop "$SERVICE_NAME" 2>/dev/null || true
  systemctl disable "$SERVICE_NAME" 2>/dev/null || true

  if [[ $PURGE_DATA -eq 1 ]]; then
    step "Deleting the data directory"
    rm -rf "$DATA_DIR"
    say "The database and the generated keys were deleted."
  else
    say "The data directory was kept at $DATA_DIR."
    say "Installing again restores the accounts, panels and nodes at the same address."
  fi

  rm -f "$UNIT_PATH" "$ENV_PATH"
  rm -rf "$APP_DIR"
  systemctl daemon-reload

  CLI_REMOVED=0
  if [[ $REMOVE_CLI -eq 1 ]]; then
    step "Removing the $CLI_NAME management CLI"
    rm -f "$CLI_PATH" "$CACHED_INSTALLER" "$CLI_ENV_PATH"
    rmdir "$SUPPORT_DIR" 2>/dev/null || true
    CLI_REMOVED=1
  elif [[ -x "$CLI_PATH" ]]; then
    say "The $CLI_NAME CLI was left at $CLI_PATH; remove it with '$CLI_NAME uninstall --remove-cli --yes'."
  fi

  if [[ $JSON_OUTPUT -eq 1 ]]; then
    printf '{"action":"uninstall","purged_data":%s,"removed_cli":%s,"service":"%s"}\n' \
      "$([[ $PURGE_DATA -eq 1 ]] && echo true || echo false)" \
      "$([[ $CLI_REMOVED -eq 1 ]] && echo true || echo false)" "$SERVICE_NAME"
  fi
  step "The panel has been removed."
  exit "$EXIT_OK"
fi

# ---------------------------------------------------------------- upgrade?

UPGRADE_EXISTING=0
if [[ -f "$UNIT_PATH" || -d "$APP_DIR" ]]; then
  UPGRADE_EXISTING=1
fi
[[ "$MODE" == "upgrade" ]] && UPGRADE_EXISTING=1

# ---------------------------------------------------------------- gather input

if [[ $UPGRADE_EXISTING -eq 1 ]]; then
  step "An existing installation was found; upgrading in place"
else
  if [[ $NON_INTERACTIVE -eq 1 ]]; then
    missing=()
    [[ -n "$USERNAME" ]] || missing+=("--username")
    [[ -n "$PASSWORD" ]] || missing+=("--password")
    [[ -n "$PORT" ]] || missing+=("--port")
    (( WEB_PATH_GIVEN )) || missing+=("--path")
    if (( ${#missing[@]} )); then
      fail "$EXIT_BAD_ARGUMENTS" "--non-interactive needs every value. Missing: ${missing[*]}"
    fi
  else
    [[ -t 0 || -e /dev/tty ]] || fail "$EXIT_BAD_ARGUMENTS" "No terminal to prompt on. Use --non-interactive with every flag."
    say ""
    say "Installing the PasarGuard Manager panel."
    say ""
    [[ -n "$USERNAME" ]] || USERNAME="$(prompt 'Admin username' 'admin')"
    [[ -n "$PASSWORD" ]] || PASSWORD="$(prompt_secret "Admin password (${RECOMMENDED_PASSWORD_LENGTH}+ characters recommended)")"
    [[ -n "$PORT" ]] || PORT="$(prompt 'Panel port' "$(random_port)")"
    if (( WEB_PATH_GIVEN == 0 )); then
      say ""
      say "The web path is a secret prefix the panel is served under."
      say "Type a value, or the word none to serve it at the root."
      WEB_PATH="$(prompt 'Web path' "$(random_web_path)")"
      [[ "${WEB_PATH,,}" == "none" ]] && WEB_PATH=""
      WEB_PATH_GIVEN=1
    fi
  fi

  validate_supplied
  if port_in_use "$PORT"; then
    fail "$EXIT_PORT_IN_USE" "Port $PORT is already in use. Choose another with --port."
  fi
fi

# ---------------------------------------------------------------- dependencies

detect_package_manager
[[ -n "$PACKAGE_MANAGER" ]] || warn "No supported package manager was found; assuming python3, curl and tar are already installed."

step "Installing the packages the panel needs"
case "$PACKAGE_MANAGER" in
  apt) install_packages ca-certificates curl tar openssl python3 python3-venv python3-pip ||
         fail "$EXIT_DEPENDENCY_FAILED" "apt-get could not install Python and its virtualenv support." ;;
  dnf|yum) install_packages ca-certificates curl tar openssl python3 python3-pip ||
         fail "$EXIT_DEPENDENCY_FAILED" "The package manager could not install Python." ;;
esac

if [[ -z "$DOWNLOADER" ]]; then
  if command -v curl >/dev/null 2>&1; then DOWNLOADER="curl"
  elif command -v wget >/dev/null 2>&1; then DOWNLOADER="wget"
  fi
fi
if source_is_remote && [[ -z "$DOWNLOADER" ]]; then
  fail "$EXIT_NO_CONNECTIVITY" "Neither curl nor wget is installed, so the release cannot be downloaded."
fi

command -v python3 >/dev/null 2>&1 || fail "$EXIT_DEPENDENCY_FAILED" "python3 is not installed and could not be installed automatically."
PYTHON_MINOR="$(python3 -c 'import sys; print(sys.version_info[1])')"
PYTHON_MAJOR="$(python3 -c 'import sys; print(sys.version_info[0])')"
if (( PYTHON_MAJOR < 3 || (PYTHON_MAJOR == 3 && PYTHON_MINOR < MIN_PYTHON_MINOR) )); then
  fail "$EXIT_DEPENDENCY_FAILED" "Python 3.$MIN_PYTHON_MINOR or newer is required; this host has $PYTHON_MAJOR.$PYTHON_MINOR. Install a newer Python and run this again."
fi

# ---------------------------------------------------------------- download

STAGING="$(mktemp -d)"
trap 'rm -rf "$STAGING"' EXIT

RELEASE_URL="$(release_url "$ASSET")"
CHECKSUM_URL="$RELEASE_URL.sha256"

step "Downloading $ASSET ($VERSION)"
if ! fetch "$RELEASE_URL" "$STAGING/$ASSET"; then
  fail "$EXIT_DOWNLOAD_FAILED" "Could not download $RELEASE_URL. The existing installation was not touched."
fi

step "Verifying the checksum"
if ! fetch "$CHECKSUM_URL" "$STAGING/$ASSET.sha256"; then
  fail "$EXIT_DOWNLOAD_FAILED" "Could not download the checksum from $CHECKSUM_URL. Refusing to install an unverified archive."
fi
EXPECTED_SUM="$(awk '{print $1}' "$STAGING/$ASSET.sha256" | head -n1)"
ACTUAL_SUM="$(sha256sum "$STAGING/$ASSET" | awk '{print $1}')"
if [[ -z "$EXPECTED_SUM" || "$EXPECTED_SUM" != "$ACTUAL_SUM" ]]; then
  fail "$EXIT_CHECKSUM_FAILED" "Checksum mismatch. Expected $EXPECTED_SUM, got $ACTUAL_SUM. Nothing was installed."
fi

step "Unpacking"
mkdir -p "$STAGING/tree"
tar -xzf "$STAGING/$ASSET" -C "$STAGING/tree" ||
  fail "$EXIT_DOWNLOAD_FAILED" "The archive could not be unpacked."
# The tarball has a single top-level directory, so the tree is one level down.
SOURCE_TREE="$STAGING/tree"
if [[ ! -d "$SOURCE_TREE/app" ]]; then
  SOURCE_TREE="$(find "$STAGING/tree" -mindepth 1 -maxdepth 1 -type d | head -n1)"
fi
[[ -d "$SOURCE_TREE/app" && -d "$SOURCE_TREE/app/web/dist" ]] ||
  fail "$EXIT_DOWNLOAD_FAILED" "The archive did not contain the application and a built frontend."
INSTALLED_VERSION="$(cat "$SOURCE_TREE/VERSION" 2>/dev/null | head -n1 || true)"
INSTALLED_VERSION="${INSTALLED_VERSION:-unknown}"

# ---------------------------------------------------------------- install

if (( UPGRADE_EXISTING == 1 )); then
  step "Stopping the service"
  systemctl stop "$SERVICE_NAME" 2>/dev/null || true
fi

step "Installing to $APP_DIR"
install -d -m 0755 "$APP_DIR"
# The virtualenv is not part of a release and must survive one: it is rebuilt
# below only when its Python is missing or its dependencies have moved.
rm -rf "$APP_DIR/app" "$APP_DIR/scripts"
cp -a "$SOURCE_TREE/app" "$APP_DIR/app"
cp -a "$SOURCE_TREE/requirements.txt" "$APP_DIR/requirements.txt"
[[ -d "$SOURCE_TREE/scripts" ]] && cp -a "$SOURCE_TREE/scripts" "$APP_DIR/scripts"
[[ -f "$SOURCE_TREE/VERSION" ]] && cp -a "$SOURCE_TREE/VERSION" "$APP_DIR/VERSION"
[[ -f "$SOURCE_TREE/README.md" ]] && cp -a "$SOURCE_TREE/README.md" "$APP_DIR/README.md"
# Compiled bytecode from the previous version, sitting beside newer sources, is
# a whole class of confusing failure for nothing.
find "$APP_DIR/app" -name '__pycache__' -type d -prune -exec rm -rf {} + 2>/dev/null || true

# The data directory holds the SQLite database and the generated keys. It is
# created here so the service's first start writes into a directory that already
# has the right owner and mode.
install -d -m 0700 "$DATA_DIR"

step "Preparing the Python environment"
if [[ ! -x "$VENV_PYTHON" ]]; then
  python3 -m venv "$APP_DIR/.venv" ||
    fail "$EXIT_DEPENDENCY_FAILED" "The virtualenv could not be created. On Debian and Ubuntu this needs the python3-venv package."
fi
"$VENV_PYTHON" -m pip install --quiet --upgrade pip setuptools wheel >/dev/null 2>&1 || true

pip_install() {
  "$VENV_PYTHON" -m pip install --quiet --upgrade -r "$APP_DIR/requirements.txt"
}
if ! pip_install; then
  warn "Installing the dependencies failed; adding the build tools and trying once more."
  case "$PACKAGE_MANAGER" in
    apt) install_packages build-essential python3-dev libffi-dev libssl-dev || true ;;
    dnf|yum) install_packages gcc python3-devel libffi-devel openssl-devel || true ;;
  esac
  pip_install || fail "$EXIT_DEPENDENCY_FAILED" "The Python dependencies could not be installed. The previous version is still in place."
fi

# ---------------------------------------------------------------- environment
#
# This file holds deployment facts only -- where the data lives, what the
# service is called, which repository to follow, the seed port and web path. It
# holds no secret and no password: the session and encryption keys are generated
# by the panel into the data directory on first start, and the login password is
# in the database, changeable from the panel and from 'pgm password'.
#
# The port and web path here are a seed. The live values live in the database,
# because the service runs with ProtectSystem=full and cannot write this file.
# Change a line here and restart, and the panel adopts it -- which is the way
# back in when nobody can sign in.

write_env_file() {
  step "Writing $ENV_PATH"
  umask 022
  cat > "$ENV_PATH" <<ENV
# Read by systemd and handed to the PasarGuard Manager service at startup.
#
# Only deployment facts live here -- no passwords, no keys. BACKEND_PORT and
# WEB_PATH are a seed; the live values live in the database, which the service
# can write and this file it cannot. Change a line and restart the service, and
# the panel adopts it. 'pgm status' reports what is actually in effect.
BACKEND_HOST=$BIND_ADDRESS
BACKEND_PORT=$PORT
WEB_PATH=$WEB_PATH

DATA_DIR=$DATA_DIR
SERVICE_NAME=$SERVICE_NAME
RELEASE_REPO=$REPO
ENV_FILE_PATH=$ENV_PATH
DEFAULT_VERIFY_SSL=false
ENV
  chmod 0644 "$ENV_PATH"
}

if (( UPGRADE_EXISTING == 1 )) && [[ -f "$ENV_PATH" ]]; then
  BIND_ADDRESS="$(read_env_value "$ENV_PATH" BACKEND_HOST || true)"; BIND_ADDRESS="${BIND_ADDRESS:-0.0.0.0}"
  PORT="$(read_env_value "$ENV_PATH" BACKEND_PORT || true)"
  WEB_PATH="$(read_env_value "$ENV_PATH" WEB_PATH || true)"
  # A release that added a setting needs it present.
  grep -q '^RELEASE_REPO=' "$ENV_PATH" || printf 'RELEASE_REPO=%s\n' "$REPO" >> "$ENV_PATH"
  grep -q '^DATA_DIR=' "$ENV_PATH" || printf 'DATA_DIR=%s\n' "$DATA_DIR" >> "$ENV_PATH"
  grep -q '^SERVICE_NAME=' "$ENV_PATH" || printf 'SERVICE_NAME=%s\n' "$SERVICE_NAME" >> "$ENV_PATH"
  grep -q '^ENV_FILE_PATH=' "$ENV_PATH" || printf 'ENV_FILE_PATH=%s\n' "$ENV_PATH" >> "$ENV_PATH"
else
  write_env_file
fi

# Where the panel actually serves is asked of the panel, not assumed from the
# file: on an upgrade the two can differ, because an operator may have moved the
# panel from the Settings page, which the panel stores and cannot write to /etc.
resolve_address() {
  local json
  json="$(cd "$APP_DIR" && set -a && . "$ENV_PATH" && set +a && "$VENV_PYTHON" -m app.address 2>/dev/null)" || return 1
  [[ -n "$json" ]] || return 1
  local resolved_port resolved_path
  resolved_port="$(printf '%s' "$json" | sed -n 's/.*"port"[[:space:]]*:[[:space:]]*\([0-9]\{1,\}\).*/\1/p' | head -n1)"
  resolved_path="$(printf '%s' "$json" | sed -n 's/.*"web_path"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n1)"
  [[ -n "$resolved_port" ]] || return 1
  PORT="$resolved_port"
  WEB_PATH="$resolved_path"
  return 0
}

if (( UPGRADE_EXISTING == 1 )); then
  if resolve_address; then
    step "The panel is configured for port $PORT and web path '${WEB_PATH:-(root)}'"
  else
    warn "The panel could not report where it listens; using $ENV_PATH, which may be out of date."
  fi
fi

# ---------------------------------------------------------------- the CLI

step "Installing the $CLI_NAME management CLI"
install -d -m 0755 "$SUPPORT_DIR"
if [[ -f "$SOURCE_TREE/scripts/pgm" ]]; then
  install -m 0755 "$SOURCE_TREE/scripts/pgm" "$CLI_PATH"
else
  warn "This release does not carry the $CLI_NAME CLI, so it was not installed."
fi

# A copy of this script, so uninstalling and reinstalling do not need the
# network. $0 is a real file when run as `bash install.sh`, and a consumed pipe
# when run as `bash <(curl ...)`; the release's own copy covers the second case.
if [[ -f "$SOURCE_TREE/scripts/install.sh" ]]; then
  install -m 0755 "$SOURCE_TREE/scripts/install.sh" "$CACHED_INSTALLER"
elif [[ -f "$0" ]] && cp -f "$0" "$CACHED_INSTALLER" 2>/dev/null; then
  chmod 0755 "$CACHED_INSTALLER"
else
  rm -f "$CACHED_INSTALLER"
fi

if [[ -z "$INSTALLER_URL" ]]; then
  case "$RELEASE_BASE" in
    */releases/download) INSTALLER_URL="https://raw.githubusercontent.com/$REPO/master/scripts/install.sh" ;;
    *) INSTALLER_URL="${RELEASE_BASE%/dist/release}/scripts/install.sh" ;;
  esac
fi
[[ -n "$INSTALLER_URL" ]] || INSTALLER_URL="$DEFAULT_INSTALLER_URL"

umask 022
cat > "$CLI_ENV_PATH" <<CLIENV
# Written by the installer so pgm and the panel know where this installation
# came from, rather than assuming a default that may point somewhere else.
RELEASE_REPO=$REPO
RELEASE_BASE=$RELEASE_BASE
INSTALLER_URL=$INSTALLER_URL
INSTALLED_VERSION=$INSTALLED_VERSION
APP_DIR=$APP_DIR
ENV_PATH=$ENV_PATH
DATA_DIR=$DATA_DIR
SERVICE_NAME=$SERVICE_NAME
CLIENV
chmod 0644 "$CLI_ENV_PATH"

# ---------------------------------------------------------------- the unit

step "Installing the systemd unit"
cat > "$UNIT_PATH" <<UNIT
[Unit]
Description=PasarGuard Manager
Documentation=https://github.com/$REPO
After=network-online.target
Wants=network-online.target

[Service]
# Type=exec: systemd reports the unit started only once the interpreter has run,
# so a broken virtualenv fails the unit instead of appearing to start.
Type=exec
WorkingDirectory=$APP_DIR
EnvironmentFile=$ENV_PATH
Environment=PYTHONUNBUFFERED=1
ExecStart=$APP_DIR/.venv/bin/python -m uvicorn app.main:app --host \${BACKEND_HOST} --port \${BACKEND_PORT}
Restart=always
RestartSec=3s

# The panel runs as root because updating and restarting itself go through
# systemd-run, and because it holds the SSH keys it uses to build nodes on other
# servers. The hardening below is what is safe with that:
#
#   NoNewPrivileges  - it never needs privileges it did not start with
#   ProtectHome      - it has no business in /home or /root
#   ProtectSystem=full - /usr, /boot AND /etc read-only. This is why the live
#                      port and web path live in the database: the panel cannot
#                      write the environment file that seeded them.
#   PrivateTmp       - its temporary files are its own
#
# The one directory it must write is the data directory, which holds the SQLite
# database and the generated keys.
User=root
NoNewPrivileges=yes
ProtectHome=yes
ProtectSystem=full
PrivateTmp=yes
ReadWritePaths=$DATA_DIR

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl enable "$SERVICE_NAME" >/dev/null 2>&1 || true

step "Starting the service"
systemctl restart "$SERVICE_NAME" ||
  fail "$EXIT_SERVICE_FAILED" "systemctl could not start $SERVICE_NAME. Run: journalctl -u $SERVICE_NAME -n 50"

# ---------------------------------------------------------------- readiness

HEALTH_HOST="$BIND_ADDRESS"
[[ "$HEALTH_HOST" == "0.0.0.0" || "$HEALTH_HOST" == "::" ]] && HEALTH_HOST="127.0.0.1"
HEALTH_URL="http://$HEALTH_HOST:$PORT$(base_path "$WEB_PATH")api/health"

step "Waiting for the panel to answer"
READY=0
for _ in $(seq 1 60); do
  if [[ "$DOWNLOADER" == "curl" ]]; then
    if curl -fsS --max-time 3 "$HEALTH_URL" >/dev/null 2>&1; then READY=1; break; fi
  else
    if wget -q --timeout=3 -O /dev/null "$HEALTH_URL" 2>/dev/null; then READY=1; break; fi
  fi
  sleep 1
done

if [[ $READY -eq 0 ]]; then
  say ""
  systemctl status "$SERVICE_NAME" --no-pager -n 25 >&2 || true
  fail "$EXIT_SERVICE_FAILED" "The service started but the panel never answered at $HEALTH_URL."
fi

# ---------------------------------------------------------------- first account

ACCOUNT_CREATED=0
if (( UPGRADE_EXISTING == 0 )) && [[ -n "$USERNAME" ]]; then
  step "Creating the operator account"
  SETUP_URL="http://$HEALTH_HOST:$PORT$(base_path "$WEB_PATH")api/auth/setup"
  json_string() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g; s/^/"/; s/$/"/'; }
  SETUP_BODY="$(printf '{"username":%s,"password":%s}' "$(json_string "$USERNAME")" "$(json_string "$PASSWORD")")"

  if [[ "$DOWNLOADER" == "curl" ]]; then
    SETUP_STATUS="$(curl -s -o /dev/null -w '%{http_code}' -X POST "$SETUP_URL" \
      -H 'Content-Type: application/json' -d "$SETUP_BODY" || true)"
  else
    SETUP_STATUS="$(wget -q -O /dev/null --server-response --method=POST \
      --header='Content-Type: application/json' --body-data="$SETUP_BODY" "$SETUP_URL" 2>&1 |
      awk '/HTTP\//{code=$2} END{print code}' || true)"
  fi

  case "$SETUP_STATUS" in
    200|201) ACCOUNT_CREATED=1 ;;
    409) warn "An account already exists on this panel; the one given was not created." ;;
    *) warn "The account could not be created (HTTP ${SETUP_STATUS:-none}). Create it at the panel's first-run screen, or run: $CLI_NAME password" ;;
  esac
fi

# ---------------------------------------------------------------- result

PUBLIC_HOST="$BIND_ADDRESS"
if [[ "$PUBLIC_HOST" == "0.0.0.0" || "$PUBLIC_HOST" == "::" ]]; then
  PUBLIC_HOST="$(hostname -I 2>/dev/null | awk '{print $1}')"
  [[ -n "$PUBLIC_HOST" ]] || PUBLIC_HOST="127.0.0.1"
fi
PANEL_URL="http://$PUBLIC_HOST:$PORT$(base_path "$WEB_PATH")"

if [[ $JSON_OUTPUT -eq 1 ]]; then
  printf '{"action":"%s","url":"%s","port":%s,"web_path":"%s","served_at_root":%s,"username":"%s","account_created":%s,"service":"%s","version":"%s","app_dir":"%s","data_dir":"%s","cli":"%s"}\n' \
    "$([[ $UPGRADE_EXISTING -eq 1 ]] && echo upgrade || echo install)" \
    "$PANEL_URL" "$PORT" "$WEB_PATH" \
    "$([[ -z "$WEB_PATH" ]] && echo true || echo false)" \
    "$USERNAME" "$([[ $ACCOUNT_CREATED -eq 1 ]] && echo true || echo false)" \
    "$SERVICE_NAME" "$INSTALLED_VERSION" "$APP_DIR" "$DATA_DIR" "$CLI_PATH"
fi

say ""
step "The panel is running."
say ""
say "  URL:      $PANEL_URL"
if [[ -z "$WEB_PATH" ]]; then
  say "            (no web path: the panel is served at the root)"
fi
if (( UPGRADE_EXISTING == 0 )); then
  say "  Login:    $USERNAME"
fi
say "  Service:  $SERVICE_NAME"
say "  Files:    $APP_DIR"
say "  Data:     $DATA_DIR   (one SQLite file -- back this up)"
say "  Version:  $INSTALLED_VERSION"
if [[ -x "$CLI_PATH" ]]; then
  say "  Manage:   $CLI_NAME   (or run this installer again with no arguments)"
fi
say ""

case "$BIND_ADDRESS" in
  127.*|::1|localhost) ;;
  *)
    warn "The panel is bound to $BIND_ADDRESS and serves plain HTTP."
    warn "Passwords and session tokens will cross the network unencrypted."
    warn "Put a TLS-terminating reverse proxy in front of it, or bind to 127.0.0.1"
    warn "and reach it through an SSH tunnel."
    ;;
esac

exit "$EXIT_OK"
