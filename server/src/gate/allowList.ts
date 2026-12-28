import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { AllowedAction } from '@edith/shared/gate';
import type { Permission, RuleKey } from './permission.ts';

type Rule = AllowedAction & { key: RuleKey };

/**
 * What the person allowed from now on, and whether everything but risky commands is approved. The file is read once at start and never again, so a change
 * made to it while E.D.I.T.H. runs has no effect.
 */
export class AllowList {
  readonly file: string;
  #rules: Rule[];
  #auto: boolean;
  #listeners = new Set<() => void>();

  constructor(file: string) {
    this.file = file;
    ({ rules: this.#rules, auto: this.#auto } = load(file));
  }

  get auto(): boolean {
    return this.#auto;
  }

  setAuto(on: boolean): void {
    if (on === this.#auto) return;
    this.#auto = on;
    this.#changed();
  }

  list(): AllowedAction[] {
    return this.#rules.map(({ key: _, ...shown }) => shown);
  }

  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  }

  covers({ rule }: Permission): boolean {
    return rule !== null && this.#rules.some(({ key }) => sameKey(key, rule.key));
  }

  add({ rule, title, action }: Permission): void {
    if (!rule) return;
    // A changed script replaces its old entry.
    this.#rules = this.#rules.filter(({ key }) => !sameTarget(key, rule.key));
    const shown = rule.key.tool === 'write' ? action.split('\n', 1)[0]! : action;
    this.#rules.push({ id: randomUUID(), title, action: shown, covers: rule.covers, createdAt: Date.now(), key: rule.key });
    this.#changed();
  }

  remove(id: string): void {
    const left = this.#rules.filter((rule) => rule.id !== id);
    if (left.length === this.#rules.length) return;
    this.#rules = left;
    this.#changed();
  }

  #changed(): void {
    try {
      mkdirSync(path.dirname(this.file), { recursive: true });
      // Written next to it and moved, so that a crash never leaves half a file.
      writeFileSync(`${this.file}.new`, JSON.stringify({ auto: this.#auto, rules: this.#rules }, null, 2), { mode: 0o600 });
      renameSync(`${this.file}.new`, this.file);
    } catch (error) {
      console.error(`[gate] could not save ${this.file}. The list is kept until the server stops.`, error);
    }
    for (const listener of this.#listeners) listener();
  }
}

function sameTarget(a: RuleKey, b: RuleKey): boolean {
  return a.tool === b.tool && a.value === b.value && a.cwd === b.cwd;
}

function sameKey(a: RuleKey, b: RuleKey): boolean {
  const [one, two] = [a.scripts ?? {}, b.scripts ?? {}];
  const files = Object.keys(one);
  return sameTarget(a, b) && files.length === Object.keys(two).length && files.every((file) => one[file] === two[file]);
}

function load(file: string): { rules: Rule[]; auto: boolean } {
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch {
    return { rules: [], auto: false };
  }
  try {
    const saved: unknown = JSON.parse(raw);
    // The first version saved only the rules.
    const { rules, auto } = Array.isArray(saved) ? { rules: saved, auto: false } : (saved as Record<string, unknown>);
    if (Array.isArray(rules)) return { rules: rules.filter(isRule), auto: auto === true };
  } catch {
    // Reported below.
  }
  console.error(`[gate] ${file} is damaged, so nothing in it is allowed.`);
  return { rules: [], auto: false };
}

function isRule(value: unknown): value is Rule {
  const rule = value as Rule | null;
  return (
    typeof rule === 'object' && rule !== null && typeof rule.id === 'string' &&
    typeof rule.title === 'string' && typeof rule.action === 'string' && typeof rule.covers === 'string' &&
    typeof rule.createdAt === 'number' && typeof rule.key === 'object' && rule.key !== null &&
    typeof rule.key.tool === 'string' && typeof rule.key.value === 'string'
  );
}
