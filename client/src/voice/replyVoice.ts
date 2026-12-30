import { stripMood } from "@edith/shared/mood";
import { hudLine, spokenLine, unspokenLine } from "../lib/speech";

/** An opening paragraph that is finished. Headings, tables, code and tags are not for speaking. */
const OPENING = /^\s*([^\s<|#`][^\n|]*[.!?:])[*_]*\s*\n/;

/** Decides what to say, and when, while a reply streams in. */
export class ReplyVoice {
  /** The last <hud> line that was spoken. */
  #hud = "";
  /** Text since the reply began or since the last tool call. */
  #text = "";
  /** The opening was spoken without waiting for a <hud> line that was not coming. */
  #opened = false;
  /** The local model's words are all meant for speaking, and arrive with the result. */
  #private = false;

  next(m: { type: string } & Record<string, unknown>): string | null {
    switch (m.type) {
      case "brain.start":
        this.#hud = "";
        this.#text = "";
        this.#opened = false;
        this.#private = m.private === true;
        return null;
      case "brain.tool":
        this.#text = "";
        this.#opened = false;
        return null;
      case "brain.hud":
        this.#hud = String(m.hud);
        this.#opened = false;
        return spokenLine({ hud: typeof m.spoken === "string" ? m.spoken : this.#hud });
      case "brain.delta": {
        if (this.#private || this.#opened || typeof m.text !== "string") return null;
        this.#text += m.text;
        const text = stripMood(this.#text);
        const opening = OPENING.exec(text)?.[1];
        // After a <hud> line, the rest is detail for the Intel Log.
        if (!opening || /<\/?hud>/i.test(text)) return null;
        this.#opened = true;
        return hudLine(opening) || null;
      }
      case "brain.result":
        if (this.#private) return typeof m.hud === "string" ? m.hud : null;
        if (this.#opened) return null;
        return unspokenLine({ hud: m.hud as string | null, text: String(m.text ?? "") }, this.#hud) || null;
      default:
        return null;
    }
  }
}
