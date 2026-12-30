import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VoiceListener, type ListenerState } from "./listener";
import { checkSupport, createLocalRecognition, type Recognition } from "./onDevice";
import { isStandDown, withoutName } from "./phrases";
import { keyLabel, readTalkKey, watchTalkKey, type TalkKey } from "./talkKey";
import { actingParts, pickNatural, pickVoice, sentences, speechParts } from "./speech";

/** The silence between parts, in characters of speech, when they are made one after the other. */
function waits(parts: string[], speed: number): number {
  let made = 0;
  let played = 0;
  let silent = 0;
  for (const [i, { length }] of parts.entries()) {
    made += length / speed;
    const start = Math.max(made, played);
    if (i) silent += start - played;
    played = start + length;
  }
  return silent;
}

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
    ["EDITH, scan this", "scan this"],
    ["hey Edith initiate repo audit", "initiate repo audit"],
    ["Hey edit, scan this", "scan this"],
    ["E.D.I.T.H. scan this", "scan this"],
    ["scan this", "scan this"],
    ["please edit this file", "please edit this file"],
    ["who was Edith Piaf", "who was Edith Piaf"],
  ])("the name is optional in %j", (said, expected) => expect(withoutName(said)).toBe(expected));

  it.each([
    ["EDITH, stand down all drones", true],
    ["Stand down all drones", true],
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
      onSaid: (t) => commands.push(t),
      onState: (s) => states.push(s),
      onError: (e) => errors.push(e),
    });
  });
  afterEach(() => {
    l.dispose();
    vi.useRealTimers();
  });

  it("opens no microphone until the key is held, and closes it afterwards", () => {
    expect(FakeRecognition.made).toEqual([]);
    l.press();
    expect(latest().running).toBe(true);
    l.release();
    vi.advanceTimersByTime(60_000);
    expect(FakeRecognition.made.map((r) => r.running)).toEqual([false]);
    expect(states).toEqual(["talking", "off"]);
    expect(commands).toEqual([""]);
  });

  it("joins everything said during a hold, also words that were not final yet", () => {
    l.press();
    latest().say("scan this repo");
    latest().say("and list the bugs", false);
    l.release();
    expect(commands).toEqual(["scan this repo and list the bugs"]);
  });

  it("keeps an earlier hold out of the next one", () => {
    l.press();
    const before = latest();
    before.stop = () => {}; // Still working on the last words.
    before.say("old words");
    l.release();
    l.press();
    before.say("more old words");
    latest().say("new words");
    l.release();
    expect(commands).toEqual(["new words"]);
  });

  it("listens on when the browser ends a session during a hold, but stops on a network error", () => {
    l.press();
    latest().say("first part");
    latest().stop();
    vi.advanceTimersByTime(1000);
    expect(FakeRecognition.made.length).toBe(2);
    latest().fail("network");
    vi.advanceTimersByTime(60_000);
    expect(FakeRecognition.made.length).toBe(2);
    expect(errors[0]).toContain("speech server");
    expect(states.at(-1)).toBe("off");
    expect(commands).toEqual([]);
  });
});

