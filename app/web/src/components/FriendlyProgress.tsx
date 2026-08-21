import { useState } from "react";
import type { NodeEvent } from "../lib/types";
import { Terminal } from "./Terminal";

type State = "pending" | "active" | "done" | "error";

interface Phase {
  key: string;
  title: string;
  /** substrings whose presence in the log marks this phase complete */
  done: string[];
}

const PHASES: Phase[] = [
  { key: "connect", title: "Connect to the server", done: ["[manager] Connected to"] },
  { key: "cli", title: "Install the pg-node CLI", done: ["[manager] CLI installed"] },
  {
    key: "node",
    title: "Install Docker & the node",
    // Only the node installer's own completion line — not the CLI step's
    // "node script installed successfully" message.
    done: ["Node installation completed"],
  },
  {
    key: "service",
    title: "Start the node service",
    done: ["service installed and started", "node is set up with the following IP"],
  },
  { key: "capture", title: "Capture certificate & API key", done: ["[manager] Captured certificate"] },
  { key: "register", title: "Register on the panel", done: ["Registered on panel", "[manager] Registered"] },
];

function computeStates(log: string, provision: string, live: boolean): State[] {
  const failed = provision === "InstallFailed" || provision === "InstallCancelled";
  const installed = provision === "Installed";
  const states: State[] = PHASES.map((p) => (p.done.some((s) => log.includes(s)) ? "done" : "pending"));
  if (installed) return states.map(() => "done");

  const firstPending = states.indexOf("pending");
  if (firstPending !== -1) {
    if (failed) states[firstPending] = "error";
    else if (live) states[firstPending] = "active";
  }
  return states;
}

// Surface port-selection notes under the install phase.
function portNotes(log: string): string[] {
  const notes: string[] = [];
  for (const line of log.split("\n")) {
    if (/\[manager\] (port \d+ in use|prompt: (SERVICE_PORT|API_PORT))/.test(line)) {
      notes.push(line.replace("[manager] ", ""));
    }
  }
  return notes.slice(-3);
}

export function FriendlyProgress({
  events,
  provision,
  live,
}: {
  events: NodeEvent[];
  provision: string;
  live: boolean;
}) {
  const [showLog, setShowLog] = useState(false);
  const log = events.map((e) => e.message || "").join("\n");
  const states = computeStates(log, provision, live);
  const notes = portNotes(log);
  // The most recent failure of this attempt, not the first one ever recorded.
  const failMsg = [...events]
    .reverse()
    .find((e) => e.is_success === false && (e.type.includes("Failed") || e.type.includes("Cancelled")))
    ?.message;

  return (
    <div>
      <div className="flow">
        {PHASES.map((p, i) => {
          const st = states[i];
          return (
            <div key={p.key} className={`flow__row ${st}`}>
              <div className="flow__rail">
                <span className="flow__node">
                  {st === "done" ? (
                    <Check />
                  ) : st === "active" ? (
                    <span className="spinner" style={{ width: 13, height: 13, borderTopColor: "var(--accent)" }} />
                  ) : st === "error" ? (
                    "✕"
                  ) : (
                    <span className="flow__dot" />
                  )}
                </span>
                <span className="flow__line" />
              </div>
              <div className="flow__body">
                <div className="flow__title">{p.title}</div>
                {p.key === "node" && notes.length > 0 && (st === "active" || st === "done") && (
                  <div className="flow__note">{notes.join("  ·  ")}</div>
                )}
                {st === "error" && failMsg && <div className="flow__note" style={{ color: "var(--err)" }}>{failMsg}</div>}
              </div>
            </div>
          );
        })}
      </div>

      <button className="log-toggle" onClick={() => setShowLog((s) => !s)}>
        {showLog ? "▾ Hide raw log" : "▸ Show raw log"}
      </button>
      {showLog && (
        <div style={{ marginTop: 8 }}>
          <Terminal events={events} live={live} />
        </div>
      )}
    </div>
  );
}

function Check() {
  return (
    <svg className="flow__check" viewBox="0 0 24 24" fill="none">
      <path d="M5 12.5 10 17.5 19 6.5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
