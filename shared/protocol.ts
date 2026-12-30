/**
 * Messages on the /ws socket. Each one is a flat JSON object with a `type`
 * of the form "<area>.<name>". Areas owned by other modules ("gate",
 * "drone", "telemetry") keep their types in their own files here.
 */

import type { Mood, MoodMessage, Persona } from "./mood.ts";
import type { Tier } from "./routing.ts";

export type LinkState =
  /** Signed in with a claude.ai account. Prompts will run. */
  | "ready"
  /** The `claude` executable was not found. */
  | "cli_missing"
  /** Found, but nobody is signed in. */
  | "logged_out"
  /** Signed in with something other than a claude.ai login, such as an API key. Prompts are refused. */
  | "wrong_auth"
  /** `claude` ran but did not answer in a way we understand. */
  | "cli_error";

export interface LinkStatus {
  state: LinkState;
  cliVersion: string | null;
  /** `authMethod` as reported by `claude auth status`. */
  authMethod: string | null;
  /** Text for the warning banner, or null when ready. */
  banner: string | null;
  /** One sentence that explains the banner, or null when ready. */
  detail: string | null;
}

export type BrainErrorCode =
  | "not_ready"
  | "busy"
  | "bad_request"
  | "cancelled"
  /** The CLI picked up an API key or other credential, so the run was stopped. */
  | "wrong_auth"
  /** The login works, but `claude -p` ignored it: this CLI version probably defaults to bare mode. */
  | "bare_mode"
  /** Claude Code printed nothing for too long. */
  | "timeout"
  | "failed";

// HUD -> server

export interface BrainPrompt {
  type: "brain.prompt";
  /** Chosen by the HUD and repeated on every event of this run. */
  requestId: string;
  text: string;
  /** Resume this session. Wins over `continueLatest`. */
  sessionId?: string;
  /** Go on with E.D.I.T.H.'s conversation, also after a restart. Without it, a new conversation starts. */
  continueLatest?: boolean;
  /** The model picked on the HUD. Without it the server chooses one. */
  tier?: Tier;
  /** Let Haiku decide when the wording does not make the choice clear. */
  classify?: boolean;
  /** A camera or screen frame to look at together with the text. */
  frame?: VisionFrame;
  /** Ids of files uploaded to /api/attachments, see attachments.ts. */
  attachments?: string[];
  /** How she is on the screen now, so that she can joke about it. */
  body?: Body;
}
export const BODIES = ["core", "avatar"] as const;
export type Body = (typeof BODIES)[number];
export interface VisionFrame {
  mediaType: "image/jpeg" | "image/png" | "image/webp";
  /** Base64, without the "data:...;base64," part. At most MAX_FRAME_LENGTH characters. */
  data: string;
}
/** The spec asks for frames up to 1280 pixels wide, which stay far below this. */
export const MAX_FRAME_LENGTH = 5_000_000;
export interface BrainCancel {
  type: "brain.cancel";
  requestId: string;
}
export interface StatusRefresh {
  type: "status.refresh";
}
export type CoreClientMessage = BrainPrompt | BrainCancel | StatusRefresh;

// Server -> HUD

/** First message on every connection. */
export interface Hello {
  type: "hello";
  operatorName: string;
  status: LinkStatus;
  /** A run already in progress, if any. */
  activeRequestId: string | null;
}
export interface StatusChanged {
  type: "status";
  status: LinkStatus;
}
export interface BrainStart {
  type: "brain.start";
  requestId: string;
  prompt: string;
  /** How this reply is written. Turning the personality off does not change a reply that has begun. */
  persona: Persona;
  /** From the local roleplay model. Claude never sees it. */
  private?: true;
}
/** Which model answers, and why. Comes right after brain.start. */
export interface BrainRoute {
  type: "brain.route";
  requestId: string;
  tier: Tier;
  model: string;
  effort: string;
  reason: string;
}
export interface BrainSession {
  type: "brain.session";
  requestId: string;
  sessionId: string;
  model: string | null;
}
/** Raw text as it streams. It can contain <mood> tags, <hud>...</hud> and <thought>...</thought> blocks, possibly split between deltas. */
export interface BrainDelta {
  type: "brain.delta";
  requestId: string;
  text: string;
}
export interface BrainTool {
  type: "brain.tool";
  requestId: string;
  toolUseId: string;
  name: string;
  /** Short description of what the tool acts on: a path, command or pattern. */
  target: string;
}
export interface BrainToolResult {
  type: "brain.toolResult";
  requestId: string;
  toolUseId: string;
  isError: boolean;
}
export interface BrainRetry {
  type: "brain.retry";
  requestId: string;
  attempt: number;
  maxRetries: number;
  reason: string;
}
/** The run finished. Exactly one of brain.result and brain.error ends each run. */
export interface BrainResult {
  type: "brain.result";
  requestId: string;
  sessionId: string;
  /** Lines to speak and show as subtitles, taken from <hud> blocks. */
  hud: string | null;
  /** How to say it. Not set while the personality is off. */
  mood?: Mood;
  /** Her inner monologue, for the HUD to show and never to speak. Not set while the personality is off. */
  thought?: string;
  /** The answer in Markdown, without the <mood>, <hud> and <thought> blocks. */
  text: string;
  /** Tool calls that were refused because nobody could approve them. */
  denied: { name: string; target: string }[];
  durationMs: number;
}
export interface BrainError {
  type: "brain.error";
  requestId: string;
  code: BrainErrorCode;
  message: string;
}
/** A message from this HUD could not be handled. Sent only to the HUD that sent it. */
export interface ProtocolError {
  type: "error";
  message: string;
}
/** Files that changed in Claude's working folder, for the Intel Feed. Sent at most 4 times a second. */
export interface FilesChanged {
  type: "files.changed";
  /** Paths are relative to the working folder and use forward slashes. */
  changes: { kind: "added" | "changed" | "removed"; path: string }[];
  /** How many further changes were left out of this message. */
  omitted: number;
}
/** A whole <hud> block arrived, so it can be spoken before the reply is finished. A later one replaces it. */
export interface BrainHud {
  type: "brain.hud";
  requestId: string;
  hud: string;
  /** The same line for the voice, if it has sounds in it such as "[sigh]". */
  spoken?: string;
  /** How to say it. Not set while the personality is off. */
  mood?: Mood;
}
/** Her inner monologue arrived, after the <hud> block it belongs to. Shown, never spoken. */
export interface BrainThought {
  type: "brain.thought";
  requestId: string;
  thought: string;
}
/** Where the time of a finished run went, as one line to read or send to someone. */
export interface BrainTiming {
  type: "brain.timing";
  requestId: string;
  line: string;
}
export type BrainEvent =
  | BrainHud
  | BrainThought
  | BrainTiming
  | BrainStart
  | BrainRoute
  | BrainSession
  | BrainDelta
  | BrainTool
  | BrainToolResult
  | BrainRetry
  | BrainResult
  | BrainError;
export type CoreServerMessage = Hello | StatusChanged | BrainEvent | MoodMessage | FilesChanged | ProtocolError;
