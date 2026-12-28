import { DroneSlot } from "../slots";
import { Panel, Pending } from "./Panel";

export function LeftWing() {
  return (
    <aside className="flex min-h-0 w-[270px] shrink-0 flex-col gap-3 max-lg:w-[230px] max-md:hidden" aria-label="Drones, protocols and directives">
      <Panel title="Active drones" className="flex-1">
        <div className="min-h-0 flex-1 overflow-y-auto">
          <DroneSlot />
        </div>
      </Panel>
      <Panel title="Stark protocols" className="flex-1">
        <Pending>Protocols are not connected yet. They will load from config/protocols.json.</Pending>
      </Panel>
      <Panel title="Directives" className="flex-1">
        <Pending>Directives are not connected yet. They will sync with directives.md in your vault.</Pending>
      </Panel>
    </aside>
  );
}
