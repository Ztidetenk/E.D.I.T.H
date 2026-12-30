import { tidySounds, withoutSounds } from "@edith/shared/speech";
import { takeMemories } from "@edith/shared/mind";
import { lastMood, type Mood, stripMood, takeThought } from "@edith/shared/mood";
import type { BrainEvent, BrainResult } from "@edith/shared/protocol";

type Json = Record<string, unknown>;

/** Claude tagged its mood. The mood engine decides what becomes of it. */
export interface MoodTag {
  type: "mood.tag";
  mood: Mood;
}

/** Far longer than an inner monologue gets. */
const MUSING = 1000;

/** Turns the lines of `--output-format stream-json` into BrainEvents and mood tags. */
export class StreamReader {
  result: { isError: boolean; message: string; event: BrainResult } | null = null;
  /** The key source from system/init, when it is not the claude.ai login. */
  foreignCredential: string | null = null;
  loginRejected = false;
  /** Every skill that Claude Code found, from system/init. */
  skills: string[] = [];
  /** What she wants to keep or drop, from the whole reply. */
  memories: { remember: string[]; forget: number[] } = { remember: [], forget: [] };
  #toolsRunning = new Set<string>();
  #requestId: string;
  #sessionId = "";
  #answers: string[] = [];
  /** Streamed text that may still become a whole <hud> block. */
  #unspoken = "";
  /** The end of the streamed text, which may hold an inner monologue. */
  #thinking = "";
  /** The mood tag that was reported last, until a <hud> block ends. */
  #tagged: Mood | null = null;

  constructor(requestId: string) {
    this.#requestId = requestId;
  }

  /** Silence is normal now: a tool runs, or the answer is in and background work is finishing. */
  get isWorking(): boolean {
    return this.#toolsRunning.size > 0 || this.result !== null;
  }

