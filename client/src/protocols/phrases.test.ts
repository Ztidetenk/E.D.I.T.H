import { expect, test } from "vitest";
import { spokenProtocol } from "./phrases";

const protocols = [
  { id: "REPO_AUDIT", name: "Repo Audit" },
  { id: "QUICK_FIX", name: "Quick Fix" },
];
const heard = (text: string) => spokenProtocol(text, protocols)?.id;

test("starts a protocol by name", () => {
  expect(heard("initiate Repo Audit protocol")).toBe("REPO_AUDIT");
  expect(heard("Please run the quick-fix protocol now.")).toBe("QUICK_FIX");
  expect(heard("start protocol repo audit")).toBe("REPO_AUDIT");
  expect(heard("launch repo audit")).toBe("REPO_AUDIT");
});

test("leaves other commands alone", () => {
  expect(heard("run a quick fix on the login page")).toBeUndefined();
  expect(heard("don't run the quick fix protocol")).toBeUndefined();
  expect(heard("what does repo audit do")).toBeUndefined();
  expect(heard("initiate house party protocol")).toBeUndefined();
});
