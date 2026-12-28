import { childEnv } from "../childEnv.ts";
import { gateBridge } from "../gate/module.ts";
import type { ServerModule } from "../modules.ts";
import { DroneManager } from "./droneManager.ts";
import { connectDrones, type DroneConnection } from "./droneSocket.ts";
import { launchCommand } from "./launch.ts";

export const drones: ServerModule = ({ hub, link, config }) => {
  const manager = new DroneManager({
    childEnv,
    launch: (kind, env) => launchCommand(kind, env, config.claudeBin),
    defaultCwd: config.workdir,
    prepare: async (kind) => {
      if (kind !== "claude") return;
      const status = link.status.state === "ready" ? link.status : await link.refresh();
      // Logged out is fine: a drone is where the operator can log in.
      if (status.state !== "ready" && status.state !== "logged_out") {
        throw new Error(status.detail ?? "Claude Code is not ready.");
      }
    },
    extras: (kind, label) => {
      if (kind !== "claude") return {};
      const { args, env, dispose } = gateBridge().launch(label, link.status.cliVersion ?? "");
      return { args, env, onExit: dispose };
    },
  });
  const connections = new WeakMap<object, DroneConnection>();
  hub.onConnect((client) => {
    const connection = connectDrones(manager, (message) => client.send(message));
    connections.set(client, connection);
    client.onClose(() => connection.close());
  });
  hub.handle("drone", (message, client) => void connections.get(client)?.handle(message));
  return () => manager.shutdown();
};
