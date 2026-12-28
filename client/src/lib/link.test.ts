import { beforeEach, expect, test } from "vitest";
import type { LinkStatus } from "@edith/shared/protocol";
import { apply } from "./link";
import { canCommand, getHud, pillOf, setHud } from "./store";

const ready: LinkStatus = { state: "ready", cliVersion: "3.0.0", authMethod: "claude.ai", banner: null, detail: null };
const pill = () => pillOf(getHud());
const last = () => getHud().exchanges.at(-1)!;

beforeEach(() => {
  setHud({ link: "open", exchanges: [], feed: [], activeTools: 0, sessionId: null });
  apply({ type: "hello", operatorName: "S", status: ready, activeRequestId: null });
});

test("a run moves the state pill and ends with the server's text", () => {
  expect(pill()).toBe("ONLINE");
  apply({ type: "brain.start", requestId: "a", prompt: "audit" });
  expect(pill()).toBe("ANALYZING");
  apply({ type: "brain.tool", requestId: "a", toolUseId: "t", name: "Read", target: "x.ts" });
  expect(pill()).toBe("EXECUTING");
  apply({ type: "brain.toolResult", requestId: "a", toolUseId: "t", isError: false });
  apply({ type: "brain.delta", requestId: "a", text: "<hud>Do" });
  apply({ type: "brain.result", requestId: "a", sessionId: "s1", hud: "Done.", text: "Full", durationMs: 1 });
  expect(pill()).toBe("ONLINE");
  expect(last()).toMatchObject({ hud: "Done.", text: "Full", status: "done" });
  expect(getHud().sessionId).toBe("s1");
});

test("a busy rejection leaves the first run going", () => {
  apply({ type: "brain.start", requestId: "a", prompt: "one" });
  apply({ type: "brain.start", requestId: "b", prompt: "two" });
  apply({ type: "brain.error", requestId: "b", code: "busy", message: "Busy." });
  expect(pill()).toBe("ANALYZING");
  expect(canCommand(getHud())).toBe(false);
});

test("a cancelled run is not reported as a failure", () => {
  apply({ type: "brain.start", requestId: "a", prompt: "one" });
  apply({ type: "brain.error", requestId: "a", code: "cancelled", message: "Cancelled." });
  expect(last().status).toBe("cancelled");
  expect(getHud().feed).toEqual([]);
});

test("logged out blocks commands and reads OFFLINE", () => {
  apply({ type: "status", status: { ...ready, state: "logged_out", banner: "OFFLINE", detail: null } });
  expect(pill()).toBe("OFFLINE");
  expect(canCommand(getHud())).toBe(false);
});
