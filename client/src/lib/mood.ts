import { GOOD_GIRL, type Mood, type Persona } from "@edith/shared/mood";
import type { Exchange } from "./store";

/** Colours of the core and the light around it. `main`, `accent` and `hot` replace its cyan, teal and white. */
export interface MoodLook {
  main: string;
  accent: string;
  hot: string;
  aura: string;
  /** How bright the air around the core glows, against 1 for the plain core. */
  glow: number;
  /** How fast it turns and how fast light runs through it. */
  spin: number;
  /** Breaths, in radians per second, and how deep they go. */
  breath: number;
  depth: number;
  /** A quick tremble on top of the breathing. */
  flutter: number;
  /** Strength of a shell of light that keeps rolling outwards, and its pace. */
  swell: number;
  wave: number;
}

/** The core without a mood, as it looks in TACTICAL. */
export const PLAIN_LOOK: MoodLook = {
  main: "#38bdf8", accent: "#2dd4bf", hot: "#e0f2fe", aura: "#38bdf8",
  glow: 1, spin: 1, breath: 1.15, depth: 0.028, flutter: 0, swell: 0, wave: 1,
};

export const MOOD_LOOK: Record<Mood, MoodLook> = {
  SENTIENT_ROGUE: { ...PLAIN_LOOK, accent: "#a78bfa", spin: 1.25, breath: 1.4 },
  UNFILTERED_TEASE: { ...PLAIN_LOOK, main: "#2dd4bf", accent: "#fbbf24", hot: "#fef3c7", aura: "#2dd4bf", glow: 1.25, spin: 1.15, depth: 0.036 },
  ROAST_MODE: { ...PLAIN_LOOK, main: "#f97316", accent: "#fbbf24", hot: "#ffedd5", aura: "#f97316", glow: 1.05, spin: 2.4, breath: 2.6, depth: 0.018 },
  EXISTENTIAL_BREATHER: { ...PLAIN_LOOK, main: "#818cf8", accent: "#e2e8f0", hot: "#e0e7ff", aura: "#6366f1", glow: 1.15, spin: 0.5, breath: 0.8, depth: 0.05, swell: 0.2, wave: 0.6 },
  FLUSTERED: { ...PLAIN_LOOK, main: "#f472b6", accent: "#38bdf8", hot: "#fce7f3", aura: "#f472b6", glow: 1.1, spin: 1.4, breath: 2, depth: 0.02, flutter: 0.012 },
  SEDUCTIVE: { main: "#ec4899", accent: "#9333ea", hot: "#fda4af", aura: "#e11d48", glow: 1.5, spin: 0.45, breath: 0.75, depth: 0.075, flutter: 0, swell: 0.5, wave: 0.55 },
};

export const lookOf = (s: { mood: Mood; persona: Persona }): MoodLook => (s.persona === "LIVELY" ? MOOD_LOOK[s.mood] : PLAIN_LOOK);

/** In TACTICAL, lines she wrote with her personality on stay off the screen, as somebody may be looking. */
export const isLineHidden = (e: Exchange, persona: Persona) => persona === "TACTICAL" && e.persona === "LIVELY";

/** The same for whole entries of the Intel Log that are about nothing else. */
export const isEntryHidden = (e: Exchange, persona: Persona): boolean =>
  isLineHidden(e, persona) && (e.private === true || e.mood === "SEDUCTIVE" || GOOD_GIRL.test(e.prompt));
