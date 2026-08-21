import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ApiError, api } from "./api";
import type { UpdateStatus } from "./types";

/**
 * Watching the panel update itself.
 *
 * The awkward part is the middle: applying an update restarts the panel, so the
 * page watching it loses the server it is watching. That is not an error and is
 * deliberately not reported as one — the poll simply fails while the panel is
 * down, and the panel coming back with a finished run is what ends the wait.
 * What the run did is read back from the transient systemd unit the installer
 * ran in, which outlives the restart.
 */
interface UpdateApi {
  status: UpdateStatus | null;
  /** The panel itself could not be asked — distinct from a failed check. */
  error: string | null;
  isChecking: boolean;
  isStarting: boolean;
  startError: string | null;
  /** An update is in flight, including the stretch where the panel is down. */
  applying: boolean;
  isOpen: boolean;
  open: () => void;
  close: () => void;
  check: () => Promise<void>;
  start: (version?: string) => Promise<void>;
  /** Adopt a status a settings form just received, without waiting for a poll. */
  adopt: (next: UpdateStatus) => void;
}

const UpdateContext = createContext<UpdateApi>(null as unknown as UpdateApi);

/** How often the panel is asked, when nothing is happening. */
const IDLE_POLL_MS = 5 * 60 * 1000;
/** How often it is asked while an update is running, or expected back. */
const BUSY_POLL_MS = 4000;

export function UpdateProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isChecking, setChecking] = useState(false);
  const [isStarting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [isOpen, setOpen] = useState(false);

  const stage = status?.state.stage ?? "idle";
  const applying = isStarting || stage === "running";
  const applyingRef = useRef(applying);
  applyingRef.current = applying;

  const poll = useCallback(async () => {
    try {
      const next = await api.updateStatus();
      setStatus(next);
      setError(null);
    } catch (err) {
      // While an update is running the panel is expected to disappear for a
      // while. Showing that as a failure would report the update as broken at
      // the exact moment it is working.
      if (!applyingRef.current) {
        setError(err instanceof ApiError ? err.message : "The panel could not be reached");
      }
    }
  }, []);

  useEffect(() => {
    void poll();
  }, [poll]);

  useEffect(() => {
    const every = applying ? BUSY_POLL_MS : IDLE_POLL_MS;
    const timer = window.setInterval(() => void poll(), every);
    return () => window.clearInterval(timer);
  }, [applying, poll]);

  const check = useCallback(async () => {
    setChecking(true);
    try {
      setStatus(await api.checkForUpdate());
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The check could not be run");
    } finally {
      setChecking(false);
    }
  }, []);

  const start = useCallback(async (version = "") => {
    setStarting(true);
    setStartError(null);
    try {
      setStatus(await api.startUpdate(version));
    } catch (err) {
      setStartError(err instanceof ApiError ? err.message : "The update could not be started");
    } finally {
      setStarting(false);
    }
  }, []);

  const open = useCallback(() => {
    setOpen(true);
    setStartError(null);
  }, []);

  return (
    <UpdateContext.Provider
      value={{
        status,
        error,
        isChecking,
        isStarting,
        startError,
        applying,
        isOpen,
        open,
        close: () => setOpen(false),
        check,
        start,
        adopt: setStatus,
      }}
    >
      {children}
    </UpdateContext.Provider>
  );
}

export const useUpdate = () => useContext(UpdateContext);
