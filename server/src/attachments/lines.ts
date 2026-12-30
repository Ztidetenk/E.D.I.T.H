export interface Line {
  /** Seconds. */
  at: number;
  text: string;
}

/** Seconds between two of Whisper's time tokens. */
const TICK = 0.02;

/** Whisper writes a time token before and after each sentence. */
export function readLines(tokens: number[], firstTime: number, decode: (ids: number[]) => string): Line[] {
  const lines: Line[] = [];
  let at = 0;
  let words: number[] = [];
  const finish = () => {
    const text = words.length ? decode(words).trim() : "";
    words = [];
    // "[Music]" and "(applause)" are guesses about noise. A line said over and over is the model going in circles.
    if (/[\p{L}\p{N}]/u.test(text) && !/^[[(♪*].*[\])♪*]$/u.test(text) && lines.at(-1)?.text !== text) lines.push({ at, text });
  };
  for (const token of tokens) {
    if (token < firstTime) {
      words.push(token);
      continue;
    }
    finish();
    at = (token - firstTime) * TICK;
  }
  finish();
  return lines;
}
