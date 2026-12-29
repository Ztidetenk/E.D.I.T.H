import { createHash } from "node:crypto";
import { createWriteStream, existsSync, statSync } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

export interface RemoteFile {
  /** Where it goes, inside the model's folder. */
  name: string;
  url: string;
  /** In bytes, for the progress and to notice a broken download. */
  size: number;
  /** Needed for everything that is run, and for files from people we don't know. */
  sha256?: string;
}

/** Files from an earlier attempt that are complete stay, so a broken download goes on where it stopped. */
export async function download(dir: string, files: RemoteFile[], onPercent: (percent: number) => void): Promise<void> {
  const total = files.reduce((sum, { size }) => sum + size, 0);
  let done = 0;
  for (const { name, url, size, sha256 } of files) {
    const file = path.join(dir, name);
    if (existsSync(file) && statSync(file).size === size) {
      done += size;
      onPercent(Math.floor((100 * done) / total));
      continue;
    }
    await mkdir(path.dirname(file), { recursive: true });
    const res = await fetch(url);
    if (!res.ok || !res.body) throw new Error(`${new URL(url).host} answered ${res.status} for ${name}.`);
    let got = 0;
    const hash = createHash("sha256");
    const count = new Transform({
      transform(chunk: Uint8Array, _encoding, next) {
        got += chunk.length;
        hash.update(chunk);
        onPercent(Math.floor((100 * (done + got)) / total));
        next(null, chunk);
      },
    });
    const part = `${file}.part`;
    await pipeline(Readable.fromWeb(res.body as import("node:stream/web").ReadableStream), count, createWriteStream(part));
    if (got !== size) throw new Error(`${name} arrived incomplete.`);
    if (sha256 && hash.digest("hex") !== sha256) {
      await rm(part);
      throw new Error(`${name} is not the file it should be, so it was deleted.`);
    }
    await rename(part, file);
    done += size;
  }
}