describe("talk key", () => {
  const key = (type: string, code: string, extra: object = {}) =>
    Object.assign(new Event(type, { cancelable: true }), { code, key: code === "Space" ? " " : "Control", ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, repeat: false, ...extra });
  const setUp = (talk: TalkKey = { code: "Space", ctrl: true }) => {
    const target = new EventTarget();
    const log: string[] = [];
const note = (name: string) => () => log.push(name);
    watchTalkKey(talk, { press: note("press"), release: note("release"), cancel: note("cancel") }, target);
    const send = (e: Event) => (target.dispatchEvent(e), e.defaultPrevented);
    return { log, send };
  };

  it("is held once however often it repeats, and types no spaces when Ctrl is let go first", () => {
    const { log, send } = setUp();
    expect(send(key("keydown", "Space", { ctrlKey: true }))).toBe(true);
    expect(send(key("keydown", "Space", { ctrlKey: true, repeat: true }))).toBe(true);
    send(key("keyup", "ControlLeft"));
    expect(send(key("keydown", "Space", { repeat: true }))).toBe(true);
    expect(send(key("keyup", "Space"))).toBe(true);
    expect(log).toEqual(["press", "release"]);
    expect(send(key("keydown", "Space"))).toBe(false);
  });

  it("leaves other keys alone, and lets go when the window loses focus", () => {
    const { log, send } = setUp();
    for (const e of [key("keydown", "Space"), key("keydown", "Space", { ctrlKey: true, altKey: true }), key("keydown", "KeyC", { ctrlKey: true })]) {
      expect(send(e)).toBe(false);
    }
    send(key("keydown", "Space", { ctrlKey: true }));
    send(new Event("blur"));
    expect(log).toEqual(["press", "release"]);
  });

  it("Right Ctrl alone talks, but stays out of shortcuts", () => {
    vi.useFakeTimers();
    const { log, send } = setUp({ code: "ControlRight" });
    const ctrl = { ctrlKey: true };
    send(key("keydown", "ControlRight", ctrl));
    vi.advanceTimersByTime(300);
    send(key("keydown", "ControlRight", { ...ctrl, repeat: true }));
    expect(log).toEqual(["press"]);
    send(key("keyup", "ControlRight"));
    expect(log.splice(0)).toEqual(["press", "release"]);

    send(key("keydown", "ControlRight", ctrl));
    expect(send(key("keydown", "KeyC", ctrl))).toBe(false);
    vi.advanceTimersByTime(300);
    send(key("keyup", "ControlRight"));
    expect(log).toEqual([]);

    send(key("keydown", "ControlRight", ctrl));
    vi.advanceTimersByTime(300);
    send(key("keydown", "KeyC", ctrl));
    send(key("keyup", "ControlRight"));
    expect(log.splice(0)).toEqual(["press", "cancel"]);

    send(key("keydown", "ControlRight", ctrl));
    send(key("keyup", "ControlRight"));
    expect(log).toEqual(["press", "release"]);
    vi.useRealTimers();
  });

  it.each([
    ["F8", {}, "F8"],
    ["KeyM", { ctrlKey: true, shiftKey: true }, "Ctrl+Shift+M"],
    ["Space", { ctrlKey: true }, "Ctrl+Space"],
    ["ControlRight", { ctrlKey: true }, "Right Ctrl"],
    ["KeyM", {}, null],
    ["Enter", {}, null],
    ["KeyC", { ctrlKey: true }, null],
  ])("choosing %s with %j gives %s", (code, extra, label) => {
    const read = readTalkKey(key("keydown", code, extra) as unknown as KeyboardEvent);
    expect(typeof read === "string" ? null : keyLabel(read)).toBe(label);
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
  });

  it("keeps lines whole for a voice that acts, and never leaves a sound alone", () => {
    expect(actingParts("Again? The build broke on line twelve. I told you. Not that file, ever. [sigh]", 5)).toEqual([
      "Again? The build broke on line twelve.",
      "I told you. Not that file, ever. [sigh]",
    ]);
    expect(actingParts("Done. [laugh]", 5)).toEqual(["Done. [laugh]"]);
    expect(actingParts("A sentence of some length. ".repeat(30), 20).every((part) => part.length <= 260)).toBe(true);
    const long = "The build is green again. " + "I moved the parser into its own file, renamed two functions, and wrote a test for the empty case. " + "Nothing else changed.";
    for (const speed of [0.9, 1.5, 5, 20]) {
      const parts = actingParts(long, speed);
      expect(parts.join(" ")).toBe(long);
      // Each part is made while the ones before it play, as far as the commas allow it.
      if (speed >= 5) expect(waits(parts, speed)).toBe(0);
    }
    expect(waits(actingParts(long, 1.5), 1.5)).toBeLessThan(waits([long.slice(0, 25), long.slice(26)], 1.5) / 2);
    expect(actingParts(long, 20)).toHaveLength(2);
    expect(actingParts("You moved the parser into its own file, renamed two functions and broke the build.", 5)[0]).toBe("You moved the parser into its own file,");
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
