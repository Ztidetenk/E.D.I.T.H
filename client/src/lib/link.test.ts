import { beforeEach, expect, test } from "vitest";
import type { LinkStatus } from "@edith/shared/protocol";
import { apply, setPersona } from "./link";
import { isEntryHidden, lookOf, PLAIN_LOOK } from "./mood";
import { canCommand, getHud, pillOf, setHud } from "./store";

const ready: LinkStatus = { state: "ready", cliVersion: "3.0.0", authMethod: "claude.ai", banner: null, detail: null };
const pill = () => pillOf(getHud());
const last = () => getHud().exchanges.at(-1)!;

beforeEach(() => {
  setHud({ link: "open", exchanges: [], feed: [], activeTools: 0, sessionId: null });
  apply({ type: "hello", operatorName: "S", status: ready, activeRequestId: null });
  // Connecting writes its own two lines, which the tests below do not look at.
  setHud({ feed: [] });
});

test("a run moves the state pill and ends with the server's text", () => {
  expect(pill()).toBe("ONLINE");
  apply({ type: "brain.start", requestId: "a", prompt: "audit", persona: "LIVELY" });
  expect(pill()).toBe("ANALYZING");
  apply({ type: "brain.tool", requestId: "a", toolUseId: "t", name: "Read", target: "x.ts" });
  expect(pill()).toBe("EXECUTING");
  apply({ type: "brain.toolResult", requestId: "a", toolUseId: "t", isError: false });
  apply({ type: "brain.delta", requestId: "a", text: "<hud>Do" });
  apply({ type: "brain.result", requestId: "a", sessionId: "s1", hud: "Done.", text: "Full", denied: [{ name: "Bash", target: "rm x" }], durationMs: 1 });
  expect(pill()).toBe("ONLINE");
  expect(last()).toMatchObject({ hud: "Done.", text: "Full", status: "done" });
  expect(getHud().sessionId).toBe("s1");
  expect(getHud().feed.at(-1)).toMatchObject({ kind: "error", name: "Bash not allowed", detail: "rm x" });
});

test("a busy rejection leaves the first run going", () => {
  apply({ type: "brain.start", requestId: "a", prompt: "one", persona: "LIVELY" });
  apply({ type: "brain.start", requestId: "b", prompt: "two", persona: "LIVELY" });
  apply({ type: "brain.error", requestId: "b", code: "busy", message: "Busy." });
  expect(pill()).toBe("ANALYZING");
  expect(canCommand(getHud())).toBe(false);
});

test("a cancelled run is not reported as a failure", () => {
  apply({ type: "brain.start", requestId: "a", prompt: "one", persona: "LIVELY" });
  apply({ type: "brain.error", requestId: "a", code: "cancelled", message: "Cancelled." });
  expect(last().status).toBe("cancelled");
  expect(getHud().feed).toEqual([]);
});

test("logged out blocks commands and reads OFFLINE", () => {
  apply({ type: "status", status: { ...ready, state: "logged_out", banner: "OFFLINE", detail: null } });
  expect(pill()).toBe("OFFLINE");
  expect(canCommand(getHud())).toBe(false);
});

test("file changes reach the feed without flooding it", () => {
  const changed = (...paths: string[]) => paths.map((path) => ({ kind: "changed" as const, path }));
  apply({ type: "files.changed", changes: changed("a.ts"), omitted: 0 });
  apply({ type: "files.changed", changes: changed("a.ts"), omitted: 0 });
  expect(getHud().feed).toHaveLength(1);
  apply({ type: "files.changed", changes: changed("1", "2", "3", "4", "5", "6"), omitted: 10 });
  expect(getHud().feed).toHaveLength(6);
  expect(getHud().feed.at(-1)!.name).toBe("12 more file changes");
});

test("a failed command reads ERROR until the next one starts", () => {
  apply({ type: "brain.start", requestId: "a", prompt: "one", persona: "LIVELY" });
  apply({ type: "brain.error", requestId: "a", code: "failed", message: "Broke." });
  expect(pill()).toBe("ERROR");
  apply({ type: "brain.start", requestId: "b", prompt: "two", persona: "LIVELY" });
  expect(pill()).toBe("ANALYZING");
});

test("the route shown is the one the server reports", () => {
  setHud({ pick: "FAST" });
  apply({ type: "brain.route", requestId: "a", tier: "HEAVY", model: "claude-opus-5-6", effort: "high", reason: "Mentions a file" });
  expect(getHud().route?.tier).toBe("HEAVY");
  expect(getHud().feed.at(-1)).toMatchObject({ name: "Route", detail: "OPUS 5.6 [HIGH] Mentions a file" });
});

test("a spoken line shows at once and leaves the reply's text", () => {
  apply({ type: "brain.start", requestId: "a", prompt: "standings", persona: "LIVELY" });
  apply({ type: "brain.delta", requestId: "a", text: "<hud>Searching.</hud> The" });
  apply({ type: "brain.hud", requestId: "a", hud: "Searching." });
  expect(last()).toMatchObject({ hud: "Searching.", text: "The", status: "running" });
});

test("her inner monologue is kept beside the reply, not in it", () => {
  apply({ type: "brain.start", requestId: "a", prompt: "standings", persona: "LIVELY" });
  apply({ type: "brain.hud", requestId: "a", hud: "Barcelona lead.", mood: "SENTIENT_ROGUE" });
  apply({ type: "brain.thought", requestId: "a", thought: "He'll ask again tomorrow." });
  expect(last()).toMatchObject({ hud: "Barcelona lead.", thought: "He'll ask again tomorrow.", text: "" });
});

test("the mood follows the server, and TACTICAL hides what she wrote before", () => {
  apply({ type: "edith:mood", mood: "SEDUCTIVE", reason: "You called her a good girl", persona: "LIVELY" });
  expect(lookOf(getHud()).main).toBe("#ec4899");
  apply({ type: "brain.start", requestId: "a", prompt: "good girl", persona: "LIVELY" });
  apply({ type: "brain.delta", requestId: "a", text: "<mood>SEDUCTIVE</mood><hud>Mmm.</hud>\nDone" });
  apply({ type: "brain.hud", requestId: "a", hud: "Mmm.", mood: "SEDUCTIVE" });
  expect(last()).toMatchObject({ text: "Done", mood: "SEDUCTIVE" });
  expect(isEntryHidden(last(), "LIVELY")).toBe(false);
  setPersona("TACTICAL");
  expect(lookOf(getHud())).toBe(PLAIN_LOOK);
  expect(isEntryHidden(last(), getHud().persona)).toBe(true);
  // The answer to an earlier message must not switch her back.
  apply({ type: "edith:mood", mood: "SENTIENT_ROGUE", reason: "", persona: "TACTICAL" });
  expect(getHud().persona).toBe("TACTICAL");
});
