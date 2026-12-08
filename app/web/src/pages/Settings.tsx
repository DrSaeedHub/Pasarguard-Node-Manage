import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ApiError, api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useIsDesktop } from "../lib/media";
import { useToast } from "../lib/toast";
import type { ManagerUser, PanelAddress, SystemInfo } from "../lib/types";
import { useUpdate } from "../lib/update";
import { Sheet } from "../ui/Sheet";
import { IconChevron, IconDownload, IconPlus, IconRefresh, IconTrash } from "../ui/Icon";
import { Pill } from "../ui/Status";

/**
 * Everything about this installation.
 *
 * Desktop is a sticky index plus one long document — tabs hide state, and an
 * operator checking a configuration wants to scan all of it at once. Mobile is
 * a drill-down: a list of sections, each pushed as its own screen, which is the
 * shape every native settings app uses.
 */

const SECTIONS = [
  { id: "account", label: "Account", blurb: "Your username and password." },
  { id: "accounts", label: "Accounts", blurb: "Who else can sign in." },
  { id: "nodes", label: "Nodes", blurb: "What a transferred node leaves behind on the panel." },
  { id: "address", label: "Address", blurb: "The port and secret path the panel is served on." },
  { id: "updates", label: "Updates", blurb: "Version, release checks, and installing them." },
  { id: "system", label: "System", blurb: "Paths, database and service state." },
] as const;

