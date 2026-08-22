import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { api } from "./api";
import type { Panel } from "./types";

/**
 * The panel list, loaded once and shared.
 *
 * On desktop the panel list *is* the navigation rail, so it cannot be owned by
 * the dashboard route — it has to outlive it.
 */
interface PanelsApi {
  panels: Panel[] | null;
  reload: () => Promise<void>;
  /** Merge one panel back in after an edit, without a round trip. */
  put: (p: Panel) => void;
  drop: (id: number) => void;
}

const Ctx = createContext<PanelsApi>(null as unknown as PanelsApi);

export function PanelsProvider({ children }: { children: ReactNode }) {
  const [panels, setPanels] = useState<Panel[] | null>(null);

  const reload = useCallback(async () => {
    try {
      setPanels(await api.listPanels());
    } catch {
      setPanels([]);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const put = useCallback((p: Panel) => {
    setPanels((cur) => {
      if (!cur) return [p];
      const i = cur.findIndex((x) => x.id === p.id);
      if (i === -1) return [p, ...cur];
      const next = cur.slice();
      next[i] = p;
      return next;
    });
  }, []);

  const drop = useCallback((id: number) => {
    setPanels((cur) => (cur ? cur.filter((p) => p.id !== id) : cur));
  }, []);

  return <Ctx.Provider value={{ panels, reload, put, drop }}>{children}</Ctx.Provider>;
}

export const usePanels = () => useContext(Ctx);
