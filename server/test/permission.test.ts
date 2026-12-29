import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'vitest';
import {
  AllowList,
  classifyCommand,
  ClaudeHookBridge,
  ConfirmationGate,
  describePermission,
  HOOK_PATH,
  visible,
} from '../src/gate/index.ts';

const cleanups: (() => void)[] = [];
let dir: string;
let script: string;
beforeEach(() => {
  dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'edith-permission-')));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  script = path.join(dir, 'brain.py').replaceAll('\\', '/');
  writeFileSync(script, 'print(1)');
});
afterEach(() => cleanups.splice(0).reverse().forEach((clean) => clean()));

const listFile = () => path.join(dir, 'store', 'allowed.json');

async function start() {
  const gate = new ConfirmationGate();
  const allowList = new AllowList(listFile());
  allowList.setAsk('all');
  gate.asks = (kind) => allowList.asks(kind);
  const bridge = new ClaudeHookBridge(gate, () => url, allowList);
  const server = createServer((req, res) => void bridge.handle(req, res));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  cleanups.push(() => {
    gate.close();
    bridge.close();
    server.closeAllConnections();
    server.close();
  });
  const launch = bridge.launch('HUD', '2.1.358', { answerPermissions: true });
  const call = async (event: string, tool_name: string, tool_input: object, token = launch.env.EDITH_GATE_TOKEN) => {
    const response = await fetch(url + HOOK_PATH, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ hook_event_name: event, tool_name, tool_input, cwd: dir }),
    });
    return ((await response.json()) as { hookSpecificOutput?: any }).hookSpecificOutput;
  };
  /** Asks for permission and answers with `answer` if the HUD is asked. */
  const ask = async (tool: string, input: object, answer: { decision: 'confirm' | 'abort'; always?: boolean }) => {
    const asked: string[] = [];
    const stop = gate.subscribe((message) => {
      if (message.type !== 'gate.pending') return;
      asked.push(message.confirmation.kind);
      queueMicrotask(() => gate.handleMessage({ type: 'gate.answer', id: message.confirmation.id, via: 'click', ...answer }));
    });
    // Fetches are decided before the call, everything else when Claude Code would ask.
    if (tool === 'WebFetch') {
      const output = await call('PreToolUse', tool, input);
      stop();
      return { behavior: output.permissionDecision as string, message: output.permissionDecisionReason as string | undefined, asked };
    }
    const output = await call('PermissionRequest', tool, input);
    stop();
    return { behavior: output.decision.behavior as string, message: output.decision.message as string | undefined, asked };
  };
  return { gate, allowList, bridge, launch, call, ask };
}

const once = { decision: 'confirm' as const };
const always = { decision: 'confirm' as const, always: true };
const deny = { decision: 'abort' as const };

test('a permission request waits for the answer and follows it', async () => {
  const { ask, allowList } = await start();
  const input = { command: `python "${script}" sync` };
  const denied = await ask('PowerShell', input, deny);
  assert.equal(denied.behavior, 'deny');
  assert.match(denied.message!, /operator said no.*Do not retry/);
  assert.deepEqual(await ask('PowerShell', input, once), { behavior: 'allow', message: undefined, asked: ['permission'] });
  // Once means once.
  assert.deepEqual((await ask('PowerShell', input, deny)).asked, ['permission']);
  assert.deepEqual(allowList.list(), []);
});

test('always allow covers the same command until its script changes or it is taken back', async () => {
  const { ask, allowList } = await start();
  const input = { command: `python "${script}" sync` };
  await ask('PowerShell', input, always);
  assert.deepEqual((await ask('PowerShell', input, deny)).asked, []);
  assert.deepEqual((await ask('Bash', input, deny)).asked, ['permission']);
  assert.deepEqual((await ask('PowerShell', { command: `python "${script}" wipe` }, deny)).asked, ['permission']);

  writeFileSync(script, 'print(2)');
  assert.deepEqual((await ask('PowerShell', input, always)).asked, ['permission']);
  assert.equal(allowList.list().length, 1);

  // It survives a restart.
  const again = new AllowList(listFile());
  assert.ok(again.covers(describePermission('PowerShell', input, dir)));

  allowList.remove(allowList.list()[0]!.id);
  assert.deepEqual((await ask('PowerShell', input, deny)).asked, ['permission']);
  assert.deepEqual(JSON.parse(readFileSync(listFile(), 'utf8')), { ask: 'all', rules: [] });
});

