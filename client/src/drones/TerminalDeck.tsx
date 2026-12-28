import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { Square, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { LED } from "./DronePanel";
import { openTerminalDeck } from "../lib/store";
import { onDroneMessage, sendDrone, useDrones } from "./store";

function DroneTerminal({ id, connected, visible }: { id: string; connected: boolean; visible: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const terminal = useRef<{ term: Terminal; fit: () => void } | null>(null);

  useEffect(() => {
    const term = new Terminal({
      fontFamily: '"JetBrains Mono", monospace',
      fontSize: 13,
      cursorBlink: true,
      scrollback: 5000,
      theme: { background: "#040B16", foreground: "#F0F9FF", cursor: "#38BDF8", selectionBackground: "#38BDF855" },
    });
    const addon = new FitAddon();
    term.loadAddon(addon);
    term.open(host.current!);
    const fit = () => {
      // A hidden tab has no size, and fitting it would shrink the running program to a sliver.
      if (host.current?.offsetWidth && host.current.offsetHeight) addon.fit();
    };
    let last = 0;
    let replaying = false;
    const off = onDroneMessage((m) => {
      if (m.type === "drone.replay" && m.id === id) {
        last = m.seq;
        replaying = true;
        // Writes are queued, but reset() is not: called here, it would miss an earlier replay that still waits.
        term.write(`\x1bc${m.data}`, () => (replaying = false));
      } else if (m.type === "drone.output" && m.id === id && m.seq > last) {
        last = m.seq;
        term.write(m.data);
      }
    });
    // Old output can contain questions to the terminal. Answering them again would type junk into the program.
    term.onData((data) => {
      if (!replaying) sendDrone({ type: "drone.input", id, data });
    });
    term.onResize(({ cols, rows }) => sendDrone({ type: "drone.resize", id, cols, rows }));
    const observer = new ResizeObserver(fit);
    observer.observe(host.current!);
    terminal.current = { term, fit };
    return () => {
      observer.disconnect();
      off();
      term.dispose();
      terminal.current = null;
    };
  }, [id]);

  useEffect(() => {
    if (!connected) return;
    sendDrone({ type: "drone.attach", id });
    const t = terminal.current;
    if (t && host.current?.offsetWidth) {
      t.fit();
      sendDrone({ type: "drone.resize", id, cols: t.term.cols, rows: t.term.rows });
    }
  }, [connected, id]);

  useEffect(() => {
    if (!visible) return;
    terminal.current?.fit();
    terminal.current?.term.focus();
  }, [visible]);

  return <div ref={host} data-drone={id} className={`absolute inset-2 ${visible ? "" : "hidden"}`} />;
}

/** One tab for each drone. Closing the deck or the page leaves the drones running. */
export function TerminalDeck() {
  const { drones, selected, connected } = useDrones();
  return (
    <section aria-label="Terminal deck" className="flex h-full min-h-0 flex-col bg-lens">
      <div role="tablist" className="flex shrink-0 overflow-x-auto border-b border-ice/40">
        {drones.map((d) => (
          <div key={d.id} className={`flex shrink-0 items-center ${d.id === selected ? "bg-ice/20" : ""}`}>
            <button
              type="button"
              role="tab"
              aria-selected={d.id === selected}
              onClick={() => openTerminalDeck(d.id)}
              className="flex items-center gap-2 px-3 py-2 text-sm text-optic"
            >
              <span className={`size-2 rounded-full ${LED[d.status]}`} aria-hidden />
              {d.name}
            </button>
            {d.status === "offline" ? (
              <button type="button" aria-label={`Close ${d.name}`} className="p-2 text-ice-soft" onClick={() => sendDrone({ type: "drone.remove", id: d.id })}>
                <X size={14} />
              </button>
            ) : (
              <button
                type="button"
                aria-label={`Stop ${d.name}`}
                className="p-2 text-ice-soft disabled:opacity-40"
                disabled={d.status === "stopping"}
                onClick={() => sendDrone({ type: "drone.stop", id: d.id })}
              >
                <Square size={12} />
              </button>
            )}
          </div>
        ))}
      </div>
      {drones.some((d) => d.id === selected && d.limited) && (
        <p role="status" className="border-b border-amber/60 px-3 py-1 text-sm text-amber">
          Simple terminal: full terminals could not load on this computer, so full-screen programs do not work here.
        </p>
      )}
      <div className="relative min-h-0 flex-1">
        {drones.map((d) => (
          <DroneTerminal key={d.id} id={d.id} connected={connected} visible={d.id === selected} />
        ))}
        {drones.length === 0 && <p className="p-4 text-sm text-optic/70">No drones deployed.</p>}
      </div>
    </section>
  );
}
