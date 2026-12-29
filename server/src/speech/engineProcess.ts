import { type ChildProcess, fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { EngineReply, EngineRequest } from "./engine.ts";
import type { LoadSynthesizer } from "./kokoro.ts";

const ENGINE = fileURLToPath(new URL("./engine.ts", import.meta.url));

interface Waiting {
  resolve(wav: Uint8Array): void;
  reject(error: Error): void;
}

/** Loads the model in a separate process. If that process dies, the next sentence starts a new one. */
export function engineLoader(entry = ENGINE): { load: LoadSynthesizer; stop(): void } {
  let engine: ChildProcess | null = null;
  let stopped = false;

  const load: LoadSynthesizer = async (dir, onPercent) => {
    const waiting = new Map<number, Waiting>();
    let nextId = 0;
    const post = (child: ChildProcess, message: EngineRequest) => void child.send(message, () => {});

    const open = () =>
      new Promise<ChildProcess>((resolve, reject) => {
        if (stopped) return reject(new Error("The server is stopping."));
        const child = fork(entry, { serialization: "advanced" });
        engine = child;
        const gone = (why: string) => {
          if (engine === child) engine = null;
          const error = new Error(why);
          reject(error);
          for (const { reject: fail } of waiting.values()) fail(error);
          waiting.clear();
        };
        child.on("error", (error) => gone(error.message));
        child.on("exit", (code, signal) => gone(`The speech engine stopped (${signal ?? code}).`));
        child.on("message", (reply: EngineReply) => {
          if (reply.type === "percent") onPercent(reply.percent);
          else if (reply.type === "loaded") resolve(child);
          else if (reply.type === "loadFailed") {
            reject(new Error(reply.message));
            child.kill();
          } else {
            const asked = waiting.get(reply.id);
            waiting.delete(reply.id);
            if (reply.type === "audio") asked?.resolve(reply.wav);
            else asked?.reject(new Error(reply.message));
          }
        });
        post(child, { type: "load", dir });
      });

    await open();
    return {
      async say(text, voice, mood) {
        const child = engine ?? (await open());
        return new Promise((resolve, reject) => {
          const id = nextId++;
          waiting.set(id, { resolve, reject });
          post(child, { type: "say", id, text, voice, mood });
        });
      },
    };
  };

  return {
    load,
    stop() {
      stopped = true;
      engine?.kill();
    },
  };
}
