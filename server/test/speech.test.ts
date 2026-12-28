import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { NATURAL_VOICES, type SpeechStatus } from "@edith/shared/speech";
import { type LoadSynthesizer, RECIPES } from "../src/speech/kokoro.ts";
import { SpeechService } from "../src/speech/speechService.ts";

let dir: string;
beforeEach(() => void (dir = mkdtempSync(path.join(os.tmpdir(), "edith-voice-"))));
afterEach(() => rm(dir, { recursive: true, force: true }));

function service(load: LoadSynthesizer) {
  const seen: SpeechStatus[] = [];
  return { seen, speech: new SpeechService(path.join(dir, "voice"), load, (s) => seen.push(s)) };
}

it("downloads nothing until asked, then remembers the model for the next start", async () => {
  let loads = 0;
  const load: LoadSynthesizer = async (_dir, onPercent) => {
    loads++;
    onPercent(50);
    return { say: async (text) => new TextEncoder().encode(text) };
  };
  const first = service(load);
  await first.speech.start();
  expect(loads).toBe(0);
  await expect(first.speech.say("hi", "velvet")).rejects.toThrow("not ready");
  await first.speech.download();
  expect(first.seen.map((s) => s.state)).toEqual(["downloading", "downloading", "ready"]);

  const second = service(load);
  await second.speech.start();
  expect(second.seen.map((s) => s.state)).toEqual(["loading", "ready"]);
});

it("reports a failed download, clears it, and can try again", async () => {
  let fail = true;
  const { speech } = service(async (cache) => {
    if (!fail) {
      expect(existsSync(path.join(cache, "half"))).toBe(false);
      return { say: async () => new Uint8Array() };
    }
    writeFileSync(path.join(cache, "half"), "");
    throw new Error("offline");
  });
  await speech.download();
  expect(speech.status).toMatchObject({ state: "absent", error: expect.stringContaining("offline") });
  fail = false;
  await speech.download();
  expect(speech.status).toEqual({ state: "ready" });
});

it("speaks one sentence at a time, and goes on after a failure", async () => {
  let active = 0;
  const { speech } = service(async () => ({
    say: async (text) => {
      expect(++active).toBe(1);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      if (text === "bad") throw new Error("bad");
      return new TextEncoder().encode(text);
    },
  }));
  await speech.download();
  const results = await Promise.allSettled(["a", "bad", "c"].map((t) => speech.say(t, "bella")));
  expect(results.map((r) => r.status)).toEqual(["fulfilled", "rejected", "fulfilled"]);
});

it("can load the native speech engine on this system", async () => {
  await expect(import("onnxruntime-node")).resolves.toHaveProperty("InferenceSession");
}, 30_000);

it("has a recipe for each voice, with weights that add up to one", () => {
  for (const { id } of NATURAL_VOICES) {
    expect(Object.values(RECIPES[id].mix).reduce((a, b) => a + b)).toBeCloseTo(1);
  }
});
