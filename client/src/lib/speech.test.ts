import { expect, test } from "vitest";
import { hudLine, stripHudTags } from "./speech";

test("prefers the <hud> tag", () => {
  expect(hudLine("Long text.\n<hud>Scan complete.</hud>")).toBe("Scan complete.");
});
test("caps at two sentences", () => {
  expect(hudLine("One. Two. Three.")).toBe("One. Two.");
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
