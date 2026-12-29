import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, test } from 'vitest';
import {
  assertHooksEnabled,
  ClaudeHookBridge,
  ConfirmationGate,
  HOOK_PATH,
  isSupportedClaudeVersion,
  type GateServerMessage,
} from '../src/gate/index.ts';

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((clean) => clean()));

const request = { kind: 'command' as const, action: 'rm x', reasons: ['Deletes files'], source: 'hud' };

async function startBridge(confirmWindowMs?: number) {
  const gate = new ConfirmationGate({ confirmWindowMs });
  const bridge = new ClaudeHookBridge(gate, () => url);
  const server = createServer((req, res) => void bridge.handle(req, res));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  cleanups.push(() => {
    gate.close();
    bridge.close();
    server.closeAllConnections();
    server.close();
  });
  const launch = bridge.launch('hud', '2.1.358 (Claude Code)');
  const call = (body: unknown, options: { token?: string; signal?: AbortSignal } = {}) =>
    fetch(url + HOOK_PATH, {
      method: 'POST',
      headers: { authorization: `Bearer ${options.token ?? launch.env.EDITH_GATE_TOKEN}` },
      body: typeof body === 'string' ? body : JSON.stringify(body),
      signal: options.signal,
    });
  const bash = (command: string) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } });
  return { gate, launch, call, bash };
}

const nextPending = (gate: ConfirmationGate) =>
  new Promise<string>((resolve) => {
    const stop = gate.subscribe((message) => {
      if (message.type !== 'gate.pending') return;
      stop();
      resolve(message.confirmation.id);
    });
  });

test('a request waits, then settles once with the answer it was given', async () => {
  const gate = new ConfirmationGate();
  const messages: GateServerMessage[] = [];
  gate.subscribe((message) => messages.push(message));
  const outcome = gate.request(request);
  const [waiting] = gate.pending();
  assert.equal(gate.answer('someone-else', 'confirm', 'click'), false);
  assert.equal(gate.pending().length, 1);
  assert.equal(gate.handleMessage({ type: 'gate.answer', id: waiting!.id, decision: 'abort', via: 'voice' }), true);
  assert.deepEqual(await outcome, { decision: 'abort', via: 'voice' });
  assert.equal(gate.answer(waiting!.id, 'confirm', 'click'), false);
  assert.deepEqual(messages.map((message) => message.type), ['gate.pending', 'gate.resolved']);
});

test('malformed answers are ignored', () => {
  const gate = new ConfirmationGate();
  void gate.request(request);
  const { id } = gate.pending()[0]!;
  for (const bad of [null, 'confirm', {}, { type: 'gate.answer', id, decision: 'yes', via: 'click' }, { type: 'gate.answer', id, decision: 'confirm', via: 'timeout' }]) {
    assert.equal(gate.handleMessage(bad), false);
  }
  assert.equal(gate.pending().length, 1);
  gate.close();
});

test('no answer, a vanished caller and shutdown all abort', async () => {
  const quick = new ConfirmationGate({ confirmWindowMs: 10 });
  assert.deepEqual(await quick.request(request), { decision: 'abort', via: 'timeout' });
  const gate = new ConfirmationGate();
  const caller = new AbortController();
  const vanished = gate.request({ ...request, signal: caller.signal });
  caller.abort();
  assert.deepEqual(await vanished, { decision: 'abort', via: 'disconnected' });
  const stoodDown = gate.request(request);
  gate.close();
  assert.deepEqual(await stoodDown, { decision: 'abort', via: 'shutdown' });
  assert.deepEqual(await gate.request(request), { decision: 'abort', via: 'shutdown' });
});

test('abortAll can target one drone', async () => {
  const gate = new ConfirmationGate();
  const one = gate.request({ ...request, source: 'DRONE-01' });
  void gate.request({ ...request, source: 'DRONE-02' });
  gate.abortAll('DRONE-01');
  assert.equal((await one).decision, 'abort');
  assert.deepEqual(gate.pending().map((item) => item.source), ['DRONE-02']);
  gate.close();
});

test('protocols run only after confirm when marked', async () => {
  const gate = new ConfirmationGate();
  let runs = 0;
  const run = () => ++runs;
  assert.equal((await gate.runProtocol({ name: 'SYSTEM_STATUS' }, 'hud', run)).ran, true);
  for (const flag of [true, 'true', 1, null]) {
    const before = runs;
    const waiting = gate.runProtocol({ name: 'DEV_WORKSPACE', requireConfirmation: flag }, 'hud', run);
    assert.equal(runs, before);
    gate.answer(gate.pending()[0]!.id, 'abort', 'click');
    assert.equal((await waiting).ran, false);
    assert.equal(runs, before);
  }
  const waiting = gate.runProtocol({ name: 'DEV_WORKSPACE', requireConfirmation: true }, 'hud', run);
  gate.answer(gate.pending()[0]!.id, 'confirm', 'voice');
  assert.deepEqual(await waiting, { ran: true, value: 2 });
});

