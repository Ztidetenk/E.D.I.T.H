import type { Express } from "express";
import type { Access } from "./access.ts";
import { attachmentsModule } from "./attachments/index.ts";
import type { Config } from "./config.ts";
import { drones } from "./drones/index.ts";
import type { EdithBrain } from "./edithBrain.ts";
import { fileFeed } from "./files/fileFeed.ts";
import { gateModule } from "./gate/module.ts";
import type { Hub } from "./hub.ts";
import type { LinkMonitor } from "./linkMonitor.ts";
import type { MoodEngine } from "./moodEngine.ts";
import { protocols } from "./protocols/index.ts";
import { roleplayModule } from "./roleplay/index.ts";
import { speech } from "./speech/index.ts";
import { telemetry } from "./telemetry/index.ts";
import { vault } from "./vault/index.ts";

export interface ServerContext {
  app: Express;
  hub: Hub;
  brain: EdithBrain;
  link: LinkMonitor;
  mood: MoodEngine;
  access: Access;
  config: Config;
}

/** Sets a feature up and returns what to do on shutdown, if anything. */
export type ServerModule = (context: ServerContext) => void | (() => void);

/** Features on top of the core. Each lives in its own folder and adds one line here. */
// The gate comes before the drones, because they start claude through it. Protocols use all of the others.
export const modules: ServerModule[] = [gateModule, drones, speech, telemetry, fileFeed, vault, attachmentsModule(), roleplayModule(), protocols];
