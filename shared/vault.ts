/** Messages that keep the Directives panel and the Markdown vault in step. */

export interface Directive {
  /** Line in directives.md, counted from 0. */
  line: number;
  text: string;
  done: boolean;
}

export interface VaultUpdate {
  type: "vault.update";
  vaultPath: string;
  /** Identifies the exact file contents that the line numbers belong to. */
  rev: string;
  directives: Directive[];
  /** Entries of schedule.md, without headings. */
  schedule: string[];
  /** Why the directives cannot be shown, or null. */
  problem: string | null;
}

export type VaultServerMessage = VaultUpdate | { type: "vault.error"; message: string };

/**
 * Ticks or unticks one directive. The file can change between showing the list and this click, so the
 * line number alone is not enough: `rev` and `text` say which directive the person was looking at.
 */
export interface VaultToggle {
  type: "vault.toggle";
  rev: string;
  line: number;
  text: string;
  /** The state to end up in, so that a repeated click does nothing. */
  done: boolean;
}

/** Returns null for anything that is not a well-formed toggle. */
export function parseVaultToggle(raw: unknown): VaultToggle | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { type, rev, line, text, done } = raw as Record<string, unknown>;
  if (type !== "vault.toggle" || typeof rev !== "string" || typeof text !== "string") return null;
  if (!Number.isInteger(line) || typeof done !== "boolean") return null;
  return { type, rev, line: line as number, text, done };
}
