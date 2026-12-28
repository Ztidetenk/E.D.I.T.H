import { parseShell, UNKNOWN, type ShellDialect } from './shellParse.ts';

export type { ShellDialect } from './shellParse.ts';

const MAX_DEPTH = 6;

const DELETES = 'Deletes files';
const DISK = 'Overwrites or formats a disk';
const POWER = 'Shuts down or restarts the computer';
const GIT_LOSS = 'Discards local git work';
const GIT_REMOTE = 'Rewrites or deletes remote git history';
const INFRA = 'Deletes containers, cloud resources or packages';
const DATABASE = 'Deletes database data';
const HIDDEN = 'Runs code that cannot be checked beforehand';
const GATE = 'Touches the confirmation gate itself';

/** Programs that are risky whatever their arguments. Lower case, without `.exe`. */
const RISKY_PROGRAMS: Record<string, string> = {
  rm: DELETES, rmdir: DELETES, unlink: DELETES, shred: DELETES, srm: DELETES, truncate: DELETES,
  del: DELETES, erase: DELETES, rd: DELETES, ri: DELETES, 'remove-item': DELETES,
  'clear-content': DELETES, 'clear-recyclebin': DELETES,
  dd: DISK, fdisk: DISK, sfdisk: DISK, parted: DISK, wipefs: DISK, diskpart: DISK, format: DISK,
  'format-volume': DISK, 'clear-disk': DISK, 'remove-partition': DISK,
  shutdown: POWER, reboot: POWER, halt: POWER, poweroff: POWER,
  'stop-computer': POWER, 'restart-computer': POWER,
  dropdb: DATABASE,
  iex: HIDDEN, 'invoke-expression': HIDDEN,
};

/** Programs that run the command given in their arguments, and their options that take a value. */
const WRAPPERS: Record<string, RegExp> = {
  sudo: /^-[ugpCDhRrTt]$/, doas: /^-[uC]$/, env: /^-[uCS]$/, command: /^$/, builtin: /^$/, exec: /^-a$/,
  nohup: /^$/, time: /^-[fo]$/, nice: /^-n$/, ionice: /^-[cnp]$/, stdbuf: /^-[ioe]$/, setsid: /^$/,
  timeout: /^-[ks]$/, xargs: /^-[aEIdLnPs]$/, busybox: /^$/, watch: /^-n$/, caffeinate: /^-[tw]$/,
  then: /^$/, do: /^$/, else: /^$/, if: /^$/, elif: /^$/, while: /^$/, until: /^$/, '!': /^$/, '{': /^$/,
};

const SHELLS = /^(ba|z|da|k|fi)?sh$/;
const INTERPRETERS = /^(python|node|ruby|perl|php|deno|bun)[\d.]*$/;
const CODE_DELETES =
  /\b(rmtree|unlink(Sync)?|rm(dir)?Sync|removedirs|rm_rf|rm_r|remove_tree|rimraf)\b|\bos\.(remove|rmdir|system)\b|\bfs(\/promises)?\W{1,6}(promises\.)?(rm|rmdir)\b|\bFile(Utils)?\.(delete|rm)|\bchild_process\b|\bsubprocess\b/;
const SQL_DELETES = /\b(drop\s+(table|database|schema)|truncate\s+(table\s+)?\w|delete\s+from)\b/i;

/**
 * Lists why a command needs confirmation. An empty list means it can run.
 *
 * This guards against accidents. It reads the command text, so it cannot see what a script file,
 * a build task or an unfamiliar tool does once started.
 */
export function classifyCommand(command: string, dialect: ShellDialect = 'posix'): string[] {
  const reasons = new Set<string>();
  if (/\/api\/gate|gate\.(answer|forget|auto)|EDITH_GATE|\.edith[\\/]+allowed/i.test(command)) reasons.add(GATE);
  if (/\[(System\.)?IO\.(File|Directory)\]::Delete/i.test(command)) reasons.add(DELETES);
  inspectText(command, dialect, reasons, 0);
  return [...reasons];
}

function inspectText(text: string, dialect: ShellDialect, reasons: Set<string>, depth: number): void {
  if (depth > MAX_DEPTH) {
    reasons.add(HIDDEN);
    return;
  }
  const parsed = parseShell(text, dialect);
  if (parsed.incomplete) reasons.add(HIDDEN);
  for (const words of parsed.commands) inspectWords(words, dialect, reasons, depth);
  for (const nested of parsed.nested) inspectText(nested, dialect, reasons, depth + 1);
}

