import { useEffect, useState } from "react";
import { ApiError, api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useToast } from "../lib/toast";
import { useUpdate } from "../lib/update";
import type { ManagerUser, PanelAddress, SystemInfo } from "../lib/types";

type Tab = "account" | "accounts" | "address" | "updates" | "system";

const TABS: { id: Tab; label: string }[] = [
  { id: "account", label: "Account" },
  { id: "accounts", label: "Accounts" },
  { id: "address", label: "Address" },
  { id: "updates", label: "Updates" },
  { id: "system", label: "System" },
];

/**
 * Everything about the installation rather than about the panels it manages.
 *
 * The sections are ordered by how often they are needed, and the two that can
 * lock an operator out of the panel — the address and an update — say what they
 * will do before they do it.
 */
export function Settings() {
  const [tab, setTab] = useState<Tab>("account");
  const [info, setInfo] = useState<SystemInfo | null>(null);
  const toast = useToast();

  const load = async () => {
    try {
      setInfo(await api.systemInfo());
    } catch (err) {
      toast.push("err", err instanceof ApiError ? err.message : "Could not read the system settings");
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="container">
      <div className="page-head">
        <div>
          <div className="eyebrow">This installation</div>
          <h1>Settings</h1>
          <p>The accounts that can sign in, where the panel is served, and how it updates.</p>
        </div>
      </div>

      <div className="seg settings-tabs">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? "on" : ""} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === "account" && <AccountSection />}
      {tab === "accounts" && <AccountsSection />}
      {tab === "address" && <AddressSection info={info} onSaved={load} />}
      {tab === "updates" && <UpdatesSection info={info} onSaved={load} />}
      {tab === "system" && <SystemSection info={info} onRefresh={load} />}
    </div>
  );
}

/* -------------------------------------------------------------- account -- */

function AccountSection() {
  const { user, adopt } = useAuth();
  const toast = useToast();

  const [username, setUsername] = useState(user ?? "");
  const [usernamePassword, setUsernamePassword] = useState("");
  const [savingName, setSavingName] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);

  const saveUsername = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingName(true);
    try {
      adopt(await api.changeUsername(username.trim(), usernamePassword));
      setUsernamePassword("");
      toast.push("ok", "Your username was changed");
    } catch (err) {
      toast.push("err", err instanceof ApiError ? err.message : "The change was refused");
    } finally {
      setSavingName(false);
    }
  };

  const savePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      toast.push("err", "The two new passwords do not match");
      return;
    }
    setSavingPassword(true);
    try {
      adopt(await api.changePassword(currentPassword, newPassword));
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast.push("ok", "Your password was changed");
    } catch (err) {
      toast.push("err", err instanceof ApiError ? err.message : "The change was refused");
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="settings-grid">
      <form className="card setting" onSubmit={saveUsername}>
        <h2>Username</h2>
        <p className="lede">The name you sign in with. Your session follows the change.</p>
        <div className="field">
          <label htmlFor="s-username">Username</label>
          <input
            id="s-username"
            className="input"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            minLength={3}
            required
            autoComplete="username"
          />
        </div>
        <div className="field">
          <label htmlFor="s-username-pw">Current password</label>
          <input
            id="s-username-pw"
            className="input"
            type="password"
            value={usernamePassword}
            onChange={(e) => setUsernamePassword(e.target.value)}
            required
            autoComplete="current-password"
          />
          <div className="hint">
            Asked for even though you are signed in: a token left behind on a shared machine should
            not be enough to take the account over.
          </div>
        </div>
        <button className="btn btn--primary" disabled={savingName}>
          {savingName ? <span className="spinner" /> : null} Change username
        </button>
      </form>

      <form className="card setting" onSubmit={savePassword}>
        <h2>Password</h2>
        <p className="lede">Six characters is the minimum; twelve or more is worth the trouble.</p>
        <div className="field">
          <label htmlFor="s-current">Current password</label>
          <input
            id="s-current"
            className="input"
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
            autoComplete="current-password"
          />
        </div>
        <div className="field">
          <label htmlFor="s-new">New password</label>
          <input
            id="s-new"
            className="input"
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            minLength={6}
            required
            autoComplete="new-password"
          />
        </div>
        <div className="field">
          <label htmlFor="s-confirm">Confirm new password</label>
          <input
            id="s-confirm"
            className="input"
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            minLength={6}
            required
            autoComplete="new-password"
          />
        </div>
        <button className="btn btn--primary" disabled={savingPassword}>
          {savingPassword ? <span className="spinner" /> : null} Change password
        </button>
      </form>
    </div>
  );
}

