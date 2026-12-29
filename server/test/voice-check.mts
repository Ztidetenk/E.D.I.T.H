import { mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { engineLoader } from "../src/speech/engineProcess.ts";

const dir = path.join(os.tmpdir(), "edith voice");
mkdirSync(dir, { recursive: true });
const engine = engineLoader("chatterbox");
let last = -10;
const voice = await engine.load(dir, (p) => {
  if (p >= last + 10) console.log(`${(last = p)}%`);
});
console.log("Loaded:", voice.note);
for (const mood of ["TSUNDERE", "SEDUCTIVE"] as const) {
  const start = Date.now();
  const wav = await voice.say("[sigh] Fine. The build is green again.", "velvet", mood);
  console.log(mood, `${((wav.length - 44) / 48_000).toFixed(1)} s of speech in ${((Date.now() - start) / 1000).toFixed(1)} s`);
}
engine.stop();
