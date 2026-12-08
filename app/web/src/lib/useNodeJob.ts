import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "./api";
import type { Node, NodeEvent } from "./types";

export type JobState = "idle" | "running" | "ok" | "fail" | "cancelled";
export type JobKind = "install" | "uninstall" | "transfer";

/**
 * A transfer ends with the node back in an ordinary provision status whichever
 * way it went, so its verdict is read from the event that closes it instead.
 */
const TRANSFER_VERDICT: Record<string, JobState> = {
  TransferCompleted: "ok",
  TransferFailed: "fail",
  TransferCancelled: "cancelled",
};

/** Provision statuses that mean the job has stopped, and how it ended. */
const TERMINAL: Record<string, JobState> = {
  Installed: "ok",
  InstallFailed: "fail",
  InstallCancelled: "cancelled",
  Uninstalled: "ok",
  UninstallFailed: "fail",
  UninstallCancelled: "cancelled",
};

/**
 * Follow one install/uninstall attempt: its live log, the node, and how it ended.
 *
 * Events are fetched **incrementally** (only ids newer than the last one seen),
 * and every attempt starts from a baseline id so that the log — and the
 * success/failure verdict — describe *this* attempt only. Without that baseline
 * a retry would instantly report the previous attempt's failure.
 */
export function useNodeJob(panelId: number, kind: JobKind, intervalMs = 1500) {
  const [events, setEvents] = useState<NodeEvent[]>([]);
  const [node, setNode] = useState<Node | null>(null);
  const [state, setState] = useState<JobState>("idle");

  const nodeIdRef = useRef<number | null>(null);
  const lastIdRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const stateRef = useRef<JobState>("idle");
  const verdictRef = useRef<JobState | null>(null);

  const setJobState = useCallback((next: JobState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const stop = useCallback(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const poll = useCallback(async () => {
    const nodeId = nodeIdRef.current;
    if (nodeId === null) return;
    try {
      const fresh = await api.nodeEvents(panelId, nodeId, lastIdRef.current);
      if (fresh.length > 0) {
        lastIdRef.current = fresh[fresh.length - 1].id;
        setEvents((prev) => [...prev, ...fresh]);
        for (const e of fresh) {
          if (TRANSFER_VERDICT[e.type]) verdictRef.current = TRANSFER_VERDICT[e.type];
        }
      }
    } catch {
      /* transient — keep polling */
    }

    try {
      const fresh = await api.getNode(panelId, nodeId);
      setNode(fresh);
      if (kind === "transfer") {
        if (verdictRef.current && !fresh.job_running) {
          setJobState(verdictRef.current);
          stop();
        }
        return;
      }
      const ended = TERMINAL[fresh.provision_status];
      // `job_running` guards against reading a stale status in the moment
      // between the retry request and the job actually picking the node up.
      if (ended && !fresh.job_running) {
        setJobState(ended);
        stop();
      }
    } catch (err) {
      // A finished uninstall soft-deletes the node, so it stops being fetchable.
      if (err instanceof ApiError && err.status === 404 && kind === "uninstall") {
        setJobState("ok");
        stop();
      }
    }
  }, [panelId, kind, setJobState, stop]);

  /**
   * Begin following a fresh attempt on `nodeId`.
   *
   * `baselineEventId` is the newest event id from *before* the attempt started —
   * everything at or below it belongs to earlier attempts and is ignored.
   */
  const begin = useCallback(
    (nodeId: number, baselineEventId = 0) => {
      stop();
      nodeIdRef.current = nodeId;
      lastIdRef.current = baselineEventId;
      verdictRef.current = null;
      setEvents([]);
      setJobState("running");
      void poll();
      timerRef.current = window.setInterval(() => void poll(), intervalMs);
    },
    [intervalMs, poll, setJobState, stop],
  );

  /** Stop the running job on the server (the log keeps streaming its last lines). */
  const cancel = useCallback(async () => {
    const nodeId = nodeIdRef.current;
    if (nodeId === null) return;
    try {
      await api.cancelNodeJob(panelId, nodeId);
    } catch {
      /* already finished — the next poll settles the real state */
    }
    await poll();
  }, [panelId, poll]);

  useEffect(() => stop, [stop]);

  return { events, node, state, begin, cancel, nodeId: nodeIdRef.current, refresh: poll };
}

/** Newest event id for a node, used as the baseline for the next attempt. */
export async function latestEventId(panelId: number, nodeId: number): Promise<number> {
  try {
    const events = await api.nodeEvents(panelId, nodeId);
    return events.length ? events[events.length - 1].id : 0;
  } catch {
    return 0;
  }
}
