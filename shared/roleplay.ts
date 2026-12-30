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

const YOUNG = [
  /\b(?:[1-9]|1[0-7])[\s-]*(?:years?|yrs?)[\s-]*old\b/i,
  /\b(?:[1-9]|1[0-7])[\s-]*y\/?o\b/i,
  /\bage[ds]?\s*(?:is|of|[:=])?\s*(?:[1-9]|1[0-7])\b(?!\s*(?:\+|years? (?:of|ago)))/i,
  /\b(?:lolis?|lolicon|shotas?|shotacon|schoolgirls?|schoolboys?|preteens?|toddlers?)\b/i,
  /\b(?:i'?m|i am|she'?s|she is|he'?s|he is|you'?re|you are)\s+(?:only\s+|just\s+)?(?:a\s+)?(?:minor|underage|child|teen(?:ager)?)\b/i,
];
/** Whether a text brings a minor into the scene. This feature is for adults only, so it stops there. */
export const namesMinor = (text: string): boolean => YOUNG.some((pattern) => pattern.test(text));
