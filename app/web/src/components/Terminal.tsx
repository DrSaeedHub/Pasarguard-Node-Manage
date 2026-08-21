import { useEffect, useRef } from "react";
import type { NodeEvent } from "../lib/types";

function classify(line: string): string {
  const l = line.toLowerCase();
  if (line.startsWith("[manager]")) return "ln mgr";
  if (/(✓|✔|success|completed|installed successfully|registered|done)/.test(l)) return "ln ok";
  if (/(error|fail|denied|cannot|could not|✗)/.test(l)) return "ln err";
  return "ln";
}

export function Terminal({ events, live }: { events: NodeEvent[]; live: boolean }) {
  const bodyRef = useRef<HTMLDivElement>(null);

  // Flatten every event's (possibly multi-line) message into display lines.
  const lines: string[] = [];
  for (const e of events) {
    if (!e.message) continue;
    for (const raw of e.message.split("\n")) {
      if (raw.trim()) lines.push(raw);
    }
  }

  useEffect(() => {
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [events]);

  return (
    <div className="terminal">
      <div className="terminal__bar">
        <i style={{ background: "#fb7185" }} />
        <i style={{ background: "#fbbf24" }} />
        <i style={{ background: "#34d399" }} />
        <span className="terminal__title">ssh · pg-node installer</span>
      </div>
      <div className="terminal__body" ref={bodyRef}>
        {lines.length === 0 && <div className="ln mgr">[manager] Waiting for the server to respond…</div>}
        {lines.map((l, i) => (
          <div key={i} className={classify(l)}>
            {l}
          </div>
        ))}
        {live && <span className="cursor" />}
      </div>
    </div>
  );
}
