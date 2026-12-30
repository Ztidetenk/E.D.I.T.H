/** What E.D.I.T.H. remembers about the operator for good, and the character she plays. */

export interface Fact {
  id: number;
  text: string;
  /** Milliseconds since 1970. */
  at: number;
}

export interface CharacterInfo {
  /** The name of its file, such as "noir-detective". */
  id: string;
  /** For people, such as "Noir detective". */
  label: string;
}

// Server -> HUD

/** To each new HUD and after every change. */
export interface MindUpdate {
  type: "mind.update";
  facts: Fact[];
  characters: CharacterInfo[];
  /** The one she plays, or null for herself. */
  character: string | null;
}
/** She kept or dropped something by herself, for the Intel Feed. */
export interface MindNote {
  type: "mind.note";
  kind: "remembered" | "forgot";
  text: string;
}
export type MindServerMessage = MindUpdate | MindNote;

// HUD -> server

export interface MindRemember {
  type: "mind.remember";
  text: string;
}
export interface MindForget {
  type: "mind.forget";
  id: number;
}
export interface MindCharacter {
  type: "mind.character";
  character: string | null;
}
export type MindClientMessage = MindRemember | MindForget | MindCharacter;

export const MAX_FACT = 300;

const TAG = /(?<![`"'])<(remember|forget)>([^<]*)<\/\1>[ \t]*\n?/gi;
/** One that has not closed yet, or never will. */
const OPEN_TAG = /(?<![`"'])<(?:remember|forget)>[^<\n]*(?:<\/?\w*)?$/i;
const CODE = /(```[\s\S]*?(?:```|$))/;

/** Takes the <remember> and <forget> tags out of a reply. Code keeps what looks like one. */
export function takeMemories(reply: string): { remember: string[]; forget: number[]; text: string } {
  const remember: string[] = [];
  const forget: number[] = [];
  const text = reply
    .split(CODE)
    .map((part, i) => {
      if (i % 2) return part;
      return part
        .replace(TAG, (_, kind: string, content: string) => {
          const value = content.replace(/\s+/g, " ").trim();
          if (kind.toLowerCase() === "remember") {
            if (value) remember.push(value);
          } else {
            const id = Number(value.replace(/^#/, ""));
            if (Number.isInteger(id) && id > 0) forget.push(id);
          }
          return "";
        })
        .replace(OPEN_TAG, "");
    })
    .join("");
  return { remember, forget, text };
}
