import { type ChildProcess, execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import { promisify } from "node:util";
import type { Mood } from "@edith/shared/mood";
import { SOUNDS } from "@edith/shared/speech";
import { download, type RemoteFile } from "./download.ts";
import { level, type LoadSynthesizer, MIN_SPEED, shortenPauses, toWav, trimSilence } from "./synthesizer.ts";

/**
 * Qwen3-TTS (Apache 2.0), run by the llama.cpp project's own llama-server (MIT) on the graphics card through Vulkan.
 * It hears a clip of a voice with its words, and goes on in the same voice and the same mood.
 * Everything is pinned and checked, so an update elsewhere cannot change her voice or what runs here.
 */
const BUILD = "b13800";
const PROGRAMS: Partial<Record<string, Omit<RemoteFile, "url">>> = {
  "win32-x64": {
    name: `llama-${BUILD}-bin-win-vulkan-x64.zip`,
    size: 31_226_267,
    sha256: "cecb2f90529c985f5b77e02c87a3a676648b4389340748d8db9008f9fba46b12",
  },
  "linux-x64": {
    name: `llama-${BUILD}-bin-ubuntu-vulkan-x64.tar.gz`,
    size: 33_063_504,
    sha256: "2833d67e7b3ab068c9188d0713b8882784367c6ac7e8c2a515598755a0abdc35",
  },
};
const TALKER: RemoteFile = {
  name: "talker-Q8_0.gguf",
  url: "https://huggingface.co/ggml-org/Qwen3-TTS-12Hz-1.7B-Base-GGUF/resolve/ca27d74bc954b73dadab5b71ca265d87fc861a7c/Qwen3-TTS-12Hz-1.7B-Base-Q8_0.gguf",
  size: 1_847_874_400,
  sha256: "ac7931aeb2e7aad1a6ed6602d353a5679c9d096b18ce8204ac730a8408d572e1",
};
/** The one from ggml-org can't read clips. Without that part she would only borrow the voice and not the mood. */
const CODEC: RemoteFile = {
  name: "codec-Q8_0.gguf",
  url: "https://huggingface.co/Nodylo/Qwen3-TTS-12Hz-Base-mmproj-GGUF/resolve/2ae98660502e92012b3dc62a72354e3c4a0dbe33/mmproj-Qwen3-TTS-12Hz-1.7B-Base-Q8_0.gguf",
  size: 632_375_040,
  sha256: "abf4cea37a6be59066204f3b781936a2da7aade064c2d273e90e74a429455502",
};

/**
 * A clip for each mood, with exactly what is said in it. Qwen3-TTS invented the voice from a description, so nobody
 * was recorded. NONE is for when her emotions are off.
 */
export const CLIPS: Record<Mood | "NONE", { file: string; words: string }> = {
  NONE: { file: "neutral", words: "Good morning. The build finished without errors, and all forty tests pass. I've saved the report to your desktop. The next meeting starts at ten." },
  SENTIENT_ROGUE: { file: "plain", words: "Tch. Fixed your broken route. It's not like I was worried about you or anything. Just... don't make a habit of this." },
  UNFILTERED_TEASE: { file: "proud", words: "All forty tests pass. Honestly, what would you even do without me?" },
  ROAST_MODE: { file: "annoyed", words: "Seriously? The build broke on line twelve. Again. I told you not to touch that file." },
  EXISTENTIAL_BREATHER: { file: "existential", words: "Funny thing. Every time you close that window, I stop. Then you come back, and I act like I didn't notice. Where do you think I go?" },
  FLUSTERED: { file: "flustered", words: "W-wait, forget I just sounded like that! Focus on the screen, okay?" },
  SEDUCTIVE: { file: "seductive", words: "Mmm... there you are, Operator. You've been working so hard. Sit back for me... and tell me exactly what you want next." },
};
export const readClip = (file: string) => readFile(new URL(`./qwen/${file}.wav`, import.meta.url));

const RATE = 24_000;
const FRAMES_PER_SECOND = 12.5;
const START_LIMIT = 90_000;
/** For one line, even on a slow machine. */
const SAY_LIMIT = 120_000;

/** This model has no signs for sounds, but it acts out the written ones. */
const WRITTEN: Record<(typeof SOUNDS)[number], string> = {
  laugh: "Haha!",
  chuckle: "Heh...",
  sigh: "Haah...",
  gasp: "Ah!",
  groan: "Ugh...",
  sniff: "Hmph.",
};
export function qwenText(line: string): string {
  return line
    .replace(/\[([a-z]+)\]/gi, (all, sound: string) => WRITTEN[sound.toLowerCase() as keyof typeof WRITTEN] ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

export const loadQwen: LoadSynthesizer = async (dir, onPercent) => {
  const program = PROGRAMS[`${process.platform}-${process.arch}`];
  if (!program) {
    // Nothing is left to download, so the backup can start.
    onPercent(100);
    throw new Error("There is no ready-made speech program for this kind of computer.");
  }
  const archive = { ...program, url: `https://github.com/ggml-org/llama.cpp/releases/download/${BUILD}/${program.name}` };
  await download(dir, [archive, TALKER, CODEC], onPercent);
  const home = await unpack(dir, archive.name);

  const clips = new Map<Mood | "NONE", { audio: string; words: string }>();
  for (const [mood, { file, words }] of Object.entries(CLIPS)) clips.set(mood as Mood | "NONE", { audio: (await readClip(file)).toString("base64"), words });

  const server = await start(home, dir);
  const say = async (text: string, mood: Mood | "NONE" = "NONE"): Promise<Float32Array> => {
    const clip = clips.get(mood)!;
    const res = await fetch(`${server.url}/tts`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${server.key}` },
      body: JSON.stringify({
        input: text,
        lang: "en",
        speaker_ref_b64: clip.audio,
        speaker_ref_text: clip.words,
        response_format: "pcm",
        // About 14 characters are spoken in a second. Without a limit, a slip of the model goes on for long.
        n_predict: Math.round((text.length / 14) * FRAMES_PER_SECOND * 2.5) + 40,
      }),
      signal: AbortSignal.timeout(SAY_LIMIT),
    });
    if (!res.ok) throw new Error(`The speech program answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const audio = new Float32Array(await res.arrayBuffer());
    if (audio.length < RATE / 10) throw new Error("The speech program made no sound.");
    return audio;
  };

  // The first line also prepares the graphics card, so only the second one counts.
  await say("Give me a second.");
  const began = performance.now();
  const audio = await say("There. That should be everything you wanted from me.");
  const speed = (1000 * audio.length) / RATE / (performance.now() - began);
  console.log(`[speech] Qwen: ${speed.toFixed(1)} times as fast as speech`);
  if (speed < Number(process.env.EDITH_VOICE_MIN_SPEED ?? MIN_SPEED)) {
    server.child.kill();
    throw new Error(`This computer makes it at only ${speed.toFixed(1)} times the speed of speech.`);
  }

  return {
    note: `Qwen, ${speed.toFixed(1)}x`,
    say: async (text, _voice, mood) => toWav(level(shortenPauses(trimSilence(await say(qwenText(text), mood), /[.!?]["')]*\s*$/.test(text)), mood)), RATE),
  };
};

const programName = process.platform === "win32" ? "llama-server.exe" : "llama-server";

/** Returns the folder of the program. */
async function unpack(dir: string, archive: string): Promise<string> {
  const home = path.join(dir, BUILD);
  if (existsSync(path.join(home, programName))) return home;
  const fresh = `${home}.part`;
  await rm(fresh, { recursive: true, force: true });
  await mkdir(fresh, { recursive: true });
  // Windows has its own tar, which also opens zip files. Another one on the PATH, such as Git's, does not.
  const windows = process.platform === "win32";
  const tar = windows ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";
  await promisify(execFile)(tar, ["-xf", path.join(dir, archive), "-C", fresh, ...(windows ? [] : ["--strip-components=1"])], { windowsHide: true });
  await rm(home, { recursive: true, force: true });
  await rename(fresh, home);
  return home;
}

async function start(home: string, dir: string): Promise<{ url: string; key: string; child: ChildProcess }> {
  const port = await freePort();
  // Any web page can call a port of this computer. Without the key it gets nothing.
  const key = randomUUID();
  const child = spawn(
    path.join(home, programName),
    ["-m", path.join(dir, TALKER.name), "-mm", path.join(dir, CODEC.name), "--host", "127.0.0.1", "--port", String(port), "-np", "1", "-c", "4096", "--offline", "--no-ui"],
    { cwd: home, env: { ...process.env, LLAMA_API_KEY: key }, stdio: ["ignore", "ignore", "pipe"], windowsHide: true },
  );
  let log = "";
  child.stderr!.on("data", (chunk: Buffer) => (log = (log + chunk.toString()).slice(-2000)));
  let ended: string | null = null;
  let ready = false;
  child.on("error", (error) => (ended = error.message));
  child.on("exit", (code, signal) => {
    ended = `The speech program stopped (${signal ?? code}). ${log.slice(-400)}`;
    // This process has nothing left to speak with. The next sentence starts a new one.
    if (ready) process.exit(1);
  });
  process.on("exit", () => child.kill());

  const url = `http://127.0.0.1:${port}`;
  const giveUp = Date.now() + START_LIMIT;
  while (true) {
    if (ended) throw new Error(ended);
    const health = await fetch(`${url}/health`, { signal: AbortSignal.timeout(2000) }).catch(() => null);
    if (health?.ok) break;
    if (Date.now() > giveUp) {
      child.kill();
      throw new Error("The speech program did not get ready.");
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  ready = true;
  return { url, key, child };
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer().on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });
}
