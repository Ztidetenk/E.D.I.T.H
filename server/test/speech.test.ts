import { fork } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { download } from "../src/speech/download.ts";
import { CLIPS, qwenText, readClip } from "../src/speech/qwen.ts";
import { MOODS } from "@edith/shared/mood";
import { NATURAL_VOICES, type SpeechStatus, tidySounds, withoutSounds } from "@edith/shared/speech";
import { readSpeaker, sample, script } from "../src/speech/chatterbox.ts";
import { engineLoader } from "../src/speech/engineProcess.ts";
import { RECIPES } from "../src/speech/kokoro.ts";
import { type LoadSynthesizer, level, shortenPauses, toWav, trimSilence } from "../src/speech/synthesizer.ts";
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
  const engine = engineLoader("kokoro", fileURLToPath(new URL("./fixtures/fake-engine.js", import.meta.url)));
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

it("goes on without the graphics card after it brought the engine down", async () => {
  const engine = engineLoader("chatterbox", fileURLToPath(new URL("./fixtures/fake-engine.js", import.meta.url)));
  try {
    expect((await engine.load(dir, () => {})).note).toBe("processor");
  } finally {
    engine.stop();
  }
}, 20_000);

it("keeps the finished files of a broken download when the loader can go on from them", async () => {
  let tries = 0;
  const load: LoadSynthesizer = async (cache) => {
    if (tries++) expect(existsSync(path.join(cache, "whole"))).toBe(true);
    writeFileSync(path.join(cache, "whole"), "");
    if (tries === 1) throw new Error("offline");
    return { note: "graphics card, 5.0x", say: async () => new Uint8Array() };
  };
  const speech = new SpeechService(path.join(dir, "voice"), load, () => {}, true);
  await speech.download();
  expect(speech.installed).toBe(false);
  await speech.download();
  expect(speech.status).toEqual({ state: "ready", note: "graphics card, 5.0x" });
});

it("turns stage directions into the sounds the model knows, and hides those", () => {
  expect(tidySounds("*sighs* Fine. [Laughs softly] (giggling) [chuckle] [smirks] Done.")).toBe("[sigh] Fine. [laugh] [chuckle] [chuckle]  Done.");
  expect(tidySounds("That's *really* it (see the notes), or [this](https://x.y).")).toBe("That's *really* it (see the notes), or [this](https://x.y).");
  expect(withoutSounds("[sigh] Fine. It works [laugh]. Again? [gasp]")).toBe("Fine. It works. Again?");
});

it("writes a line the way the acting model reads it best", () => {
  expect(script("[sigh] tch\u2026 it\u2019s fine \u2014 really")).toBe("[sigh] Ugh... it's fine, really.");
  expect(script("Again?")).toBe("Again?");
});

it("picks likely tokens and avoids repeating itself", () => {
  const logits = new Float32Array([0, 5, 4.9, -20]);
  expect(sample(logits, new Set(), () => 0)).toBe(1);
  expect(sample(logits, new Set([1]), () => 0)).toBe(2);
  expect(sample(logits, new Set(), () => 0.9999)).not.toBe(3);
});

it("has a whole recording for each tone of Velvet", async () => {
  expect(MOODS).toHaveLength(6);
  for (const tone of ["neutral", "plain", "proud", "annoyed", "flustered", "seductive", "existential"]) {
    const speaker = await readSpeaker(tone);
    expect(speaker.tokens.length).toBeGreaterThan(100);
    expect(Math.max(...speaker.tokens)).toBeLessThan(6561);
    expect([speaker.features, speaker.mel, speaker.embedding].every((part) => part.every(Number.isFinite))).toBe(true);
  }
});

it("cuts long pauses down for the mood and leaves the words and short ones alone", () => {
  const sound = (seconds: number) => Array.from({ length: seconds * 24_000 }, (_, i) => 0.3 * Math.sin(i / 7));
  const hush = (seconds: number) => Array.from({ length: seconds * 24_000 }, (_, i) => 0.001 * Math.sin(i));
  const line = Float32Array.from([...sound(1), ...hush(0.3), ...sound(1), ...hush(1.2), ...sound(1)]);
  const seconds = (audio: Float32Array) => audio.length / 24_000;
  expect(seconds(shortenPauses(line))).toBeCloseTo(3.7, 1);
  expect(seconds(shortenPauses(line, "SEDUCTIVE"))).toBeCloseTo(3.9, 1);
  const loud = (audio: Float32Array) => audio.filter((v) => Math.abs(v) > 0.01).length;
  expect(loud(shortenPauses(line))).toBe(loud(line));
  expect(shortenPauses(line.slice(0, 48_000))).toHaveLength(48_000);
  expect(shortenPauses(new Float32Array(10))).toHaveLength(10);
});

it("writes a WAV file at an even loudness", () => {
  const quiet = Float32Array.from({ length: 2400 }, (_, i) => 0.03 * Math.sin(i / 5));
  const loud = level(quiet);
  expect(Math.max(...loud)).toBeCloseTo(0.18, 1);
  const wav = Buffer.from(toWav(loud, 24_000));
  expect([wav.toString("latin1", 0, 4), wav.readUInt32LE(24), wav.length]).toEqual(["RIFF", 24_000, 44 + 4800]);
});

it("only keeps downloads that are what they should be, and goes on after a broken one", async () => {
  const asked: string[] = [];
  const server = createServer((req, res) => {
    asked.push(req.url!);
    res.end("hello");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const file = (name: string, sha256?: string) => ({ name, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/${name}`, size: 5, sha256 });
  try {
    const percents: number[] = [];
    await expect(download(dir, [file("good"), file("bad", "0".repeat(64))], () => {})).rejects.toThrow("not the file");
    expect([existsSync(path.join(dir, "good")), existsSync(path.join(dir, "bad"))]).toEqual([true, false]);
    await download(dir, [file("good"), file("bad", "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824")], (p) => percents.push(p));
    expect(asked).toEqual(["/good", "/bad", "/bad"]);
    expect(percents.at(-1)).toBe(100);
  } finally {
    server.close();
  }
});

it("has a clip of Velvet for each mood and one without, and writes sounds out for Qwen", async () => {
  expect(Object.keys(CLIPS).sort()).toEqual([...MOODS, "NONE"].sort());
  for (const { file, words } of Object.values(CLIPS)) {
    const wav = await readClip(file);
    expect([wav.toString("latin1", 0, 4), wav.readUInt32LE(24)]).toEqual(["RIFF", 24_000]);
    // Clip and words must belong together: nobody speaks faster than this.
    expect(words.length / ((wav.length - 44) / 48_000)).toBeLessThan(20);
  }
  expect(qwenText("[sigh] Fine, sir. [smile] Done.")).toBe("Haah... Fine, sir. Done.");
});