/* ------------------------------------------------------------- accounts -- */

function AccountsSection() {
  const toast = useToast();
  const [users, setUsers] = useState<ManagerUser[] | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [resetting, setResetting] = useState<ManagerUser | null>(null);

  const load = async () => {
    try {
      setUsers(await api.listUsers());
    } catch (err) {
      toast.push("err", err instanceof ApiError ? err.message : "Could not load the accounts");
      setUsers([]);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.createUser(username.trim(), password);
      setUsername("");
      setPassword("");
      toast.push("ok", "The account was created");
      await load();
    } catch (err) {
      toast.push("err", err instanceof ApiError ? err.message : "The account was not created");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (user: ManagerUser) => {
    if (
      !window.confirm(
        `Delete ${user.username}? Any panels they added are handed to you — nothing stops running.`,
      )
    ) {
      return;
    }
    try {
      const result = await api.deleteUser(user.id);
      toast.push(
        "ok",
        result.panels_transferred
          ? `${user.username} was removed; ${result.panels_transferred} panel(s) moved to you`
          : `${user.username} was removed`,
      );
      await load();
    } catch (err) {
      toast.push("err", err instanceof ApiError ? err.message : "The account was not removed");
    }
  };

  return (
    <div className="settings-grid">
      <div className="card setting">
        <h2>Who can sign in</h2>
        <p className="lede">
          Every account here is equal. Anyone who can sign in can reach every panel's admin
          credentials, so adding one is the same decision as sharing the password.
        </p>
        {users === null ? (
          <div className="center-load">
            <span className="spinner" /> Loading…
          </div>
        ) : (
          <div className="user-list">
            {users.map((u) => (
              <div key={u.id} className="user-row">
                <div>
                  <div className="user-row__name">
                    {u.username}
                    {u.is_self && <span className="tag tag--accent">you</span>}
                  </div>
                  <div className="user-row__meta mono">
                    added {new Date(u.created_at).toLocaleDateString()}
                  </div>
                </div>
                <div className="user-row__side">
                  {!u.is_self && (
                    <>
                      <button className="btn btn--sm btn--ghost" onClick={() => setResetting(u)}>
                        Reset password
                      </button>
                      <button className="btn btn--sm btn--danger" onClick={() => void remove(u)}>
                        Delete
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <form className="card setting" onSubmit={add}>
        <h2>Add an account</h2>
        <div className="field">
          <label htmlFor="n-user">Username</label>
          <input
            id="n-user"
            className="input"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            minLength={3}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="n-pass">Password</label>
          <input
            id="n-pass"
            className="input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={6}
            required
            autoComplete="new-password"
          />
        </div>
        <button className="btn btn--primary" disabled={busy}>
          {busy ? <span className="spinner" /> : null} Create account
        </button>
      </form>

      {resetting && (
        <ResetPasswordModal
          user={resetting}
          onClose={() => setResetting(null)}
          onDone={() => {
            setResetting(null);
            toast.push("ok", "The password was reset");
          }}
        />
      )}
    </div>
  );
}

function ResetPasswordModal({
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
      setError(err instanceof ApiError ? err.message : "The password was not reset");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="overlay" onMouseDown={onClose}>
      <form
        className="modal"
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={submit}
        role="dialog"
        aria-modal="true"
      >
        <div className="modal__head">
          <div>
            <h3>Reset {user.username}'s password</h3>
            <p>They are not asked for the old one; you are setting it for them.</p>
          </div>
          <button type="button" className="x" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className="modal__body">
          {error && <div className="alert alert--err">{error}</div>}
          <div className="field">
            <label htmlFor="r-pass">New password</label>
            <input
              id="r-pass"
              className="input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={6}
              required
              autoFocus
              autoComplete="new-password"
            />
          </div>
        </div>
        <div className="modal__foot">
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn--primary" disabled={busy}>
            {busy ? <span className="spinner" /> : null} Set password
          </button>
        </div>
      </form>
    </div>
  );
}

/* -------------------------------------------------------------- address -- */

function AddressSection({ info, onSaved }: { info: SystemInfo | null; onSaved: () => void }) {
  const toast = useToast();
  const [address, setAddress] = useState<PanelAddress | null>(info?.address ?? null);
  const [bindHost, setBindHost] = useState(info?.address.bind_host ?? "0.0.0.0");
  const [port, setPort] = useState(String(info?.address.port ?? 8000));
  const [webPath, setWebPath] = useState(info?.address.web_path ?? "");
  const [busy, setBusy] = useState(false);
  const [restarting, setRestarting] = useState(false);

  useEffect(() => {
    if (!info) return;
    setAddress(info.address);
    setBindHost(info.address.bind_host);
    setPort(String(info.address.port));
    setWebPath(info.address.web_path);
  }, [info]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const next = await api.setAddress({
        bind_host: bindHost.trim(),
        port: Number(port),
        web_path: webPath.trim(),
      });
      setAddress(next);
      onSaved();
      toast.push("ok", "Saved. Restart the panel to move it.");
    } catch (err) {
      toast.push("err", err instanceof ApiError ? err.message : "The address was not saved");
    } finally {
      setBusy(false);
    }
  };

  const restart = async () => {
    setRestarting(true);
    try {
      await api.restart();
      toast.push("ok", "The panel is restarting");
    } catch (err) {
      toast.push("err", err instanceof ApiError ? err.message : "The restart was refused");
      setRestarting(false);
    }
  };

  const futureUrl = address
    ? `${window.location.protocol}//${window.location.hostname}:${address.port}${address.url_path}`
    : "";

  return (
    <div className="settings-grid">
      <form className="card setting" onSubmit={save}>
        <h2>Where the panel is served</h2>
        <p className="lede">
          Saved here, not in a file: the service cannot write <span className="mono">/etc</span>, so
          this is the copy that counts. A change takes effect on the next restart.
        </p>

        <div className="field">
          <label htmlFor="a-port">Port</label>
          <input
            id="a-port"
            className="input mono"
            type="number"
            min={1}
            max={65535}
            value={port}
            onChange={(e) => setPort(e.target.value)}
            required
          />
          <div className="hint">Checked against what is listening before it is saved.</div>
        </div>

        <div className="field">
          <label htmlFor="a-path">Web path</label>
          <input
            id="a-path"
            className="input mono"
            value={webPath}
            onChange={(e) => setWebPath(e.target.value)}
            placeholder="leave empty to serve at the root"
            pattern="[A-Za-z0-9._~\-]*"
          />
          <div className="hint">
            A secret prefix the panel is served under. Everything outside it answers 404, so a scan
            of this server's root learns nothing. Empty serves the panel at the root.
          </div>
        </div>

        <div className="field">
          <label htmlFor="a-bind">Bind address</label>
          <input
            id="a-bind"
            className="input mono"
            value={bindHost}
            onChange={(e) => setBindHost(e.target.value)}
            required
          />
          <div className="hint">
            <span className="mono">0.0.0.0</span> answers on every interface;{" "}
            <span className="mono">127.0.0.1</span> only through an SSH tunnel or a reverse proxy.
          </div>
        </div>

        <button className="btn btn--primary" disabled={busy}>
          {busy ? <span className="spinner" /> : null} Save address
        </button>
      </form>

      <div className="card setting">
        <h2>Applying it</h2>
        {address?.restart_required ? (
          <>
            <div className="alert alert--warn">
              A change is saved that this process predates. The panel is still answering on its old
              address until it restarts.
            </div>
            <p className="lede">After the restart the panel will be at:</p>
            <p className="mono url-callout">{futureUrl}</p>
            <p className="hint">
              Open that address once the restart finishes.
              {info?.env_file_present && (
                <>
                  {" "}
                  If it does not answer, the environment file at{" "}
                  <span className="mono">{address.env_file}</span> is the way back: edit it, then{" "}
                  <span className="mono">systemctl restart {info?.service.unit}</span>.
                </>
              )}
            </p>
          </>
        ) : (
          <p className="lede">
            The panel is serving on the address above. Nothing is waiting to be applied.
          </p>
        )}
        <button className="btn btn--danger" onClick={() => void restart()} disabled={restarting}>
          {restarting ? <span className="spinner" /> : null} Restart the panel
        </button>
        {!info?.service.managed && (
          <p className="hint hint--err">
            This panel is not running under systemd, so it cannot restart itself. Restart it the way
            you started it.
          </p>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------- updates -- */

function UpdatesSection({ info, onSaved }: { info: SystemInfo | null; onSaved: () => void }) {
  const { status, check, isChecking, open, adopt } = useUpdate();
  const toast = useToast();
  const [enabled, setEnabled] = useState(info?.update_check_enabled ?? true);
  const [interval, setIntervalHours] = useState(String(info?.update_check_interval_hours ?? 6));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!info) return;
    setEnabled(info.update_check_enabled);
    setIntervalHours(String(info.update_check_interval_hours));
  }, [info]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      adopt(await api.setUpdatePreferences(enabled, Number(interval)));
      onSaved();
      toast.push("ok", "Update checking saved");
    } catch (err) {
      toast.push("err", err instanceof ApiError ? err.message : "The preferences were not saved");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="settings-grid">
      <div className="card setting">
        <h2>Version</h2>
        <div className="kv">
          <div className="k">running</div>
          <div className="v">{status?.current_version ?? info?.version ?? "—"}</div>
          <div className="k">latest</div>
          <div className="v">{status?.latest.version || "not known yet"}</div>
          <div className="k">source</div>
          <div className="v">{status?.source ?? info?.release_source ?? "—"}</div>
          <div className="k">checked</div>
          <div className="v">
            {status?.checked_at ? new Date(status.checked_at).toLocaleString() : "never"}
          </div>
        </div>

        {status?.update_available ? (
          <div className="alert alert--info">
            Version {status.latest.version} has been published.
          </div>
        ) : status?.note ? (
          <p className="hint">{status.note}</p>
        ) : null}
        {status?.error && <p className="hint hint--err">{status.error}</p>}
        {status && !status.can_apply && status.reason && (
          <div className="alert alert--warn">{status.reason}</div>
        )}

        <div className="setting__actions">
          <button className="btn btn--ghost" onClick={() => void check()} disabled={isChecking}>
            {isChecking ? <span className="spinner" /> : null} Check now
          </button>
          <button className="btn btn--primary" onClick={open}>
            {status?.update_available ? `Install ${status.latest.version}` : "Update panel"}
          </button>
        </div>
      </div>

      <form className="card setting" onSubmit={save}>
        <h2>Automatic checking</h2>
        <p className="lede">
          Turning this off leaves the button; what stops is the panel reaching out by itself, which
          is what a server with no outbound access wants.
        </p>
        <label className="check">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
          />
          <span>Check the release host on a schedule</span>
        </label>
        <div className="field" style={{ marginTop: 16 }}>
          <label htmlFor="u-interval">How often (hours)</label>
          <input
            id="u-interval"
            className="input mono"
            type="number"
            min={1}
            max={168}
            value={interval}
            onChange={(e) => setIntervalHours(e.target.value)}
            disabled={!enabled}
            required
          />
        </div>
        <button className="btn btn--primary" disabled={busy}>
          {busy ? <span className="spinner" /> : null} Save
        </button>
      </form>
    </div>
  );
}

/* --------------------------------------------------------------- system -- */

function SystemSection({ info, onRefresh }: { info: SystemInfo | null; onRefresh: () => void }) {
  if (!info) {
    return (
      <div className="center-load">
        <span className="spinner" /> Loading…
      </div>
    );
  }

  const service = info.service;
  return (
    <div className="settings-grid">
      <div className="card setting">
        <h2>This installation</h2>
        <div className="kv">
          <div className="k">version</div>
          <div className="v">{info.version}</div>
          <div className="k">python</div>
          <div className="v">{info.python_version}</div>
          <div className="k">host</div>
          <div className="v">{info.platform}</div>
          <div className="k">app root</div>
          <div className="v">{info.app_root}</div>
          <div className="k">data</div>
          <div className="v">{info.data_dir}</div>
          {info.env_file_present && (
            <>
              <div className="k">env file</div>
              <div className="v">{info.env_file}</div>
            </>
          )}
          <div className="k">database</div>
          <div className="v">{info.database}</div>
        </div>
        <button className="btn btn--ghost" onClick={onRefresh}>
          Refresh
        </button>
      </div>

      <div className="card setting">
        <h2>Service</h2>
        {service.managed ? (
          <div className="kv">
            <div className="k">unit</div>
            <div className="v">{service.unit}</div>
            <div className="k">state</div>
            <div className="v">
              <span className={`status status--${service.active === "active" ? "ok" : "err"}`}>
                <span className="dot" /> {service.active} ({service.sub})
              </span>
            </div>
            <div className="k">since</div>
            <div className="v">{service.since || "—"}</div>
          </div>
        ) : (
          <p className="lede">
            Not running under systemd. This is a development run, or a container — updating and
            restarting from the browser are both unavailable.
          </p>
        )}
        <p className="hint">
          From a shell on this server, <span className="mono">pgm</span> does everything this page
          does and works when the panel does not answer: <span className="mono">pgm status</span>,{" "}
          <span className="mono">pgm password</span>, <span className="mono">pgm update</span>.
        </p>
      </div>
    </div>
  );
}
