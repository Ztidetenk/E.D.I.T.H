import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { VaultUpdate } from "@edith/shared/vault";
import type { ServerContext } from "../src/modules.ts";
import { toggleDirective } from "../src/vault/directives.ts";
import { readVault, vault } from "../src/vault/index.ts";

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "edith-vault-"));
  file = path.join(dir, "directives.md");
});
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

const write = (text: string) => writeFileSync(file, text);
const read = () => readFileSync(file, "utf8");
/** What the HUD sends when the person clicks the nth directive of the list it shows. */
const click = ({ rev, directives }: VaultUpdate, n: number) => {
  const { line, text, done } = directives[n]!;
  return { type: "vault.toggle" as const, rev, line, text, done: !done };
};

test("reads checklists in the shapes Markdown editors write", () => {
  write("\uFEFF- [ ] first\r\n# Head\r\n  * [X] näch ✓ zwei\r\n1. [x] three\r\n- plain\r\n```\n- [ ] code\n```\n- [ ]\n");
  expect(readVault(dir).directives).toEqual([
    { line: 0, text: "first", done: false },
    { line: 2, text: "näch ✓ zwei", done: true },
    { line: 3, text: "three", done: true },
  ]);
});

test("changes only the tick, whatever else is in the file", () => {
  write("\uFEFF# Zoë ✓\r\n- [ ] one\r\n\t- [ ] twö  \r\nno newline at the end");
  toggleDirective(file, click(readVault(dir), 1));
  expect(read()).toBe("\uFEFF# Zoë ✓\r\n- [ ] one\r\n\t- [x] twö  \r\nno newline at the end");
  toggleDirective(file, click(readVault(dir), 1));
  expect(read()).toBe("\uFEFF# Zoë ✓\r\n- [ ] one\r\n\t- [ ] twö  \r\nno newline at the end");
});

test("follows a directive that moved after the HUD showed it", () => {
  write("- [ ] one\n- [ ] two\n");
  const stale = click(readVault(dir), 0);
  write("- [ ] new\n- [ ] one\n- [ ] two\n");
  toggleDirective(file, stale);
  expect(read()).toBe("- [ ] new\n- [x] one\n- [ ] two\n");
});

test("refuses instead of guessing when the directive cannot be told apart", () => {
  write("- [ ] call\n- [ ] mail\n- [ ] call\n");
  const second = click(readVault(dir), 2);
  // Two lines in, the first "call" now sits exactly where the second one was.
  const moved = "- [ ] a\n- [ ] b\n- [ ] call\n- [ ] mail\n- [ ] call\n";
  write(moved);
  expect(() => toggleDirective(file, second)).toThrow("more than once");
  write("- [ ] call Ann\n");
  expect(() => toggleDirective(file, second)).toThrow("edited or removed");
  expect(read()).toBe("- [ ] call Ann\n");
});

test("tells twins apart while the file is unchanged, and ignores a repeated click", () => {
  write("- [ ] call\n- [ ] call\n");
  const second = click(readVault(dir), 1);
  toggleDirective(file, second);
  expect(read()).toBe("- [ ] call\n- [x] call\n");
  write("- [x] solo\n");
  toggleDirective(file, { ...second, text: "solo", done: true });
  expect(read()).toBe("- [x] solo\n");
});

test("explains a missing file and reads the schedule", () => {
  writeFileSync(path.join(dir, "schedule.md"), "# Today\n\n- 09:00 Standup\n* [ ] 10:00 Review\n");
  expect(readVault(dir)).toMatchObject({
    directives: [],
    problem: expect.stringContaining("no directives.md"),
    schedule: ["09:00 Standup", "10:00 Review"],
  });
});

test("sends the list when another program saves the file, also by replacing it", async () => {
  write("- [ ] one\n");
  const sent: VaultUpdate[] = [];
  const hub = { broadcast: (m: VaultUpdate) => sent.push(m), onConnect() {}, handle() {} };
  const stop = vault({ hub, config: { vaultPath: dir } } as unknown as ServerContext);
  try {
    await new Promise((resolve) => setTimeout(resolve, 500));
    write("- [x] one\n");
    await expect.poll(() => sent.at(-1)?.directives[0]?.done, { timeout: 4000 }).toBe(true);
    for (const text of ["two", "three"]) {
      writeFileSync(path.join(dir, "directives.tmp"), `- [ ] ${text}\n`);
      renameSync(path.join(dir, "directives.tmp"), file);
      await expect.poll(() => sent.at(-1)?.directives[0]?.text, { timeout: 4000 }).toBe(text);
    }
  } finally {
    stop?.();
  }
});
