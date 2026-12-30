import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { CharacterInfo } from "@edith/shared/mind";

const FOLDER = fileURLToPath(new URL("../../characters/", import.meta.url));

/** Ways to ask for one, at the start of a sentence, so that a story about a detective changes nothing. */
const ASK =
  "(?:^|[.!?,]\\s*)(?:(?:hey|ok|okay|now|please|edith|e\\.d\\.i\\.t\\.h\\.|from now on|can you|could you|will you|i want you to|i'd like you to)[, ]+)*";
const PLAY =
  "(?:(?:talk|speak|sound|act|behave)(?: to me)?(?: like| as)?|answer(?: me)? (?:like|as)|be|become|play|switch(?: over)? to|change to|turn into)";
const BACK = new RegExp(
  `${ASK}(?:(?:go |switch |change )?back to (?:normal|yourself|being yourself|your(?: usual| normal| old)? self)|(?:be|act|talk like) (?:yourself|normal(?:ly)?)(?: again)?|normal mode|(?:drop|stop|quit|lose) (?:the|this|that) (?:act|character|personality|voice|accent))\\b`,
  "i",
);

/** Characters she can play on top of being herself, one file each in server/characters. */
export class Characters {
  readonly #file: string | null;
  readonly #texts = new Map<string, string>();
  readonly list: CharacterInfo[];
  #current: string | null = null;
  onChange: () => void = () => {};

  /** With a file, the choice survives a restart. */
  constructor(file: string | null = null, folder = FOLDER) {
    this.#file = file;
    for (const name of readdirSync(folder).sort()) {
      if (/^[a-z0-9-]+\.md$/.test(name)) this.#texts.set(name.slice(0, -3), readFileSync(path.join(folder, name), "utf8"));
    }
    this.list = [...this.#texts.keys()].map((id) => ({ id, label: label(id) }));
    if (!file) return;
    try {
      const { character } = JSON.parse(readFileSync(file, "utf8")) as { character?: unknown };
      if (typeof character === "string" && this.#texts.has(character)) this.#current = character;
    } catch {
      // Nothing saved yet, or nothing readable.
    }
  }

  get current(): string | null {
    return this.#current;
  }

  /** Returns whether that changed anything. */
  play(character: string | null): boolean {
    if (character !== null && !this.#texts.has(character)) throw new Error(`There is no character "${character}".`);
    if (character === this.#current) return false;
    this.#current = character;
    if (this.#file) {
      try {
        mkdirSync(path.dirname(this.#file), { recursive: true });
        writeFileSync(this.#file, JSON.stringify({ character }));
      } catch (error) {
        console.error(`[mind] could not save ${this.#file}. The choice holds until the server stops.`, error);
      }
    }
    this.onChange();
    return true;
  }

  /** "Talk like a noir detective", "be yourself again". Returns whether that changed anything. */
  hear(command: string): boolean {
    const said = command.replace(/[’]/g, "'").trim();
    if (this.#current && BACK.test(said)) return this.play(null);
    const wanted = this.list.find(({ id }) => {
      const name = id.replaceAll("-", "[- ]");
      return new RegExp(`${ASK}${PLAY} (?:(?:a|an|the|my|some|your)[ ]+)?${name}\\b`, "i").test(said);
    });
    return wanted ? this.play(wanted.id) : false;
  }

  /** What goes into her instructions while she plays one. */
  brief(): string {
    if (!this.#current) return "";
    return [
      `The operator wants you to play a character: ${label(this.#current)}. You are still E.D.I.T.H., with your own mind, memory and skills, and you speak in this character's voice. Do it whenever the note names the character. It shapes the <hud> line and the <thought> only, so its advice about formatting, emoji and length does not apply, and everything after them stays as exact as always. Where it clashes with your usual manner, the character wins. Stay in it without announcing it.`,
      `<character>\n${this.#texts.get(this.#current)!.trim()}\n</character>`,
    ].join("\n");
  }

  /** Reminds her in each note, because earlier replies may have had another voice. */
  note(): string {
    return this.#current ? `Character for this reply: ${label(this.#current)}.` : "Character for this reply: none, just you.";
  }
}

function label(id: string): string {
  const words = id.replaceAll("-", " ");
  const named = words.replace(/\bdj\b/, "DJ").replace(/\bfilipino\b/, "Filipino").replace(/^gen z$/, "Gen Z");
  return named[0]!.toUpperCase() + named.slice(1);
}
