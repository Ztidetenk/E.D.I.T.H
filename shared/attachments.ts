/** Files the operator attaches to a command. The HUD uploads them over /api/attachments and names them by id in brain.prompt. */

/** "file" is anything the HUD could not open as a picture, video or sound. Claude opens it with its tools. */
export type AttachmentKind = "image" | "video" | "audio" | "file";
const KINDS: AttachmentKind[] = ["image", "video", "audio", "file"];
export const isAttachmentKind = (value: unknown): value is AttachmentKind => KINDS.includes(value as AttachmentKind);

export const MAX_ATTACHMENTS = 10;
export const MAX_FILE_BYTES = 2 * 1024 ** 3;
/** One picture that Claude looks at. */
export const MAX_VIEW_BYTES = 3_500_000;
/** Sound travels as 16-bit mono at this rate, which is what the speech model expects. */
export const SOUND_RATE = 16_000;
/** Longer recordings are transcribed up to here. */
export const MAX_SOUND_SECONDS = 30 * 60;

/** How far the transcript of an attachment is. */
export interface AttachmentProgress {
  type: "attachment.progress";
  id: string;
  /** "download" fetches the speech model, once. */
  step: "download" | "listen";
  percent: number;
}

/** 75 becomes "1:15". */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const pad = (n: number) => String(n).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`;
}
