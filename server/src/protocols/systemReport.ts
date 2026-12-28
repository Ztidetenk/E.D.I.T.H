import os from "node:os";
import si from "systeminformation";
import type { DroneInfo } from "@edith/shared/drones";
import type { LinkStatus } from "@edith/shared/protocol";
import type { VaultUpdate } from "@edith/shared/vault";
import type { StepResult } from "./protocolEngine.ts";

export interface Readings {
  cpu: number | null;
  ram: number | null;
  /** Null on a computer without a battery. */
  battery: { percent: number; charging: boolean } | null;
}

export async function takeReadings(): Promise<Readings> {
  const [load, mem, battery] = await Promise.all([
    si.currentLoad().catch(() => null),
    si.mem().catch(() => null),
    si.battery().catch(() => null),
  ]);
  const main = battery?.[0];
  return {
    cpu: load && Number.isFinite(load.currentLoad) ? Math.round(load.currentLoad) : null,
    ram: mem?.total ? Math.round(((mem.total - mem.available) / mem.total) * 100) : null,
    battery:
      main && typeof main.percent === "number" ? { percent: Math.round(main.percent), charging: main.isCharging } : null,
  };
}

export function systemReport(readings: Readings, link: LinkStatus, drones: DroneInfo[], vault: VaultUpdate): StepResult {
  const { cpu, ram, battery } = readings;
  const live = drones.filter((drone) => drone.status !== "offline").length;
  const open = vault.directives.filter((directive) => !directive.done).length;

  const concerns: string[] = [];
  if (link.state !== "ready") concerns.push("Claude Code is not ready");
  if (cpu !== null && cpu >= 90) concerns.push(`processor load is at ${cpu} percent`);
  if (ram !== null && ram >= 90) concerns.push(`memory is at ${ram} percent`);
  if (battery && !battery.charging && battery.percent <= 20) concerns.push(`battery is at ${battery.percent} percent`);
  if (vault.problem) concerns.push("the directives could not be read");

  const status = concerns.length === 0 ? "All systems nominal." : `Attention: ${concerns.join(", ")}.`;
  const counts = [count(live, "drone", "active"), ...(vault.problem ? [] : [count(open, "directive", "open")])];
  const rows = [
    ["Claude Code", link.state === "ready" ? `Signed in, version ${link.cliVersion}` : (link.detail ?? link.state)],
    ["Processor", percent(cpu)],
    ["Memory", percent(ram)],
    ["Battery", battery ? `${battery.percent}%${battery.charging ? ", charging" : ""}` : "None found"],
    ["Uptime", uptime(os.uptime())],
    ["Drones", `${live} active`],
    ["Directives", vault.problem ?? `${open} open of ${vault.directives.length}`],
  ];
  return {
    hud: `${status} ${counts.join(", ")}.`,
    text: ["| System | Status |", "| --- | --- |", ...rows.map(([name, value]) => `| ${name} | ${cell(value!)} |`)].join("\n"),
  };
}

const percent = (value: number | null) => (value === null ? "Not available" : `${value}%`);
const count = (n: number, noun: string, state: string) => `${n || "No"} ${noun}${n === 1 ? "" : "s"} ${state}`;
const cell = (value: string) => value.replace(/\s+/g, " ").replaceAll("|", "\\|");

function uptime(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  return hours >= 24 ? `${Math.floor(hours / 24)} d ${hours % 24} h` : `${hours} h ${Math.floor((seconds % 3600) / 60)} min`;
}
