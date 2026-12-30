import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test } from "vitest";
import type { BrainEvent, BrainPrompt } from "@edith/shared/protocol";
import type { Tier } from "@edith/shared/routing";
import { EdithBrain } from "../src/edithBrain.ts";
import type { LinkMonitor } from "../src/linkMonitor.ts";
import { classify, route } from "../src/modelRouter.ts";

const cases: Record<Tier | "UNSURE", string[]> = {
  FAST: [
    "hi",
    "What time is it in Tokyo?",
    "convert 12 miles to km",
    "what's the weather today",
    "define entropy",
    "what is a build tool?",
    "what does refactor mean",
    "what are my directives",
    "is my schedule clear today?",
    "check directives.md",
    "what's the zip code for Queens",
    "are you online?",
    "convert 10 pounds to kilos",
    "good morning",
    "tell me a joke",
    "what is a pdf",
    "what is instagram",
  ],
  SEARCH: [
    "Search for the latest build tools",
    "google the best python books",
    "look up how to fix a leaking tap",
    "who won the game last night",
    "what are the latest build tools",
    "price of a Tesla Model 3",
    "What’s happening in Paris",
    "tech news",
    "explain quantum computing",
    "summarize https://example.com/a/b/c/index.html",
    "latest node.js version",
    "Hey can you tell me the La Liga standings",
    "premier league schedule",
    "what's the score",
    "did Arsenal win",
    "bitcoin price",
    "how much is a Tesla worth",
    "100 dollars in rupees",
    "should I lease or buy a car",
    "what skills do you have",
    "draft a thank-you note to my landlord",
    "talk like caveman",
    "please plan my week",
    "search for the best pdf reader",
    "compare the iPhone and the Pixel for someone who mostly takes photos of their two dogs",
  ],
  HEAVY: [
    "fix the login bug",
    "Search for the bug in the login page",
    "search this repo for unused code",
    "search for build tools and build me a page comparing them",
    "fix the latest news page",
    "why does server/src/index.ts crash",
    "open C:\\Users\\s\\notes",
    "what's in package.json",
    "create an app that tracks my workouts",
    "write a small landing page for my shop",
    "can you refactor this",
    "why is `foo()` undefined",
    "```\nx = 1\n```",
    "audit the repo",
    "build me a league table page",
    "fix the score counter",
    "add a dark mode button",
    "fix the typo in directives.md",
    "use your frontend design skill on this",
    "make me a spreadsheet of my expenses",
    "turn these notes into a powerpoint",
    "merge the two pdfs on my desktop",
    "summarize report.pdf",
    "/caveman lite",
    "who is waiting in my instagram inbox",
  ],
  UNSURE: [
    "I keep waking up at four and lying there until the alarm rings, any ideas for tonight",
  ],
};

describe.each(Object.entries(cases))("%s", (tier, prompts) => {
  test.each(prompts)("%s", (text) => {
    expect(route({ text }).tier ?? "UNSURE").toBe(tier);
  });
});

test("a model named in the prompt beats the pick on the HUD, and is taken out", () => {
  const read = (text: string) => {
    const { tier, text: rest } = route({ text, pick: "SEARCH" });
    return [tier, rest];
  };
  expect(read("use opus to say hi")).toEqual(["HEAVY", "say hi"]);
  expect(read("Use Opus 5.6 high: say hi")).toEqual(["HEAVY", "say hi"]);
  expect(read("/haiku fix the build")).toEqual(["FAST", "fix the build"]);
  expect(read("use sonnet, fix the build")).toEqual(["SEARCH", "fix the build"]);
  expect(read("/opus")).toEqual(["HEAVY", ""]);
  expect(read("use haiku form to describe the sea")).toEqual(["SEARCH", "use haiku form to describe the sea"]);
  expect(read("/opusplan")).toEqual(["SEARCH", "/opusplan"]);
});

test("a picture goes to HEAVY unless the operator chose otherwise", () => {
  expect(route({ text: "what is this", hasFrame: true }).tier).toBe("HEAVY");
  expect(route({ text: "what is this", hasFrame: true, pick: "FAST" }).tier).toBe("FAST");
});

test("a short follow-up stays with the model that was working", () => {
  expect(route({ text: "yes, do it", continues: "HEAVY" }).tier).toBe("HEAVY");
  expect(route({ text: "yes, do it" }).tier).toBe("FAST");
  expect(route({ text: "what time is it", continues: "HEAVY" }).tier).toBe("FAST");
});

