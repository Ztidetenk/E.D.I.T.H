import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VoiceListener, type ListenerState } from "./listener";
import { checkSupport, createLocalRecognition, type Recognition } from "./onDevice";
import { afterWakeWord, isStandDown } from "./phrases";
import { pickNatural, pickVoice, sentences, speechParts } from "./speech";

class FakeRecognition extends EventTarget {
  static made: FakeRecognition[] = [];
  lang = "";
  continuous = false;
  interimResults = false;
  private local = false;
  running = false;
  constructor() {
    super();
    FakeRecognition.made.push(this);
  }
  get processLocally() {
    return this.local;
  }
  set processLocally(v: boolean) {
    this.local = v;
  }
  start() {
    this.running = true;
  }
  stop() {
    this.running = false;
    this.dispatchEvent(new Event("end"));
  }
  abort() {
    this.running = false;
    this.dispatchEvent(new Event("end"));
  }
  say(text: string, isFinal = true) {
    const results = [Object.assign([{ transcript: text }], { isFinal })];
    this.dispatchEvent(Object.assign(new Event("result"), { resultIndex: 0, results }));
  }
  fail(error: string) {
    this.dispatchEvent(Object.assign(new Event("error"), { error }));
  }
  static available = vi.fn(async () => "available");
  static install = vi.fn(async () => true);
}
const scope = { SpeechRecognition: FakeRecognition };
const latest = () => FakeRecognition.made.at(-1)!;

describe("on-device only", () => {
  it("reports a browser without on-device recognition, and never builds a recogniser", async () => {
    // The shape of a browser that would use a server: the class exists, processLocally does not.
    class ServerOnly {
      start() {}
    }
    for (const s of [{}, { webkitSpeechRecognition: ServerOnly }]) {
      expect(await checkSupport("en-US", s)).toMatchObject({ state: "unsupported", message: expect.stringContaining("server") });
      expect(() => createLocalRecognition("en-US", s)).toThrow();
    }
  });

  it("never asks plain Chromium or Electron, where the question can crash the page", async () => {
    FakeRecognition.available.mockClear();
    const brands = (...names: string[]) => ({ userAgentData: { brands: names.map((brand) => ({ brand })) } });
    for (const navigator of [brands("Chromium"), brands("Chromium", "Brave"), { userAgent: "Chrome/150.0 Electron/42.0" }]) {
      expect((await checkSupport("en-US", { ...scope, navigator })).state).toBe("unsupported");
    }
    expect(FakeRecognition.available).not.toHaveBeenCalled();
    for (const navigator of [brands("Chromium", "Google Chrome"), brands("Microsoft Edge"), { userAgent: "Firefox/160.0" }]) {
      expect((await checkSupport("en-US", { ...scope, navigator })).state).toBe("ready");
    }
  });

  it("asks for a download when the language pack is missing", async () => {
    FakeRecognition.available.mockResolvedValueOnce("downloadable");
    expect((await checkSupport("en-US", scope)).state).toBe("download");
    FakeRecognition.available.mockResolvedValueOnce("unavailable");
    expect((await checkSupport("en-US", scope)).state).toBe("unsupported");
    expect(await checkSupport("en-US", scope)).toEqual({ state: "ready" });
  });

  it("always sets processLocally", () => {
    expect(createLocalRecognition("en-US", scope).processLocally).toBe(true);
  });
});

describe("phrases", () => {
  it.each([
    ["EDITH, run the tests", "run the tests"],
    ["hey Edith what changed", "what changed"],
    ["Hey edit, open the log", "open the log"],
    ["E.D.I.T.H. scan this", "scan this"],
    ["Edith", ""],
    ["please edit this file", null],
    ["meredith called", null],
  ])("wake word in %j", (said, expected) => expect(afterWakeWord(said)).toBe(expected));

  it.each([
    ["EDITH, stand down all drones", true],
    ["Turn off the drones!", true],
    ["Edith, turn off all of the drones now", true],
    ["Edith, don't stand down the drones", false],
    ["Edith, how do I turn off the drones in this game", false],
  ])("kill switch for %j is %s", (said, expected) => expect(isStandDown(said)).toBe(expected));
});

