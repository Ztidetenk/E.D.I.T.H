import { speakable } from "@edith/shared/speech";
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

test("pauses do not use up the sentences that may be spoken", () => {
  const hud = "Mmm... All right... The build is green. 40 tests pass. Barcelona lead. Go on then.";
  expect(spokenLine({ hud })).toBe(hud);
});

test("mood tags never show, not even half of one", () => {
  expect(stripHudTags("<mood>UNFILTERED_TEASE</mood><hud>Done.</hud>\nText")).toBe("Done.\nText");
  for (const part of ["<mo", "<mood", "<mood>PRO", "<mood>UNFILTERED_TEASE</mo"]) expect(stripHudTags(part)).toBe("");
});

test("her inner monologue is neither logged nor spoken, not even half of it", () => {
  const reply = "<mood>A</mood><hud>Done.</hud><thought>I'd miss him.</thought>\n\nText";
  expect(stripHudTags(reply)).toBe("Done.\n\nText");
  for (let i = reply.indexOf("</hud>") + 6; i < reply.indexOf("\n\n"); i++) expect(stripHudTags(reply.slice(0, i))).toBe("Done.");
  expect(hudLine("<thought>I'd miss him.</thought>\nBarcelona lead.")).toBe("Barcelona lead.");
});

test("sounds are written the way a voice should say them", () => {
  expect(speakable("Mmm... W-wait, th-thanks. I-it's fine. Hmph.")).toBe("Hmm... Wuh, wait, thuh, thanks. it's fine. Hmm.");
  expect(speakable("A T-shirt, an x-ray and a co-op")).toBe("A T-shirt, an x-ray and a co-op");
});
