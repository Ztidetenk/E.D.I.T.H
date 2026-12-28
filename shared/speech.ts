/** E.D.I.T.H.'s natural voices. They are made on this machine, by the server. */

export const NATURAL_VOICES = [
  { id: "velvet", name: "Velvet", detail: "low and soft" },
  { id: "bella", name: "Bella", detail: "American" },
  { id: "heart", name: "Heart", detail: "American" },
  { id: "nicole", name: "Nicole", detail: "low and slow" },
  { id: "emma", name: "Emma", detail: "British" },
] as const;
export type NaturalVoiceId = (typeof NATURAL_VOICES)[number]["id"];

export const VOICE_DOWNLOAD_MB = 330;

export type SpeechStatus =
  /** The voice model has not been downloaded. Nothing is fetched until the operator asks. */
  | { state: "absent"; error: string | null }
  | { state: "downloading"; percent: number }
  /** On disk and being read into memory. */
  | { state: "loading" }
  | { state: "ready" };

export interface SpeechStatusMessage {
  type: "speech.status";
  status: SpeechStatus;
}
/** HUD -> server. Audio itself comes from POST /api/speech, which takes { text, voice } and returns a WAV file. */
export interface SpeechDownload {
  type: "speech.download";
}
