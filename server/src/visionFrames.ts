import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { VisionFrame } from "@edith/shared/protocol";

/** Frames live here for a few minutes, so that Claude can open them with its Read tool. */
export const FRAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.tmp");
const MAX_AGE = 5 * 60_000;

/** Saves the frame and returns its absolute path. */
export function saveFrame(frame: VisionFrame, dir = FRAME_DIR): string {
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `vision-${Date.now()}.${frame.mediaType.split("/")[1]}`);
  // These can show the operator's screen or room, so keep other accounts out.
  writeFileSync(file, Buffer.from(frame.data, "base64"), { mode: 0o600 });
  return file;
}

export function pruneFrames(dir = FRAME_DIR, now = Date.now()): void {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return; // Nothing has been saved yet.
  }
  for (const name of names.filter((name) => name.startsWith("vision-"))) {
    const file = path.join(dir, name);
    try {
      if (now - statSync(file).mtimeMs > MAX_AGE) rmSync(file);
    } catch (error) {
      console.error("[vision] Could not delete", file, error);
    }
  }
}
