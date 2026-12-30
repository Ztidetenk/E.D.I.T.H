import type { MindNote, MindServerMessage, MindUpdate } from "@edith/shared/mind";
import type { Hub } from "../hub.ts";
import { Characters } from "./characters.ts";
import { Memory } from "./memory.ts";

/** Her lasting memory and the character she plays, as the brain uses them. */
export class Mind {
  readonly memory: Memory;
  readonly characters: Characters;
  /** Tells the HUD. */
  emit: (message: MindServerMessage) => void = () => {};

  constructor(memory = new Memory(), characters = new Characters()) {
    this.memory = memory;
    this.characters = characters;
    memory.onChange = characters.onChange = () => this.emit(this.update);
  }

  get update(): MindUpdate {
    return { type: "mind.update", facts: this.memory.facts, characters: this.characters.list, character: this.characters.current };
  }

  /** Added to her instructions. */
  brief(sessionId: string | null): string {
    return [this.memory.brief(sessionId), this.characters.brief()].filter(Boolean).join("\n");
  }

  /** Added to the note in front of a command. */
  note(command: string, lively: boolean): string {
    return [lively ? this.characters.note() : "", this.memory.recall(command)].filter(Boolean).join(" ");
  }

  /** She used her memory tags in a reply. */
  learn({ remember, forget }: { remember: string[]; forget: number[] }): void {
    const note = (kind: MindNote["kind"], text: string | null) => {
      if (text) this.emit({ type: "mind.note", kind, text });
    };
    for (const id of forget) note("forgot", this.memory.forget(id));
    for (const text of remember) note("remembered", this.memory.remember(text));
  }
}

/** Connects the HUD's panel. `changed` runs when her instructions must be written anew. */
export function connectMind(mind: Mind, hub: Hub, changed: () => void): void {
  mind.emit = (message) => hub.broadcast(message);
  hub.onConnect((client) => client.send(mind.update));
  hub.handle("mind", (message) => {
    if (message.type === "mind.remember" && typeof message.text === "string") {
      if (!mind.memory.remember(message.text)) throw new Error("Not kept: she knows it already, or it looks like a password, key or card number.");
    } else if (message.type === "mind.forget" && typeof message.id === "number") {
      if (!mind.memory.forget(message.id)) return;
    } else if (message.type === "mind.character" && (message.character === null || typeof message.character === "string")) {
      if (!mind.characters.play(message.character)) return;
    } else {
      throw new Error(`Bad "${message.type}" message.`);
    }
    mind.memory.refresh();
    changed();
  });
}
