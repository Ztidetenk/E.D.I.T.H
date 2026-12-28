import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { parseShell, UNKNOWN, type ShellDialect } from './shellParse.ts';

/** What "always allow" is tied to. Everything in it must match again, or the person is asked again. */
export interface RuleKey {
  tool: 'shell' | 'write' | 'read' | 'web';
  /** The exact command (with its shell), file or address. */
  value: string;
  /** For commands: the folder it runs in, because relative paths depend on it. */
  cwd?: string;
  /** For commands: the scripts it starts, with a hash of their contents. */
  scripts?: Record<string, string>;
}

export interface Permission {
  title: string;
  action: string;
  note?: string;
  reasons: string[];
  rule: { key: RuleKey; covers: string } | null;
}

type Input = Record<string, unknown>;

const MAX_SCRIPT_BYTES = 50 * 1024 * 1024;
const SCRIPT = /\.(py|pyw|js|cjs|mjs|ts|mts|cts|tsx|jsx|sh|bash|zsh|ps1|psm1|bat|cmd|vbs|rb|pl|php|lua|r|jar|exe)$/i;
/** These run what their file in the folder says, so that file counts as the script. */
const MANIFESTS: Record<string, string> = {
  npm: 'package.json', pnpm: 'package.json', yarn: 'package.json', bun: 'package.json', make: 'Makefile',
};
/** Runs the newest code from the internet, so the same words can do something else tomorrow. */
const REMOTE_CODE = /^(npx|bunx|uvx|pipx)$/;
const SHELLS = /^((ba|z|da|k|fi)?sh|cmd|powershell|pwsh|eval|source|\.|iex|invoke-expression)$/;
/** Dot folders and system folders hold settings, keys and things that start by themselves. */
const SENSITIVE = /(^|[\\/])(\.[^\\/.][^\\/]*|startup|windows|system32|program files[^\\/]*|etc|launchagents|launchdaemons)([\\/]|$)/i;

/** Puts one permission request into words, and works out how narrowly it could be allowed for good. */
export function describePermission(tool: string, input: Input, cwd: string): Permission {
  const text = (key: string) => (typeof input[key] === 'string' ? (input[key] as string) : '');

  if (tool === 'Bash' || tool === 'PowerShell' || (tool === 'Monitor' && text('command'))) {
    const command = text('command');
    const bound = tool === 'Monitor' ? null : bindCommand(command, cwd, tool === 'PowerShell' ? 'powershell' : 'posix');
    const scripts = Object.keys(bound ?? {}).map((file) => path.basename(file));
    return {
      title: scripts.length === 1 ? `Run ${scripts[0]}` : `Run a ${tool === 'PowerShell' ? 'PowerShell' : 'shell'} command`,
      action: command,
      ...(text('description') && { note: text('description') }),
      reasons: [`Runs in ${cwd}`],
      rule: bound && {
        key: { tool: 'shell', value: `${tool}: ${command}`, cwd, scripts: bound },
        covers: `Only this exact command in this folder${scripts.length ? `, until ${scripts.join(' or ')} changes` : ''}`,
      },
    };
  }

  const file = text('file_path') || text('notebook_path');
  if (file && ['Write', 'Edit', 'NotebookEdit', 'Read'].includes(tool)) {
    const target = realPath(path.resolve(cwd, file));
    const name = path.basename(file);
    const reading = tool === 'Read';
    const change =
      tool === 'Write'
        ? `\n\n${text('content')}`
        : reading
          ? ''
          : `\n\nReplace:\n${text('old_string')}\n\nWith:\n${text('new_string') || text('new_source')}`;
    return {
      title: `${reading ? 'Read' : tool === 'Write' ? 'Write' : 'Change'} ${name}`,
      // The real target, because a link can lead somewhere else.
      action: `${target}${change}`,
      reasons: isInside(target, realPath(cwd)) ? [] : ['Outside the working folder'],
      rule: SENSITIVE.test(target)
        ? null
        : {
            key: { tool: reading ? 'read' : 'write', value: foldCase(target) },
            covers: reading ? 'Reading this one file' : 'Any change to this one file',
          },
    };
  }

  if (tool === 'WebFetch' && text('url')) {
    const url = text('url');
    return {
      title: `Open a page on ${hostOf(url)}`,
      action: url,
      ...(text('prompt') && { note: text('prompt') }),
      reasons: ['Sends this address to the site and reads what it returns'],
      rule: { key: { tool: 'web', value: url }, covers: 'Only this exact address' },
    };
  }

  const mcp = /^mcp__(.+?)__(.+)$/.exec(tool);
  return {
    title: mcp ? `Use ${mcp[2]!.replaceAll('_', ' ')} from ${mcp[1]!.replaceAll('_', ' ')}` : `Use ${tool}`,
    action: `${tool}\n${JSON.stringify(input, null, 2)}`,
    reasons: [],
    rule: null,
  };
}

/** The scripts a command starts, hashed. Null when the same words could run something else next time. */
function bindCommand(command: string, cwd: string, dialect: ShellDialect): Record<string, string> | null {
  const parsed = parseShell(command, dialect);
  if (parsed.incomplete || parsed.nested.length > 0 || parsed.commands.length === 0) return null;
  const scripts: Record<string, string> = {};
  let base = cwd;
  for (const all of parsed.commands) {
    const words = all[0] === '|' ? all.slice(1) : all;
    if (words.some((word) => word.includes(UNKNOWN))) return null;
    const program = words[0] ?? '';
    const name = path.win32.basename(program).toLowerCase().replace(/\.(exe|cmd|bat)$/, '');
    if (/^(cd|pushd|set-location)$/.test(name)) {
      const to = words.slice(1).find((word) => !word.startsWith('-') && !/^\/d$/i.test(word));
      if (!to || to.startsWith('~')) return null;
      base = path.resolve(base, nativePath(to));
      continue;
    }
    if (REMOTE_CODE.test(name)) return null;
    const files = words
      .filter((word, i) => SCRIPT.test(word) || (i === 0 && /[\\/]/.test(word)))
      .map((word) => word.replace(/^--?[\w-]+=/, ''));
    if (SHELLS.test(name) && files.length === 0) return null;
    if (Object.hasOwn(MANIFESTS, name)) files.push(MANIFESTS[name]!);
    for (const file of files) {
      const full = path.resolve(base, nativePath(file));
      const hash = hashFile(full);
      if (!hash) return null;
      scripts[full] = hash;
    }
  }
  return scripts;
}

export function hashFile(file: string): string | null {
  try {
    const stat = statSync(file);
    if (!stat.isFile() || stat.size > MAX_SCRIPT_BYTES) return null;
    return createHash('sha256').update(readFileSync(file)).digest('hex');
  } catch {
    return null;
  }
}

/** Git Bash writes C:\Users as /c/Users. */
function nativePath(file: string): string {
  return process.platform === 'win32' ? file.replace(/^\/([a-z])(?=\/|$)/i, '$1:') : file;
}

/** Follows links, also for a file that does not exist yet. */
export function realPath(file: string): string {
  try {
    return realpathSync.native(file);
  } catch {
    const parent = path.dirname(file);
    return parent === file ? file : path.join(realPath(parent), path.basename(file));
  }
}

export function isInside(file: string, folder: string): boolean {
  const relative = path.relative(folder, file);
  return relative === '' || (!/^\.\.([\\/]|$)/.test(relative) && !path.isAbsolute(relative));
}

export function foldCase(file: string): string {
  return process.platform === 'linux' ? file : file.toLowerCase();
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return 'an unreadable address';
  }
}
