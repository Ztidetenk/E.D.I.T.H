import type { Recognition, RecognitionResultEvent } from "./onDevice";

export type ListenerState = "off" | "talking";

export interface ListenerOptions {
  create: () => Recognition;
  /** Everything said during one hold, or "" when nothing was heard. */
  onSaid: (text: string) => void;
  onState?: (state: ListenerState) => void;
  onInterim?: (text: string) => void;
  onError?: (message: string) => void;
}

/** How long to wait for the last words after the key is released. */
const FINISH_MS = 3000;

const FATAL: Record<string, string> = {
  "not-allowed": "The browser blocked the microphone. Allow it for this page, then try again.",
  "service-not-allowed": "On-device speech recognition is not ready in this browser. Listening is off, and nothing was sent to a server.",
  "audio-capture": "No microphone was found.",
  "language-not-supported": "This language has no on-device speech recognition here.",
  network: "The browser tried to reach a speech server, so listening was stopped.",
};

/** Push to talk: listens from press() to release(), and at no other time. */
export class VoiceListener {
  private talking = false;
  private said: string[] = [];
  private interim = "";
  private current: Recognition | null = null;
  private restartTimer?: ReturnType<typeof setTimeout>;
  private finishTimer?: ReturnType<typeof setTimeout>;
  private quickEnds = 0;

  private readonly o: ListenerOptions;

  constructor(options: ListenerOptions) {
    this.o = options;
  }

  press(): void {
    if (this.talking && !this.finishTimer) return;
    this.stopFinishing();
    // Start clean, so nothing from an earlier hold is included.
    this.drop();
    this.said = [];
    this.interim = "";
    this.quickEnds = 0;
    this.setTalking(true);
    this.begin();
  }

  release(): void {
    if (!this.talking || this.finishTimer) return;
    this.finishTimer = setTimeout(() => this.finish(), FINISH_MS);
    if (this.current) this.current.stop();
    else this.finish();
  }

  dispose(): void {
    this.stopFinishing();
    this.drop();
    this.setTalking(false);
  }

  private begin(): void {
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
      // A dropped recogniser can still deliver.
      if (this.current === r) this.onResult(e as RecognitionResultEvent);
    });
    r.addEventListener("error", (e) => {
      if (this.current !== r) return;
      const { error } = e as unknown as { error: string };
      // Silence is normal during a hold. Everything else would leave the operator talking to nobody.
      if (error !== "no-speech") this.fail(FATAL[error] ?? `The browser stopped listening (${error}). Try again.`);
    });
    r.addEventListener("end", () => {
      if (this.current !== r) return;
      this.current = null;
      if (this.finishTimer) return this.finish();
      // Browsers end a session after silence, even while the key is held. Slow down if it keeps ending at once.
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
      else if (text) this.said.push(text);
    }
    this.interim = interim.trim();
    this.o.onInterim?.(this.text);
  }

  private get text(): string {
    return [...this.said, this.interim].join(" ").trim();
  }

  private finish(): void {
    const said = this.text;
    this.stopFinishing();
    this.drop();
    this.o.onInterim?.("");
    this.setTalking(false);
    this.o.onSaid(said);
  }

  private stopFinishing(): void {
    clearTimeout(this.finishTimer);
    this.finishTimer = undefined;
  }

  private fail(message: string): void {
    this.stopFinishing();
    this.drop();
    this.o.onInterim?.("");
    this.setTalking(false);
    this.o.onError?.(message);
  }

  private setTalking(on: boolean): void {
    if (this.talking === on) return;
    this.talking = on;
    this.o.onState?.(on ? "talking" : "off");
  }
}
