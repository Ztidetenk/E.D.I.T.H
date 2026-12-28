import type { BrainEvent } from "@edith/shared/protocol";

/** Where the seconds of one run went, counted from the moment the prompt arrived. Holds no prompt text. */
export class RunTiming {
  readonly #label: string;
  readonly #start: number;
  readonly #now: () => number;
  readonly #steps: string[] = [];
  readonly #tools = new Map<string, { name: string; from: string }>();
  readonly #seen = new Set<string>();
  #requests = 0;

  constructor(label: string, start: number, now = Date.now) {
    this.#label = label;
    this.#start = start;
    this.#now = now;
  }

  /** Notes a step the first time it happens. */
  mark(step: string): void {
    if (this.#seen.has(step)) return;
    this.#seen.add(step);
    this.#steps.push(`${step} ${this.#at()}`);
  }

  countRequest(): void {
    this.#requests++;
  }

  note(event: BrainEvent): void {
    if (event.type === "brain.session") this.mark("Claude up");
    if (event.type === "brain.delta") this.mark("first word");
    if (event.type === "brain.hud") this.mark("spoken line");
    if (event.type === "brain.tool") this.#tools.set(event.toolUseId, { name: event.name, from: this.#at() });
    if (event.type === "brain.toolResult") {
      const tool = this.#tools.get(event.toolUseId);
      if (tool) this.#steps.push(`${tool.name} ${tool.from}-${this.#at()}`);
      this.#tools.delete(event.toolUseId);
    }
  }

  get line(): string {
    return [this.#label, ...this.#steps, `${this.#requests} model requests`].join(" | ");
  }

  #at(): string {
    return `${((this.#now() - this.#start) / 1000).toFixed(1)}s`;
  }
}
