import { useSyncExternalStore } from "react";
import type { AllowedAction, AskLevel } from "@edith/shared/gate";
import type { AttachmentKind } from "@edith/shared/attachments";
import type { Mood, Persona } from "@edith/shared/mood";
import type { LinkStatus } from "@edith/shared/protocol";
import type { BrainRoute } from "@edith/shared/protocol";
import type { RoleplayStatus } from "@edith/shared/roleplay";
import { isTier, type Tier } from "@edith/shared/routing";
import type { TelemetryMessage } from "@edith/shared/telemetry";

export type Mode = "orbital" | "ar" | "screen";
export type Drawer = "intel" | "terminal" | null;
export type LinkState = "connecting" | "open" | "closed";

/** The characters that come with the HUD, and the operator's own file. */
export const CHARACTERS = ["ice", "midnight", "ember", "own"] as const;
export type Character = (typeof CHARACTERS)[number];

export interface Exchange {
  id: string;
  prompt: string;
  /** The files that went with it. */
  attachments?: { name: string; kind: AttachmentKind; thumb: string | null }[];
  text: string;
  /** The spoken line, once the server has separated it from the reply. */
  hud: string | null;
  /** Her inner monologue about it. Shown under the line, and never spoken or logged. */
  thought?: string;
  /** The mood of that line. */
  mood?: Mood;
  /** Whether the reply was written with her personality on. Not set for protocols. */
  persona?: Persona;
  /** From the local roleplay model. */
  private?: boolean;
  status: "running" | "done" | "error" | "cancelled";
  error?: string;
  /** Tool calls that did not run, because the operator said no or nobody answered. */
  denied?: { name: string; target: string }[];
  startedAt: number;
}

export interface FeedItem {
  id: number;
  at: number;
  kind: "tool" | "file" | "system" | "error";
  name: string;
  detail: string;
}

export interface HudState {
  /** False while the boot calibration covers the HUD. Panels deploy when it turns true. */
  booted: boolean;
  mode: Mode;
  drawer: Drawer;
  activeDroneId: string | null;
  /** Glass tint in Orbital mode. */
  opacity: number;
  /** Glass tint over camera and screen video. Clear unless the slider says otherwise. */
  videoOpacity: number;
  link: LinkState;
  /** Whether Claude Code can take commands. null until the server says. */
  status: LinkStatus | null;
  operator: string;
  telemetry: TelemetryMessage | null;
  command: string;
  /** The next command knows what was said before. Off starts a new conversation, then turns back on. */
  continueSession: boolean;
  /** Send the current camera or screen frame along. Clears once sent, but stays for a shared screen. */
  attachFrame: boolean;
  /** The command goes out by itself once the attached files are read. Editing it calls that off. */
  queued: boolean;
  sessionId: string | null;
  exchanges: Exchange[];
  /** Tool calls that have started and not finished, across the current run. */
  activeTools: number;
  feed: FeedItem[];
  listening: boolean;
  /** True while E.D.I.T.H. talks. Set by the voice module. */
  speaking: boolean;
  /** Commands go to the local roleplay model instead of Claude. Never on after a reload. */
  local: boolean;
  /** null until the server says. */
  roleplay: RoleplayStatus | null;
  mood: Mood;
  /** Why she is in that mood. */
  moodReason: string;
  persona: Persona;
  /** Set to an action's name to lock the core crimson. */
  gate: string | null;
  /** What the operator allowed from now on. Empty until the server sends the list. */
  allowed: AllowedAction[];
  /** When E.D.I.T.H. asks. null until the server says so. */
  ask: AskLevel | null;
  /** The model tier picked by hand. null lets the server choose for each command. */
  pick: Tier | null;
  /** In automatic routing, lets Haiku decide when the wording is unclear. */
  classify: boolean;
  /** What answered the latest command, as the server reported it. */
  route: BrainRoute | null;
  /** Recent readings for the sparklines, oldest first. */
  history: { cpu: number[]; ram: number[] };
  /** Holds decorative motion still. */
  lowMotion: boolean;
  /** Brackets that lock onto controls. */
  cursor: boolean;
  /** Shows the measured frame rate. */
  fps: boolean;
  /** Shows a character in place of the particle core. */
  avatar: boolean;
  /** Shows all of her, down to her shoes, and not her upper half only. */
  whole: boolean;
  /** Which character. */
  character: Character;
}

const SAMPLES = 60;

const OPACITY_KEYS = { opacity: "edith.opacity", videoOpacity: "edith.videoOpacity" };

function saved(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage can be blocked; the choice still holds for this visit.
  }
}
function savedOpacity(field: keyof typeof OPACITY_KEYS, fallback: number): number {
  const value = saved(OPACITY_KEYS[field]);
  const n = Number(value);
  return value !== null && n >= 0 && n <= 1 ? n : fallback;
}
const savedPick = saved("edith.pick");
/** Whether the system asks for less animation, as Windows does with animation effects off. */
export const prefersStill = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

