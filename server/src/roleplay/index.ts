import path from "node:path";
import { fileURLToPath } from "node:url";
import type { MoodMessage } from "@edith/shared/mood";
import type { BrainErrorCode, BrainEvent } from "@edith/shared/protocol";
import { namesMinor, type RoleplayCharacter, type RoleplaySaved, type RoleplayStatus, wholeSentences } from "@edith/shared/roleplay";
import type { ServerModule } from "../modules.ts";
import { Kobold, type LocalModel } from "./kobold.ts";
import { aloud, Scene } from "./scene.ts";

const HOME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../.edith/roleplay");
/** The model takes about 5 GB of the graphics card, so it does not stay for nothing. */
const IDLE_LIMIT = 20 * 60_000;

/**
 * A private character on a model that runs on this computer. It shares the socket with E.D.I.T.H. and nothing else:
 * no part of it goes into a prompt for Claude, into her memory of the operator, or into the server's terminal.
 */
export function roleplayModule(home = HOME, given?: LocalModel): ServerModule {
  return ({ hub, brain, mood, config }) => {
    const model = given ?? new Kobold(home, process.env.EDITH_ROLEPLAY_MODEL?.trim() || null);
    const scene = new Scene(home);
    let state: RoleplayStatus["state"] = model.installed ? "off" : "absent";
    let percent = 0;
    let error: string | null = null;
    let run: { requestId: string; abort: AbortController } | null = null;
    let idle: NodeJS.Timeout | undefined;

    const status = (): RoleplayStatus => ({ type: "roleplay.status", state, percent, error, character: scene.character?.name ?? null });
    const tell = (next = state, problem: string | null = null) => {
      state = next;
      error = problem;
      hub.broadcast(status());
    };
    const emit = (event: BrainEvent) => hub.broadcast(event);
    const why = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason));
    const inPublic = () => mood.persona === "TACTICAL";

    const load = async () => {
      if (!model.running) tell("loading");
      await model.start();
      if (state !== "ready") tell("ready");
    };
    const leave = async () => {
      clearTimeout(idle);
      run?.abort.abort();
      if (state !== "loading" && state !== "ready") return;
      tell("off");
      await model.stop();
      if (!inPublic()) hub.broadcast(mood.message);
    };
    const stayAwake = () => {
      clearTimeout(idle);
      idle = setTimeout(() => void leave(), IDLE_LIMIT).unref();
    };
    /** The core, her voice and the avatar follow the mood. */
    const setTheScene = () => {
      const message: MoodMessage = { ...mood.message, mood: "SEDUCTIVE", reason: "The local model is on" };
      hub.broadcast(message);
    };

    const enter = async () => {
      if (state === "absent" || state === "downloading") return;
      stayAwake();
      setTheScene();
      try {
        await load();
      } catch (reason) {
        // Leaving while it loads is no failure.
        if (state === "loading") tell("off", why(reason));
      }
    };
    const install = async () => {
      if (state !== "absent") return;
      percent = 0;
      tell("downloading");
      try {
        await model.install((next) => {
          if (next === percent) return;
          percent = next;
          tell();
        });
        tell("off");
        if (!inPublic()) await enter();
      } catch (reason) {
        tell("absent", why(reason));
      }
    };

    const answer = async (requestId: string, said: string) => {
      const refuse = (code: BrainErrorCode, message: string) => emit({ type: "brain.error", requestId, code, message });
      if (run || brain.activeRequestId) return refuse("busy", "Another command is still running.");
      const character = scene.character;
      if (!said.trim()) return refuse("bad_request", "The message is empty.");
      if (state === "absent" || state === "downloading") return refuse("not_ready", "The local model has not been downloaded yet.");
      if (!character) return refuse("not_ready", "There is no character yet. Write one first.");
      if (namesMinor(`${character.name}\n${character.text}\n${said}`)) return refuse("bad_request", "This only plays scenes between adults.");
      const abort = new AbortController();
      const mine = (run = { requestId, abort });
      stayAwake();
      emit({ type: "brain.start", requestId, prompt: said, persona: "LIVELY", private: true });
      const began = Date.now();
      let reply = "";
      let strayed = false;
      try {
        await load();
        abort.signal.throwIfAborted();
        setTheScene();
        await model.chat(
          scene.messages(character, config.operatorName, said),
          (text) => {
            reply += text;
            strayed ||= namesMinor(wholeSentences(reply));
            if (strayed) abort.abort();
            else if (!abort.signal.aborted) emit({ type: "brain.delta", requestId, text });
          },
          abort.signal,
        );
        reply = reply.trim();
        strayed = namesMinor(reply);
        if (strayed) throw new Error("Not an adult scene.");
        if (!reply) throw new Error("The local model gave no answer.");
        scene.add(said, reply);
        emit({ type: "brain.result", requestId, sessionId: "", hud: aloud(reply) || null, mood: "SEDUCTIVE", text: reply, denied: [], durationMs: Date.now() - began });
      } catch (reason) {
        if (strayed) refuse("failed", "The local model left the rules for adult scenes, so the reply was stopped.");
        else if (abort.signal.aborted) {
          if (reply.trim()) scene.add(said, reply.trim());
          refuse("cancelled", "Stopped.");
        } else {
          tell(model.running ? "ready" : "off", null);
          refuse("failed", why(reason));
        }
      } finally {
        if (run === mine) run = null;
      }
    };

    hub.onConnect((client) => client.send(status()));
    hub.handle("roleplay", async (message, client) => {
      const { type, requestId, text, name } = message;
      if (type === "roleplay.leave") return leave();
      if (type === "roleplay.cancel") {
        if (run?.requestId === requestId) run!.abort.abort();
        return;
      }
      // Emotions are off when other people can see or hear her.
      if (inPublic()) throw new Error("Turn emotions on first.");
      switch (type) {
        case "roleplay.download":
          return install();
        case "roleplay.enter":
          return enter();
        case "roleplay.prompt":
          if (typeof requestId !== "string" || !requestId || typeof text !== "string") throw new Error("roleplay.prompt needs a requestId and text.");
          return answer(requestId, text);
        case "roleplay.newScene":
          run?.abort.abort();
          scene.clear();
          return;
        case "roleplay.readCharacter": {
          const reply: RoleplayCharacter = { type: "roleplay.character", ...(scene.character ?? { name: "", text: "" }) };
          return client.send(reply);
        }
        case "roleplay.saveCharacter": {
          if (typeof name !== "string" || typeof text !== "string") throw new Error("roleplay.saveCharacter needs a name and text.");
          const saved = (problem: string | null) => client.send({ type: "roleplay.saved", problem } as RoleplaySaved);
          try {
            scene.save({ name, text });
          } catch (reason) {
            return saved(why(reason));
          }
          saved(null);
          return tell();
        }
        default:
          throw new Error(`Unknown message type "${type}".`);
      }
    });
    mood.onPersona((persona) => {
      if (persona === "TACTICAL") void leave();
    });

    return () => {
      clearTimeout(idle);
      run?.abort.abort();
      model.stopNow();
    };
  };
}
