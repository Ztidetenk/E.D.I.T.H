import { fork } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";
import { NATURAL_VOICES, type SpeechStatus } from "@edith/shared/speech";
import { engineLoader } from "../src/speech/engineProcess.ts";
import { type LoadSynthesizer, RECIPES, trimSilence } from "../src/speech/kokoro.ts";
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

it("waits for a model that is still loading, instead of failing", async () => {
  await service(async () => ({ say: async () => new Uint8Array() })).speech.download();
  let loaded = () => {};
  const { speech } = service(async () => {
    await new Promise<void>((resolve) => (loaded = resolve));
    return { say: async (text) => new TextEncoder().encode(text) };
  });
  void speech.start();
  const said = speech.say("hi", "velvet");
  loaded();
  expect(new TextDecoder().decode(await said)).toBe("hi");
});

it("skips a sentence that was cancelled before its turn", async () => {
  const made: string[] = [];
  const { speech } = service(async () => ({
    say: async (text) => {
      made.push(text);
      await new Promise((r) => setTimeout(r, 5));
      return new Uint8Array();
    },
  }));
  await speech.download();
  const cancel = new AbortController();
  const results = Promise.allSettled([speech.say("a", "velvet"), speech.say("old", "velvet", cancel.signal), speech.say("new", "velvet")]);
  cancel.abort();
  await results;
  expect(made).toEqual(["a", "new"]);
});

it("runs the engine in its own process, and starts a new one after a crash", async () => {
  const engine = engineLoader(fileURLToPath(new URL("./fixtures/fake-engine.js", import.meta.url)));
  try {
    const voice = await engine.load(dir, () => {});
    const say = async (text: string) => new TextDecoder().decode(await voice.say(text, "velvet"));
    const first = await say("pid");
    expect(first).not.toBe(String(process.pid));
    expect(await say("pid")).toBe(first);
    await expect(say("crash")).rejects.toThrow("stopped");
    expect(await say("pid")).not.toBe(first);
  } finally {
    engine.stop();
  }
}, 20_000);

it("starts the real engine file on this system", async () => {
  const child = fork(fileURLToPath(new URL("../src/speech/engine.ts", import.meta.url)), { serialization: "advanced" });
  const answer = once(child, "message");
  child.send({ type: "say", id: 7, text: "hi", voice: "velvet" });
  expect((await answer)[0]).toMatchObject({ type: "sayFailed", id: 7, message: expect.stringContaining("not loaded") });
  const exit = once(child, "exit");
  // What a server that was killed leaves behind.
  child.disconnect();
  await exit;
}, 30_000);

it("cuts the silence around the words and keeps a short pause", () => {
  const audio = new Float32Array(24_000 * 3);
  audio.fill(0.5, 24_000, 48_000);
  const seconds = (ends: boolean) => trimSilence(audio, ends).length / 24_000;
  expect(seconds(true)).toBeCloseTo(1.34, 2);
  expect(seconds(false)).toBeCloseTo(1.16, 2);
  expect(trimSilence(new Float32Array(10), true)).toHaveLength(10);
});
