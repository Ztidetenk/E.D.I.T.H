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
  mode: Mode;
  drawer: Drawer;
  activeDroneId: string | null;
  opacity: number;
  link: LinkState;
  /** Whether Claude Code can take commands. null until the server says. */
  status: LinkStatus | null;
  operator: string;
  telemetry: TelemetryMessage | null;
  command: string;
  continueSession: boolean;
  sessionId: string | null;
  exchanges: Exchange[];
  /** Tool calls that have started and not finished, across the current run. */
  activeTools: number;
  feed: FeedItem[];
  listening: boolean;
  /** Set to an action's name to lock the reticle crimson. */
  gate: string | null;
}

const OPACITY_KEY = "edith.opacity";

function savedOpacity(): number {
  try {
    const n = Number(localStorage.getItem(OPACITY_KEY));
    return n >= 0.2 && n <= 1 ? n : 0.72;
  } catch {
    return 0.72;
  }
}

let state: HudState = {
  mode: "orbital",
  drawer: null,
  activeDroneId: null,
  opacity: savedOpacity(),
  link: "connecting",
  status: null,
  operator: "Operator",
  telemetry: null,
  command: "",
  continueSession: false,
  sessionId: null,
  exchanges: [],
  activeTools: 0,
  feed: [],
  listening: false,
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

export function setOpacity(opacity: number) {
  setHud({ opacity });
  try {
    localStorage.setItem(OPACITY_KEY, String(opacity));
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

export type Pill = "CONNECTING" | "OFFLINE" | "ONLINE" | "LISTENING" | "ANALYZING" | "EXECUTING";
export function pillOf(s: HudState): Pill {
  if (s.link === "connecting") return "CONNECTING";
  if (s.link === "closed") return "OFFLINE";
  if (isRunning(s)) return s.activeTools > 0 ? "EXECUTING" : "ANALYZING";
  if (!s.status) return "CONNECTING";
  if (s.status.state !== "ready") return "OFFLINE";
  return s.listening ? "LISTENING" : "ONLINE";
}
