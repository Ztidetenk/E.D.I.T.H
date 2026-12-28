import { useSyncExternalStore } from "react";
import type { LinkStatus } from "@edith/shared/protocol";
import type { TelemetryMessage } from "@edith/shared/telemetry";

export type Mode = "orbital" | "ar" | "screen";
export type Drawer = "intel" | "terminal" | null;
export type LinkState = "connecting" | "open" | "closed";

export interface Exchange {
  id: string;
  prompt: string;
  text: string;
  /** The spoken line, once the server has separated it from the reply. */
  hud: string | null;
  status: "running" | "done" | "error" | "cancelled";
  error?: string;
  /** Tool calls refused because nobody could approve them. */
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
  continueSession: boolean;
  /** Send the current camera or screen frame with the next command. Clears once sent. */
  attachFrame: boolean;
  sessionId: string | null;
  exchanges: Exchange[];
  /** Tool calls that have started and not finished, across the current run. */
  activeTools: number;
  feed: FeedItem[];
  listening: boolean;
  /** True while E.D.I.T.H. talks. Set by the voice module. */
  speaking: boolean;
  /** Set to an action's name to lock the reticle crimson. */
  gate: string | null;
}

const OPACITY_KEYS = { opacity: "edith.opacity", videoOpacity: "edith.videoOpacity" };

function savedOpacity(field: keyof typeof OPACITY_KEYS, fallback: number): number {
  try {
    const saved = localStorage.getItem(OPACITY_KEYS[field]);
    const n = Number(saved);
    return saved !== null && n >= 0 && n <= 1 ? n : fallback;
  } catch {
    return fallback;
  }
}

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
  continueSession: false,
  attachFrame: false,
  sessionId: null,
  exchanges: [],
  activeTools: 0,
  feed: [],
  listening: false,
  speaking: false,
  gate: null,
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

/** Read every frame by the globe, so it lives outside React state. */
export const reticle = {
  /** Mic amplitude, 0 to 1. Written by the voice panel. */
  level: 0,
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

export function patchExchange(id: string, patch: (e: Exchange) => Partial<Exchange>) {
  setHud({ exchanges: state.exchanges.map((e) => (e.id === id ? { ...e, ...patch(e) } : e)) });
}

export const glassOpacity = (s: HudState) => (s.mode === "orbital" ? s.opacity : s.videoOpacity);

/** Sets the glass tint for the kind of mode that is showing. */
export function setOpacity(value: number) {
  const field = state.mode === "orbital" ? "opacity" : "videoOpacity";
  setHud({ [field]: value });
  try {
    localStorage.setItem(OPACITY_KEYS[field], String(value));
  } catch {
    // Storage can be blocked; the slider still works for this visit.
  }
}

/** Fill the command bar from outside, for example from voice. */
export function setCommand(command: string) {
  setHud({ command });
}

/** Open the Terminal Deck drawer, optionally on one drone. */
export function openTerminalDeck(droneId?: string) {
  setHud({ drawer: "terminal", activeDroneId: droneId ?? state.activeDroneId });
}

export const runningExchange = (s: HudState) => s.exchanges.find((e) => e.status === "running");
export const isRunning = (s: HudState) => runningExchange(s) !== undefined;
export const canCommand = (s: HudState) => s.link === "open" && s.status?.state === "ready" && !isRunning(s);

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
