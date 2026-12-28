import { expect, test } from "vitest";
import { chipName, DETAIL, Pacer } from "./frameRate";

const run = (pacer: Pacer, seconds: number, ms: (level: number) => number) => {
  for (let t = 0; t < seconds * 1000; ) {
    const step = ms(pacer.level);
    pacer.frame(step);
    t += step;
  }
};

test("a machine that keeps up stays at full detail", () => {
  const pacer = new Pacer();
  run(pacer, 60, () => 16.7);
  expect(pacer.level).toBe(0);
});

test("a slow machine settles on the first level that reaches 60 fps", () => {
  const pacer = new Pacer();
  run(pacer, 15, (level) => (level >= 2 ? 16.7 : 33.3));
  expect(pacer.level).toBe(2);
});

test("trying a sharper level gets rarer each time it fails", () => {
  const pacer = new Pacer();
  let changes = 0;
  let last = 0;
  run(pacer, 300, (level) => {
    if (level !== last) changes++;
    last = level;
    return level >= 1 ? 16.7 : 33.3;
  });
  expect(changes).toBeLessThan(10);
});

test("sharpness comes back when a lower level does not help", () => {
  const pacer = new Pacer();
  run(pacer, 20, () => 33.3);
  expect(pacer.level).toBe(0);
});

test("a hidden tab is not a slow machine", () => {
  const pacer = new Pacer();
  for (let i = 0; i < 50; i++) pacer.frame(1000);
  expect(pacer.level).toBe(0);
});

test("one slow second is let go", () => {
  const pacer = new Pacer();
  run(pacer, 1.1, () => 40);
  run(pacer, 5, () => 16.7);
  expect(pacer.level).toBe(0);
  expect(DETAIL[0]).toBe(1);
});

test("the graphics chip is named without the driver details", () => {
  expect(chipName("ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0 ps_5_0, D3D11)")).toBe("Intel UHD Graphics 620");
  expect(chipName("ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Laptop GPU (0x000028E0) Direct3D11 vs_5_0 ps_5_0, D3D11)")).toBe("NVIDIA GeForce RTX 4060 Laptop GPU");
  expect(chipName("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)")).toContain("SwiftShader");
});
