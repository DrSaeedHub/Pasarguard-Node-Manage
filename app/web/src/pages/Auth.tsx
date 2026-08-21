import { useState } from "react";
import { BrandMark } from "../components/Brand";
import { ApiError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { servedVersion } from "../lib/bootstrap";

/**
 * The sign-in screen, and the one screen that comes before it.
 *
 * There is no "create an account" link. The installer creates the first account
 * from the username and password it was given, and further accounts are added
 * from Settings by somebody already signed in — because an open signup form on
 * an internet-facing panel means the first stranger to find the URL owns it.
 *
 * The create-the-first-account form appears only when the panel says it has no
 * accounts at all: an install whose account creation failed, or a database
 * restored without one.
 */
export function AuthPage() {
  const { login, setup, needsSetup } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (needsSetup && password !== confirm) {
      setError("The two passwords do not match");
      return;
    }
    setBusy(true);
    try {
      if (needsSetup) await setup(username.trim(), password);
      else await login(username.trim(), password);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth">
      <div className="auth__card">
        <div className="auth__brand">
          <BrandMark />
          <div>
            <div className="auth__title">{needsSetup ? "Set up this panel" : "Welcome back"}</div>
            <div className="auth__sub">
              {needsSetup
                ? "No account exists yet. The first one you create signs in from now on."
                : "Sign in to manage your PasarGuard panels and nodes"}
            </div>
          </div>
        </div>

        <div className="card auth__box">
          {error && <div className="alert alert--err">{error}</div>}
          <form onSubmit={submit}>
            <div className="field">
              <label htmlFor="u">Username</label>
              <input
                id="u"
                className="input"
                autoFocus
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
                autoComplete="username"
                required
                minLength={needsSetup ? 3 : 1}
              />
            </div>
            <div className="field">
              <label htmlFor="p">Password</label>
              <input
                id="p"
                className="input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete={needsSetup ? "new-password" : "current-password"}
                required
                minLength={needsSetup ? 6 : 1}
              />
            </div>
            {needsSetup && (
              <div className="field">
                <label htmlFor="p2">Confirm password</label>
                <input
                  id="p2"
                  className="input"
                  type="password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="new-password"
                  required
                  minLength={6}
                />
              </div>
            )}
            <button className="btn btn--primary btn--block" disabled={busy} type="submit">
              {busy ? <span className="spinner" /> : needsSetup ? "Create account" : "Sign in"}
            </button>
          </form>

          <div className="auth__foot">
            {needsSetup ? (
              <>
                Installed with the one-line command? It creates this account for you — if you are
                seeing this form, that step did not finish.
              </>
            ) : (
              <>
                Locked out? On the server, <span className="mono">pgm password</span> sets a new one.
              </>
            )}
          </div>
        </div>

        {servedVersion && <div className="auth__version mono">{servedVersion}</div>}
      </div>
    </div>
  );
}
