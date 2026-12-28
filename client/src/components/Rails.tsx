import { useVault } from "../directives/store";
import { useDrones } from "../drones/store";
import { useHud } from "../lib/store";
import { DirectivesSlot, DroneSlot, ProtocolSlot, ScheduleSlot, VoiceSlot } from "../slots";
import { IntelWire } from "./IntelWire";
import { Panel } from "./Panel";
import { SystemPanel } from "./SystemPanel";

const RAIL = "rail flex min-h-0 w-[16.875rem] shrink-0 flex-col gap-5 py-5";

export function LeftRail() {
  const { drones } = useDrones();
  const { vault } = useVault();
  const live = drones.filter((d) => d.status !== "offline").length;
  const open = vault?.directives.filter((d) => !d.done).length;
  return (
    <aside className={`${RAIL} justify-between overflow-x-hidden overflow-y-auto max-md:hidden`} aria-label="System, drones, protocols and directives">
      <Panel title="Sys // Core" order={0} className="shrink-0">
        <SystemPanel />
      </Panel>
      <Panel title="Sys // Drones" note={live ? `${live} live` : undefined} order={1} className="max-h-[30%] shrink-0">
        <DroneSlot />
      </Panel>
      <Panel title="Stark protocols" order={2} className="max-h-[28%] shrink-0">
        <div className="-mx-2 min-h-0 overflow-x-hidden overflow-y-auto px-2">
          <ProtocolSlot />
        </div>
      </Panel>
      <Panel title="Directives" note={open === undefined ? undefined : `${open} open`} order={3} className="min-h-24 flex-[0_1_auto]">
        <div className="min-h-0 overflow-y-auto">
          <DirectivesSlot />
        </div>
      </Panel>
      {!!vault?.schedule.length && (
        <Panel title="Schedule" order={4} className="min-h-20 flex-[0_1_auto]">
          <div className="min-h-0 overflow-y-auto">
            <ScheduleSlot />
          </div>
        </Panel>
      )}
    </aside>
  );
}

export function RightRail() {
  const count = useHud((s) => s.feed.length);
  return (
    <aside className={`${RAIL} max-lg:hidden`} aria-label="Voice and intel wire">
      <Panel title="Voice link" order={1} className="max-h-[62%] shrink-0">
        <VoiceSlot />
      </Panel>
      <Panel title="Intel wire" note={count ? String(count) : undefined} order={2} className="flex-1">
        <IntelWire />
      </Panel>
    </aside>
  );
}
