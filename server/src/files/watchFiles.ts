import path from "node:path";
import { watch } from "chokidar";

const SETTLE_MS = 100;

/**
 * Calls back shortly after any of the named files in `dir` is added, changed or removed. It watches the
 * folder rather than the files, because many editors save by replacing the file.
 */
export function watchFiles(dir: string, names: string[], onChange: () => void): () => void {
  const root = path.resolve(dir);
  let timer: NodeJS.Timeout | undefined;
  const watcher = watch(root, {
    ignoreInitial: true,
    depth: 0,
    // The rest of the folder can be large and is of no interest.
    ignored: (file) => path.resolve(file) !== root && !names.includes(path.basename(file)),
  })
    .on("all", () => {
      clearTimeout(timer);
      timer = setTimeout(onChange, SETTLE_MS);
    })
    .on("error", (error) => console.error("[files]", error instanceof Error ? error.message : error));
  return () => {
    clearTimeout(timer);
    void watcher.close();
  };
}
