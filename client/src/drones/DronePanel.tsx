import { FolderOpen, OctagonX, Plus } from "lucide-react";
import { useState } from "react";
import type { DroneInfo } from "@edith/shared/drones";
import { Pending } from "../components/Panel";
import { openTerminalDeck } from "../lib/store";
import { deployDrone, standDown, useDrones } from "./store";

export const LED: Record<DroneInfo["status"], string> = {
  online: "text-teal led-live",
  idle: "text-ice",
  stopping: "text-amber led-live",
  offline: "text-slate-600",
};

export function DronePanel() {
  const { drones, selected, notice, connected } = useDrones();
  const [cwd, setCwd] = useState("");
  const [folder, setFolder] = useState(false);
  const live = drones.filter((d) => d.status !== "offline").length;
  return (
    <div className="flex min-h-0 flex-col gap-2">
      <div className="flex shrink-0 items-center gap-1.5">
        <button type="button" aria-label="Deploy Claude" title="Deploy a Claude Code drone" className="btn flex-1" disabled={!connected} onClick={() => deployDrone("claude", cwd.trim())}>
          <Plus className="size-3.5 text-ice" /> Claude
        </button>
        <button type="button" aria-label="Deploy shell" title="Deploy a shell drone" className="btn flex-1" disabled={!connected} onClick={() => deployDrone("shell", cwd.trim())}>
          <Plus className="size-3.5 text-ice" /> Shell
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-expanded={folder}
          aria-label="Choose a folder for the next drone"
          title={cwd.trim() ? `Next drone starts in ${cwd.trim()}` : "Choose a folder for the next drone"}
          onClick={() => setFolder(!folder)}
        >
          <FolderOpen className={cwd.trim() ? "text-ice" : ""} />
        </button>
        <button
          type="button"
          className="icon-btn enabled:text-optic"
          aria-label="Stand down all drones"
          title="Stand down all drones"
          disabled={!connected || live === 0}
          onClick={standDown}
        >
          <OctagonX />
        </button>
      </div>
      {folder && (
        <input
          autoFocus
          aria-label="Folder for the next drone"
          placeholder="Folder, for example C:\\Projects\\app"
          value={cwd}
          onChange={(e) => setCwd(e.target.value)}
          onKeyDown={(e) => (e.key === "Enter" || e.key === "Escape") && setFolder(false)}
          className="menu shrink-0 rounded-lg border border-white/[0.08] bg-black/30 px-2.5 py-1.5 font-data text-[0.6875rem] text-optic outline-none placeholder:text-slate-600 focus:border-sky-400/45"
        />
      )}
      {drones.length > 0 ? (
        <ul className="-mx-2 flex min-h-0 flex-col gap-px overflow-x-hidden overflow-y-auto px-2">
          {drones.map((d) => (
            <li key={d.id}>
              <button
                type="button"
                title={d.cwd}
                data-active={d.id === selected}
                onClick={() => openTerminalDeck(d.id)}
                className="row flex w-full items-center gap-2.5 rounded-lg py-1.5 pr-1 pl-3 text-left text-xs"
              >
                <span className={`led ${LED[d.status]}`} aria-hidden />
                <span className="min-w-0 flex-1 truncate font-data text-[0.6875rem]">{d.name}</span>
                <span className="micro text-[0.5625rem]! tracking-[0.12em]!">{d.status}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        !notice && <Pending>No drones deployed.</Pending>
      )}
      {notice && (
        <p role={notice.failed ? "alert" : "status"} className={`text-xs ${notice.failed ? "text-crimson" : "text-slate-400"}`}>
          {notice.text}
        </p>
      )}
    </div>
  );
}
