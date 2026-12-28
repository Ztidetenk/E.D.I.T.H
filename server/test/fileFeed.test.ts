import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { expect, test } from "vitest";
import type { FilesChanged } from "@edith/shared/protocol";
import { fileFeed } from "../src/files/fileFeed.ts";
import type { ServerContext } from "../src/modules.ts";

test("reports changes in the working folder, but not in ignored folders", async () => {
  const workdir = realpathSync(mkdtempSync(path.join(tmpdir(), "edith-files-")));
  mkdirSync(path.join(workdir, "notes"));
  mkdirSync(path.join(workdir, "node_modules"));
  const sent: FilesChanged[] = [];
  const hub = { broadcast: (message: FilesChanged) => sent.push(message) };
  const stop = fileFeed({ hub, config: { workdir } } as unknown as ServerContext);
  try {
    await sleep(500);
    writeFileSync(path.join(workdir, "node_modules", "noise.js"), "");
    writeFileSync(path.join(workdir, "notes", "a.md"), "hi");
    await expect.poll(() => sent.flatMap((m) => m.changes), { timeout: 4000 }).toEqual([
      { kind: "added", path: "notes/a.md" },
    ]);
  } finally {
    stop?.();
    rmSync(workdir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