test("decides quickly, even on a huge prompt", () => {
  for (const text of ["a".repeat(200_000), "a ".repeat(100_000), "a/".repeat(100_000), "create a ".repeat(20_000), "how does ".repeat(20_000), "make ".repeat(40_000), "use ".repeat(50_000)]) {
    const started = performance.now();
    route({ text });
    expect(performance.now() - started).toBeLessThan(500);
  }
});

const fake = fileURLToPath(new URL("./fixtures/fake-claude.js", import.meta.url));
const claude = { command: process.execPath, prefix: [fake] };
afterEach(() => delete process.env.FAKE_CLASSIFIER);

test("asks Haiku and gives up when it is slow or talks", async () => {
  const ask = (answer: string, timeout: number) => {
    process.env.FAKE_CLASSIFIER = answer;
    return classify(claude, "hm", { cwd: tmpdir(), printArgs: [], timeout });
  };
  expect(await ask("Heavy.", 4000)).toBe("HEAVY");
  expect(await ask("I think FAST", 4000)).toBeNull();
  expect(await ask("hang", 300)).toBeNull();
});

const UNSURE = cases.UNSURE[0]!;
const WORK = "22222222-2222-4222-8222-222222222222";
/** The session that the stand-in reports for a run that resumes nothing. */
const FRESH = "11111111-1111-4111-8111-111111111111";

function brain() {
  const events: BrainEvent[] = [];
  const link = { claude, printArgs: [], status: { state: "ready" } } as unknown as LinkMonitor;
  const edith = new EdithBrain(link, tmpdir(), "Peter", (event) => events.push(event));
  const ask = async (text: string, extra: Partial<BrainPrompt> = {}) => {
    events.length = 0;
    const rejection = await edith.prompt({ type: "brain.prompt", requestId: "r", text, ...extra });
    if (rejection) return { rejection };
    await expect.poll(() => events.some((e) => e.type === "brain.result"), { timeout: 4000 }).toBe(true);
    const of = <T extends BrainEvent["type"]>(type: T) => events.find((e) => e.type === type) as Extract<BrainEvent, { type: T }>;
    return { route: of("brain.route"), sessionId: of("brain.session").sessionId, order: events.map((e) => e.type) };
  };
  return { edith, ask };
}

test("announces the route before anything else streams", async () => {
  const { route: sent, order } = await brain().ask("fix the login bug");
  expect(order!.slice(0, 3)).toEqual(["brain.start", "brain.route", "brain.session"]);
  expect(sent).toMatchObject({ tier: "HEAVY", model: "claude-opus-5-6", effort: "high", reason: "Coding or building task" });
});

test("an unclear prompt goes to SEARCH, or to Haiku's choice when that is on", async () => {
  process.env.FAKE_CLASSIFIER = "HEAVY";
  const { ask } = brain();
  expect((await ask(UNSURE)).route).toMatchObject({ tier: "SEARCH", reason: "No clear signal" });
  expect((await ask(UNSURE, { classify: true })).route).toMatchObject({ tier: "HEAVY", reason: expect.stringMatching(/^Haiku decided/) });
});

test("a command can be cancelled while Haiku is still deciding", async () => {
  process.env.FAKE_CLASSIFIER = "hang";
  const { edith, ask } = brain();
  const asked = ask(UNSURE, { classify: true });
  await new Promise((resolve) => setTimeout(resolve, 100));
  edith.cancel("r");
  expect((await asked).rejection?.code).toBe("cancelled");
  expect(edith.activeRequestId).toBeNull();
});

test("work after a quick question stays in the conversation it was asked in", async () => {
  const { ask } = brain();
  expect((await ask("fix the login bug", { sessionId: WORK })).sessionId).toBe(WORK);
  expect((await ask("what time is it")).sessionId).toBe(FRESH);
  expect((await ask("and in Tokyo", { sessionId: FRESH })).sessionId).toBe(FRESH);
  expect((await ask("now fix the logout bug", { sessionId: FRESH })).sessionId).toBe(FRESH);
});

test("a continued session is shared by all models", async () => {
  const { ask } = brain();
  await ask("explain quantum computing", { sessionId: WORK });
  expect((await ask("what time is it", { sessionId: WORK })).sessionId).toBe(WORK);
  expect((await ask("build a demo of it", { sessionId: WORK })).sessionId).toBe(WORK);
});

test("asks what to do when only a model is named", async () => {
  expect((await brain().ask("/opus")).rejection?.code).toBe("bad_request");
});