test('runCommand asks only for risky commands', async () => {
  const gate = new ConfirmationGate();
  assert.equal((await gate.runCommand('echo hi', 'hud', () => 1)).ran, true);
  let ran = false;
  const waiting = gate.runCommand('rm x', 'hud', () => (ran = true));
  gate.answer(gate.pending()[0]!.id, 'abort', 'click');
  assert.equal((await waiting).ran, false);
  assert.equal(ran, false);
});

test('the hook passes harmless commands and holds risky ones', async () => {
  const { gate, launch, call, bash } = await startBridge();
  assert.equal(launch.isArmed(), false);
  assert.deepEqual(await (await call({ hook_event_name: 'UserPromptSubmit' })).json(), {});
  assert.equal(launch.isArmed(), true);
  assert.deepEqual(await (await call(bash('ls'))).json(), {});
  for (const [decision, expected] of [['confirm', 'allow'], ['abort', 'deny']] as const) {
    const pending = nextPending(gate);
    const response = call(bash('rm x'));
    gate.answer(await pending, decision, 'click');
    const body = (await (await response).json()) as { hookSpecificOutput: { permissionDecision: string } };
    assert.equal(body.hookSpecificOutput.permissionDecision, expected);
  }
});

test('the hook fails closed on bad tokens and bad input', async () => {
  const { gate, launch, call, bash } = await startBridge();
  assert.equal((await call(bash('ls'), { token: 'nope' })).status, 401);
  assert.equal((await call('not json')).status, 500);
  assert.equal((await call({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: {} })).status, 500);
  assert.deepEqual(await (await call({ hook_event_name: 'PreToolUse', tool_name: 'Monitor', tool_input: { ws: {} } })).json(), {});
  launch.dispose();
  assert.equal((await call(bash('ls'))).status, 401);
  assert.equal(gate.pending().length, 0);
});

test('a request is withdrawn when Claude disconnects or its process ends', async () => {
  const { gate, launch, call, bash } = await startBridge();
  const resolved = () => new Promise<GateServerMessage>((resolve) => {
    const stop = gate.subscribe((message) => message.type === 'gate.resolved' && (stop(), resolve(message)));
  });
  const client = new AbortController();
  let pending = nextPending(gate);
  call(bash('rm x'), { signal: client.signal }).catch(() => {});
  await pending;
  let done = resolved();
  client.abort();
  assert.equal(((await done) as { via: string }).via, 'disconnected');

  pending = nextPending(gate);
  const response = call(bash('rm x'));
  await pending;
  done = resolved();
  launch.dispose();
  await done;
  assert.match(await (await response).text(), /"deny"/);
});

test('launch settings fail closed and outlast the confirmation window', async () => {
  const { launch } = await startBridge(60_000);
  const settings = JSON.parse(readFileSync(launch.args[1]!, 'utf8'));
  const hook = settings.hooks.PreToolUse[0].hooks[0];
  assert.equal(settings.disableAllHooks, false);
  assert.equal(hook.onFailure, 'block');
  assert.ok(hook.timeout > 60);
  assert.ok(!JSON.stringify(settings).includes(launch.env.EDITH_GATE_TOKEN!));
});

test('other settings share the file, but never replace the gate', () => {
  const gate = new ClaudeHookBridge(new ConfirmationGate(), () => 'http://127.0.0.1:1');
  const { args, dispose } = gate.launch('HUD', '2.1.358', {
    answerPermissions: true,
    settings: { skillListingMaxDescChars: 250, hooks: {}, disableAllHooks: true },
  });
  const settings = JSON.parse(readFileSync(args[args.indexOf('--settings') + 1]!, 'utf8'));
  dispose();
  assert.equal(settings.skillListingMaxDescChars, 250);
  assert.equal(settings.disableAllHooks, false);
  assert.ok(settings.hooks.PreToolUse.length > 0);
});

test('unsupported versions and hook-disabling flags are refused', () => {
  assert.equal(isSupportedClaudeVersion('2.1.294 (Claude Code)'), false);
  assert.equal(isSupportedClaudeVersion('2.1.295 (Claude Code)'), true);
  assert.equal(isSupportedClaudeVersion('3.0.0'), true);
  assert.equal(isSupportedClaudeVersion(''), false);
  assert.throws(() => assertHooksEnabled(['-p', '--bare']));
  assert.throws(() => assertHooksEnabled(['--safe-mode']));
  assert.doesNotThrow(() => assertHooksEnabled(['-p', 'hello']));
});