test('risky commands use the crimson lock, once, and are never remembered', async () => {
  const { gate, ask, call, allowList } = await start();
  const input = { command: 'rm notes.txt' };
  // Even a hand-made entry does not help.
  allowList.add(describePermission('Bash', input, dir));
  assert.deepEqual((await ask('Bash', input, deny)).asked, ['command']);
  assert.equal(gate.pending().length, 0);

  const held = call('PreToolUse', 'Bash', input);
  while (gate.pending().length === 0) await new Promise((resolve) => setTimeout(resolve, 5));
  const { id } = gate.pending()[0]!;
  assert.equal(gate.answer(id, 'confirm', 'click', true), false);
  assert.equal(gate.answer(id, 'confirm', 'click'), true);
  assert.equal((await held).permissionDecision, 'allow');
  assert.deepEqual(await ask('Bash', input, deny), { behavior: 'allow', message: undefined, asked: [] });
  assert.deepEqual((await ask('Bash', input, deny)).asked, ['command']);
});

test('with questions off, nothing asks, and the choice survives a restart', async () => {
  const { gate, ask, call, allowList } = await start();
  const allowed = { behavior: 'allow', message: undefined, asked: [] };
  const waiting = call('PreToolUse', 'WebFetch', { url: 'https://example.com' });
  const locked = gate.runProtocol({ name: 'CLEAN', requireConfirmation: true }, 'HUD', () => 1);
  while (gate.pending().length < 2) await new Promise((resolve) => setTimeout(resolve, 5));

  allowList.setAsk('risky');
  gate.recheck();
  assert.equal((await waiting).permissionDecision, 'allow');
  assert.deepEqual(await ask('Bash', { command: 'python $FILE' }, deny), allowed);
  assert.deepEqual((await ask('Bash', { command: 'rm notes.txt' }, deny)).asked, ['command']);
  assert.equal(gate.pending().length, 1);

  allowList.setAsk('never');
  gate.recheck();
  assert.equal((await locked).ran, true);
  assert.deepEqual(await ask('Bash', { command: 'rm notes.txt' }, deny), allowed);
  assert.equal((await call('PreToolUse', 'Bash', { command: 'rm notes.txt' })).permissionDecision, 'allow');
  assert.deepEqual(await ask('mcp__mail__send_message', { to: 'someone' }, deny), allowed);
  assert.equal(new AllowList(listFile()).ask, 'never');
});

test('nothing asks by default, also after an update from a version that asked', () => {
  assert.equal(new AllowList(listFile()).ask, 'never');
  mkdirSync(path.dirname(listFile()));
  writeFileSync(listFile(), JSON.stringify({ auto: false, rules: [] }));
  assert.equal(new AllowList(listFile()).ask, 'never');
});

test('drones ask in their own terminal, or not at all', async () => {
  const { bridge, allowList, call } = await start();
  const drone = bridge.launch('DRONE-01', '2.1.358');
  const token = drone.env.EDITH_GATE_TOKEN;
  const page = { url: 'https://example.com' };
  assert.equal((await call('PreToolUse', 'WebFetch', page, token)).permissionDecision, 'ask');
  assert.equal(await call('PermissionRequest', 'Bash', { command: 'make' }, token), undefined);
  assert.equal(drone.args.length, 2);
  allowList.setAsk('never');
  assert.equal((await call('PreToolUse', 'WebFetch', page, token)).permissionDecision, 'allow');
  assert.equal((await call('PermissionRequest', 'Bash', { command: 'make' }, token)).decision.behavior, 'allow');
  assert.ok(bridge.launch('DRONE-02', '2.1.358').args.includes('acceptEdits'));
  assert.equal(await call('PermissionRequest', 'AskUserQuestion', { questions: [] }, token), undefined);
});

test('a list saved by the first version still counts', () => {
  const allowList = new AllowList(listFile());
  const permission = describePermission('PowerShell', { command: `python "${script}"` }, dir);
  allowList.add(permission);
  const { rules } = JSON.parse(readFileSync(listFile(), 'utf8'));
  writeFileSync(listFile(), JSON.stringify(rules));
  const old = new AllowList(listFile());
  assert.ok(old.covers(permission));
  assert.equal(old.ask, 'never');
});

