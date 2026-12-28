import type { DroneKind } from "@edith/shared/drones";
import type { ProtocolInfo } from "@edith/shared/protocols";

export type Step =
  | { kind: "prompt"; prompt: string }
  | { kind: "drone"; drone: DroneKind; cwd?: string; prompt?: string }
  | { kind: "command"; command: string }
  | { kind: "report" };

export interface Protocol {
  id: string;
  name: string;
  description: string;
  requireConfirmation: boolean;
  steps: Step[];
}

export interface ProtocolFile {
  protocols: Protocol[];
  problems: string[];
}

type Fields = Record<string, unknown>;

/** Reads config/protocols.json. A protocol with a mistake is left out, and the others still work. */
export function parseProtocols(json: string): ProtocolFile {
  const protocols: Protocol[] = [];
  const problems: string[] = [];
  let entries: unknown;
  try {
    entries = (JSON.parse(json.replace(/^\uFEFF/, "")) as Fields | null)?.protocols;
  } catch (error) {
    return { protocols, problems: [`protocols.json is not valid JSON: ${(error as Error).message}`] };
  }
  if (!Array.isArray(entries)) return { protocols, problems: ['protocols.json needs a "protocols" list.'] };

  entries.forEach((entry: unknown, i) => {
    const label = isFields(entry) && typeof entry.id === "string" ? entry.id : `Protocol ${i + 1}`;
    try {
      const protocol = readProtocol(entry);
      const clash = protocols.find((p) => p.id === protocol.id || sameName(p.name, protocol.name));
      if (clash) throw new Error(`has the same id or name as ${clash.id}`);
      protocols.push(protocol);
    } catch (error) {
      problems.push(`${label} ${(error as Error).message}.`);
    }
  });
  return { protocols, problems };
}

function readProtocol(entry: unknown): Protocol {
  if (!isFields(entry)) throw new Error("is not an object");
  // Catches a misspelled requireConfirmation, which would otherwise run without asking.
  onlyKnown(entry, ["id", "name", "description", "requireConfirmation", "steps"]);
  const { requireConfirmation = false, description = "" } = entry;
  if (typeof requireConfirmation !== "boolean") throw new Error("needs requireConfirmation to be true or false");
  if (typeof description !== "string") throw new Error("needs its description to be text");
  if (!Array.isArray(entry.steps) || entry.steps.length === 0) throw new Error("has no steps");
  const steps = entry.steps.map(readStep);
  if (steps.slice(0, -1).some((step) => step.kind === "prompt")) {
    throw new Error("can only have a prompt as its last step");
  }
  return { id: text(entry, "id"), name: text(entry, "name"), description, requireConfirmation, steps };
}

function readStep(step: unknown): Step {
  if (!isFields(step)) throw new Error("has a step that is not an object");
  if ("drone" in step) {
    onlyKnown(step, ["drone", "cwd", "prompt"]);
    if (step.drone !== "claude" && step.drone !== "shell") throw new Error('has a drone that is not "claude" or "shell"');
    if (step.prompt !== undefined && step.drone !== "claude") throw new Error("gives a prompt to a shell drone");
    return {
      kind: "drone",
      drone: step.drone,
      ...(step.cwd === undefined ? {} : { cwd: text(step, "cwd") }),
      ...(step.prompt === undefined ? {} : { prompt: text(step, "prompt") }),
    };
  }
  if ("prompt" in step) {
    onlyKnown(step, ["prompt"]);
    return { kind: "prompt", prompt: text(step, "prompt") };
  }
  if ("command" in step) {
    onlyKnown(step, ["command"]);
    return { kind: "command", command: text(step, "command") };
  }
  if (step.report === "system") {
    onlyKnown(step, ["report"]);
    return { kind: "report" };
  }
  throw new Error('has a step without a "prompt", "drone", "command" or "report": "system"');
}

export function describe({ id, name, description, requireConfirmation, steps }: Protocol): ProtocolInfo {
  return {
    id,
    name,
    description,
    requireConfirmation,
    usesBrain: steps.some((step) => step.kind === "prompt"),
    steps: steps.map((step) => {
      switch (step.kind) {
        case "prompt":
          return "Sends E.D.I.T.H. a prompt";
        case "drone":
          return `Deploys a ${step.drone} drone${step.prompt ? " with a task" : ""}${step.cwd ? ` in ${step.cwd}` : ""}`;
        case "command":
          return `Runs ${step.command}`;
        case "report":
          return "Reads out the system status";
      }
    }),
  };
}

const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function text(fields: Fields, key: string): string {
  const value = fields[key];
  if (typeof value !== "string" || !value.trim()) throw new Error(`needs "${key}" to be text`);
  return value.trim();
}

function onlyKnown(fields: Fields, known: string[]): void {
  const unknown = Object.keys(fields).find((key) => !known.includes(key));
  if (unknown !== undefined) throw new Error(`has an unknown setting "${unknown}"`);
}
