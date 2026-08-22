import { useState } from "react";
import type { NodeEvent } from "../lib/types";
import { IconCheck } from "../ui/Icon";
import { Terminal } from "./Terminal";

/**
 * What the installer is doing, in six phases.
 *
 * This is the one screen in the product allowed to be visually rich — it is the
 * moment an operator is watching a remote machine being built, and the honest
 * thing to do is show the work. Everything else stays quiet.
 *
 * The phases are derived from the log rather than reported by the backend, so
 * the strings below are a contract with the installer's own output.
 */

type State = "pending" | "active" | "done" | "error";

interface Phase {
  key: string;
  title: string;
  done: string[];
}

const PHASES: Phase[] = [
  { key: "connect", title: "Connect to the server", done: ["[manager] Connected to"] },
  { key: "cli", title: "Install the pg-node CLI", done: ["[manager] CLI installed"] },
  {
    key: "node",
    title: "Install Docker & the node",
    // The node installer's own completion line — not the CLI step's
    // "node script installed successfully".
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
  const states: State[] = PHASES.map((p) =>
    p.done.some((s) => log.includes(s)) ? "done" : "pending",
  );
  if (installed) return states.map(() => "done");

  const firstPending = states.indexOf("pending");
  if (firstPending !== -1) {
    if (failed) states[firstPending] = "error";
    else if (live) states[firstPending] = "active";
  }
  return states;
}

function portNotes(log: string): string[] {
  const notes: string[] = [];
  for (const line of log.split("\n")) {
    if (/\[manager\] (port \d+ in use|prompt: (SERVICE_PORT|API_PORT))/.test(line)) {
      notes.push(line.replace("[manager] ", ""));
    }
  }
  return notes.slice(-3);
}

export function Timeline({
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
  const failMsg = [...events]
    .reverse()
    .find((e) => e.is_success === false && (e.type.includes("Failed") || e.type.includes("Cancelled")))
    ?.message;

  const doneCount = states.filter((s) => s === "done").length;
  const activeIdx = states.findIndex((s) => s === "active");
  const current = activeIdx === -1 ? PHASES[Math.min(doneCount, PHASES.length - 1)] : PHASES[activeIdx];

  return (
    <div>
      {/* mobile: one line + a progress hairline. desktop: the full timeline. */}
      <div className="flowbar only-mobile">
        <span className="mono">
          {Math.min(doneCount + (activeIdx === -1 ? 0 : 1), PHASES.length)}/{PHASES.length}
        </span>
        <span className="truncate" style={{ flex: 1 }}>
          {current?.title}
        </span>
      </div>
      <div className="flowbar__track only-mobile" style={{ marginBottom: "var(--s3)" }}>
        <div
          className="flowbar__fill"
          style={{ width: `${(doneCount / PHASES.length) * 100}%` }}
        />
      </div>

      <div className="flow only-desktop">
        {PHASES.map((p, i) => {
          const st = states[i];
          const last = i === PHASES.length - 1;
          return (
            <div key={p.key} className={`flow__row ${st}`}>
              <div className="flow__rail">
                <span className="flow__dot">
                  {st === "done" ? (
                    <IconCheck size={13} />
                  ) : st === "active" ? (
                    <span className="spin" style={{ width: 11, height: 11 }} />
                  ) : st === "error" ? (
                    "×"
                  ) : (
                    <span className="flow__pip" />
                  )}
                </span>
                {!last && <span className="flow__line" />}
              </div>
              <div className="flow__body">
                <div className="flow__t">{p.title}</div>
                {p.key === "node" && notes.length > 0 && (st === "active" || st === "done") && (
                  <div className="flow__note">{notes.join("  ·  ")}</div>
                )}
                {st === "error" && failMsg && (
                  <div className="flow__note" style={{ color: "var(--err-11)" }}>
                    {failMsg}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <button className="linkish" onClick={() => setShowLog((s) => !s)}>
        {showLog ? "hide raw log" : "show raw log"}
      </button>
      {showLog && (
        <div style={{ marginTop: "var(--s2)" }}>
          <Terminal events={events} live={live} />
        </div>
      )}
    </div>
  );
}
