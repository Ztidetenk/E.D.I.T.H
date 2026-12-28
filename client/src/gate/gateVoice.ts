import type { GateDecision, PendingConfirmation } from '@edith/shared/gate';

/** `always` is only for permission questions that offer it. */
export type GateAnswer = GateDecision | 'always';

/**
 * The microphone only opens once E.D.I.T.H. is silent, but the end of the sound can still hang in the
 * room or in a wireless speaker. A shorter hold than this is too short to be an answer anyway.
 */
export const ECHO_TAIL_MS = 300;

const CONFIRM = new Set(['yes execute', 'execute', 'yes confirm', 'confirm']);
const ALLOW = new Set(['allow', 'allow it', 'allow once', 'allow this', 'allow that', 'yes', 'yes allow', 'yes allow it', 'yes please', 'go ahead', 'yes go ahead', 'approve', 'approved']);
const ALWAYS = new Set(['always', 'always allow', 'always allow it', 'always allow this', 'always allow that', 'allow always', 'allow it always', 'yes always', 'yes always allow']);
const ABORT = /\b(abort|cancel|stop|no|don't|do not|deny|denied|refuse|never)\b/;

/**
 * Confirming needs the exact phrase, because a longer sentence can mean the opposite or be
 * E.D.I.T.H.'s own question. Aborting is safe, so any sentence with an abort word counts.
 */
export function matchGatePhrase(sentence: string): GateDecision | null {
  const text = normalize(sentence);
  if (ABORT.test(text)) return 'abort';
  return CONFIRM.has(text) ? 'confirm' : null;
}

/** The lighter words for an ordinary question. They never confirm a risky command. */
export function matchPermissionPhrase(sentence: string, canRemember: boolean): GateAnswer | null {
  const text = normalize(sentence);
  if (ABORT.test(text)) return 'abort';
  if (ALWAYS.has(text)) return canRemember ? 'always' : null;
  return ALLOW.has(text) ? 'confirm' : null;
}

function normalize(sentence: string): string {
  return sentence
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[^\p{L}\p{N}']+/gu, ' ')
    .trim()
    .replace(/^(hey )?edith /, '');
}

export function gateQuestion({ action, kind, title }: PendingConfirmation): string {
  if (kind === 'permission') {
    const what = title ?? 'do this';
    return `I need your approval to ${what.charAt(0).toLowerCase()}${what.slice(1)}.`;
  }
  const short = action.length <= 60 && !action.includes('\n');
  const subject = kind === 'protocol' ? `the ${action.replaceAll('_', ' ')} protocol` : short ? action : 'this command';
  return `Are you sure you want to execute ${subject}? Confirmation required.`;
}

/** Decides which spoken sentences answer the confirmation on screen. */
export class GateVoice {
  private current: PendingConfirmation | null = null;
  private listensFrom = Infinity;
  private readonly answer: (id: string, answer: GateAnswer) => void;
  private readonly now: () => number;

  constructor(answer: (id: string, answer: GateAnswer) => void, now: () => number = Date.now) {
    this.answer = answer;
    this.now = now;
  }

  /**
   * Speaks the question for a new confirmation. Answers count only after `speak` has finished,
   * so if it never finishes, voice stays off and the buttons still work.
   */
  async ask(confirmation: PendingConfirmation, speak: (text: string) => Promise<unknown>): Promise<void> {
    this.current = confirmation;
    this.listensFrom = Infinity;
    try {
      await speak(gateQuestion(confirmation));
    } catch {
      // No audio was played, so there is nothing to mistake for an answer.
    }
    if (this.current?.id === confirmation.id) this.listensFrom = this.now() + ECHO_TAIL_MS;
  }

  clear(): void {
    this.current = null;
    this.listensFrom = Infinity;
  }

  /** Returns true when the sentence was used here and must not be treated as a command. */
  hear(sentence: string): boolean {
    const { current } = this;
    if (!current) return false;
    if (this.now() < this.listensFrom) return true;
    const answer = current.kind === 'permission' ? matchPermissionPhrase(sentence, !!current.remember) : matchGatePhrase(sentence);
    if (!answer) return false;
    this.clear();
    this.answer(current.id, answer);
    return true;
  }
}
