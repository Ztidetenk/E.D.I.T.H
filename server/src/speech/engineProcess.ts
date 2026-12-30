import { type ChildProcess, fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { EngineReply, EngineRequest, ModelName } from "./engine.ts";
import type { LoadSynthesizer, Synthesizer } from "./synthesizer.ts";

const ENGINE = fileURLToPath(new URL("./engine.ts", import.meta.url));

interface Waiting {
  resolve(wav: Uint8Array): void;
  reject(error: Error): void;
}

/** Killing Qwen's process would leave the program behind that it started. It ends both once the line is cut. */
function end(child: ChildProcess, model: ModelName): void {
  if (model === "qwen" && child.connected) child.disconnect();
  else child.kill();
}

/** Loads the model in a separate process. If that process dies, the next sentence starts a new one. */
export function engineLoader(model: ModelName, entry = ENGINE): { load: LoadSynthesizer; stop(): void } {
  let engine: ChildProcess | null = null;
  let stopped = false;
  /** A graphics driver can take the whole process down. After that, only the processor is used. */
  let avoidGpu = false;

  const load: LoadSynthesizer = async (dir, onPercent) => {
    const waiting = new Map<number, Waiting>();
    let nextId = 0;
    const post = (child: ChildProcess, message: EngineRequest) => void child.send(message, () => {});

    const voice: Synthesizer = {
      async say(text, name, mood) {
        const child = engine ?? (await open());
        return new Promise((resolve, reject) => {
          const id = nextId++;
          waiting.set(id, { resolve, reject });
          post(child, { type: "say", id, text, voice: name, mood });
        });
      },
    };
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
        child.on("exit", (code, signal) => {
          if (!child.killed) avoidGpu = true;
          gone(`The speech engine stopped (${signal ?? code}).`);
        });
        child.on("message", (reply: EngineReply) => {
          if (reply.type === "percent") onPercent(reply.percent);
          else if (reply.type === "loaded") {
            voice.note = reply.note;
            resolve(child);
          } else if (reply.type === "loadFailed") {
            reject(new Error(reply.message));
            end(child, model);
          } else {
            const asked = waiting.get(reply.id);
            waiting.delete(reply.id);
            if (reply.type === "audio") asked?.resolve(reply.wav);
            else asked?.reject(new Error(reply.message));
          }
        });
        post(child, { type: "load", model, dir, avoidGpu });
      });

    await open().catch((error) => {
      if (stopped || !avoidGpu || model !== "chatterbox") throw error;
      return open();
    });
    return voice;
  };

  return {
    load,
    stop() {
      stopped = true;
      if (engine) end(engine, model);
    },
  };
}