function inspectWords(input: string[], dialect: ShellDialect, reasons: Set<string>, depth: number): void {
  const piped = input[0] === '|';
  const words = piped ? input.slice(1) : input;
  words.forEach((word, i) => {
    if (word === '>' && /^\/dev\/(sd|hd|nvme|disk|rdisk|mmcblk)/.test(words[i + 1] ?? '')) reasons.add(DISK);
  });

  let start = 0;
  while (/^\w+\+?=/.test(words[start] ?? '')) start++;
  const program = words[start];
  if (program === undefined) return;
  const args = words.slice(start + 1);
  const name = programName(program);

  if (program.includes(UNKNOWN)) {
    // `$HOME/bin/tool` still shows its name. A bare `$X` does not.
    if (name.includes(UNKNOWN) || name === '') reasons.add(HIDDEN);
  }
  const known = Object.hasOwn(RISKY_PROGRAMS, name) ? RISKY_PROGRAMS[name] : undefined;
  if (known) reasons.add(known);
  if (name.startsWith('mkfs')) reasons.add(DISK);

  if (Object.hasOwn(WRAPPERS, name)) {
    inspectWrapped(name, args, piped, dialect, reasons, depth);
    return;
  }
  if (SHELLS.test(name) || name === 'eval' || name === 'cmd' || name === 'powershell' || name === 'pwsh') {
    inspectShellCall(name, args, piped, dialect, reasons, depth);
    return;
  }
  if ((name === 'source' || name === '.') && args[0] === UNKNOWN) reasons.add(HIDDEN);
  if (INTERPRETERS.test(name)) {
    if (CODE_DELETES.test(args.join(' '))) reasons.add(DELETES);
    if (piped && args.every((arg) => arg === '-')) reasons.add(HIDDEN);
    return;
  }
  inspectTool(name, args, dialect, reasons, depth);
}

function inspectWrapped(
  name: string,
  args: string[],
  piped: boolean,
  dialect: ShellDialect,
  reasons: Set<string>,
  depth: number,
): void {
  const takesValue = WRAPPERS[name]!;
  let i = 0;
  while (i < args.length) {
    const arg = args[i]!;
    if (name === 'env' && (arg === '-S' || arg.startsWith('--split-string'))) {
      inspectText(arg === '-S' ? (args[i + 1] ?? '') : arg.slice(15), dialect, reasons, depth + 1);
      return;
    }
    if (arg === '--') {
      i++;
      break;
    }
    if (takesValue.test(arg)) i += 2;
    else if (/^-/.test(arg) || (name === 'env' && arg.includes('='))) i++;
    else break;
  }
  if (name === 'timeout') i++;
  if (name === 'watch') inspectText(args.slice(i).join(' '), dialect, reasons, depth + 1);
  else inspectWords([...(piped ? ['|'] : []), ...args.slice(i)], dialect, reasons, depth);
}

function inspectShellCall(
  name: string,
  args: string[],
  piped: boolean,
  dialect: ShellDialect,
  reasons: Set<string>,
  depth: number,
): void {
  const inspectCode = (code: string, codeDialect: ShellDialect) => {
    if (code.includes(UNKNOWN)) reasons.add(HIDDEN);
    inspectText(code, codeDialect, reasons, depth + 1);
  };
  if (name === 'eval') return inspectCode(args.join(' '), dialect);
  if (name === 'cmd') {
    const at = args.findIndex((arg) => /^\/[ck]$/i.test(arg));
    if (at >= 0) inspectCode(args.slice(at + 1).join(' '), 'powershell');
    return;
  }
  if (name === 'powershell' || name === 'pwsh') {
    if (args.some((arg) => /^-e(nc|ncodedcommand|c)?$/i.test(arg))) reasons.add(HIDDEN);
    const at = args.findIndex((arg) => /^-c(ommand)?$/i.test(arg));
    const code = at >= 0 ? args.slice(at + 1) : args.filter((arg) => !arg.startsWith('-'));
    if (!args.some((arg) => /^-f(ile)?$/i.test(arg))) inspectCode(code.join(' '), 'powershell');
    return;
  }
  const at = args.findIndex((arg) => /^-[a-z]*c[a-z]*$/i.test(arg));
  if (at >= 0) inspectCode(args[at + 1] ?? '', 'posix');
  // `curl ... | sh` and `bash <(curl ...)` run text nobody has seen.
  else if ((piped && !args.some((arg) => !arg.startsWith('-'))) || args[0] === UNKNOWN) reasons.add(HIDDEN);
}

