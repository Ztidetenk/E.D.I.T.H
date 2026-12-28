import type { Recognition, RecognitionResultEvent } from "./onDevice.ts";
import { afterWakeWord } from "./phrases.ts";

export type ListenerState = "off" | "standby" | "armed" | "talking" | "muted";

export interface ListenerOptions {
  create: () => Recognition;
  /** A finished command, with the wake word removed. */
  onCommand: (text: string) => void;
  /** Every finished sentence, before the wake word is looked for. Return true to consume it. */
  onSentence?: (text: string) => boolean;
  onState?: (state: ListenerState) => void;
  onInterim?: (text: string) => void;
  /** Listening has stopped and will not restart by itself. */
  onError?: (message: string) => void;
}

const ARMED_MS = 6000;
/** Speaker sound still reaches the microphone for a moment after the voice ends. */
const ECHO_TAIL_MS = 500;
/** How long to wait for the last words after push to talk is released. */
const FINISH_MS = 3000;

const FATAL: Record<string, string> = {
  "not-allowed": "The browser blocked the microphone. Allow it for this page, then turn listening on again.",
  "service-not-allowed": "On-device speech recognition is not ready in this browser. Listening is off, and nothing was sent to a server.",
  "audio-capture": "No microphone was found.",
  "language-not-supported": "This language has no on-device speech recognition here.",
  network: "The browser tried to reach a speech server, so listening was stopped.",
};

/** Runs one recogniser at a time and switches it between wake word and push to talk. */
export class VoiceListener {
  private wake = false;
  private ptt = false;
  private pttText: string[] = [];
  private pttInterim = "";
  private muted = false;
  private current: Recognition | null = null;
  private armedUntil = 0;
  private armedTimer?: ReturnType<typeof setTimeout>;
  private restartTimer?: ReturnType<typeof setTimeout>;
  private muteTimer?: ReturnType<typeof setTimeout>;
  private finishTimer?: ReturnType<typeof setTimeout>;
  private quickEnds = 0;
  private lastState: ListenerState = "off";

  private readonly o: ListenerOptions;

  constructor(options: ListenerOptions) {
    this.o = options;
  }

  setWake(on: boolean): void {
    if (this.wake === on) return;
    this.wake = on;
    this.quickEnds = 0;
    if (!on) this.disarm();
    if (!this.ptt) on ? this.begin() : this.drop();
    this.report();
  }

  pressToTalk(): void {
    if (this.ptt && !this.finishTimer) return;
    clearTimeout(this.finishTimer);
    this.finishTimer = undefined;
    // The key takes over at once, even inside the echo tail. The caller has already cut E.D.I.T.H. off.
    clearTimeout(this.muteTimer);
    this.muted = false;
    this.disarm();
    this.ptt = true;
    this.pttText = [];
    this.pttInterim = "";
    // Start clean, so nothing said before the key went down is included.
    this.drop();
    this.begin();
    this.report();
  }

  releaseToTalk(): void {
    if (!this.ptt || this.finishTimer) return;
    this.finishTimer = setTimeout(() => this.finishTalk(), FINISH_MS);
    if (this.current) this.current.stop();
    else this.finishTalk();
  }

  /** Call with true when E.D.I.T.H. starts speaking and false when it ends. */
  setSpeaking(speaking: boolean): void {
    clearTimeout(this.muteTimer);
    if (speaking) {
      this.muted = true;
      this.drop();
      this.report();
      return;
    }
    this.muteTimer = setTimeout(() => {
      this.muted = false;
      if (this.wake || this.ptt) this.begin();
      this.report();
    }, this.ptt ? 0 : ECHO_TAIL_MS);
  }

  dispose(): void {
    this.wake = this.ptt = false;
    for (const t of [this.armedTimer, this.restartTimer, this.muteTimer, this.finishTimer]) clearTimeout(t);
    this.drop();
  }

  private begin(): void {
    clearTimeout(this.restartTimer);
    if (this.current || this.muted) return;
    let r: Recognition;
    try {
      r = this.o.create();
    } catch (e) {
      this.fail(e instanceof Error ? e.message : String(e));
      return;
    }
    this.current = r;
    const startedAt = Date.now();
    r.addEventListener("result", (e) => {
      // A dropped recogniser can still deliver, for example while E.D.I.T.H. is speaking.
      if (this.current === r) this.onResult(e as RecognitionResultEvent);
    });
    r.addEventListener("error", (e) => {
      if (this.current !== r) return;
      const message = FATAL[(e as unknown as { error: string }).error];
      if (message) this.fail(message);
    });
    r.addEventListener("end", () => {
      if (this.current !== r) return;
      this.current = null;
      if (this.finishTimer) return this.finishTalk();
      if (!this.wake && !this.ptt) return;
      // Browsers end a session after silence. Restart, but slow down if it keeps ending at once.
      this.quickEnds = Date.now() - startedAt < 1000 ? this.quickEnds + 1 : 0;
      this.restartTimer = setTimeout(() => this.begin(), Math.min(200 * 2 ** this.quickEnds, 10_000));
    });
    try {
      r.start();
    } catch (e) {
      this.fail(e instanceof Error ? e.message : String(e));
    }
  }

  private drop(): void {
    clearTimeout(this.restartTimer);
    const r = this.current;
    this.current = null;
    r?.abort();
  }

  private onResult(e: RecognitionResultEvent): void {
    let interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const result = e.results[i]!;
      const text = (result[0]?.transcript ?? "").trim();
      if (!result.isFinal) interim += `${text} `;
      else if (text) this.onFinal(text);
    }
    this.pttInterim = interim.trim();
    this.o.onInterim?.([...(this.ptt ? this.pttText : []), interim.trim()].join(" ").trim());
  }

  private onFinal(text: string): void {
    if (this.ptt) {
      this.pttText.push(text);
      return;
    }
    if (this.o.onSentence?.(text)) return this.disarm();
    const command = afterWakeWord(text);
    if (command) {
      this.disarm();
      this.o.onCommand(command);
    } else if (command === "") {
      this.arm();
    } else if (Date.now() < this.armedUntil) {
      this.disarm();
      this.o.onCommand(text);
    }
  }

  private finishTalk(): void {
    clearTimeout(this.finishTimer);
    this.finishTimer = undefined;
    this.ptt = false;
    this.drop();
    const said = [...this.pttText, this.pttInterim].join(" ").trim();
    this.pttText = [];
    this.pttInterim = "";
    this.o.onInterim?.("");
    if (this.wake) this.begin();
    this.report();
    if (!said || this.o.onSentence?.(said)) return;
    const command = afterWakeWord(said) ?? said;
    if (command) this.o.onCommand(command);
  }

  private arm(): void {
    clearTimeout(this.armedTimer);
    this.armedUntil = Date.now() + ARMED_MS;
    this.armedTimer = setTimeout(() => this.disarm(), ARMED_MS);
    this.report();
  }

  private disarm(): void {
    clearTimeout(this.armedTimer);
    this.armedUntil = 0;
    this.report();
  }

  private fail(message: string): void {
    this.wake = this.ptt = false;
    clearTimeout(this.finishTimer);
    this.finishTimer = undefined;
    this.drop();
    this.disarm();
    this.o.onError?.(message);
  }

  private report(): void {
    const state: ListenerState = this.ptt
      ? "talking"
      : !this.wake
        ? "off"
        : this.muted
          ? "muted"
          : this.armedUntil
            ? "armed"
            : "standby";
    if (state === this.lastState) return;
    this.lastState = state;
    this.o.onState?.(state);
  }
}