let state: HudState = {
  booted: false,
  mode: "orbital",
  drawer: null,
  activeDroneId: null,
  opacity: savedOpacity("opacity", 0.72),
  videoOpacity: savedOpacity("videoOpacity", 0),
  link: "connecting",
  status: null,
  operator: "Operator",
  telemetry: null,
  command: "",
  continueSession: true,
  attachFrame: false,
  queued: false,
  sessionId: null,
  exchanges: [],
  activeTools: 0,
  feed: [],
  listening: false,
  speaking: false,
  local: false,
  roleplay: null,
  mood: "SENTIENT_ROGUE",
  moodReason: "",
  persona: "LIVELY",
  gate: null,
  allowed: [],
  ask: null,
  pick: isTier(savedPick) ? savedPick : null,
  classify: saved("edith.classify") === "on",
  route: null,
  history: { cpu: [], ram: [] },
  lowMotion: (saved("edith.lowMotion") ?? (prefersStill ? "on" : "off")) === "on",
  cursor: saved("edith.cursor") !== "off",
  fps: saved("edith.fps") === "on",
  avatar: saved("edith.avatar") === "on",
  whole: saved("edith.whole") === "on",
  character: CHARACTERS.find((c) => c === saved("edith.character")) ?? "ice",
};

const listeners = new Set<() => void>();
export const getHud = () => state;
export function setHud(patch: Partial<HudState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
export function subscribeHud(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}
export function useHud<T>(pick: (s: HudState) => T): T {
  return useSyncExternalStore(subscribeHud, () => pick(state));
}

/** Read every frame by the core, so it lives outside React state. */
export const reticle = {
  /** Mic amplitude, 0 to 1. Written by the voice panel. */
  level: 0,
  /** Loudness of E.D.I.T.H.'s own voice, 0 to 1. Written while it speaks. */
  voice: 0,
  /** How bright that voice sounds, 0 for a round "oo" to 1 for an "s". Shapes the avatar's mouth. */
  tone: 0.4,
  /** Kicked to 1 by each stream event, then decays in the scene. */
  pulse: 0,
};

let feedId = 0;
export function pushFeed(kind: FeedItem["kind"], name: string, detail = "") {
  const last = state.feed.at(-1);
  // Saving the same file over and over is one line, not twenty.
  if (kind === "file" && last?.kind === kind && last.name === name && last.detail === detail) return;
  const item = { id: ++feedId, at: Date.now(), kind, name, detail };
  setHud({ feed: [...state.feed, item].slice(-200) });
}

export function recordTelemetry(telemetry: TelemetryMessage) {
  const push = (list: number[], value: number | null) => (value === null ? list : [...list, value].slice(-SAMPLES));
  const { cpu, ram } = state.history;
  setHud({ telemetry, history: { cpu: push(cpu, telemetry.cpu), ram: push(ram, telemetry.ram) } });
}

export function patchExchange(id: string, patch: (e: Exchange) => Partial<Exchange>) {
  setHud({ exchanges: state.exchanges.map((e) => (e.id === id ? { ...e, ...patch(e) } : e)) });
}

export const glassOpacity = (s: HudState) => (s.mode === "orbital" ? s.opacity : s.videoOpacity);

/** Sets the glass tint for the kind of mode that is showing. */
export function setOpacity(value: number) {
  const field = state.mode === "orbital" ? "opacity" : "videoOpacity";
  setHud({ [field]: value });
  save(OPACITY_KEYS[field], String(value));
}

export function setPick(pick: Tier | null) {
  setHud({ pick });
  save("edith.pick", pick ?? "auto");
}

/** Turns one of the operator's saved switches over. */
export function flip(field: "classify" | "lowMotion" | "cursor" | "fps" | "avatar" | "whole") {
  const on = !state[field];
  setHud({ [field]: on });
  save(`edith.${field}`, on ? "on" : "off");
}

export function setCharacter(character: Character) {
  setHud({ character });
  save("edith.character", character);
}

/** Fill the command bar from outside, for example from voice. */
export function setCommand(command: string) {
  setHud({ command, queued: false });
}

/** Open the Terminal Deck drawer, optionally on one drone. */
export function openTerminalDeck(droneId?: string) {
  setHud({ drawer: "terminal", activeDroneId: droneId ?? state.activeDroneId });
}

export const runningExchange = (s: HudState) => s.exchanges.find((e) => e.status === "running");
export const isRunning = (s: HudState) => runningExchange(s) !== undefined;
const localReady = ({ roleplay }: HudState) =>
  roleplay !== null && roleplay.character !== null && roleplay.state !== "absent" && roleplay.state !== "downloading";
export const canCommand = (s: HudState) => s.link === "open" && (s.local ? localReady(s) : s.status?.state === "ready") && !isRunning(s);

export type Pill = "CONNECTING" | "OFFLINE" | "ONLINE" | "LISTENING" | "ANALYZING" | "EXECUTING" | "SPEAKING" | "ERROR";
export function pillOf(s: HudState): Pill {
  if (s.link === "connecting") return "CONNECTING";
  if (s.link === "closed") return "OFFLINE";
  if (isRunning(s)) return s.activeTools > 0 ? "EXECUTING" : "ANALYZING";
  if (!s.status) return "CONNECTING";
  if (s.status.state !== "ready") return "OFFLINE";
  if (s.speaking) return "SPEAKING";
  if (s.listening) return "LISTENING";
  // The last command failed. Clears when the next one starts.
  return s.exchanges.at(-1)?.status === "error" ? "ERROR" : "ONLINE";
}
