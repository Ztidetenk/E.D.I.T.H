import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

export const SESSION_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** The Claude Code session that E.D.I.T.H. is talking in. With a file, it survives a restart. */
export class Conversation {
  #file: string | null;
  #workdir: string;
  #sessionId: string | null = null;

  constructor(file: string | null = null, workdir = "") {
    this.#file = file;
    this.#workdir = workdir;
    if (file) this.#sessionId = load(file, workdir);
  }

  get sessionId(): string | null {
    return this.#sessionId;
  }

  set(sessionId: string | null): void {
    if (sessionId === this.#sessionId) return;
    this.#sessionId = sessionId;
    if (!this.#file) return;
    try {
      mkdirSync(path.dirname(this.#file), { recursive: true });
      writeFileSync(`${this.#file}.new`, JSON.stringify({ sessionId, workdir: this.#workdir }), { mode: 0o600 });
      renameSync(`${this.#file}.new`, this.#file);
    } catch (error) {
      console.error(`[brain] could not save ${this.#file}. The conversation is kept until the server stops.`, error);
    }
  }
}

/** Claude Code finds a session only from the folder it was started in. */
function load(file: string, workdir: string): string | null {
  try {
    const saved = JSON.parse(readFileSync(file, "utf8")) as { sessionId?: unknown; workdir?: unknown };
    const { sessionId } = saved;
    return saved.workdir === workdir && typeof sessionId === "string" && SESSION_ID.test(sessionId) ? sessionId : null;
  } catch {
    return null; // Nothing saved yet, or nothing readable.
  }
}
