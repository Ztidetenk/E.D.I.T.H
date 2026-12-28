import type { ActiveProtocol, ProtocolFinished } from "@edith/shared/protocols";
import type { GateOutcome } from "@edith/shared/gate";
import type { ConfirmationGate } from "../gate/confirmationGate.ts";
import type { Protocol, Step } from "./definition.ts";

/** Names protocols on the gate, so that only their own questions are withdrawn when one is stopped. */
export const GATE_SOURCE = "PROTOCOL";

export interface StepResult {
  /** Markdown for the Intel Log. */
  text?: string;
  /** Replaces the usual spoken line. Null says nothing, because the step speaks for itself. */
  hud?: string | null;
  /** The step only set work going, so the protocol must not be called complete. */
  underway?: boolean;
}

/** Each action throws a readable error when it fails, and ends early once `signal` is aborted. */
export interface ProtocolActions {
  /** Throws when the protocol could not run right now. Called before anything starts. */
  check(protocol: Protocol): void;
  run(step: Step, signal: AbortSignal): Promise<StepResult>;
}

export interface EngineEvents {
  state(active: ActiveProtocol | null): void;
  finished(result: ProtocolFinished): void;
}

/** Carries the output of earlier commands along with the reason a later one failed. */
export class StepError extends Error {
  readonly text: string | undefined;
  constructor(message: string, text?: string) {
    super(message);
    this.text = text;
  }
}

export class StepAborted extends Error {}

/** Runs one protocol at a time, step by step, and stops at the first step that fails. */
export class ProtocolEngine {
  #gate: ConfirmationGate;
  #events: EngineEvents;
  #run: { active: ActiveProtocol; controller: AbortController } | null = null;

  constructor(gate: ConfirmationGate, events: EngineEvents) {
    this.#gate = gate;
    this.#events = events;
  }

  get active(): ActiveProtocol | null {
    return this.#run?.active ?? null;
  }

  /** Throws when the protocol cannot start. Resolves once it has ended, however it ended. */
  start(protocol: Protocol, actions: ProtocolActions): Promise<void> {
    if (this.#run) throw new Error(`The ${this.#run.active.name} protocol is still running.`);
    actions.check(protocol);
    this.#run = {
      active: { id: protocol.id, name: protocol.name, phase: protocol.requireConfirmation ? "confirming" : "running" },
      controller: new AbortController(),
    };
    this.#events.state(this.active);
    return this.#execute(protocol, actions, this.#run.controller.signal);
  }

  stop(): void {
    this.#run?.controller.abort();
    this.#gate.abortAll(GATE_SOURCE);
  }

  async #execute(protocol: Protocol, actions: ProtocolActions, signal: AbortSignal): Promise<void> {
    const { id, name } = protocol;
    const texts: string[] = [];
    let ending = `${name} complete.`;
    let hud: string | null | undefined;
    let end: Pick<ProtocolFinished, "outcome" | "message" | "hud">;
    try {
      const result = await this.#gate.runProtocol(
        { name: `${name} protocol`, requireConfirmation: protocol.requireConfirmation },
        GATE_SOURCE,
        async () => {
          if (this.#run) this.#run.active = { id, name, phase: "running" };
          this.#events.state(this.active);
          for (const step of protocol.steps) {
            if (signal.aborted) throw new StepAborted("Stopped.");
            const output = await actions.run(step, signal);
            if (output.text) texts.push(output.text);
            if (output.hud !== undefined) hud = output.hud;
            if (output.underway) ending = `${name} started.`;
          }
        },
      );
      end = result.ran
        ? { outcome: "done", message: ending, hud: hud === undefined ? ending : hud }
        : { outcome: "aborted", message: signal.aborted ? "Stopped." : abortReason(result.outcome), hud: null };
    } catch (error) {
      if (error instanceof StepError && error.text) texts.push(error.text);
      const message = error instanceof Error ? error.message : String(error);
      end =
        error instanceof StepAborted || signal.aborted
          ? { outcome: "aborted", message: signal.aborted ? "Stopped." : message, hud: null }
          : { outcome: "failed", message, hud: `${name} failed. ${message}` };
    }
    this.#run = null;
    this.#events.state(null);
    this.#events.finished({ type: "protocol.finished", id, name, ...end, text: texts.join("\n\n") || null });
  }
}

export function abortReason({ via }: GateOutcome): string {
  if (via === "timeout") return "Not run, because nobody confirmed it in time.";
  if (via === "shutdown") return "Stopped.";
  return "Aborted on the HUD.";
}
