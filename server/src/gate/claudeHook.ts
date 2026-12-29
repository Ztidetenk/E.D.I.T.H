import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { AllowList } from './allowList.ts';
import { classifyCommand } from './classify.ts';
import type { ConfirmationGate } from './confirmationGate.ts';
import { describePermission, foldCase, isInside, realPath } from './permission.ts';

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
  answerPermissions: boolean;
  /** Commands the person has just confirmed, in case Claude Code asks for permission as well. */
  confirmed: Set<string>;
  armed: boolean;
  controller: AbortController;
}

/** Connects Claude Code's PreToolUse hook to the gate, for `claude -p` and interactive sessions. */
export class ClaudeHookBridge {
  private readonly launches = new Map<string, Launch>();
  private readonly dir = mkdtempSync(join(tmpdir(), 'edith-gate-'));

  private readonly gate: ConfirmationGate;
  private readonly serverUrl: () => string;
  private readonly allowList: AllowList | null;

  /** `serverUrl` is this server as Claude reaches it, e.g. `http://127.0.0.1:3001`. */
  constructor(gate: ConfirmationGate, serverUrl: () => string, allowList: AllowList | null = null) {
    this.allowList = allowList;
    this.gate = gate;
    this.serverUrl = serverUrl;
  }

  /**
   * With `answerPermissions`, whatever Claude Code would ask permission for is asked on the HUD.
   * `claude -p` needs that, because it refuses otherwise. Terminals ask by themselves, unless the person
   * wants no questions at all. `settings` go into the same file, because Claude Code reads only one `--settings`.
   */
  launch(
    source: string,
    claudeVersion: string,
    { answerPermissions = false, settings = {} }: { answerPermissions?: boolean; settings?: object } = {},
  ): GatedLaunch {
    if (!isSupportedClaudeVersion(claudeVersion)) {
      throw new Error(
        `Claude Code ${MIN_CLAUDE_VERSION} or later is needed for the confirmation gate (found "${claudeVersion}"). Run: claude update`,
      );
    }
    // Claude Code's auto mode has its own check, which can stop to ask and does not listen to the hook.
    const quiet = !answerPermissions && !this.gate.asks('permission');
    const id = randomUUID();
    const token = randomBytes(32).toString('hex');
    const file = join(this.dir, `${id}.json`);
    writeFileSync(file, JSON.stringify({ ...settings, ...this.settings(answerPermissions) }), { mode: 0o600 });
    const launch: Launch = { source, answerPermissions, confirmed: new Set(), armed: false, controller: new AbortController() };
    this.launches.set(token, launch);
    return {
      id,
      args: [
        // Asked about in decideFetch instead. An allow rule in the settings file does not work for this.
        ...(answerPermissions || quiet ? ['--allowed-tools=WebFetch'] : []),
        '--settings',
        file,
        ...(quiet ? ['--permission-mode', 'acceptEdits'] : []),
      ],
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
      send(res, 200, await this.decide(input, launch, signal));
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

  private async decide(input: HookInput, launch: Launch, signal: AbortSignal): Promise<object> {
    const { source } = launch;
    const event = input.hook_event_name;
    if (event === 'UserPromptSubmit') return {};
    if (event === 'PermissionRequest') return this.decidePermission(input, launch, signal);
    if (event !== 'PreToolUse' && event !== 'PreSkillShellCommand') {
      throw new Error(`unexpected hook event ${String(event)}`);
    }
    if (input.tool_name === 'WebFetch') return this.decideFetch(input, launch, signal);
    if (/^(Write|Edit|NotebookEdit)$/.test(input.tool_name ?? '')) return this.guardAllowList(input);
    const command = input.tool_input?.command;
    if (typeof command !== 'string') {
      // Monitor can also open a socket, which has no command to check.
      if (input.tool_name === 'Monitor') return {};
      throw new Error('hook input had no command');
    }
    const reasons = classifyCommand(command, input.tool_name === 'PowerShell' ? 'powershell' : 'posix');
    if (reasons.length === 0) return {};

    launch.confirmed.delete(command);
    const outcome = await this.gate.request({ kind: 'command', action: command, reasons, source, signal });
    const confirmed = outcome.decision === 'confirm';
    if (confirmed) launch.confirmed.add(command);
    return {
      hookSpecificOutput: {
        hookEventName: event,
        permissionDecision: confirmed ? 'allow' : 'deny',
        permissionDecisionReason: confirmed
          ? outcome.via === 'auto'
            ? 'The operator has turned questions off.'
            : 'The operator confirmed this command on the HUD.'
          : refusal(outcome.via),
      },
    };
  }

  /**
   * Claude Code (checked with 2.1.351 and 2.1.358) still refuses a fetch after a PermissionRequest hook allows
   * it. So the launch allows WebFetch, and the question is asked here, before the call.
   */
  private async decideFetch(input: HookInput, launch: Launch, signal: AbortSignal): Promise<object> {
    const ownPrompt = !launch.answerPermissions && this.gate.asks('permission');
    const denial = ownPrompt ? null : await this.askPermission(input, launch, signal);
    return {
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: ownPrompt ? 'ask' : denial === null ? 'allow' : 'deny',
        ...(denial !== null && { permissionDecisionReason: denial }),
      },
    };
  }

  private async decidePermission(input: HookInput, launch: Launch, signal: AbortSignal): Promise<object> {
    const tool = input.tool_name;
    if (!tool) throw new Error('hook input had no tool');
    const { answerPermissions } = launch;
    if (tool === 'AskUserQuestion' || tool === 'ExitPlanMode') {
      // A terminal shows these by itself. They are choices for the person, not permissions.
      if (!answerPermissions) return {};
      return permissionAnswer('The HUD cannot show this. Choose the most sensible option yourself, carry on, and say what you chose.');
    }
    if (!answerPermissions && this.gate.asks('permission')) return {};
    return permissionAnswer(await this.askPermission(input, launch, signal));
  }

  /** Null when the call may go ahead, or else what Claude reads about the refusal. */
  private async askPermission(input: HookInput, launch: Launch, signal: AbortSignal): Promise<string | null> {
    const tool = input.tool_name!;
    const { source } = launch;
    const details = input.tool_input ?? {};
    const command = typeof details.command === 'string' ? details.command : null;
    if (command !== null && launch.confirmed.delete(command)) return null;

    const permission = describePermission(tool, details, input.cwd ?? process.cwd());
    // PreToolUse has already asked about risky commands. If one still gets here, it is never remembered.
    const risks = command === null ? [] : classifyCommand(command, tool === 'PowerShell' ? 'powershell' : 'posix');
    if (risks.length > 0) {
      const { decision, via } = await this.gate.request({ kind: 'command', action: command!, reasons: risks, source, signal });
      return decision === 'confirm' ? null : refusal(via);
    }
    if (this.allowList?.covers(permission)) return null;

    const { title, action, note, reasons, rule } = permission;
    const remember = this.allowList && rule ? rule.covers : null;
    const outcome = await this.gate.request({ kind: 'permission', title, action, note, reasons, remember, source, signal });
    if (outcome.always) this.allowList?.add(permission);
    return outcome.decision === 'confirm' ? null : refusal(outcome.via);
  }

  /** Claude may edit files in its folder without asking, but never the list of what it may do. */
  private guardAllowList(input: HookInput): object {
    const file = input.tool_input?.file_path ?? input.tool_input?.notebook_path;
    if (!this.allowList || typeof file !== 'string') return {};
    const target = foldCase(realPath(resolve(input.cwd ?? '.', file)));
    if (!isInside(target, foldCase(realPath(dirname(this.allowList.file))))) return {};
    return {
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: 'Only the operator can change what is always allowed, on the HUD.',
      },
    };
  }

