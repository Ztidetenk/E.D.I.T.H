import type { PendingConfirmation } from '@edith/shared/gate';
import { describe, expect, it } from 'vitest';
import { gateReducer } from './gateState';
import { ECHO_TAIL_MS, GateVoice, gateQuestion, matchGatePhrase } from './gateVoice';

const confirmation = (id: string, action = 'rm -rf build'): PendingConfirmation => ({
  id, action, kind: 'command', reasons: ['Deletes files'], source: 'hud', createdAt: 0, expiresAt: 1,
});

describe('matchGatePhrase', () => {
  it.each(['Yes, execute', 'yes execute.', 'Execute', 'EDITH, execute', 'Hey Edith, yes, execute!', 'Confirm', 'Yes, confirm.', 'EDITH, confirm'])('confirms: %s', (text) => {
    expect(matchGatePhrase(text)).toBe('confirm');
  });
  it.each(['Cancel', 'Abort', 'Cancel!', 'EDITH, abort', "Don't execute", 'Don\u2019t execute', 'No, execute nothing', 'do not execute', 'execute, no wait, cancel'])(
    'aborts: %s',
    (text) => expect(matchGatePhrase(text)).toBe('abort'),
  );
  it.each(['', 'yes', 'okay', 'execute the tests', 'confirm the booking', 'confirmation required', 'should I execute', 'executed', 'what does that do'])('ignores: %s', (text) => {
    expect(matchGatePhrase(text)).toBeNull();
  });
  it('never takes her own question as a confirmation', () => {
    for (const action of ['rm x', 'execute', 'yes execute']) {
      expect(matchGatePhrase(gateQuestion(confirmation('a', action)))).not.toBe('confirm');
    }
  });
});

describe('GateVoice', () => {
  const setUp = () => {
    const state = { time: 0, answers: [] as string[], finish: () => {} };
    const voice = new GateVoice((id, decision) => state.answers.push(`${id}:${decision}`), () => state.time);
    const speak = () => new Promise<void>((resolve) => (state.finish = resolve));
    return { state, voice, speak };
  };

  it('swallows everything while she speaks and just after', async () => {
    const { state, voice, speak } = setUp();
    const asked = voice.ask(confirmation('a'), speak);
    expect(voice.hear('execute')).toBe(true);
    state.finish();
    await asked;
    state.time = ECHO_TAIL_MS - 1;
    expect(voice.hear('execute')).toBe(true);
    expect(state.answers).toEqual([]);
    state.time = ECHO_TAIL_MS;
    expect(voice.hear('execute')).toBe(true);
    expect(state.answers).toEqual(['a:confirm']);
  });

  it('answers each confirmation once and only the one on screen', async () => {
    const { state, voice, speak } = setUp();
    const first = voice.ask(confirmation('a'), speak);
    const finishFirst = state.finish;
    const second = voice.ask(confirmation('b'), speak);
    finishFirst();
    await first;
    state.time = 10_000;
    voice.hear('execute');
    expect(state.answers).toEqual([]);
    state.finish();
    await second;
    state.time = 20_000;
    expect(voice.hear('abort')).toBe(true);
    expect(voice.hear('execute')).toBe(false);
    expect(state.answers).toEqual(['b:abort']);
  });

  it('leaves other sentences and quiet times to the command bar', async () => {
    const { state, voice, speak } = setUp();
    expect(voice.hear('execute')).toBe(false);
    const asked = voice.ask(confirmation('a'), speak);
    state.finish();
    await asked;
    state.time = 10_000;
    expect(voice.hear('what does that do')).toBe(false);
    voice.clear();
    expect(voice.hear('execute')).toBe(false);
    expect(state.answers).toEqual([]);
  });

  it('still accepts an answer when speech is unavailable', async () => {
    const { state, voice } = setUp();
    await voice.ask(confirmation('a'), () => Promise.reject(new Error('no voices')));
    state.time = 10_000;
    voice.hear('yes, execute');
    expect(state.answers).toEqual(['a:confirm']);
  });
});

describe('gateReducer', () => {
  it('keeps the queue in order and clears it when the server is gone', () => {
    const [a, b] = [confirmation('a'), confirmation('b')];
    let queue = gateReducer([], { type: 'gate.snapshot', pending: [a] });
    queue = gateReducer(queue, { type: 'gate.pending', confirmation: a });
    queue = gateReducer(queue, { type: 'gate.pending', confirmation: b });
    expect(queue.map((item) => item.id)).toEqual(['a', 'b']);
    queue = gateReducer(queue, { type: 'gate.resolved', id: 'a', decision: 'abort', via: 'timeout' });
    expect(queue.map((item) => item.id)).toEqual(['b']);
    expect(gateReducer(queue, { type: 'disconnected' })).toEqual([]);
  });
});