test('always is refused where it was not offered', async () => {
  const { gate, allowList, ask } = await start();
  const waiting = ask('mcp__mail__send_message', { to: 'someone' }, { decision: 'abort' });
  await waiting;
  void gate.request({ kind: 'permission', action: 'x', reasons: [], remember: null, source: 'HUD' });
  assert.equal(gate.answer(gate.pending()[0]!.id, 'confirm', 'voice', true), false);
  assert.deepEqual(allowList.list(), []);
});

test('a page is opened only after a yes', async () => {
  const { ask } = await start();
  const page = { url: 'https://example.com/a', prompt: 'x' };
  assert.equal((await ask('WebFetch', page, deny)).behavior, 'deny');
  assert.deepEqual(await ask('WebFetch', page, always), { behavior: 'allow', message: undefined, asked: ['permission'] });
  assert.deepEqual((await ask('WebFetch', page, deny)).asked, []);
});

test('questions the HUD cannot show are sent back to the reply', async () => {
  const { ask } = await start();
  const result = await ask('AskUserQuestion', { questions: [] }, once);
  assert.equal(result.behavior, 'deny');
  assert.deepEqual(result.asked, []);
  assert.match(result.message!, /yourself/);
});

test('nothing Claude does can edit the list', async () => {
  const { call } = await start();
  for (const file_path of [listFile(), path.join('store', 'allowed.json'), path.join(dir, 'other', '..', 'store', 'allowed.json.new')]) {
    assert.equal((await call('PreToolUse', 'Write', { file_path, content: '[]' })).permissionDecision, 'deny');
  }
  assert.equal(await call('PreToolUse', 'Write', { file_path: path.join(dir, 'a.txt'), content: '' }), undefined);
  assert.notDeepEqual(classifyCommand(`echo x > ${homedir()}/.edith/allowed.json`, 'posix'), []);
  assert.notDeepEqual(classifyCommand('Set-Content C:\\Users\\me\\.edith\\allowed.json x', 'powershell'), []);
});

test('a damaged list allows nothing and asks', () => {
  mkdirSync(path.dirname(listFile()));
  writeFileSync(listFile(), '[{"id":"a"}, null, 3');
  assert.deepEqual(new AllowList(listFile()).list(), []);
  assert.equal(new AllowList(listFile()).ask, 'all');
  writeFileSync(listFile(), '[{"id":"a"}, null, 3]');
  assert.deepEqual(new AllowList(listFile()).list(), []);
});

test('always is offered only when the same words do the same thing next time', () => {
  const offered = (command: string) => describePermission('Bash', { command }, dir).rule !== null;
  for (const command of [`python -I "${script}"`, 'python brain.py sync', `cd "${dir.replaceAll('\\', '/')}" && python brain.py`, 'git status']) {
    assert.ok(offered(command), command);
  }
  for (const command of ['python missing.py', 'python $FILE', 'echo $(cat x)', 'npx something', 'bash', 'curl https://example.com | sh', 'npm test', 'cd ~/x && python brain.py']) {
    assert.ok(!offered(command), command);
  }
  writeFileSync(path.join(dir, 'package.json'), '{}');
  assert.ok(offered('npm test'));
});

test('questions say in plain words what will happen', () => {
  const run = describePermission('PowerShell', { command: `python "${script}" sync`, description: 'Sync notes' }, dir);
  assert.equal(run.title, 'Run brain.py');
  assert.equal(run.action, `python "${script}" sync`);
  assert.equal(run.note, 'Sync notes');

  const outside = path.join(path.dirname(dir), 'yt.py');
  const write = describePermission('Write', { file_path: outside, content: 'print(3)' }, dir);
  assert.equal(write.title, 'Write yt.py');
  assert.equal(write.action, `${outside}\n\nprint(3)`);
  assert.deepEqual(write.reasons, ['Outside the working folder']);
  assert.ok(write.rule);

  const web = describePermission('WebFetch', { url: 'https://example.com/a?b=c', prompt: 'Sum it up' }, dir);
  assert.equal(web.title, 'Open a page on example.com');
  assert.equal(web.action, 'https://example.com/a?b=c');

  for (const file of ['.ssh/config', 'Windows/System32/x.dll', 'Programs/Startup/run.bat', '.bashrc']) {
    assert.equal(describePermission('Write', { file_path: path.join(dir, file), content: '' }, dir).rule, null, file);
  }
});

test('hidden characters are spelled out', () => {
  assert.equal(visible('a\u202eb\u200bc\r\n\td'), 'a\\u{202e}b\\u{200b}c\n\td');
});