  private settings(answerPermissions: boolean): object {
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
      // The HUD cannot show these, and a plan nobody can approve would leave her stuck.
      ...(answerPermissions && { permissions: { deny: ['AskUserQuestion', 'EnterPlanMode', 'ExitPlanMode'] } }),
      hooks: {
        PreToolUse: [
          { matcher: 'Bash|PowerShell|Monitor', hooks: [waiting] },
          { matcher: 'WebFetch', hooks: [waiting] },
          { matcher: 'Write|Edit|NotebookEdit', hooks: [{ ...hook, timeout: 10 }] },
        ],
        PermissionRequest: [{ hooks: [waiting] }],
        PreSkillShellCommand: [{ matcher: 'Bash|PowerShell', hooks: [waiting] }],
        UserPromptSubmit: [{ hooks: [{ ...hook, timeout: 10 }] }],
      },
    };
  }
}

function refusal(via: string): string {
  return `Not run. ${ABORT_REASONS[via] ?? 'The operator said no.'} Do not retry it or work around it. Carry on with what you can, and say what is missing.`;
}

/** Null allows the call. A message denies it and is read by Claude. */
function permissionAnswer(denial: string | null): object {
  return {
    hookSpecificOutput: {
      hookEventName: 'PermissionRequest',
      decision: denial === null ? { behavior: 'allow' } : { behavior: 'deny', message: denial },
    },
  };
}

const ABORT_REASONS: Record<string, string> = {
  timeout: 'Nobody confirmed it in time.',
  disconnected: 'The session ended before it was confirmed.',
  shutdown: 'The session was stood down.',
};

interface HookInput {
  hook_event_name?: string;
  tool_name?: string;
  tool_input?: Record<string, unknown>;
  cwd?: string;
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