export function Settings() {
  const desktop = useIsDesktop();
  const { section } = useParams();
  const navigate = useNavigate();
  const [info, setInfo] = useState<SystemInfo | null>(null);
  const toast = useToast();

  const load = async () => {
    try {
      setInfo(await api.systemInfo());
    } catch (err) {
      toast.push("err", err instanceof ApiError ? err.message : "Could not read the settings");
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ── mobile: the index ─────────────────────────────────────────────────── */
  if (!desktop && !section) {
    return (
      <div className="page">
        <div className="page__head">
          <div>
            <h1 className="page__title">Settings</h1>
          </div>
        </div>
        <div className="mlist">
          {SECTIONS.map((s) => (
            <button key={s.id} className="mlist__i" onClick={() => navigate(`/settings/${s.id}`)}>
              <span className="mlist__t">
                {s.label}
                <span className="mlist__d" style={{ display: "block" }}>
                  {s.blurb}
                </span>
              </span>
              <span className="mlist__c">
                <IconChevron size={16} />
              </span>
            </button>
          ))}
        </div>
        <div className="danger">
          <SignOutRow />
        </div>
      </div>
    );
  }

  /* ── mobile: one section ───────────────────────────────────────────────── */
  if (!desktop && section) {
    const meta = SECTIONS.find((s) => s.id === section);
    return (
      <div className="page">
        <div className="page__head">
          <div>
            <h1 className="page__title">{meta?.label ?? "Settings"}</h1>
            {meta && <p className="page__sub">{meta.blurb}</p>}
          </div>
        </div>
        <SectionBody id={section} info={info} onSaved={load} />
      </div>
    );
  }

  /* ── desktop: index + document ─────────────────────────────────────────── */
  return (
    <div className="page">
      <div className="page__head">
        <div>
          <h1 className="page__title">Settings</h1>
          <p className="page__sub">The accounts, the address, and how this panel updates.</p>
        </div>
      </div>

      <div className="set">
        <div className="set__doc">
          {SECTIONS.map((s) => (
            <section key={s.id} id={`s-${s.id}`} className="set__sec">
              <div className="set__sech">
                <div className="set__sect">{s.label}</div>
                <div className="set__secs">{s.blurb}</div>
              </div>
              <SectionBody id={s.id} info={info} onSaved={load} />
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

function SignOutRow() {
  const { logout } = useAuth();
  return (
    <button className="btn btn--sm btn--ghost" onClick={logout} style={{ justifyContent: "start" }}>
      Sign out
    </button>
  );
}

function SectionBody({
  id,
  info,
  onSaved,
}: {
  id: string;
  info: SystemInfo | null;
  onSaved: () => void;
}) {
  if (id === "account") return <AccountSection />;
  if (id === "accounts") return <AccountsSection />;
  if (id === "nodes") return <NodesSection />;
  if (id === "address") return <AddressSection info={info} onSaved={onSaved} />;
  if (id === "updates") return <UpdatesSection info={info} onSaved={onSaved} />;
  if (id === "system") return <SystemSection info={info} onRefresh={onSaved} />;
  return null;
}

/* ═════════════════════════════════════════════════════════════════ account ══ */

function AccountSection() {
  const { user, adopt } = useAuth();
  const toast = useToast();
  const [username, setUsername] = useState(user ?? "");
  const [namePw, setNamePw] = useState("");
  const [savingName, setSavingName] = useState(false);
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [conf, setConf] = useState("");
  const [savingPw, setSavingPw] = useState(false);

  const saveName = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingName(true);
    try {
      adopt(await api.changeUsername(username.trim(), namePw));
      setNamePw("");
      toast.push("ok", "Username changed");
    } catch (err) {
      toast.push("err", err instanceof ApiError ? err.message : "Refused");
    } finally {
      setSavingName(false);
    }
  };

  const savePw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (next !== conf) {
      toast.push("err", "The two new passwords do not match");
      return;
    }
    setSavingPw(true);
    try {
      adopt(await api.changePassword(cur, next));
      setCur("");
      setNext("");
      setConf("");
      toast.push("ok", "Password changed");
    } catch (err) {
      toast.push("err", err instanceof ApiError ? err.message : "Refused");
    } finally {
      setSavingPw(false);
    }
  };

  return (
    <div className="set__split">
      <form className="card set__card" onSubmit={saveName}>
        <div className="field">
          <label htmlFor="s-user">Username</label>
          <input
            id="s-user"
            className="input mono"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoComplete="username"
            minLength={3}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="s-userpw">Current password</label>
          <input
            id="s-userpw"
            className="input"
            type="password"
            value={namePw}
            onChange={(e) => setNamePw(e.target.value)}
            autoComplete="current-password"
            required
          />
          <div className="hint">
            Asked for even though you are signed in: a token left on a shared machine should not be
            enough to take the account over.
          </div>
        </div>
        <button className="btn btn--primary" disabled={savingName}>
          {savingName && <span className="spin" />} Change username
        </button>
      </form>

      <form className="card set__card" onSubmit={savePw}>
        <div className="field">
          <label htmlFor="s-cur">Current password</label>
          <input
            id="s-cur"
            className="input"
            type="password"
            value={cur}
            onChange={(e) => setCur(e.target.value)}
            autoComplete="current-password"
            required
          />
        </div>
        <div className="field">
          <label htmlFor="s-new">New password</label>
          <input
            id="s-new"
            className="input"
            type="password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            autoComplete="new-password"
            minLength={6}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="s-conf">Confirm</label>
          <input
            id="s-conf"
            className="input"
            type="password"
            value={conf}
            onChange={(e) => setConf(e.target.value)}
            autoComplete="new-password"
            minLength={6}
            required
          />
        </div>
        <button className="btn btn--primary" disabled={savingPw}>
          {savingPw && <span className="spin" />} Change password
        </button>
      </form>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════ accounts ══ */

function AccountsSection() {
  const toast = useToast();
  const [users, setUsers] = useState<ManagerUser[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [resetting, setResetting] = useState<ManagerUser | null>(null);

  const load = async () => {
    try {
      setUsers(await api.listUsers());
    } catch {
      setUsers([]);
    }
  };
  useEffect(() => {
    void load();
  }, []);

  const remove = async (u: ManagerUser) => {
    if (!window.confirm(`Delete ${u.username}? Any panels they added are handed to you.`)) return;
    try {
      const r = await api.deleteUser(u.id);
      toast.push(
        "ok",
        r.panels_transferred
          ? `${u.username} removed · ${r.panels_transferred} panel(s) moved to you`
          : `${u.username} removed`,
      );
      void load();
    } catch (err) {
      toast.push("err", err instanceof ApiError ? err.message : "Could not remove");
    }
  };

  return (
    <div className="card set__card">
      <p className="hint" style={{ marginTop: 0, marginBottom: "var(--s3)" }}>
        Everyone here is equal — anyone who can sign in can reach every panel's admin credentials.
        Adding an account is the same decision as sharing the password.
      </p>

      {users === null ? (
        <div className="loading">
          <span className="spin" /> loading
        </div>
      ) : (
        users.map((u) => (
          <div className="user" key={u.id}>
            <div style={{ minWidth: 0 }}>
              <div className="user__n">
                {u.username}
                {u.is_self && <span className="chip chip--brand">you</span>}
              </div>
              <div className="user__m">added {new Date(u.created_at).toLocaleDateString()}</div>
            </div>
            {!u.is_self && (
              <div style={{ display: "flex", gap: 6, flex: "none" }}>
                <button className="btn btn--sm btn--ghost" onClick={() => setResetting(u)}>
                  Reset
                </button>
                <button className="btn btn--sm btn--ghost" onClick={() => void remove(u)}>
                  <IconTrash size={14} />
                </button>
              </div>
            )}
          </div>
        ))
      )}

      <button className="btn" style={{ marginTop: "var(--s2)" }} onClick={() => setAdding(true)}>
        <IconPlus size={14} /> Add account
      </button>

      {adding && (
        <AddUserSheet
          onClose={() => setAdding(false)}
          onDone={() => {
            setAdding(false);
            void load();
          }}
        />
      )}
      {resetting && (
        <ResetPasswordSheet
          user={resetting}
          onClose={() => setResetting(null)}
          onDone={() => {
            setResetting(null);
            toast.push("ok", "Password reset");
          }}
        />
      )}
    </div>
  );
}

function AddUserSheet({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.createUser(username.trim(), password);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not create the account");
      setBusy(false);
    }
  };

  return (
    <Sheet
      title="Add an account"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn--primary" form="add-user" disabled={busy}>
            {busy && <span className="spin" />} Create
          </button>
        </>
      }
    >
      {error && <div className="alert alert--err">{error}</div>}
      <form id="add-user" onSubmit={submit}>
        <div className="field">
          <label htmlFor="nu">Username</label>
          <input
            id="nu"
            className="input mono"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            minLength={3}
            autoFocus
            required
          />
        </div>
        <div className="field">
          <label htmlFor="np">Password</label>
          <input
            id="np"
            className="input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            minLength={6}
            required
          />
        </div>
      </form>
    </Sheet>
  );
}

function ResetPasswordSheet({
  user,
  onClose,
  onDone,
}: {
  user: ManagerUser;
  onClose: () => void;
  onDone: () => void;
}) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.resetUserPassword(user.id, password);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not reset");
      setBusy(false);
    }
  };

  return (
    <Sheet
      title={`Reset ${user.username}'s password`}
      subtitle="They are not asked for the old one; you are setting it for them."
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn--primary" form="reset-pw" disabled={busy}>
            {busy && <span className="spin" />} Set password
          </button>
        </>
      }
    >
      {error && <div className="alert alert--err">{error}</div>}
      <form id="reset-pw" onSubmit={submit}>
        <div className="field">
          <label htmlFor="rp">New password</label>
          <input
            id="rp"
            className="input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            minLength={6}
            autoFocus
            required
          />
        </div>
      </form>
    </Sheet>
  );
}

/* ═════════════════════════════════════════════════════════════════ address ══ */

function AddressSection({ info, onSaved }: { info: SystemInfo | null; onSaved: () => void }) {
  const toast = useToast();
  const [address, setAddress] = useState<PanelAddress | null>(info?.address ?? null);
  const [host, setHost] = useState(info?.address.bind_host ?? "0.0.0.0");
  const [port, setPort] = useState(String(info?.address.port ?? 8000));
  const [path, setPath] = useState(info?.address.web_path ?? "");
  const [busy, setBusy] = useState(false);
  const [restarting, setRestarting] = useState(false);

  useEffect(() => {
    if (!info) return;
    setAddress(info.address);
    setHost(info.address.bind_host);
    setPort(String(info.address.port));
    setPath(info.address.web_path);
  }, [info]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const next = await api.setAddress({
        bind_host: host.trim(),
        port: Number(port),
        web_path: path.trim(),
      });
      setAddress(next);
      onSaved();
      toast.push("ok", "Saved — restart to move the panel");
    } catch (err) {
      toast.push("err", err instanceof ApiError ? err.message : "Not saved");
    } finally {
      setBusy(false);
    }
  };

  const restart = async () => {
    setRestarting(true);
    try {
      await api.restart();
      toast.push("ok", "Restarting");
    } catch (err) {
      toast.push("err", err instanceof ApiError ? err.message : "Refused");
      setRestarting(false);
    }
  };

  const future = address
    ? `${window.location.protocol}//${window.location.hostname}:${address.port}${address.url_path}`
    : "";

  return (
    <div className="set__split">
      <form className="card set__card" onSubmit={save}>
        <div className="field">
          <label htmlFor="ad-port">Port</label>
          <input
            id="ad-port"
            className="input mono"
            value={port}
            onChange={(e) => setPort(e.target.value)}
            inputMode="numeric"
            pattern="\d*"
            required
          />
          <div className="hint">Checked against what is listening before it is saved.</div>
        </div>
        <div className="field">
          <label htmlFor="ad-path">Web path</label>
          <input
            id="ad-path"
            className="input mono"
            value={path}
            onChange={(e) => setPath(e.target.value)}
            placeholder="empty serves at the root"
            pattern="[A-Za-z0-9._~\-]*"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
          />
          <div className="hint">
            A secret prefix the panel is served under. Everything outside it answers 404, so a scan
            of this server's root learns nothing.
          </div>
        </div>
        <div className="field">
          <label htmlFor="ad-bind">Bind address</label>
          <input
            id="ad-bind"
            className="input mono"
            value={host}
            onChange={(e) => setHost(e.target.value)}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
          />
          <div className="hint">
            <span className="mono">0.0.0.0</span> answers on every interface;{" "}
            <span className="mono">127.0.0.1</span> only through a tunnel or a reverse proxy.
          </div>
        </div>
        <button className="btn btn--primary" disabled={busy}>
          {busy && <span className="spin" />} Save address
        </button>
      </form>

      <div className="card set__card">
        {address?.restart_required ? (
          <>
            <div className="alert alert--warn">
              A change is saved that this process predates — the panel still answers on its old
              address until it restarts.
            </div>
            <div className="micro">after the restart</div>
            <p className="url-callout mono">{future}</p>
            {info?.env_file_present && (
              <p className="hint">
                If it does not answer, <span className="mono">{address.env_file}</span> is the way
                back: edit it, then restart the service.
              </p>
            )}
          </>
        ) : (
          <p className="hint" style={{ marginTop: 0 }}>
            The panel is serving on the address on the left. Nothing is waiting to be applied.
          </p>
        )}
        <button
          className="btn btn--danger"
          onClick={() => void restart()}
          disabled={restarting}
          style={{ marginTop: "var(--s3)" }}
        >
          {restarting && <span className="spin" />} Restart the panel
        </button>
        {!info?.service.managed && (
          <p className="hint hint--err">
            Not running under systemd, so it cannot restart itself.
          </p>
        )}
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════ nodes ══ */

function NodesSection() {
  const toast = useToast();
  const [prefix, setPrefix] = useState("DELETE_");
  const [suffix, setSuffix] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .nodePreferences()
      .then((p) => {
        setPrefix(p.transfer_rename_prefix);
        setSuffix(p.transfer_rename_suffix);
      })
      .catch(() => undefined)
      .finally(() => setLoaded(true));
  }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const p = await api.setNodePreferences({
        transfer_rename_prefix: prefix,
        transfer_rename_suffix: suffix,
      });
      setPrefix(p.transfer_rename_prefix);
      setSuffix(p.transfer_rename_suffix);
      toast.push("ok", "Saved");
    } catch (err) {
      toast.push("err", err instanceof ApiError ? err.message : "Not saved");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="card set__card" onSubmit={save}>
      <p className="hint" style={{ marginTop: 0 }}>
        When a node is transferred with “rename and disable”, the old panel node is renamed to{" "}
        <span className="mono">prefix + name + suffix</span>. If that name is already taken on the
        panel, _2, _3… is added.
      </p>
      <div className="row2">
        <div className="field">
          <label htmlFor="n-pre">Prefix</label>
          <input
            id="n-pre"
            className="input mono"
            value={prefix}
            onChange={(e) => setPrefix(e.target.value)}
            maxLength={64}
            disabled={!loaded}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
          />
        </div>
        <div className="field">
          <label htmlFor="n-suf">Suffix</label>
          <input
            id="n-suf"
            className="input mono"
            value={suffix}
            onChange={(e) => setSuffix(e.target.value)}
            maxLength={64}
            disabled={!loaded}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
          />
        </div>
      </div>
      <div className="hint" style={{ marginBottom: "var(--s3)" }}>
        Example: <span className="mono">{`${prefix}DE node${suffix}`}</span>
      </div>
      <button className="btn btn--primary" disabled={busy || !loaded || (!prefix && !suffix)}>
        {busy && <span className="spin" />} Save
      </button>
    </form>
  );
}

/* ═════════════════════════════════════════════════════════════════ updates ══ */

function UpdatesSection({ info, onSaved }: { info: SystemInfo | null; onSaved: () => void }) {
  const { status, check, isChecking, open, adopt } = useUpdate();
  const toast = useToast();
  const [enabled, setEnabled] = useState(info?.update_check_enabled ?? true);
  const [hours, setHours] = useState(String(info?.update_check_interval_hours ?? 6));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!info) return;
    setEnabled(info.update_check_enabled);
    setHours(String(info.update_check_interval_hours));
  }, [info]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      adopt(await api.setUpdatePreferences(enabled, Number(hours)));
      onSaved();
      toast.push("ok", "Saved");
    } catch (err) {
      toast.push("err", err instanceof ApiError ? err.message : "Not saved");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="set__split">
      <div className="card set__card">
        <div className="kv">
          <span className="k">running</span>
          <span className="v">{status?.current_version ?? info?.version ?? "—"}</span>
          <span className="k">latest</span>
          <span className="v">{status?.latest.version || "not known yet"}</span>
          <span className="k">source</span>
          <span className="v">{status?.source ?? info?.release_source ?? "—"}</span>
          <span className="k">checked</span>
          <span className="v">
            {status?.checked_at ? new Date(status.checked_at).toLocaleString() : "never"}
          </span>
        </div>

        {status?.update_available ? (
          <div className="alert alert--info">Version {status.latest.version} is available.</div>
        ) : status?.note ? (
          <p className="hint">{status.note}</p>
        ) : null}
        {status?.error && <p className="hint hint--err">{status.error}</p>}
        {status && !status.can_apply && status.reason && (
          <div className="alert alert--warn">{status.reason}</div>
        )}

        <div className="setting__actions">
          <button className="btn" onClick={() => void check()} disabled={isChecking}>
            {isChecking ? <span className="spin" /> : <IconRefresh size={14} />} Check now
          </button>
          <button className="btn btn--primary" onClick={open}>
            <IconDownload size={14} />
            {status?.update_available ? `Install ${status.latest.version}` : "Update"}
          </button>
        </div>
      </div>

      <form className="card set__card" onSubmit={save}>
        <label className="checkrow">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
          />
          <span>
            <span className="t">Check on a schedule</span>
            <span className="s">
              Turning this off leaves the button; what stops is the panel reaching out by itself.
            </span>
          </span>
        </label>
        <div className="field" style={{ marginTop: "var(--s3)" }}>
          <label htmlFor="u-h">How often (hours)</label>
          <input
            id="u-h"
            className="input mono"
            value={hours}
            onChange={(e) => setHours(e.target.value)}
            inputMode="numeric"
            pattern="\d*"
            disabled={!enabled}
            required
          />
        </div>
        <button className="btn btn--primary" disabled={busy}>
          {busy && <span className="spin" />} Save
        </button>
      </form>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════ system ══ */

function SystemSection({ info, onRefresh }: { info: SystemInfo | null; onRefresh: () => void }) {
  if (!info) {
    return (
      <div className="loading">
        <span className="spin" /> loading
      </div>
    );
  }
  const s = info.service;
  return (
    <div className="set__split">
      <div className="card set__card">
        <div className="kv">
          <span className="k">version</span>
          <span className="v">{info.version}</span>
          <span className="k">python</span>
          <span className="v">{info.python_version}</span>
          <span className="k">host</span>
          <span className="v">{info.platform}</span>
          <span className="k">app</span>
          <span className="v">{info.app_root}</span>
          <span className="k">data</span>
          <span className="v">{info.data_dir}</span>
          {info.env_file_present && (
            <>
              <span className="k">env</span>
              <span className="v">{info.env_file}</span>
            </>
          )}
          <span className="k">database</span>
          <span className="v">{info.database}</span>
        </div>
        <button className="btn btn--sm" onClick={onRefresh}>
          <IconRefresh size={14} /> Refresh
        </button>
      </div>

      <div className="card set__card">
        {s.managed ? (
          <div className="kv">
            <span className="k">unit</span>
            <span className="v">{s.unit}</span>
            <span className="k">state</span>
            <span className="v">
              <Pill kind={s.active === "active" ? "ok" : "err"} label={`${s.active} ${s.sub}`} />
            </span>
            <span className="k">since</span>
            <span className="v">{s.since || "—"}</span>
          </div>
        ) : (
          <p className="hint" style={{ marginTop: 0 }}>
            Not running under systemd — a development run or a container. Updating and restarting
            from the browser are both unavailable.
          </p>
        )}
        <p className="hint">
          From a shell, <span className="mono">pgm</span> does everything this page does and works
          when the panel does not answer: <span className="mono">pgm status</span>,{" "}
          <span className="mono">pgm password</span>, <span className="mono">pgm update</span>.
        </p>
      </div>
    </div>
  );
}
