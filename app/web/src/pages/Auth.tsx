import { useState } from "react";
import { ApiError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { servedVersion } from "../lib/bootstrap";
import { BrandMark } from "../ui/Icon";

/**
 * Signing in — and the one screen that comes before it.
 *
 * There is no "create an account" link. The installer creates the first account
 * from the username and password it was given; further accounts are added from
 * Settings by somebody already signed in. An open signup form on an
 * internet-facing panel means the first stranger to find the URL owns it.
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
        <div className="auth__mark">
          <BrandMark size={38} />
          <div>
            <div className="auth__t">{needsSetup ? "Set up this panel" : "PasarGuard"}</div>
            <div className="auth__s">
              {needsSetup
                ? "No account exists yet. The first one you create signs in from now on."
                : "Sign in to the control plane"}
            </div>
          </div>
        </div>

        <div className="plate auth__box">
          {error && <div className="alert alert--err">{error}</div>}
          <form onSubmit={submit}>
            <div className="field">
              <label htmlFor="u">Username</label>
              <input
                id="u"
                className="input mono"
                autoFocus
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="next"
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
                autoComplete={needsSetup ? "new-password" : "current-password"}
                enterKeyHint={needsSetup ? "next" : "go"}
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
                  autoComplete="new-password"
                  enterKeyHint="go"
                  required
                  minLength={6}
                />
              </div>
            )}
            <button className="btn btn--primary btn--block" disabled={busy} type="submit">
              {busy && <span className="spin" />}
              {needsSetup ? "Create account" : "Sign in"}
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

        {servedVersion && <div className="auth__ver">{servedVersion}</div>}
      </div>
    </div>
  );
}
