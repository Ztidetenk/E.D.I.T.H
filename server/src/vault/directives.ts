import { createHash } from "node:crypto";
import { closeSync, openSync, readFileSync, writeSync } from "node:fs";
import type { Directive, VaultToggle } from "@edith/shared/vault";

/** "- [ ] text", "* [x] text" or "1. [ ] text", indented or not. Group 1 ends right before the tick. */
const TASK = /^((?:\xef\xbb\xbf)?[ \t]*(?:[-*+]|\d+[.)])[ \t]+\[)([ xX])\][ \t]+(.*?)[ \t\r]*$/;
const FENCE = /^[ \t]*(```|~~~)/;

interface Task extends Directive {
  /** Position of the tick in the file, in bytes. */
  offset: number;
}

export function revisionOf(file: Buffer): string {
  return createHash("sha256").update(file).digest("hex").slice(0, 16);
}

/** Reads the file one character per byte, so that positions in the text are positions in the file. */
function findTasks(file: Buffer): Task[] {
  const tasks: Task[] = [];
  let offset = 0;
  let fence: string | null = null;
  file
    .toString("latin1")
    .split("\n")
    .forEach((raw, line) => {
      const mark = FENCE.exec(raw)?.[1];
      if (mark && (fence === null || fence === mark)) fence = fence ? null : mark;
      const match = fence ? null : TASK.exec(raw);
      if (match?.[3]) {
        tasks.push({
          line,
          text: Buffer.from(match[3], "latin1").toString("utf8"),
          done: match[2] !== " ",
          offset: offset + match[1]!.length,
        });
      }
      offset += raw.length + 1;
    });
  return tasks;
}

export function parseDirectives(file: Buffer): Directive[] {
  return findTasks(file).map(({ line, text, done }) => ({ line, text, done }));
}

/** Entries of a Markdown list or plain lines, without headings. */
export function parseSchedule(file: Buffer): string[] {
  return file
    .toString("utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !/^(#|---)/.test(line))
    .map((line) => line.replace(/^([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/, ""));
}

/**
 * Finds the directive the person clicked. If the file has changed since they saw it, line numbers may
 * have moved, so the text must point to exactly one directive.
 */
function locate(file: Buffer, request: VaultToggle): Task {
  const tasks = findTasks(file);
  if (revisionOf(file) === request.rev) {
    const task = tasks.find((t) => t.line === request.line && t.text === request.text);
    if (task) return task;
  }
  const same = tasks.filter((t) => t.text === request.text);
  if (same.length === 1) return same[0]!;
  throw new Error(
    same.length === 0
      ? "That directive was edited or removed in the file, so nothing was changed. The list is up to date now."
      : "directives.md just changed and holds that directive more than once, so nothing was changed. Try again.",
  );
}

/**
 * Overwrites only the one character between the brackets. Everything else in the file stays as it is,
 * including anything another program adds at the same moment.
 */
export function toggleDirective(path: string, request: VaultToggle): void {
  const fd = openSync(path, "r+");
  try {
    const task = locate(readFileSync(fd), request);
    if (task.done !== request.done) writeSync(fd, request.done ? "x" : " ", task.offset);
  } finally {
    closeSync(fd);
  }
}
