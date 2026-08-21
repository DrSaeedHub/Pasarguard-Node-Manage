import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api, clearToken, getToken, setToken } from "./api";

interface AuthState {
  user: string | null;
  loading: boolean;
  /**
   * No account exists on this panel yet, so the sign-in screen offers to create
   * the first one instead of asking for a password nobody has set.
   */
  needsSetup: boolean;
  login: (u: string, p: string) => Promise<void>;
  setup: (u: string, p: string) => Promise<void>;
  /** Adopt a token the API handed back, after a username or password change. */
  adopt: (token: { access_token: string; username: string }) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthState>(null as unknown as AuthState);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      if (getToken()) {
        try {
          const me = await api.me();
          if (active) {
            setUser(me.username);
            setLoading(false);
          }
          return;
        } catch {
          // An expired or rejected token is the same as no token: fall through
          // and ask the panel whether it has any accounts at all.
          clearToken();
        }
      }
      try {
        const state = await api.authState();
        if (active) setNeedsSetup(state.needs_setup);
      } catch {
        // The panel could not be asked. The login form is the safe assumption:
        // it is the one that works when an account does exist.
      } finally {
        if (active) setLoading(false);
      }
    })();

    const onUnauth = () => setUser(null);
    window.addEventListener("pg-unauthorized", onUnauth);
    return () => {
      active = false;
      window.removeEventListener("pg-unauthorized", onUnauth);
    };
  }, []);

  const adopt = useCallback((token: { access_token: string; username: string }) => {
    setToken(token.access_token);
    setUser(token.username);
    setNeedsSetup(false);
  }, []);

  const login = async (u: string, p: string) => adopt(await api.login(u, p));
  const setup = async (u: string, p: string) => adopt(await api.setup(u, p));

  const logout = () => {
    clearToken();
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, needsSetup, login, setup, adopt, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
