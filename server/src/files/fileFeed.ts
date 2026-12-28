import path from "node:path";
import type { FilesChanged } from "@edith/shared/protocol";
import { watch } from "chokidar";
import type { ServerModule } from "../modules.ts";

type Change = FilesChanged["changes"][number];

/** Folders that change constantly or hold thousands of files nobody reads. */
const IGNORED = new Set([".git", ".edith", "node_modules", "dist", "build", ".next", ".cache", ".tmp", ".venv", "__pycache__"]);
const BATCH_MS = 250;
/** A git checkout can touch thousands of files. The feed only has room for a few. */
const MAX_CHANGES = 20;

export function isIgnored(root: string, file: string): boolean {
  return path.relative(root, file).split(path.sep).some((part) => IGNORED.has(part));
}

/** Reports file changes in Claude's working folder to the HUD. */
export const fileFeed: ServerModule = ({ hub, config }) => {
  const root = config.workdir;
  const pending = new Map<string, Change["kind"]>();
  let timer: NodeJS.Timeout | undefined;

  const flush = () => {
    timer = undefined;
    const changes = [...pending].map(([file, kind]): Change => ({ kind, path: file }));
    pending.clear();
    const message: FilesChanged = {
      type: "files.changed",
      changes: changes.slice(0, MAX_CHANGES),
      omitted: Math.max(0, changes.length - MAX_CHANGES),
    };
    hub.broadcast(message);
  };
  const report = (kind: Change["kind"]) => (file: string) => {
    pending.set(path.relative(root, file).split(path.sep).join("/"), kind);
    timer ??= setTimeout(flush, BATCH_MS);
  };

  const watcher = watch(root, { ignoreInitial: true, ignored: (file) => isIgnored(root, file) })
    .on("add", report("added"))
    .on("change", report("changed"))
    .on("unlink", report("removed"))
    .on("error", (error) => console.error("[files]", error instanceof Error ? error.message : error));

  return () => {
    clearTimeout(timer);
    void watcher.close();
  };
};