  read(line: string): (BrainEvent | MoodTag)[] {
    let message: Json;
    try {
      const parsed: unknown = JSON.parse(line);
      if (!isObject(parsed)) return [];
      message = parsed;
    } catch {
      return [];
    }
    const requestId = this.#requestId;
    // Only the main conversation is spoken, but subagent tool calls belong in the feed.
    const fromSubagent = typeof message.parent_tool_use_id === "string";

    if (message.type === "system" && message.subtype === "init") {
      const source = message.apiKeySource;
      if (typeof source === "string" && source !== "none" && source !== "oauth") {
        this.foreignCredential = source;
        return [];
      }
      if (Array.isArray(message.skills)) this.skills = message.skills.filter((name) => typeof name === "string");
      const first = !this.#sessionId;
      this.#sessionId = string(message.session_id);
      // Background work can start another turn, which repeats init.
      return first
        ? [{ type: "brain.session", requestId, sessionId: this.#sessionId, model: string(message.model) || null }]
        : [];
    }

    if (message.type === "system" && message.subtype === "api_retry") {
      if (message.error === "authentication_failed") this.loginRejected = true;
      return [
        {
          type: "brain.retry",
          requestId,
          attempt: Number(message.attempt) || 0,
          maxRetries: Number(message.max_retries) || 0,
          reason: string(message.error) || "unknown",
        },
      ];
    }

    if (message.type === "stream_event" && !fromSubagent) {
      const delta = isObject(message.event) ? message.event.delta : null;
      if (!isObject(delta) || delta.type !== "text_delta" || typeof delta.text !== "string") return [];
      return [{ type: "brain.delta", requestId, text: delta.text }, ...this.#takeHud(delta.text), ...this.#takeThought(delta.text)];
    }

    if (message.type === "assistant" || message.type === "user") {
      if (message.error === "authentication_failed") this.loginRejected = true;
      const content = isObject(message.message) ? message.message.content : null;
      if (!Array.isArray(content)) return [];
      return content.filter(isObject).flatMap((block): BrainEvent[] => {
        if (message.type === "assistant" && block.type === "tool_use") {
          this.#toolsRunning.add(string(block.id));
          return [
            {
              type: "brain.tool",
              requestId,
              toolUseId: string(block.id),
              name: string(block.name),
              target: toolTarget(block.input),
            },
          ];
        }
        if (message.type === "user" && block.type === "tool_result") {
          this.#toolsRunning.delete(string(block.tool_use_id));
          return [
            {
              type: "brain.toolResult",
              requestId,
              toolUseId: string(block.tool_use_id),
              isError: block.is_error === true,
            },
          ];
        }
        return [];
      });
    }

    if (message.type === "result") {
      const text = string(message.result);
      const isError = message.is_error === true || message.subtype !== "success";
      if (!isError) {
        this.loginRejected = false;
        this.#answers.push(text);
      }
      const { text: reply, ...memories } = takeMemories(this.#answers.join("\n\n"));
      this.memories = memories;
      const { thought, ...answer } = splitHud(reply);
      const errors = Array.isArray(message.errors) ? message.errors.filter((e) => typeof e === "string") : [];
      this.result = {
        isError,
        message: text || errors.join("\n") || string(message.subtype),
        event: {
          type: "brain.result",
          requestId,
          sessionId: string(message.session_id) || this.#sessionId,
          ...answer,
          ...(thought && { thought }),
          denied: Array.isArray(message.permission_denials)
            ? message.permission_denials
                .filter(isObject)
                .map((denial) => ({ name: string(denial.tool_name), target: toolTarget(denial.tool_input) }))
            : [],
          durationMs: Number(message.duration_ms) || 0,
        },
      };
    }
    return [];
  }

  #takeHud(text: string): (BrainEvent | MoodTag)[] {
    this.#unspoken += text;
    const events: (BrainEvent | MoodTag)[] = [];
    // Reported before the line it belongs to is complete, so that the HUD changes first.
    const mood = lastMood(this.#unspoken);
    if (mood && mood !== this.#tagged) events.push({ type: "mood.tag", mood });
    this.#tagged = mood;
    const end = this.#unspoken.toLowerCase().lastIndexOf("</hud>");
    if (end === -1) return events;
    const spoken = takeSpoken(this.#unspoken.slice(0, end + "</hud>".length)).spoken;
    const hud = withoutSounds(spoken).trim();
    this.#unspoken = this.#unspoken.slice(end + "</hud>".length);
    this.#tagged = lastMood(this.#unspoken);
    if (hud) events.push({ type: "brain.hud", requestId: this.#requestId, hud, ...(spoken !== hud && { spoken }) });
    return events;
  }

  /** The inner monologue, once it is whole. It is reported apart from the spoken line, so that this one never waits for it. */
  #takeThought(text: string): BrainEvent[] {
    this.#thinking = (this.#thinking + text).slice(-MUSING);
    const end = this.#thinking.toLowerCase().lastIndexOf("</thought>");
    if (end === -1) return [];
    const thought = withoutSounds(takeThought(this.#thinking).thought ?? "").trim();
    this.#thinking = this.#thinking.slice(end + "</thought>".length);
    return thought ? [{ type: "brain.thought", requestId: this.#requestId, thought }] : [];
  }
}

export function splitHud(answer: string): { hud: string | null; thought: string | null; text: string } {
  const { thought, text: rest } = takeThought(answer);
  const { spoken, text } = takeSpoken(rest);
  return { hud: withoutSounds(spoken).trim() || null, thought: thought && withoutSounds(thought).trim(), text };
}

function takeSpoken(answer: string): { spoken: string; text: string } {
  const spoken: string[] = [];
  const text = stripMood(answer).replace(/<hud>([\s\S]*?)<\/hud>/gi, (_, line: string) => {
    if (line.trim()) spoken.push(tidySounds(line.trim()));
    return "";
  });
  return { spoken: spoken.join(" "), text: text.trim() };
}

function toolTarget(input: unknown): string {
  if (!isObject(input)) return "";
  for (const key of ["file_path", "notebook_path", "command", "pattern", "query", "url", "description", "path", "skill"]) {
    const value = input[key];
    if (typeof value === "string" && value) {
      const line = value.replace(/\s+/g, " ").trim();
      return line.length > 120 ? `${line.slice(0, 119)}…` : line;
    }
  }
  return "";
}

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function string(value: unknown): string {
  return typeof value === "string" ? value : "";
}
