import { childEnv } from "../childEnv.ts";
import type { ServerModule } from "../modules.ts";
import { DroneManager } from "./droneManager.ts";
import { connectDrones, type DroneConnection } from "./droneSocket.ts";
import { launchCommand } from "./launch.ts";

export const drones: ServerModule = ({ hub, config }) => {
  const manager = new DroneManager({
    childEnv,
    launch: (kind, env) => launchCommand(kind, env, config.claudeBin),
    defaultCwd: config.workdir,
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
