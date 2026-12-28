import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { classifyCommand } from './classify.ts';
import type { ConfirmationGate } from './confirmationGate.ts';

/** `onFailure: "block"` first shipped here. Older versions run the command if the hook fails. */
export const MIN_CLAUDE_VERSION = '2.1.295';
export const HOOK_PATH = '/api/gate/hook';
const TOKEN_ENV = 'EDITH_GATE_TOKEN';
const MAX_BODY_BYTES = 8 * 1024 * 1024;
/** Claude's own hook timeout must outlast the gate's, so the gate always answers first. */
const HOOK_TIMEOUT_MARGIN_S = 30;

export interface GatedLaunch {
  id: string;
  /** Append to the `claude` arguments. */
  args: string[];
  /** Merge into the child environment. */
  env: Record<string, string>;
  /**
   * True once this Claude process has contacted the gate. It does so on every prompt, before
   * the model runs. If model output arrives while this is false, hooks are off: kill the process.
   */
  isArmed: () => boolean;
  /** Call when the process exits. Aborts whatever it was still waiting on. */
  dispose: () => void;
}

interface Launch {
  source: string;
  armed: boolean;
  controller: AbortController;
}

/** Connects Claude Code's PreToolUse hook to the gate, for `claude -p` and interactive sessions. */
export class ClaudeHookBridge {
  private readonly launches = new Map<string, Launch>();
  private readonly dir = mkdtempSync(join(tmpdir(), 'edith-gate-'));

  private readonly gate: ConfirmationGate;
  private readonly serverUrl: () => string;

  /** `serverUrl` is this server as Claude reaches it, e.g. `http://127.0.0.1:3001`. */
  constructor(gate: ConfirmationGate, serverUrl: () => string) {
    this.gate = gate;
    this.serverUrl = serverUrl;
  }

  launch(source: string, claudeVersion: string): GatedLaunch {
    if (!isSupportedClaudeVersion(claudeVersion)) {
      throw new Error(
        `Claude Code ${MIN_CLAUDE_VERSION} or later is needed for the confirmation gate (found "${claudeVersion}"). Run: claude update`,
      );
    }
    const id = randomUUID();
    const token = randomBytes(32).toString('hex');
    const file = join(this.dir, `${id}.json`);
    writeFileSync(file, JSON.stringify(this.settings()), { mode: 0o600 });
    const launch: Launch = { source, armed: false, controller: new AbortController() };
    this.launches.set(token, launch);
    return {
      id,
      args: ['--settings', file],
      env: { [TOKEN_ENV]: token },
      isArmed: () => launch.armed,
      dispose: () => {
        this.launches.delete(token);
        launch.controller.abort();
        rmSync(file, { force: true });
      },
    };
  }

  /** Node request handler, also usable as `app.post(HOOK_PATH, ...)`. Reads the raw body itself. */
  handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1];
    const launch = token ? this.launches.get(token) : undefined;
    if (!launch) return send(res, 401, { error: 'unknown gate token' });

    const gone = new AbortController();
    res.on('close', () => gone.abort());
    try {
      const input = JSON.parse(await readBody(req)) as HookInput;
      launch.armed = true;
      const signal = AbortSignal.any([gone.signal, launch.controller.signal]);
      send(res, 200, await this.decide(input, launch.source, signal));
    } catch (error) {
      // Any non-2xx answer blocks the command, because the hook sets onFailure to "block".
      console.error('[gate] hook request failed', error);
      send(res, 500, { error: 'gate failed' });
    }
  };

  close(): void {
    for (const launch of this.launches.values()) launch.controller.abort();
    this.launches.clear();
    rmSync(this.dir, { recursive: true, force: true });
  }

  private async decide(input: HookInput, source: string, signal: AbortSignal): Promise<object> {
    const event = input.hook_event_name;
    if (event === 'UserPromptSubmit') return {};
    if (event !== 'PreToolUse' && event !== 'PreSkillShellCommand') {
      throw new Error(`unexpected hook event ${String(event)}`);
    }
    const command = input.tool_input?.command;
    if (typeof command !== 'string') {
      // Monitor can also open a socket, which has no command to check.
      if (input.tool_name === 'Monitor') return {};
      throw new Error('hook input had no command');
    }
    const reasons = classifyCommand(command, input.tool_name === 'PowerShell' ? 'powershell' : 'posix');
    if (reasons.length === 0) return {};

    const outcome = await this.gate.request({ kind: 'command', action: command, reasons, source, signal });
    const confirmed = outcome.decision === 'confirm';
    return {
      hookSpecificOutput: {
        hookEventName: event,
        permissionDecision: confirmed ? 'allow' : 'deny',
        permissionDecisionReason: confirmed
          ? 'The operator confirmed this command on the HUD.'
          : `Not run. ${ABORT_REASONS[outcome.via] ?? 'The operator aborted it.'} Do not retry it or work around it.`,
      },
    };
  }

  private settings(): object {
    const hook = {
      type: 'http',
      url: `${this.serverUrl()}${HOOK_PATH}`,
      headers: { Authorization: `Bearer $${TOKEN_ENV}` },
      allowedEnvVars: [TOKEN_ENV],
      onFailure: 'block',
    };
    const waiting = {
      ...hook,
      timeout: Math.ceil(this.gate.confirmWindowMs / 1000) + HOOK_TIMEOUT_MARGIN_S,
    };
    return {
      // Overrides a project that turns hooks off.
      disableAllHooks: false,
      hooks: {
        PreToolUse: [{ matcher: 'Bash|PowerShell|Monitor', hooks: [waiting] }],
        PreSkillShellCommand: [{ matcher: 'Bash|PowerShell', hooks: [waiting] }],
        UserPromptSubmit: [{ hooks: [{ ...hook, timeout: 10 }] }],
      },
    };
  }
}

const ABORT_REASONS: Record<string, string> = {
  timeout: 'Nobody confirmed it in time.',
  disconnected: 'The session ended before it was confirmed.',
  shutdown: 'The session was stood down.',
};

interface HookInput {
  hook_event_name?: string;
  tool_name?: string;
  tool_input?: { command?: unknown };
}

/** Hooks do not run with these flags, so the gate would be silently missing. */
export function assertHooksEnabled(args: readonly string[]): void {
  const blocked = args.find((arg) => /^--(bare|safe-mode)(=|$)/.test(arg));
  if (blocked) throw new Error(`${blocked} turns off the confirmation gate`);
}

export function isSupportedClaudeVersion(version: string): boolean {
  const found = /(\d+)\.(\d+)\.(\d+)/.exec(version)?.slice(1).map(Number);
  if (!found) return false;
  const wanted = MIN_CLAUDE_VERSION.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (found[i] !== wanted[i]) return found[i]! > wanted[i]!;
  }
  return true;
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new Error('hook body too large');
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function send(res: ServerResponse, status: number, body: object): void {
  if (res.destroyed || res.headersSent) return;
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}
