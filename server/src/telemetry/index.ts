import type { ServerModule } from "../modules.ts";
import { Sampler } from "./sampler.ts";

const INTERVAL = 2000;

/** Sends real host readings to the HUD, and only measures while one is open. */
export const telemetry: ServerModule = ({ hub, brain }) => {
  const sampler = new Sampler();
  let viewers = 0;
  let running = false;
  let stopped = false;

  const loop = async () => {
    if (running) return;
    running = true;
    while (viewers > 0 && !stopped) {
      brain.reading = await sampler.read();
      hub.broadcast(brain.reading);
      await new Promise((resolve) => setTimeout(resolve, INTERVAL).unref());
    }
    // Old readings are not true any more.
    brain.reading = null;
    running = false;
  };

  hub.onConnect((client) => {
    viewers++;
    client.onClose(() => void viewers--);
    void loop();
  });
  return () => void (stopped = true);
};