function inspectTool(
  name: string,
  args: string[],
  dialect: ShellDialect,
  reasons: Set<string>,
  depth: number,
): void {
  const has = (...wanted: string[]) => args.some((arg) => wanted.includes(arg));
  const plain = args.filter((arg) => !arg.startsWith('-'));

  if (name === 'git') return inspectGit(args, reasons);
  if (name === 'find' || name === 'fd') {
    if (has('-delete')) reasons.add(DELETES);
    args.forEach((arg, i) => {
      if (/^(-exec|-execdir|-ok|-okdir|-x|-X|--exec|--exec-batch)$/.test(arg)) {
        inspectWords(args.slice(i + 1), dialect, reasons, depth);
      }
    });
  }
  if (name === 'rsync' && args.some((arg) => arg.startsWith('--delete') || arg === '--del')) reasons.add(DELETES);
  if (name === 'crontab' && has('-r')) reasons.add(DELETES);
  if (name === 'reg' && /^delete$/i.test(args[0] ?? '')) reasons.add(DELETES);
  if (name === 'diskutil' && /erase|partition|deleteVolume/i.test(args.join(' '))) reasons.add(DISK);
  if (name === 'wsl' && has('--unregister')) reasons.add(DELETES);
  if (/^(npx|bunx)$/.test(name) && plain[0]?.startsWith('rimraf')) reasons.add(DELETES);
  if (name === 'rimraf') reasons.add(DELETES);

  if (/^(docker|podman)$/.test(name) && plain.slice(0, 2).some((arg) => /^(rm|rmi|prune|remove)$/.test(arg))) reasons.add(INFRA);
  if (/^(docker|podman|docker-compose)$/.test(name) && has('down') && has('-v', '--volumes')) reasons.add(INFRA);
  if (/^(kubectl|oc)$/.test(name) && has('delete', 'drain')) reasons.add(INFRA);
  if (/^(terraform|tofu)$/.test(name) && (has('destroy', '-destroy') || has('-auto-approve', '--auto-approve'))) reasons.add(INFRA);
  if (name === 'gh' && has('delete')) reasons.add(INFRA);
  if (/^(npm|pnpm|yarn)$/.test(name) && has('unpublish')) reasons.add(INFRA);
  if (name === 'aws' && args.some((arg) => /^(rm|rb|delete-.*|terminate-.*)$/.test(arg))) reasons.add(INFRA);
  if (/^(gcloud|az)$/.test(name) && has('delete')) reasons.add(INFRA);

  if (/^(psql|mysql|mariadb|sqlite3|sqlcmd)$/.test(name) && SQL_DELETES.test(args.join(' '))) reasons.add(DATABASE);
  if (name === 'redis-cli' && args.some((arg) => /^flush(all|db)$/i.test(arg))) reasons.add(DATABASE);
}

function inspectGit(args: string[], reasons: Set<string>): void {
  let i = 0;
  while (args[i]?.startsWith('-')) i += /^(-C|-c|--git-dir|--work-tree|--namespace)$/.test(args[i]!) ? 2 : 1;
  const sub = args[i] ?? '';
  const rest = args.slice(i + 1);
  const long = (name: string) => rest.some((arg) => arg === name || arg.startsWith(`${name}=`));
  const short = (letter: string) => rest.some((arg) => /^-[a-zA-Z]+$/.test(arg) && arg.includes(letter));

  if (sub.includes(UNKNOWN)) reasons.add(HIDDEN);
  if (sub === 'rm' && !long('--cached')) reasons.add(DELETES);
  if (sub === 'reset' && (long('--hard') || long('--merge') || long('--keep'))) reasons.add(GIT_LOSS);
  if (sub === 'clean' && !short('n') && !long('--dry-run')) reasons.add(GIT_LOSS);
  if (sub === 'checkout' && (long('--') || rest.includes('.') || short('f') || long('--force'))) reasons.add(GIT_LOSS);
  if (sub === 'switch' && (short('f') || long('--force') || long('--discard-changes'))) reasons.add(GIT_LOSS);
  if (sub === 'restore' && (!(long('--staged') || short('S')) || long('--worktree') || short('W'))) reasons.add(GIT_LOSS);
  if (sub === 'branch' && (short('D') || ((short('d') || long('--delete')) && (short('f') || long('--force'))))) reasons.add(GIT_LOSS);
  if (sub === 'stash' && /^(drop|clear)$/.test(rest[0] ?? '')) reasons.add(GIT_LOSS);
  if (sub === 'worktree' && rest[0] === 'remove') reasons.add(GIT_LOSS);
  if (sub === 'reflog' && /^(expire|delete)$/.test(rest[0] ?? '')) reasons.add(GIT_LOSS);
  if (sub === 'update-ref' && short('d')) reasons.add(GIT_LOSS);
  if (sub === 'filter-branch' || sub === 'filter-repo') reasons.add(GIT_LOSS);
  if (
    sub === 'push' &&
    (short('f') || short('d') || long('--force') || long('--force-with-lease') || long('--delete') ||
      long('--mirror') || long('--prune') || rest.some((arg) => /^[+:]./.test(arg)))
  ) {
    reasons.add(GIT_REMOTE);
  }
}

function programName(word: string): string {
  return word.split(/[\\/]/).pop()!.toLowerCase().replace(/\.(exe|cmd|bat)$/, '');
}
