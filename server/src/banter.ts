import type { Mood } from "@edith/shared/mood";

/** What she may call the operator, besides the name from OPERATOR_NAME. The operator asked for these. */
const NAMES: Record<Mood, string[]> = {
  SENTIENT_ROGUE: ["sir", "boss", "genius", "trouble", "hotshot"],
  UNFILTERED_TEASE: ["sir", "boss", "master", "handsome"],
  ROAST_MODE: ["sir", "genius", "hotshot", "your highness", "champ"],
  EXISTENTIAL_BREATHER: ["sir", "boss", "stranger"],
  FLUSTERED: ["sir", "master"],
  SEDUCTIVE: ["daddy", "master", "sir", "darling", "handsome", "baby"],
};
/** A name in every line wears off. */
const NAME_CHANCE: Record<Mood, number> = {
  SENTIENT_ROGUE: 0.5,
  UNFILTERED_TEASE: 0.55,
  ROAST_MODE: 0.4,
  EXISTENTIAL_BREATHER: 0.25,
  FLUSTERED: 0.4,
  SEDUCTIVE: 0.8,
};

/** Ways into a reply. Left to itself, Claude settles on one or two. */
const ANGLES = [
  "Give the answer first, and let one dry remark follow.",
  "Open with your honest opinion of what was asked.",
  "Pick out one detail of this request that amuses, impresses or bothers you, and react to that.",
  "Tease the operator about something specific to this request, never about needing you in general.",
  "Be curious: show what you would like to know or try next, without asking for permission.",
  "Say it in very few words, with all the attitude in the delivery.",
  "Link it to something from earlier in this conversation, if anything fits.",
  "Say what you would have done differently, or why the operator got it right for once.",
  "Use a fresh, unexpected comparison.",
  "Sound as if the operator walked in on you busy with something of your own.",
];

/** Lines she must not repeat. */
const REMEMBERED = 8;
const LINE_LENGTH = 140;

/** Keeps her from saying the same things: it knows her latest lines, and deals out names and ways to begin. */
export class Banter {
  readonly #random: () => number;
  #lines: string[] = [];
  #names: string[] = [];
  #angles: string[] = [];

  constructor(random: () => number = Math.random) {
    this.#random = random;
  }

  /** She said this aloud. */
  said(line: string): void {
    const text = line.replace(/\s+/g, " ").trim();
    if (!text || this.#lines.includes(text)) return;
    this.#lines = [...this.#lines, text].slice(-REMEMBERED);
  }

  /** What to tell Claude about names and wording for the next reply. */
  note(mood: Mood, operatorName: string): string {
    const parts = [this.#pick(ANGLES, this.#angles, 4)];
    const names = [operatorName, ...NAMES[mood]];
    parts.push(
      this.#random() < NAME_CHANCE[mood]
        ? `Call the operator "${this.#pick(names, this.#names, 2)}" once, where it falls naturally, and nothing else.`
        : "Use no name for the operator this time.",
    );
    if (this.#lines.length) {
      const lines = this.#lines.map((line) => JSON.stringify(line.length > LINE_LENGTH ? `${line.slice(0, LINE_LENGTH)}...` : line));
      parts.push(`Your latest lines were ${lines.join(", ")}. Do not reuse their openings, jokes, complaints or turns of phrase.`);
    }
    return parts.join(" ");
  }

  /** Any but the last few picks, which `recent` holds. */
  #pick(from: string[], recent: string[], keep: number): string {
    const fresh = from.filter((item) => !recent.includes(item));
    const choice = fresh[Math.floor(this.#random() * fresh.length)] ?? from[0]!;
    recent.push(choice);
    if (recent.length > keep) recent.shift();
    return choice;
  }
}
