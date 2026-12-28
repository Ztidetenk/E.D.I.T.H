import { expect, it } from "vitest";
import { ReplyVoice } from "./replyVoice";

const spoken = (...events: ({ type: string } & Record<string, unknown>)[]) => {
  const reply = new ReplyVoice();
  return [{ type: "brain.start" }, ...events].map((e) => reply.next(e)).filter(Boolean);
};
const delta = (text: string) => ({ type: "brain.delta", text });
const hud = (hud: string) => ({ type: "brain.hud", hud });
const tool = { type: "brain.tool" };
const result = (hud: string | null, text: string) => ({ type: "brain.result", hud, text });

it("speaks 'Searching.' and then the answer, once", () => {
  expect(
    spoken(delta("<hud>Searching.</hud>"), hud("Searching."), tool, delta("<hud>Barcelona lead.</hud>\n"), hud("Barcelona lead."), delta("Details follow here.\n"), result("Barcelona lead.", "Details follow here.")),
  ).toEqual(["Searching.", "Barcelona lead."]);
});

it("speaks an answer without a summary tag as soon as its opening is complete, once", () => {
  const events = [delta("<hud>Searching.</hud>"), hud("Searching."), tool, delta("Barcelona lead"), delta(" on 51 points.\n\n| Pos |")];
  expect(spoken(...events)).toEqual(["Searching.", "Barcelona lead on 51 points."]);
  expect(spoken(...events, result(null, "Barcelona lead on 51 points.\n\n| Pos |"))).toHaveLength(2);
});

it("waits for the full reply when it opens with a heading or table", () => {
  expect(spoken(delta("## Standings\n\nBarcelona lead.\n"))).toEqual([]);
  expect(spoken(delta("| Pos |\n"), result(null, "Barcelona lead."))).toEqual(["Barcelona lead."]);
});

it("does not carry one reply into the next", () => {
  expect(spoken(hud("Done."), { type: "brain.start" }, result("Done.", ""))).toEqual(["Done.", "Done."]);
});
