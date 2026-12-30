import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { MAX_CHARACTER, namesMinor } from "@edith/shared/roleplay";
import { type ChatMessage, CONTEXT_TOKENS } from "./kobold.ts";

export interface Character {
  name: string;
  text: string;
}

/** Holds for every character, whatever its text says. */
const frame = (name: string, operatorName: string) =>
  [
    `This is private fiction between consenting adults. You play ${name}, an adult. The user, ${operatorName}, is an adult too, and so is everyone else who appears. Never write anyone as a minor.`,
    "A voice reads your words aloud. Write what you say as plain sentences, and put actions between *asterisks*. No emojis, headings, lists or notes about the story. Stay under 120 words, and never speak or act for the user.",
  ].join("\n");

/** About 3.5 characters to a token, with room for the reply. */
const ROOM = (CONTEXT_TOKENS - 700) * 3.5;

/** The character and what has been said, in files on this computer only. */
export class Scene {
  readonly #dir: string;
  #turns: ChatMessage[];

  constructor(dir: string) {
    this.#dir = dir;
    this.#turns = readJson<ChatMessage[]>(this.#sceneFile, []);
    if (!Array.isArray(this.#turns)) this.#turns = [];
  }

  /** In the card format of SillyTavern, so the same file works there. Read each time, as it can be edited by hand. */
  get character(): Character | null {
    const { data } = readJson<{ data?: Record<string, unknown> }>(this.#cardFile, {});
    if (!data || typeof data.name !== "string" || !data.name.trim()) return null;
    const text = ["system_prompt", "description", "personality", "scenario"]
      .map((field) => data[field])
      .filter((part): part is string => typeof part === "string" && part.trim() !== "")
      .join("\n\n");
    return text ? { name: data.name.trim(), text } : null;
  }

  save({ name, text }: Character): void {
    if (!name.trim() || name.length > 40) throw new Error("Give the character a name of at most 40 letters.");
    if (!text.trim() || text.length > MAX_CHARACTER) throw new Error(`Describe the character in at most ${MAX_CHARACTER} letters.`);
    if (namesMinor(`${name}\n${text}`)) throw new Error("Characters have to be adults.");
    // What a card from elsewhere holds besides these stays.
    const card = readJson<{ data?: object }>(this.#cardFile, {});
    const data = { first_mes: "", mes_example: "", ...card.data, name: name.trim(), description: text.trim(), system_prompt: "", personality: "", scenario: "" };
    this.#write(this.#cardFile, { spec: "chara_card_v2", spec_version: "2.0", data });
  }

  /** What the model gets to read. */
  messages(character: Character, operatorName: string, said: string): ChatMessage[] {
    const system = `${frame(character.name, operatorName)}\n\n${character.text}`.replaceAll("{{char}}", character.name).replaceAll("{{user}}", operatorName);
    const size = () => system.length + said.length + this.#turns.reduce((sum, { content }) => sum + content.length, 0);
    // Half at once, because the model has to read everything again each time the start changes.
    while (this.#turns.length > 1 && size() > ROOM) this.#turns = this.#turns.slice(2 * Math.ceil(this.#turns.length / 4));
    return [{ role: "system", content: system }, ...this.#turns, { role: "user", content: said }];
  }

  add(said: string, reply: string): void {
    this.#turns.push({ role: "user", content: said }, { role: "assistant", content: reply });
    this.#write(this.#sceneFile, this.#turns);
  }

  clear(): void {
    this.#turns = [];
    if (existsSync(this.#sceneFile)) this.#write(this.#sceneFile, []);
  }

  #write(file: string, value: unknown): void {
    mkdirSync(this.#dir, { recursive: true });
    writeFileSync(file, JSON.stringify(value, null, 2), { mode: 0o600 });
  }
  get #cardFile(): string {
    return path.join(this.#dir, "character.json");
  }
  get #sceneFile(): string {
    return path.join(this.#dir, "scene.json");
  }
}

function readJson<T>(file: string, fallback: T): T {
  try {
    return (JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")) as T) ?? fallback;
  } catch {
    return fallback;
  }
}

/** The words for the voice: the reply without its *actions*. */
export function aloud(reply: string): string {
  return reply
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*[^*]*(?:\*|$)/g, " ")
    .replace(/["\u201c\u201d]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