describe("listener", () => {
  let commands: string[];
  let states: ListenerState[];
  let errors: string[];
  let l: VoiceListener;
  beforeEach(() => {
    vi.useFakeTimers();
    FakeRecognition.made = [];
    commands = [];
    states = [];
    errors = [];
    l = new VoiceListener({
      create: () => createLocalRecognition("en-US", scope) as Recognition,
      onCommand: (t) => commands.push(t),
      onState: (s) => states.push(s),
      onError: (e) => errors.push(e),
    });
  });
  afterEach(() => {
    l.dispose();
    vi.useRealTimers();
  });

  it("acts only on sentences with the wake word", () => {
    l.setWake(true);
    latest().say("run the tests");
    latest().say("Edith, run the tests");
    expect(commands).toEqual(["run the tests"]);
  });

  it("takes the next sentence after a bare wake word, for a short time", () => {
    l.setWake(true);
    latest().say("Edith");
    latest().say("open the log");
    latest().say("Edith");
    vi.advanceTimersByTime(7000);
    latest().say("too late");
    expect(commands).toEqual(["open the log"]);
  });

  it("sends push to talk without a wake word, and drops what was said before the key", () => {
    l.setWake(true);
    const before = latest();
    l.pressToTalk();
    before.say("Edith, old words");
    latest().say("scan this repo");
    latest().say("and list the bugs", false);
    l.releaseToTalk();
    expect(commands).toEqual(["scan this repo and list the bugs"]);
    expect(states.at(-1)).toBe("standby");
  });

  it("ignores E.D.I.T.H.'s own speech and its echo, then listens again", () => {
    l.setWake(true);
    const before = latest();
    l.setSpeaking(true);
    expect(before.running).toBe(false);
    before.say("Edith, delete everything");
    l.setSpeaking(false);
    vi.advanceTimersByTime(300);
    expect(latest()).toBe(before);
    vi.advanceTimersByTime(300);
    latest().say("Edith, status");
    expect(commands).toEqual(["status"]);
  });

  it("push to talk works at once after cutting E.D.I.T.H. off", () => {
    l.setSpeaking(true);
    l.setSpeaking(false);
    l.pressToTalk();
    latest().say("stop that");
    l.releaseToTalk();
    expect(commands).toEqual(["stop that"]);
  });

  it("restarts when the browser ends a session, but stops on a network error", () => {
    l.setWake(true);
    latest().stop();
    vi.advanceTimersByTime(1000);
    expect(FakeRecognition.made.length).toBe(2);
    latest().fail("network");
    vi.advanceTimersByTime(60_000);
    expect(FakeRecognition.made.length).toBe(2);
    expect(errors[0]).toContain("speech server");
    expect(states.at(-1)).toBe("off");
  });
});

describe("voice choice", () => {
  const v = (name: string, lang = "en-US") => ({ name, lang, voiceURI: name, default: false }) as SpeechSynthesisVoice;
  it("prefers a natural English voice, unless one was saved", () => {
    const voices = [v("Amélie Premium", "fr-FR"), v("Fred"), v("Samantha"), v("Ava (Premium)")];
    expect(pickVoice(voices)?.name).toBe("Ava (Premium)");
    expect(pickVoice(voices, "Fred")?.name).toBe("Fred");
    expect(pickVoice([v("Amélie", "fr-FR")])).toBeNull();
  });

  it("uses a natural voice once it is ready, unless a computer voice was saved", () => {
    const ready = { state: "ready" } as const;
    expect(pickNatural(null, ready)).toBe("velvet");
    expect(pickNatural("natural:emma", ready)).toBe("emma");
    expect(pickNatural("Microsoft Zira", ready)).toBeNull();
    expect(pickNatural("natural:emma", { state: "loading" })).toBeNull();
  });

  it("starts a long first sentence at a comma, without chopping numbers or short pieces", () => {
    expect(speechParts("Barcelona lead La Liga on 51 points from 18 matches, eight clear of Real Madrid. Only the top three could be confirmed.")).toEqual([
      "Barcelona lead La Liga on 51 points from 18 matches,",
      "eight clear of Real Madrid.",
      "Only the top three could be confirmed.",
    ]);
    expect(speechParts("Searching.")).toEqual(["Searching."]);
    const whole = "Yes, the build used 1,250 modules and finished without any warnings.";
    expect(speechParts(whole)).toEqual([whole]);
  });

  it("splits a reply into sentences the server accepts, and loses nothing", () => {
    expect(sentences("Scan complete. See app.ts for 3 faults! Proceed?")).toEqual(["Scan complete.", "See app.ts for 3 faults!", "Proceed?"]);
    const long = "word ".repeat(300).trim();
    expect(sentences(long).every((s) => s.length <= 501)).toBe(true);
    expect(sentences(long).join("")).toBe(long);
  });
});
