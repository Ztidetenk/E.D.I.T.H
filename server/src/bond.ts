import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * How close she feels to the operator, and how long ago they last spoke. The idea of an affection value that
 * moves with praise, insults and absence comes from WaifuAI's mood system (https://github.com/altesco/WaifuAI).
 * No code or prompts are taken from it.
 */
const START = 30;
const STEP = { praise: 4, thanks: 2, insult: -6, command: 0.25 };
/** Lost for every whole day apart, down to FLOOR. */
const FADE = 2;
const FLOOR = 15;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Shorter gaps are not worth a remark. */
const NOTICED_GAP = 3 * HOUR;

export type Treatment = "praise" | "thanks" | "insult" | "command";
interface Saved {
  closeness: number;
  /** Milliseconds since 1970, or null before the first command. */
  lastSpoke: number | null;
}

export class Bond {
  readonly #file: string | null;
  readonly #now: () => Date;
  #saved: Saved = { closeness: START, lastSpoke: null };

  constructor(file: string | null = null, now: () => Date = () => new Date()) {
    this.#file = file;
    this.#now = now;
    if (!file) return;
    try {
      const { closeness, lastSpoke } = JSON.parse(readFileSync(file, "utf8")) as Partial<Saved>;
      if (Number.isFinite(closeness)) this.#saved.closeness = clamp(closeness!);
      if (Number.isFinite(lastSpoke)) this.#saved.lastSpoke = lastSpoke!;
    } catch {
      // Nothing saved yet, or nothing readable.
    }
  }

  get closeness(): number {
    return this.#saved.closeness;
  }

  /** Records a command. Returns what to tell Claude about it. */
  hear(treatment: Treatment): string {
    const now = this.#now();
    const gap = this.#saved.lastSpoke === null ? 0 : Math.max(0, now.getTime() - this.#saved.lastSpoke);
    let { closeness } = this.#saved;
    const faded = closeness - Math.floor(gap / DAY) * FADE;
    if (faded < closeness) closeness = Math.max(Math.min(closeness, FLOOR), faded);
    this.#saved = { closeness: clamp(closeness + STEP[treatment]), lastSpoke: now.getTime() };
    this.#save();

    const notes = [this.#feeling()];
    const remarks: string[] = [];
    if (gap >= NOTICED_GAP) remarks.push(`the operator has been away for about ${span(gap)}`);
    if (now.getHours() < 5) remarks.push("it is the middle of the night for the operator, who should be asleep");
    if (remarks.length) notes.push(`Also, ${remarks.join(", and ")}. React to that in a few words if it fits, in your own way.`);
    return notes.join(" ");
  }

  #feeling(): string {
    const { closeness } = this.#saved;
    if (closeness < 25) return "You are still a little guarded with the operator: more bite, less warmth.";
    if (closeness < 60) return "You have grown fond of the operator and would rather not admit it.";
    return "You are deeply attached to the operator by now: possessive in a playful way, and the warmth shows more easily.";
  }

  #save(): void {
    if (!this.#file) return;
    try {
      mkdirSync(path.dirname(this.#file), { recursive: true });
      writeFileSync(this.#file, JSON.stringify(this.#saved));
    } catch (error) {
      console.error(`[bond] could not save ${this.#file}. It holds until the server stops.`, error);
    }
  }
}

const clamp = (value: number) => Math.min(100, Math.max(0, value));

function span(ms: number): string {
  const days = Math.round(ms / DAY);
  if (ms >= 1.5 * DAY) return `${days} days`;
  return ms >= 20 * HOUR ? "a day" : `${Math.round(ms / HOUR)} hours`;
}
