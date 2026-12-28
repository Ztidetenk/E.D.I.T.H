import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { ProtocolList, ProtocolServerMessage } from "@edith/shared/protocols";
import { droneManager } from "../drones/index.ts";
import { watchFiles } from "../files/watchFiles.ts";
import { gate } from "../gate/module.ts";
import type { HudClient } from "../hub.ts";
import type { ServerModule } from "../modules.ts";
import { readVault } from "../vault/index.ts";
import { dialect, runShell } from "./command.ts";
import { describe, parseProtocols, type ProtocolFile } from "./definition.ts";
import { abortReason, GATE_SOURCE, type ProtocolActions, ProtocolEngine, StepAborted } from "./protocolEngine.ts";
import { systemReport, takeReadings } from "./systemReport.ts";

/** Stark Protocols: loads config/protocols.json and runs its entries when the HUD asks. */
export const protocols: ServerModule = ({ hub, brain, link, config }) => {
  const { protocolsFile, workdir, vaultPath } = config;
  const broadcast = (message: ProtocolServerMessage) => hub.broadcast(message);

  const load = (): ProtocolFile => {
    try {
      return parseProtocols(readFileSync(protocolsFile, "utf8"));
    } catch (error) {
      return { protocols: [], problems: [`Could not read ${protocolsFile}: ${(error as Error).message}`] };
    }
  };
  const list = (): ProtocolList => {
    const { protocols: found, problems } = load();
    return { type: "protocol.list", protocols: found.map(describe), problems };
  };

  const engine = new ProtocolEngine(gate, {
    state: (active) => broadcast({ type: "protocol.state", active }),
    finished: broadcast,
  });

  const actionsFor = (client: HudClient): ProtocolActions => {
    const drones = droneManager();
    const standDowns = drones.standDownCount;
    return {
      check({ steps }) {
        if (brain.activeRequestId && steps.some((step) => step.kind === "prompt")) {
          throw new Error("E.D.I.T.H. is still working on another command.");
        }
      },
      async run(step, signal) {
        switch (step.kind) {
          case "drone": {
            if (drones.standDownCount !== standDowns) throw new StepAborted("Stopped, because the drones were stood down.");
            const { id } = await drones.deploy(step.drone, step);
            // Opens the new terminal, but only on the HUD that asked for it.
            client.send({ type: "drone.deployed", id } as { type: string });
            return { underway: step.prompt !== undefined };
          }
          case "command": {
            const result = await gate.runCommand(
              step.command,
              GATE_SOURCE,
              () => runShell(step.command, workdir, signal),
              dialect,
            );
            if (!result.ran) throw new StepAborted(abortReason(result.outcome));
            return { text: result.value };
          }
          case "report":
            return systemReport(await takeReadings(), link.status, drones.list(), readVault(vaultPath));
          case "prompt": {
            const requestId = randomUUID();
            const cancel = () => brain.cancel(requestId);
            signal.addEventListener("abort", cancel, { once: true });
            const rejection = await brain.prompt({ type: "brain.prompt", requestId, text: step.prompt, continueLatest: true });
            signal.removeEventListener("abort", cancel);
            if (rejection) throw new Error(rejection.message);
            // From here on it is an ordinary E.D.I.T.H. command, with its own reply and stop button.
            return { hud: null, underway: true };
          }
        }
      },
    };
  };

  hub.onConnect((client) => {
    const state: ProtocolServerMessage = { type: "protocol.state", active: engine.active };
    client.send(list());
    client.send(state);
  });
  hub.handle("protocol", (message, client) => {
    if (message.type === "protocol.stop") return engine.stop();
    if (message.type !== "protocol.trigger" || typeof message.id !== "string") {
      throw new Error(`Malformed message: ${message.type}`);
    }
    try {
      // Read again, so that a requireConfirmation added a moment ago already counts.
      const protocol = load().protocols.find((p) => p.id === message.id);
      if (!protocol) throw new Error(`There is no working protocol called ${message.id} in protocols.json.`);
      void engine.start(protocol, actionsFor(client));
    } catch (error) {
      const refusal: ProtocolServerMessage = { type: "protocol.refused", message: (error as Error).message };
      client.send(refusal);
    }
  });

  const unwatch = watchFiles(path.dirname(protocolsFile), [path.basename(protocolsFile)], () => broadcast(list()));
  return () => {
    unwatch();
    engine.stop();
  };
};
