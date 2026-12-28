import { expect, test } from "vitest";
import { type Probes, Sampler } from "../src/telemetry/sampler.ts";

function machine(over: Record<string, unknown>): Probes {
  const base = {
    currentLoad: async () => ({ currentLoad: 12.5 }),
    mem: async () => ({ total: 1000, available: 250 }),
    networkStats: async () => [{ rx_sec: null, tx_sec: null }],
    graphics: async () => ({ controllers: [{ model: "Integrated" }] }),
    battery: async () => [],
  };
  return { ...base, ...over } as unknown as Probes;
}

/** The GPU and battery arrive in the background, so the second reading has them. */
async function second(probes: Probes) {
  const sampler = new Sampler(probes);
  await sampler.read();
  await new Promise((r) => setTimeout(r, 5));
  return sampler.read();
}

test("reports what the machine knows and null for the rest", async () => {
  expect(await second(machine({}))).toEqual({
    type: "telemetry", cpu: 12.5, gpu: null, ram: 75, battery: null, charging: false, netDown: null, netUp: null,
  });
});

test("reads GPU, battery and network when present", async () => {
  const reading = await second(
    machine({
      graphics: async () => ({ controllers: [{ utilizationGpu: 0 }, { utilizationGpu: 40 }] }),
      battery: async () => [{ percent: 88, isCharging: true }],
      networkStats: async () => [{ rx_sec: 15, tx_sec: 3 }],
    }),
  );
  expect(reading).toMatchObject({ gpu: 40, battery: 88, charging: true, netDown: 15, netUp: 3 });
});

test("one failing probe does not lose the others", async () => {
  const broken = async () => {
    throw new Error("no access");
  };
  expect(await second(machine({ currentLoad: broken, graphics: broken }))).toMatchObject({ cpu: null, gpu: null, ram: 75 });
});
