export type ShellDialect = 'posix' | 'powershell';

export interface ParsedShell {
  /** One word list per simple command, quotes removed. */
  commands: string[][];
  /** Text the shell runs as code of its own: `$(...)`, backticks, heredocs fed to a shell. */
  nested: string[];
  /** True when quotes or brackets never close, so the split cannot be trusted. */
  incomplete: boolean;
}

/** Stands in for a value only known when the command runs, such as `$X` or `$(...)`. */
export const UNKNOWN = '\u0000';

const POSIX_SHELLS = /^(ba|z|da|k|fi)?sh$/;

const HEREDOC = /^<<(-?)[ \t]*(?:'([^'\n]*)'|"([^"\n]*)"|(\\?)([^\s;&|<>()]+))/;

/** Reads heredoc lines from `start` up to the end marker. */
function readHeredoc(text: string, start: number, end: string, stripTabs: boolean) {
  const lines: string[] = [];
  let at = start;
  while (at < text.length) {
    const eol = text.indexOf('\n', at);
    const line = text.slice(at, eol < 0 ? undefined : eol);
    at = eol < 0 ? text.length : eol + 1;
    if ((stripTabs ? line.replace(/^\t+/, '') : line) === end) return { body: lines.join('\n'), next: at, closed: true };
    lines.push(line);
  }
  return { body: lines.join('\n'), next: at, closed: false };
}

