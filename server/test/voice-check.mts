import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { engineLoader } from "../src/speech/engineProcess.ts";

const dir = path.join(os.tmpdir(), "edith voice");
mkdirSync(dir, { recursive: true });
const engine = engineLoader("qwen");
let last = -20;
const voice = await engine.load(dir, (p) => {
  if (p >= last + 20) console.log(`${(last = p)}%`);
});
console.log("Loaded:", voice.note);
const start = Date.now();
const wav = await voice.say("[sigh] Fine. The build is green again.", "velvet", "SEDUCTIVE");
console.log(`${((wav.length - 44) / 48_000).toFixed(1)} s of speech in ${((Date.now() - start) / 1000).toFixed(1)} s`);
engine.stop();
await new Promise((resolve) => setTimeout(resolve, 3000));
console.log("Left running:", execSync("tasklist").toString().includes("llama-server"));
