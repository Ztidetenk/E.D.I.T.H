import { beforeEach, expect, it } from "vitest";
import { apply, setPersona } from "../lib/link";
import { isEntryHidden } from "../lib/mood";
import { canCommand, getHud, setHud } from "../lib/store";
import { ReplyVoice } from "../voice/replyVoice";
import { callsFor, endsScene } from "./phrases";

const status = { type: "roleplay.status", state: "ready", percent: 100, error: null, character: "Mara" } as const;
beforeEach(() => setHud({ link: "open", local: false, persona: "LIVELY", exchanges: [], roleplay: null }));

it("knows a call for the character from a command that mentions them", () => {
  for (const text of ["Mara", "hey mara!", "I want Mara, please.", "switch to Mara", "Mara mode"]) expect(callsFor(text, "Mara"), text).toBe(true);
  for (const text of ["write a blog post for Mara", "Mara broke the build", "Maraschino"]) expect(callsFor(text, "Mara"), text).toBe(false);
  for (const text of ["End scene.", "back to work", "back to E.D.I.T.H.", "edith"]) expect(endsScene(text), text).toBe(true);
  for (const text of ["back to bed", "what a scene"]) expect(endsScene(text), text).toBe(false);
});

it("needs a model and a character, but no Claude login", () => {
  setHud({ local: true, status: null });
  expect(canCommand(getHud())).toBe(false);
  apply(status);
  expect(canCommand(getHud())).toBe(true);
  apply({ ...status, character: null });
  expect(canCommand(getHud())).toBe(false);
});

it("leaves private scenes with emotions off, and hides them", () => {
  setHud({ local: true });
  apply({ type: "brain.start", requestId: "a", prompt: "hello", persona: "LIVELY", private: true });
  apply({ type: "brain.result", requestId: "a", sessionId: "", hud: "Hi.", text: "*waves* Hi.", denied: [], durationMs: 1, mood: "SEDUCTIVE" });
  const entry = getHud().exchanges.at(-1)!;
  expect(isEntryHidden(entry, "LIVELY")).toBe(false);
  setPersona("TACTICAL");
  expect(getHud().local).toBe(false);
  expect(isEntryHidden({ ...entry, mood: undefined }, "TACTICAL")).toBe(true);
});

it("speaks a private reply once, whole, and without the actions", () => {
  const voice = new ReplyVoice();
  voice.next({ type: "brain.start", private: true });
  expect(voice.next({ type: "brain.delta", text: "*smiles* Hello there.\n\n" })).toBeNull();
  const hud = "One. Two. Three. Four. Five. Six.";
  expect(voice.next({ type: "brain.result", hud, text: `*smiles* ${hud}` })).toBe(hud);
});
