import si from "systeminformation";
import type { TelemetryMessage } from "@edith/shared/telemetry";

/** The parts of systeminformation used here, so tests can stand in for a machine. */
export type Probes = Pick<typeof si, "currentLoad" | "mem" | "networkStats" | "graphics" | "battery">;

const GPU_EVERY = 6_000;
const BATTERY_EVERY = 30_000;

export class Sampler {
  #probes: Probes;
  #gpu: () => Promise<number | null>;
  #battery: () => Promise<{ percent: number | null; charging: boolean }>;

  constructor(probes: Probes = si) {
    this.#probes = probes;
    // Both of these start other programs on some systems, so they run less often
    // and in the background: a slow one must not hold up the CPU reading.
    this.#gpu = slowly(GPU_EVERY, null, async () => {
      const { controllers } = await probes.graphics();
      const loads = controllers.map((c) => c.utilizationGpu).filter((n) => typeof n === "number");
      return loads.length ? Math.max(...loads) : null;
    });
    this.#battery = slowly(BATTERY_EVERY, { percent: null, charging: false }, async () => {
      // One entry per battery, and none on a desktop. The first is the built-in one.
      const [main] = await probes.battery();
      return { percent: percent(main?.percent), charging: main?.isCharging === true };
    });
  }

  async read(): Promise<TelemetryMessage> {
    const [load, mem, net, gpu, battery] = await Promise.all([
      this.#probes.currentLoad().catch(() => null),
      this.#probes.mem().catch(() => null),
      this.#probes.networkStats().catch(() => null),
      this.#gpu(),
      this.#battery(),
    ]);
    return {
      type: "telemetry",
      cpu: percent(load?.currentLoad),
      gpu: percent(gpu),
      ram: mem?.total ? percent(((mem.total - mem.available) / mem.total) * 100) : null,
      battery: battery.percent,
      charging: battery.charging,
      netDown: total(net?.map((n) => n.rx_sec)),
      netUp: total(net?.map((n) => n.tx_sec)),
    };
  }
}

function percent(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : null;
}

/** Rates are null until there are two samples to compare. */
function total(rates: (number | null)[] | undefined): number | null {
  const known = rates?.filter((n) => typeof n === "number" && n >= 0) as number[] | undefined;
  return known?.length ? known.reduce((a, b) => a + b, 0) : null;
}

/** Returns the latest known value at once and refreshes it in the background. */
function slowly<T>(every: number, initial: T, probe: () => Promise<T>): () => Promise<T> {
  let value = initial;
  let due = 0;
  let pending = false;
  return async () => {
    if (!pending && Date.now() >= due) {
      pending = true;
      probe()
        .then((next) => (value = next), () => (value = initial))
        .finally(() => {
          pending = false;
          due = Date.now() + every;
        });
    }
    return value;
  };
}
