import { DirectivesSlot, DroneSlot, ProtocolSlot } from "../slots";
import { Panel } from "./Panel";

export function LeftWing() {
  return (
    <aside className="flex min-h-0 w-[270px] shrink-0 flex-col gap-3 max-lg:w-[230px] max-md:hidden" aria-label="Drones, protocols and directives">
      <Panel title="Active drones" className="flex-1">
        <div className="min-h-0 flex-1 overflow-y-auto">
          <DroneSlot />
        </div>
      </Panel>
      <Panel title="Stark protocols" className="flex-1">
        <div className="min-h-0 flex-1 overflow-y-auto">
          <ProtocolSlot />
        </div>
      </Panel>
      <Panel title="Directives" className="flex-1">
        <div className="min-h-0 flex-1 overflow-y-auto">
          <DirectivesSlot />
        </div>
      </Panel>
    </aside>
  );
}
