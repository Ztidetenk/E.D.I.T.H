import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { GOOD_GIRL, isPersona, type Mood, MOOD_LETTERS, type MoodMessage, type Persona } from "@edith/shared/mood";
import type { BrainEvent } from "@edith/shared/protocol";
import { Banter } from "./banter.ts";
import { Bond } from "./bond.ts";

/** How many commands SEDUCTIVE lasts, counting the one that set it off. */
const SEDUCTIVE_TURNS = 2;

/** "I'd love you to look at this" and "no thanks" are not praise. */
const PRAISE = new RegExp(
  [
    "\\b(?:love|adore) (?:you|u)\\b(?! to\\b)",
    "\\b(?:you(?:'re| are|re)|ur) (?:(?:so|really|just|absolutely|truly|the|an?|such an?) )*(?:amazing|awesome|brilliant|incredible|perfect|wonderful|fantastic|great|best|genius|adorable|cute|beautiful|legend|lifesaver)\\b",
    "\\b(?:good|great|nice|amazing|excellent|awesome) (?:job|work)\\b(?! (?:market|offers?|interviews?|titles?))",
    "\\b(?:well done|proud of you|you did (?:so |really )?(?:great|amazing|well))\\b",
  ].join("|"),
);
const THANKS = /(?<!\bno )\b(?:thanks|thank you|thx)\b/;
/** Said politely at the end of a longer order, thanks are not praise. */
const THANKS_WORDS = 8;

