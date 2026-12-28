import { OctagonX, Plus } from "lucide-react";
import { useState } from "react";
import type { DroneInfo, Drones } from "./useDrones.ts";

export const LED: Record<DroneInfo["status"], string> = {
  online: "bg-[#38BDF8] shadow-[0_0_6px_#38BDF8] animate-pulse",
  idle: "bg-[#7DD3FC]",
  stopping: "bg-amber-400 animate-pulse",
  offline: "border border-[#F0F9FF]/50",
};

const BUTTON =
  "flex items-center justify-center gap-1 border border-[#38BDF8]/40 px-2 py-1.5 text-xs text-[#7DD3FC] hover:bg-[#38BDF8]/15 disabled:opacity-40 disabled:hover:bg-transparent";

export function DronePanel({ control }: { control: Drones }) {
  const { drones, selected, notice, link } = control;
  const [cwd, setCwd] = useState("");
  const live = drones.filter((d) => d.status !== "offline").length;
  return (
    <section aria-label="Active drones" className="flex flex-col gap-2">
      <div className="flex justify-between text-xs tracking-widest">
        <h2 className="text-[#7DD3FC]">ACTIVE DRONES</h2>
        <span className="text-[#F0F9FF]/80">{live}</span>
      </div>
      <ul className="flex flex-col gap-1">
        {drones.map((d) => (
          <li key={d.id}>
            <button
              type="button"
              onClick={() => control.select(d.id)}
              className={`flex w-full items-center gap-2 border px-2 py-1.5 text-left text-xs text-[#F0F9FF] hover:bg-[#38BDF8]/15 ${
                d.id === selected ? "border-[#38BDF8]" : "border-[#38BDF8]/20"
              }`}
            >
              <span className={`size-2 shrink-0 rounded-full ${LED[d.status]}`} aria-hidden />
              <span className="min-w-0 flex-1 truncate">{d.name}</span>
              <span className="text-[#F0F9FF]/70 uppercase">{d.status}</span>
            </button>
          </li>
        ))}
        {drones.length === 0 && <li className="text-xs text-[#F0F9FF]/70">No drones deployed.</li>}
      </ul>
      <input
        aria-label="Folder for the next drone"
        placeholder="Folder (optional)"
        value={cwd}
        onChange={(e) => setCwd(e.target.value)}
        className="border border-[#38BDF8]/40 bg-transparent px-2 py-1.5 text-xs text-[#F0F9FF] placeholder:text-[#F0F9FF]/50"
      />
      <div className="grid grid-cols-2 gap-1">
        <button type="button" className={BUTTON} disabled={!link.connected} onClick={() => control.deploy("claude", cwd.trim())}>
          <Plus size={14} /> Deploy Claude
        </button>
        <button type="button" className={BUTTON} disabled={!link.connected} onClick={() => control.deploy("shell", cwd.trim())}>
          <Plus size={14} /> Deploy shell
        </button>
      </div>
      <button
        type="button"
        className={`${BUTTON} border-[#F0F9FF]/60 text-[#F0F9FF]`}
        disabled={!link.connected || live === 0}
        onClick={control.standDown}
      >
        <OctagonX size={14} /> Stand down all drones
      </button>
      {notice && (
        <p role={notice.failed ? "alert" : "status"} className={`text-xs ${notice.failed ? "text-[#EF4444]" : "text-[#7DD3FC]"}`}>
          {notice.text}
        </p>
      )}
    </section>
  );
}
