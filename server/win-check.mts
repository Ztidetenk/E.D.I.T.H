import { readFileSync } from "node:fs";
import { Listener } from "./src/attachments/listener.ts";
const pcm = readFileSync(process.argv[2]!).subarray(44);
const sound = Float32Array.from({ length: pcm.length >> 1 }, (_, i) => pcm.readInt16LE(2 * i) / 32768);
const listener = new Listener("listening-check");
let last = -1;
for (let run = 0; run < 2; run++) {
  const t = Date.now();
  const lines = await listener.transcribe(sound, new AbortController().signal, (step, p) => { if (step === "download" && p >= last + 20) console.log(step, (last = p)); });
  console.log((sound.length / 16000).toFixed(1), "s of sound in", (Date.now() - t) / 1000, JSON.stringify(lines));
}
listener.stop();
