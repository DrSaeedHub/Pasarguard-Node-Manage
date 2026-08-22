import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

/**
 * Toasts are for things you cannot already see.
 *
 * A "saved" toast on a form whose value visibly changed is noise, so this is
 * used for failures and for the results of work that finished somewhere else.
 * They stack at a corner and never shift layout.
 */
type Kind = "ok" | "err" | "info";

interface Toast {
  id: number;
  kind: Kind;
  message: string;
}

interface ToastApi {
  push: (kind: Kind, message: string) => void;
}

const ToastContext = createContext<ToastApi>({ push: () => {} });
let seq = 1;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const push = useCallback((kind: Kind, message: string) => {
    const id = seq++;
    setToasts((t) => [...t, { id, kind, message }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4600);
  }, []);

  return (
    <ToastContext.Provider value={{ push }}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast--${t.kind}`}>
            <span className="toast__mark" aria-hidden="true" />
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
