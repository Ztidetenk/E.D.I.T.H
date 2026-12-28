import { OctagonX, Plus } from "lucide-react";
import { useState } from "react";
import type { DroneInfo } from "@edith/shared/drones";
import { openTerminalDeck } from "../lib/store";
import { deployDrone, standDown, useDrones } from "./store";

export const LED: Record<DroneInfo["status"], string> = {
  online: "bg-ice animate-pulse",
  idle: "bg-ice-soft",
  stopping: "bg-amber animate-pulse",
  offline: "border border-optic/50",
};

const BUTTON =
  "flex items-center justify-center gap-1 border border-ice/40 px-2 py-1.5 text-sm text-ice-soft hover:bg-ice/15 disabled:opacity-40 disabled:hover:bg-transparent";

export function DronePanel() {
  const { drones, selected, notice, connected } = useDrones();
  const [cwd, setCwd] = useState("");
  const live = drones.filter((d) => d.status !== "offline").length;
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col gap-1">
        {drones.map((d) => (
          <li key={d.id}>
            <button
              type="button"
              onClick={() => openTerminalDeck(d.id)}
              className={`flex w-full items-center gap-2 border px-2 py-1.5 text-left text-sm text-optic hover:bg-ice/15 ${
                d.id === selected ? "border-ice" : "border-ice/20"
              }`}
            >
              <span className={`size-2 shrink-0 rounded-full ${LED[d.status]}`} aria-hidden />
              <span className="min-w-0 flex-1 truncate">{d.name}</span>
              <span className="text-optic/70 uppercase">{d.status}</span>
            </button>
          </li>
        ))}
        {drones.length === 0 && <li className="text-sm text-optic/70">No drones deployed.</li>}
      </ul>
      <input
        aria-label="Folder for the next drone"
        placeholder="Folder (optional)"
        value={cwd}
        onChange={(e) => setCwd(e.target.value)}
        className="border border-ice/40 bg-transparent px-2 py-1.5 text-sm text-optic placeholder:text-optic/50"
      />
      <div className="grid grid-cols-2 gap-1">
        <button type="button" className={BUTTON} disabled={!connected} onClick={() => deployDrone("claude", cwd.trim())}>
          <Plus size={14} /> Deploy Claude
        </button>
        <button type="button" className={BUTTON} disabled={!connected} onClick={() => deployDrone("shell", cwd.trim())}>
          <Plus size={14} /> Deploy shell
        </button>
      </div>
      <button
        type="button"
        className={`${BUTTON} border-optic/60 text-optic`}
        disabled={!connected || live === 0}
        onClick={standDown}
      >
        <OctagonX size={14} /> Stand down all drones
      </button>
      {notice && (
        <p role={notice.failed ? "alert" : "status"} className={`text-sm ${notice.failed ? "text-crimson" : "text-ice-soft"}`}>
          {notice.text}
        </p>
      )}
    </div>
  );
}
