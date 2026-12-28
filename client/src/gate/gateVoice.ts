import type { GateDecision, PendingConfirmation } from '@edith/shared/gate';

/**
 * The microphone only opens once E.D.I.T.H. is silent, but the end of the sound can still hang in the
 * room or in a wireless speaker. A shorter hold than this is too short to be an answer anyway.
 */
export const ECHO_TAIL_MS = 300;

const CONFIRM = new Set(['yes execute', 'execute', 'yes confirm', 'confirm']);
const ABORT = /\b(abort|cancel|stop|no|don't|do not)\b/;

/**
 * Confirming needs the exact phrase, because a longer sentence can mean the opposite or be
 * E.D.I.T.H.'s own question. Aborting is safe, so any sentence with an abort word counts.
 */
export function matchGatePhrase(sentence: string): GateDecision | null {
  const text = sentence
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[^\p{L}\p{N}']+/gu, ' ')
    .trim()
    .replace(/^(hey )?edith /, '');
  if (ABORT.test(text)) return 'abort';
  return CONFIRM.has(text) ? 'confirm' : null;
}

export function gateQuestion({ action, kind }: PendingConfirmation): string {
  const short = action.length <= 60 && !action.includes('\n');
  const subject = kind === 'protocol' ? `the ${action.replaceAll('_', ' ')} protocol` : short ? action : 'this command';
  return `Are you sure you want to execute ${subject}? Confirmation required.`;
}

/** Decides which spoken sentences answer the confirmation on screen. */
export class GateVoice {
  private currentId: string | null = null;
  private listensFrom = Infinity;
  private readonly answer: (id: string, decision: GateDecision) => void;
  private readonly now: () => number;

  constructor(answer: (id: string, decision: GateDecision) => void, now: () => number = Date.now) {
    this.answer = answer;
    this.now = now;
  }

  /**
   * Speaks the question for a new confirmation. Answers count only after `speak` has finished,
   * so if it never finishes, voice stays off and the buttons still work.
   */
  async ask(confirmation: PendingConfirmation, speak: (text: string) => Promise<unknown>): Promise<void> {
    this.currentId = confirmation.id;
    this.listensFrom = Infinity;
    try {
      await speak(gateQuestion(confirmation));
    } catch {
      // No audio was played, so there is nothing to mistake for an answer.
    }
    if (this.currentId === confirmation.id) this.listensFrom = this.now() + ECHO_TAIL_MS;
  }

  clear(): void {
    this.currentId = null;
    this.listensFrom = Infinity;
  }

  /** Returns true when the sentence was used here and must not be treated as a command. */
  hear(sentence: string): boolean {
    const id = this.currentId;
    if (id === null) return false;
    if (this.now() < this.listensFrom) return true;
    const decision = matchGatePhrase(sentence);
    if (!decision) return false;
    this.clear();
    this.answer(id, decision);
    return true;
  }
}
