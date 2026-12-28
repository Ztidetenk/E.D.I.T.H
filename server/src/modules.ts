import type { Express } from "express";
import type { Access } from "./access.ts";
import type { Config } from "./config.ts";
import type { EdithBrain } from "./edithBrain.ts";
import { fileFeed } from "./files/fileFeed.ts";
import { gateModule } from "./gate/module.ts";
import type { Hub } from "./hub.ts";
import { telemetry } from "./telemetry/index.ts";

export interface ServerContext {
  app: Express;
  hub: Hub;
  brain: EdithBrain;
  access: Access;
  config: Config;
}

/** Sets a feature up and returns what to do on shutdown, if anything. */
export type ServerModule = (context: ServerContext) => void | (() => void);

/** Features on top of the core. Each lives in its own folder and adds one line here. */
export const modules: ServerModule[] = [gateModule, telemetry, fileFeed];