/** Splits a command line far enough to see which programs it starts. Not a full shell grammar. */
export function parseShell(text: string, dialect: ShellDialect): ParsedShell {
  const powershell = dialect === 'powershell';
  const escape = powershell ? '`' : '\\';
  const result: ParsedShell = { commands: [], nested: [], incomplete: false };
  const heredocs: { end: string; quoted: boolean; stripTabs: boolean; owner: string[] }[] = [];
  let words: string[] = [];
  let word: string | null = null;
  let i = 0;

  const endWord = () => {
    if (word !== null) words.push(word);
    word = null;
  };
  const endCommand = () => {
    endWord();
    if (words.length > 0) result.commands.push(words);
    words = [];
  };
  /** Reads a `$(...)` body starting after the opening bracket and returns the index after it. */
  const substitution = (start: number): number => {
    let depth = 1;
    let quote = '';
    const bodies: { end: string; stripTabs: boolean }[] = [];
    for (let j = start; j < text.length; j++) {
      const c = text[j]!;
      if (c === escape && quote !== "'") j++;
      else if (quote) quote = c === quote ? '' : quote;
      else if (c === '"' || c === "'") quote = c;
      else if (!powershell && c === '<' && HEREDOC.test(text.slice(j)) && text[j + 2] !== '<') {
        // A heredoc body is plain text, so an apostrophe in it opens no quote.
        const match = HEREDOC.exec(text.slice(j))!;
        bodies.push({ end: match[2] ?? match[3] ?? match[5]!, stripTabs: match[1] === '-' });
        j += match[0].length - 1;
      } else if (c === '\n') {
        for (const { end, stripTabs } of bodies.splice(0)) j = readHeredoc(text, j + 1, end, stripTabs).next - 1;
      } else if (c === '(') depth++;
      else if (c === ')' && --depth === 0) {
        result.nested.push(text.slice(start, j));
        return j + 1;
      }
    }
    result.incomplete = true;
    result.nested.push(text.slice(start));
    return text.length;
  };
  /** Handles `$...` and backticks at `i`, adding UNKNOWN to the word. */
  const expansion = (): boolean => {
    const c = text[i]!;
    if (c === '$' && text[i + 1] === '(') {
      i = substitution(i + 2);
    } else if (c === '`' && !powershell) {
      const end = text.indexOf('`', i + 1);
      if (end < 0) result.incomplete = true;
      result.nested.push(text.slice(i + 1, end < 0 ? undefined : end));
      i = end < 0 ? text.length : end + 1;
    } else if (c === '$' && text[i + 1] === '{') {
      const end = text.indexOf('}', i);
      if (end < 0) result.incomplete = true;
      const body = text.slice(i, end < 0 ? undefined : end);
      if (/\$\(|`/.test(body.slice(1))) result.nested.push(body.slice(2).replace(/^[^$`]*/, ''));
      i = end < 0 ? text.length : end + 1;
    } else if (c === '$' && /[\w@*#?!$-]/.test(text[i + 1] ?? '')) {
      i += /^\$(\w+|.)/.exec(text.slice(i))![0].length;
    } else {
      return false;
    }
    word = (word ?? '') + UNKNOWN;
    return true;
  };

  while (i < text.length) {
    const c = text[i]!;
    const next = text[i + 1];

    if (c === escape) {
      // A backslash before a newline joins the lines.
      if (next !== '\n') word = (word ?? '') + (next ?? '');
      i += 2;
    } else if (c === "'" || (c === '$' && next === "'" && !powershell)) {
      const ansi = c === '$';
      let j = i + (ansi ? 2 : 1);
      let value = '';
      while (j < text.length && text[j] !== "'") {
        if (ansi && text[j] === '\\') {
          // Escapes such as \x72 can spell a name we would not recognise.
          value += /[xuU0-7]/.test(text[j + 1] ?? '') ? UNKNOWN : (text[j + 1] ?? '');
          j += 2;
        } else value += text[j++];
      }
      if (j >= text.length) result.incomplete = true;
      word = (word ?? '') + value;
      i = j + 1;
    } else if (c === '"') {
      word ??= '';
      i++;
      while (i < text.length && text[i] !== '"') {
        if (text[i] === escape) {
          const escaped = text[i + 1] ?? '';
          // Inside double quotes a backslash is literal except before these.
          if (powershell || /[$`"\\]/.test(escaped)) word += escaped;
          else if (escaped !== '\n') word += '\\' + escaped;
          i += 2;
        } else if (!expansion()) word += text[i++];
      }
      if (i >= text.length) result.incomplete = true;
      i++;
    } else if (expansion()) {
      // Already consumed.
    } else if (c === '#' && word === null) {
      const end = text.indexOf('\n', i);
      i = end < 0 ? text.length : end;
    } else if (!powershell && c === '<' && next === '<' && text[i + 2] !== '<') {
      const match = HEREDOC.exec(text.slice(i));
      endWord();
      if (!match) {
        result.incomplete = true;
        i += 2;
        continue;
      }
      const end = match[2] ?? match[3] ?? match[5]!;
      heredocs.push({ end, quoted: match[5] === undefined || match[4] !== '', stripTabs: match[1] === '-', owner: words });
      i += match[0].length;
    } else if (c === '\n') {
      endCommand();
      i++;
      for (const doc of heredocs.splice(0)) {
        const { body, next: after, closed } = readHeredoc(text, i, doc.end, doc.stripTabs);
        i = after;
        if (!closed) result.incomplete = true;
        if (doc.owner.some((w) => POSIX_SHELLS.test(w.split('/').pop()!))) result.nested.push(body);
        else if (!doc.quoted) {
          for (const match of body.matchAll(/\$\(([\s\S]*?)\)|`([^`]*)`/g)) {
            result.nested.push(match[1] ?? match[2] ?? '');
          }
        }
      }
    } else if (c === '>' || c === '<') {
      // `2>` and `&>`: the number is not an argument.
      if (word !== null && /^\d+$/.test(word)) word = null;
      endWord();
      if (next === '(') {
        i = substitution(i + 2);
        words.push(UNKNOWN);
        continue;
      }
      // Keep the operator and its target as words, so writes to devices can be seen.
      while (/[<>&|]/.test(text[i] ?? '')) i++;
      words.push(c);
    } else if (/\s/.test(c)) {
      endWord();
      i++;
    } else if (c === '&' && next === '>') {
      endWord();
      i++;
    } else if (/[;&|()]/.test(c) || (powershell && /[{}]/.test(c))) {
      endCommand();
      if (c === '|' && next !== '|') words.push('|');
      i++;
      if ((c === '|' || c === '&') && text[i] === c) i++;
      if (c === '|' && text[i] === '&') i++;
    } else {
      word = (word ?? '') + c;
      i++;
    }
  }
  endCommand();
  if (heredocs.length > 0) result.incomplete = true;
  return result;
}
