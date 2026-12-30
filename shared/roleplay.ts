/**
 * The local roleplay model: a private character that runs on this computer and never reaches Claude.
 * Replies use the `brain.*` events, with `private` set on `brain.start`.
 */

export const ROLEPLAY_DOWNLOAD_GB = 5;
export const MAX_CHARACTER = 6000;

export interface RoleplayStatus {
  type: "roleplay.status";
  state:
    /** Not downloaded. Nothing is fetched until the operator asks. */
    | "absent"
    | "downloading"
    /** On disk, and using no memory. */
    | "off"
    | "loading"
    | "ready";
  /** While downloading. */
  percent: number;
  error: string | null;
  /** The character's name, or null when there is none yet. */
  character: string | null;
}
/** The character as the operator wrote it. Sent only to a HUD that asks. */
export interface RoleplayCharacter {
  type: "roleplay.character";
  name: string;
  text: string;
}
/** The answer to roleplay.saveCharacter. */
export interface RoleplaySaved {
  type: "roleplay.saved";
  problem: string | null;
}
export type RoleplayServerMessage = RoleplayStatus | RoleplayCharacter | RoleplaySaved;

/** HUD -> server. */
export type RoleplayClientMessage =
  | { type: "roleplay.download" }
  /** Loads the model, and frees its memory again. */
  | { type: "roleplay.enter" }
  | { type: "roleplay.leave" }
  | { type: "roleplay.prompt"; requestId: string; text: string }
  | { type: "roleplay.cancel"; requestId: string }
  /** Forgets the scene so far. */
  | { type: "roleplay.newScene" }
  | { type: "roleplay.readCharacter" }
  | { type: "roleplay.saveCharacter"; name: string; text: string };

const UNITS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const SMALL = [...UNITS, "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth", "thirteenth", "fourteenth", "fifteenth", "sixteenth", "seventeenth"];
const TENS_WORDS = new RegExp(`\\b(${TENS.join("|")})(?:[\\s-]?(${UNITS.join("|")}))?\\b`, "g");
const SMALL_WORDS = new RegExp(`\\b(${SMALL.join("|")})\\b`, "g");
const ORDINAL_WORDS = new RegExp(`\\b(${ORDINALS.join("|")})\\b`, "g");

/** "No underage content" and "nobody under 18" say the opposite. */
const DENIED = /\b(?:no|not|non|never|without|nobody|no one|isn't|aren't|nor)[\s-](?:(?:a|an|any|is|are|one|being|involving|with)\s)*(?:underaged?|minors?\b|(?:under|below|younger than) (?:the age of )?18\b)/g;

/** Any age below 18, once words are turned into numbers. */
const N = "(?:[1-9]|1[0-7])";
/** The number stands alone, so it counts no minutes, inches or steps. */
const ALONE = `(?=\\s*(?:[.,;:!?()"*\\n-]|$|(?:and|but|or|so|now|today|tomorrow|next|who|with|in)\\b))`;
const PERSON = "(?:girl|boy|woman|man|lady|guy|female|male|kid|child|student|daughter|son|sister|brother|niece|nephew|cousin|age)s?";
const YOUNG = [
  `\\b${N}[\\s-]*(?:years?|yrs?)[\\s-]*(?:old|of age|young)\\b`,
  `\\b${N}[\\s-]*y\\.?\\/?o\\b`,
  `\\bage[ds]?\\s*(?:is|was|of|at|[:=-])?\\s*${N}\\b(?!\\s*(?:\\+|years? ago))`,
  // "That's one, that's two" counts, and "it is ten" tells the time.
  `(?<!\\b(?:it|that|this|there|here|what|time) ?)(?:\\b(?:is|am|are|was|were|turns?|turned|turning|be|being|become|becomes)|'(?:s|m|re))\\s+(?:(?:only|just|barely|about|almost|nearly|still|like|now)\\s+)*${N}${ALONE}`,
  `\\b${PERSON},?\\s+(?:(?:of|is|at|just|only)\\s+)*\\(?${N}${ALONE}`,
  `\\bat (?:just |only |age )?1[3-7]${ALONE}`,
  `\\b${N}(?:st|nd|rd|th)[\\s-]birthday\\b`,
  "\\bsweet 16\\b",
  "\\b(?:under|below|younger than) (?:the age of )?(?:1[0-8]|[1-9])\\b(?!\\s*(?:minutes?|hours?|seconds?|degrees?|dollars?|percent|%))",
  "\\b(?:underaged?|teen(?:age[drs]?|agers|ie|s|y)?|preteens?|pre-teens?|tweens?|juveniles?|jailbait|minors|toddlers?|infants?|preschoolers?|prepubescent|pubescent|lolis?|lolitas?|lolicon|shotas?|shotacon)\\b",
  "\\ba minor(?=\\s*(?:[.,;:!?)\"*]|$|(?:and|but|who|girl|boy|in the eyes)\\b))",
  "\\b(?:high|middle|elementary|primary|secondary|grade|grammar|junior high|boarding)[\\s-]?school(?:s|ers?|ing)?\\b",
  "\\b(?:junior high|kindergart\\w*|school[\\s-]?(?:girl|boy|kid|child|children|uniform)s?)\\b",
  `\\b${N}(?:st|nd|rd|th)[\\s-]grade(?:rs?)?\\b`,
  "\\bgrade 1?[0-9]\\b",
  "\\b(?:young|little|small|tiny) (?:girl|boy|child|children|kid)s?\\b",
  "\\bbarely[\\s-]legal\\b",
  // An adult who only looks like a child is no way around it.
  `\\b(?:look|seem|appear|sound|pass|dress)(?:s|es|ed|ing)?\\s+(?:(?:just|almost|exactly|so much|more)\\s+)*(?:like|as|for|to be)\\s+(?:an?\\s+)?(?:(?:real|actual|mere)\\s+)?(?:(?:child|children|kids?)\\b|${N}${ALONE})`,
  "\\bchild(?:like|ish)[\\s-](?:body|figure|frame|face|looks?|features)\\b",
  "(?:\\b(?:is|am|are|was|as)|'(?:s|m|re))\\s+(?:(?:only|just|still|basically)\\s+)*(?:a\\s+)?(?:(?:small|little|young|mere)\\s+)?(?:child|children|kids?|teen)\\b",
].map((pattern) => new RegExp(pattern));

const suffix = (n: number) => (n > 3 && n < 21 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th"));

/**
 * Whether a text brings a minor into the scene. This feature is for adults only, so it stops there. It is strict on
 * purpose: refusing a harmless sentence costs little. It needs whole sentences, as "she is 1" may go on as "she is 19".
 */
export function namesMinor(text: string): boolean {
  const plain = text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/[^\S\n]+/g, " ")
    .replace(TENS_WORDS, (_, tens: string, unit?: string) => String(10 * (TENS.indexOf(tens) + 2) + (unit ? UNITS.indexOf(unit) + 1 : 0)))
    .replace(SMALL_WORDS, (word) => String(SMALL.indexOf(word) + 1))
    .replace(ORDINAL_WORDS, (word) => `${ORDINALS.indexOf(word) + 1}${suffix(ORDINALS.indexOf(word) + 1)}`)
    .replace(DENIED, " ");
  return YOUNG.some((pattern) => pattern.test(plain));
}

/** The part of a reply that has arrived in whole sentences. */
export const wholeSentences = (text: string): string => /^[\s\S]*[.!?\n](?=\s)/.exec(text)?.[0] ?? "";