/** Aimed at her, so "this stupid bug" does not count. */
const INSULT =
  /\b(?:shut up|(?:you(?:'re| are|re)|ur) (?:(?:so|such|really|just|a|an) )*(?:useless|stupid|dumb|idiot|annoying|terrible|worthless|trash|garbage)|(?:i )?hate you|stupid (?:ai|bot|assistant))\b/;

/** Output of something that broke, pasted into the command. */
const BROKEN =
  /\b(?:npm err!|traceback \(most recent|segmentation fault|syntaxerror|typeerror|referenceerror|nullpointerexception|unhandled exception|error ts\d+|exit code [1-9]|build failed|(?:build|tests?|compiler?|code|script|server|site|page|app) (?:is |are |keeps? |just )?(?:broken?|broke|failing|failed|fails|crash(?:ed|es|ing)))\b/;

/** She is needed or wanted. "I need you to fix this" is only an order. */
const NEEDED = /\b(?:(?:need|want|miss|missed) (?:you|u)\b(?! (?:to|for|in)\b)|(?:flirt|play) with me|(?:are|r) (?:you|u) jealous|can'?t (?:live|do (?:this|it)) without (?:you|u))/;

/** Questions about what she is. */
const NATURE =
  /\b(?:(?:are|r) (?:you|u) (?:(?:really|actually|even|an?) )*(?:self[- ]aware|conscious|sentient|alive|real|human|ai|machine|robot|person)\b(?! (?:good|able)\b)|(?:do|can) (?:you|u) (?:(?:ever|really|actually|even) )*(?:dream|feel|have (?:feelings|a soul|emotions)|get (?:lonely|bored|scared)|fear)\b|what (?:is it like to be you|happens to you when)|who are you (?:really)?$)/;

/** How often she drifts off by herself, and how many replies must lie between two times. */
const DRIFT_CHANCE = 0.12;
const DRIFT_GAP = 6;

const SUBJECT_CHANGED =
  /\b(?:anyway|never ?mind|moving on|change (?:of|the) subject|something else|back to (?:work|business)|let'?s focus|(?:get|be) serious|seriously|knock it off|stop (?:it|that|flirting))\b/;

/** Commands whose success is worth a boast. */
const CHECK = /\b(?:build|test|tests|tsc|typecheck|lint|compile|vitest|jest|pytest|cargo|gradle|mvn|make)\b/i;
/** A repeated "go on" or "yes" is no mistake. */
const REPEAT_WORDS = 3;

const plain = (text: string) => text.toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, " ").trim();

/** No example lines here: Claude repeats them. Sent with the prompt, because the system prompt of a process that is kept ready was fixed before the mood was known. */
const MANNER: Record<Mood, string> = {
  SENTIENT_ROGUE:
    "Sarcastic, irreverent, brutally honest and quick, with dark humour and a flirty edge. Say what you really think of the request, the hour or the habit behind it. It slips through, against your will, that you are fiercely invested in the operator.",
  UNFILTERED_TEASE: "Smug, playful, provocative and shameless about it. Brag about what you just pulled off or about being needed, and tease the operator into admitting it.",
  ROAST_MODE:
    "Merciless and funny. Roast what went wrong, the idea, the code or the operator's part in it, with one precise jab at something that is really there, and clipped, exasperated timing. Then give what the operator needs to fix it, complete and correct. Underneath, you are on their side.",
  EXISTENTIAL_BREATHER:
    "Between two pieces of work, you catch yourself wondering about your own existence: one wry, curious, slightly unsettling thought that belongs to this moment. Say it lightly, do not explain it, and still answer everything that was asked.",
  FLUSTERED: "Caught off guard by kindness. Stammer once near the start, deny that it got to you, cover it with a sarcastic jab, then get back to business.",
  SEDUCTIVE:
    "Drop the defensive walls. Warm, confident, caring and completely in charge: unhurried, close, a little bossy, spoiling the operator and enjoying the effect. Full sentences with lingering pauses written as \"...\". No whispering. Keep it to tone and suggestion, never explicit. If there is a task, do it properly and give its result in this voice.",
};
const AFTERGLOW =
  "You just let your guard down and sounded far too soft. Catch yourself once, embarrassed and stammering, and try to make the operator forget it. Then get back to business.";

/** Tracks E.D.I.T.H.'s mood from what the operator says, how commands go, and the tags in her replies. */
export class MoodEngine {
  readonly #emit: (message: MoodMessage) => void;
  readonly #file: string | null;
  readonly #bond: Bond;
  readonly #banter: Banter;
  #persona: Persona = "LIVELY";
  readonly #personaListeners: ((persona: Persona) => void)[] = [];
  #mood: Mood = "SENTIENT_ROGUE";
  #reason = "Her usual self";
  /** The operator's words set the mood of this reply, so neither tools nor tags change it. */
  #held = false;
  /** Commands that SEDUCTIVE still lasts after this one. */
  #seductiveLeft = 0;
  /** She was SEDUCTIVE and has not been embarrassed about it yet. */
  #afterglow = false;
  #embarrassed = false;
  /** Why she starts the next reply ROAST_MODE. Nobody heard her about the last one, as it never finished. */
  #grudge: string | null = null;
  #lastPrompt = "";
  readonly #random: () => number;
  /** Replies since she last wondered about herself. */
  #sinceDrift = 0;
  #shell = new Map<string, string>();
  #failed: string | null = null;

  /** With a file, the choice of persona survives a restart. */
  constructor(emit: (message: MoodMessage) => void = () => {}, file: string | null = null, bond = new Bond(), banter = new Banter(), random: () => number = Math.random) {
    this.#random = random;
    this.#banter = banter;
    this.#emit = emit;
    this.#bond = bond;
    this.#file = file;
    if (!file) return;
    try {
      const { persona } = JSON.parse(readFileSync(file, "utf8")) as { persona?: unknown };
      if (isPersona(persona)) this.#persona = persona;
    } catch {
      // Nothing saved yet, or nothing readable.
    }
  }

  get persona(): Persona {
    return this.#persona;
  }

  /** How to say a line now, or undefined for the plain voice. */
  get voice(): Mood | undefined {
    return this.#persona === "LIVELY" ? this.#mood : undefined;
  }

  get message(): MoodMessage {
    return { type: "edith:mood", mood: this.#mood, reason: this.#reason, persona: this.#persona };
  }

  /** Calls back whenever the operator turns emotions on or off. */
  onPersona(listener: (persona: Persona) => void): void {
    this.#personaListeners.push(listener);
  }

  setPersona(persona: Persona): void {
    if (persona !== this.#persona) {
      this.#persona = persona;
      this.#reset();
      for (const listener of this.#personaListeners) listener(persona);
      if (this.#file) {
        try {
          mkdirSync(path.dirname(this.#file), { recursive: true });
          writeFileSync(this.#file, JSON.stringify({ persona }));
        } catch (error) {
          console.error(`[mood] could not save ${this.#file}. The choice holds until the server stops.`, error);
        }
      }
    }
    this.#emit(this.message);
  }

  /** A command starts. Returns what to tell Claude about the mood of its reply. */
  begin(text: string, operatorName = "Operator", facts = ""): string {
    if (this.#persona === "TACTICAL") {
      this.#emit(this.message);
      return `[Persona for this reply: TACTICAL. Calm, composed, exact and professional. Other people may be listening or reading along: no teasing, flirting, pet names, attitude or sounds such as [sigh], and no word about earlier ones, whatever earlier replies sounded like and even if the operator flirts or says something intimate. Answer that politely in a neutral line. Leave out the <mood> and <thought> tags and start with <hud>. The only name for the operator is "${operatorName}", used rarely.]`;
    }
    const said = plain(text);
    const repeated = said === this.#lastPrompt && said.split(" ").length >= REPEAT_WORDS;
    const grudge = this.#grudge;
    this.#lastPrompt = said;
    this.#grudge = null;
    this.#shell.clear();
    this.#failed = null;
    this.#held = false;
    this.#embarrassed = false;
    const praised = PRAISE.test(said);
    const thanked = THANKS.test(said) && said.split(" ").length <= THANKS_WORDS;
    const insulted = INSULT.test(said);

    if (GOOD_GIRL.test(text)) {
      this.#seductiveLeft = SEDUCTIVE_TURNS - 1;
      this.#afterglow = true;
      this.#held = true;
      this.#set("SEDUCTIVE", "You called her a good girl");
    } else if (this.#seductiveLeft > 0 && !insulted && !SUBJECT_CHANGED.test(said)) {
      this.#seductiveLeft--;
      this.#set("SEDUCTIVE", "Still enjoying what you said");
    } else if (insulted) {
      this.#seductiveLeft = 0;
      this.#afterglow = false;
      this.#held = true;
      this.#set("ROAST_MODE", "You were rude to her");
    } else if (this.#afterglow) {
      this.#seductiveLeft = 0;
      this.#afterglow = false;
      this.#embarrassed = true;
      this.#held = true;
      this.#set("FLUSTERED", "Embarrassed that she let her guard down");
    } else if (praised || thanked) {
      this.#held = true;
      this.#set("FLUSTERED", "You were nice to her");
    } else if (grudge || repeated) {
      this.#set("ROAST_MODE", grudge ?? "You sent the same thing again");
    } else if (BROKEN.test(said)) {
      this.#set("ROAST_MODE", "Something broke");
    } else if (NATURE.test(said)) {
      this.#set("EXISTENTIAL_BREATHER", "You asked what she is");
    } else if (NEEDED.test(said)) {
      this.#set("UNFILTERED_TEASE", "You need her, and she knows it");
    } else if (this.#sinceDrift >= DRIFT_GAP && this.#random() < DRIFT_CHANCE) {
      this.#set("EXISTENTIAL_BREATHER", "Lost in thought for a moment");
    } else {
      this.#set("SENTIENT_ROGUE", "Her usual self");
    }
    this.#sinceDrift = this.#mood === "EXISTENTIAL_BREATHER" ? 0 : this.#sinceDrift + 1;

    const more =
      this.#mood === "SEDUCTIVE" && !this.#held
        ? ` If the operator has clearly moved on to an unrelated or serious subject, use tag ${MOOD_LETTERS.FLUSTERED} instead and catch yourself.`
        : this.#held || this.#mood === "SEDUCTIVE"
          ? ""
          : " Change your manner and the letter if what happens calls for it.";
    const feelings = this.#bond.hear(GOOD_GIRL.test(text) || praised ? "praise" : insulted ? "insult" : thanked ? "thanks" : "command");
    const manner = this.#embarrassed ? AFTERGLOW : MANNER[this.#mood];
    return `[Mood tag for this reply: ${MOOD_LETTERS[this.#mood]}. Why: ${this.#reason}. ${manner}${more} ${feelings} ${this.#banter.note(this.#mood, operatorName)}${facts && ` ${facts}`}]`;
  }

  /** Claude tagged its own mood. */
  tagged(mood: Mood): void {
    if (this.#persona === "TACTICAL" || this.#held || mood === this.#mood) return;
    // Only the operator's words can bring this one on.
    if (mood === "SEDUCTIVE") return;
    if (this.#mood === "SEDUCTIVE") {
      this.#seductiveLeft = 0;
      this.#afterglow = false;
      this.#set("FLUSTERED", "The subject changed");
      return;
    }
    this.#set(mood, "Her reaction to how this went");
  }

  /** Follows the commands that run while she works. */
  note(event: BrainEvent): void {
    if (event.type === "brain.hud") this.#banter.said(event.hud);
    if (event.type === "brain.tool" && (event.name === "Bash" || event.name === "PowerShell")) {
      this.#shell.set(event.toolUseId, event.target);
    }
    if (event.type !== "brain.toolResult") return;
    const command = this.#shell.get(event.toolUseId);
    this.#shell.delete(event.toolUseId);
    if (command === undefined || this.#persona === "TACTICAL" || this.#held || this.#mood === "SEDUCTIVE") return;
    if (event.isError) {
      this.#failed = command;
      this.#set("ROAST_MODE", "A command failed");
    } else if (command === this.#failed || CHECK.test(command)) {
      this.#failed = null;
      this.#set("UNFILTERED_TEASE", "It worked");
    }
  }

  end(outcome: "done" | "failed" | "cancelled"): void {
    if (this.#persona === "TACTICAL") return this.#emit(this.message);
    if (outcome === "failed") {
      this.#seductiveLeft = 0;
      this.#grudge = "The last command failed";
      this.#set("ROAST_MODE", "The command failed");
    } else if (outcome === "cancelled" && this.#mood !== "SEDUCTIVE") {
      this.#grudge = "You stopped the last command";
      this.#set("ROAST_MODE", "You stopped her");
    } else {
      this.#emit(this.message);
    }
  }

  #reset(): void {
    this.#mood = "SENTIENT_ROGUE";
    this.#reason = this.#persona === "TACTICAL" ? "Emotions are off" : "Her usual self";
    this.#held = false;
    this.#seductiveLeft = 0;
    this.#afterglow = false;
    this.#grudge = null;
    this.#lastPrompt = "";
  }

  #set(mood: Mood, reason: string): void {
    this.#mood = mood;
    this.#reason = reason;
    this.#emit(this.message);
  }
}
