import { expect, test } from "vitest";
import { hudLine, spokenLine, stripHudTags, unspokenLine } from "./speech";

test("prefers the summary, and gives it more room than an opening", () => {
  expect(spokenLine({ hud: "One. Two. Three. Four. Five.", text: "Long text." })).toBe("One. Two. Three. Four.");
  expect(spokenLine({ hud: null, text: "One. Two. Three." })).toBe("One. Two.");
});
test("keeps file names whole and drops code and markdown", () => {
  expect(hudLine("## Fixed **app.ts** now.\n```js\nx. Y\n```\nDone.")).toBe("Fixed app.ts now. Done.");
});
test("hides a tag that is still streaming in", () => {
  expect(stripHudTags("Working <hu")).toBe("Working");
  expect(stripHudTags("a <hud>b")).toBe("a b");
});
test("does not eat a trailing comparison", () => {
  expect(stripHudTags("a < b")).toBe("a < b");
});
test("speaks the answer after a spoken 'Searching.', but no line twice", () => {
  expect(unspokenLine({ hud: null, text: "Barcelona lead." }, "Searching.")).toBe("Barcelona lead.");
  expect(unspokenLine({ hud: "Barcelona lead.", text: "Table" }, "Searching.")).toBe("Barcelona lead.");
  expect(unspokenLine({ hud: "Barcelona lead.", text: "Table" }, "Barcelona lead.")).toBe("");
  expect(unspokenLine({ hud: "Barcelona lead.", text: "Table" }, "")).toBe("Barcelona lead.");
});
