export interface TalkKey {
  /** KeyboardEvent.code, so the key stays in the same place on every keyboard layout. */
  code: string;
  ctrl?: boolean;
  alt?: boolean;
  shift?: boolean;
}

/**
 * Ctrl+Space types nothing, and neither Chrome nor Windows uses it by default. Some input methods and other
 * programs take it before the page sees it, so the operator can choose another key.
 */
const DEFAULT_KEY: TalkKey = { code: "Space", ctrl: true };
/** The one key that works without a second one: it does nothing by itself, and few shortcuts use it. */
const RIGHT_CTRL: TalkKey = { code: "ControlRight" };

const SAVED = "edith.voice.key";
/** Long enough to tell a hold from the start of a shortcut such as Ctrl+C. */
const ALONE_MS = 150;

type Keys = Pick<KeyboardEvent, "code" | "key" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">;

const isModifier = (key: string) => /^(Control|Alt|AltGraph|Shift|Meta)$/.test(key);

export function keyLabel(k: TalkKey): string {
  const name = k.code === "ControlRight" ? "Right Ctrl" : k.code.replace(/^(Key|Digit)/, "");
  return [k.ctrl && "Ctrl", k.alt && "Alt", k.shift && "Shift", name].filter(Boolean).join("+");
}

/** The talk key for what was pressed, or why it cannot be one. */
export function readTalkKey(e: Keys): TalkKey | string {
  if (e.code === "ControlRight") return RIGHT_CTRL;
  if (!e.code || e.metaKey) return "That key can't be used. Try another one.";
  const own = /^(F\d+|Insert|Pause|ScrollLock)$/.test(e.code);
  if (!own && !e.ctrlKey && !e.altKey) return "That key types or moves something. Add Ctrl or Alt, or use an F key.";
  if (/^(Key|Digit)/.test(e.code) && e.ctrlKey && !e.altKey && !e.shiftKey) return "Chrome uses that one. Add Shift or Alt.";
  return { code: e.code, ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey };
}

function load(): TalkKey {
  try {
    const k = JSON.parse(localStorage.getItem(SAVED) ?? "") as TalkKey;
    if (typeof k.code === "string") return k;
  } catch {
    // Nothing saved.
  }
  return DEFAULT_KEY;
}

let current: TalkKey | null = null;
const listeners = new Set<() => void>();

export const talkKey = (): TalkKey => (current ??= load());

export function setTalkKey(key: TalkKey): void {
  current = key;
  localStorage.setItem(SAVED, JSON.stringify(key));
  for (const l of listeners) l();
}

export function onTalkKeyChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const swallow = (e: Event) => {
  e.preventDefault();
  e.stopPropagation();
};

export interface TalkKeyActions {
  press: () => void;
  release: () => void;
  /** The key turned out to be part of a shortcut, so nothing that was heard counts. */
  cancel: () => void;
}

/** Follows the talk key wherever the focus is in the HUD. Returns a function that stops it. */
export function watchTalkKey(k: TalkKey, { press, release, cancel }: TalkKeyActions, target: EventTarget = window): () => void {
  const alone = k.code === RIGHT_CTRL.code;
  let held = false;
  /** Letting go of Ctrl first must not leave a held Space typing into a text field. */
  let keyDown = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const start = () => {
    timer = undefined;
    held = true;
    press();
  };
  const end = () => {
    clearTimeout(timer);
    // A short tap still answers, so that the key never seems dead.
    if (timer !== undefined) start();
    if (held) release();
    held = false;
  };
  const stop = () => {
    clearTimeout(timer);
    timer = undefined;
    keyDown = false;
    if (held) cancel();
    held = false;
  };
  const down = (event: Event) => {
    const e = event as KeyboardEvent;
    if (e.code !== k.code) {
      if (alone && !e.repeat) stop();
      return;
    }
    if (keyDown) return alone ? undefined : swallow(e);
    if (e.repeat || e.metaKey || e.altKey !== !!k.alt || e.shiftKey !== !!k.shift) return;
    if (!alone && e.ctrlKey !== !!k.ctrl) return;
    keyDown = true;
    if (alone) {
      timer = setTimeout(start, ALONE_MS);
    } else {
      swallow(e);
      start();
    }
  };
  const up = (event: Event) => {
    const e = event as KeyboardEvent;
    if (e.code === k.code && keyDown) {
      if (!alone) swallow(e);
      keyDown = false;
      end();
    } else if (!alone && ((k.ctrl && e.key === "Control") || (k.alt && e.key === "Alt") || (k.shift && e.key === "Shift"))) end();
  };
  const blur = () => {
    keyDown = false;
    clearTimeout(timer);
    timer = undefined;
    end();
  };
  // Capture phase, so the key also works while a terminal has the focus.
  target.addEventListener("keydown", down, true);
  target.addEventListener("keyup", up, true);
  target.addEventListener("blur", blur);
  return () => {
    target.removeEventListener("keydown", down, true);
    target.removeEventListener("keyup", up, true);
    target.removeEventListener("blur", blur);
    blur();
  };
}

/** Reads the next key the operator presses. onKey gets null for Escape. Returns a function that stops it. */
export function captureTalkKey(onKey: (key: TalkKey | null) => void, onProblem: (message: string) => void, target: EventTarget = window): () => void {
  const down = (event: Event) => {
    const e = event as KeyboardEvent;
    swallow(e);
    if (e.repeat || isModifier(e.key)) return;
    if (e.key === "Escape") return onKey(null);
    const key = readTalkKey(e);
    if (typeof key === "string") onProblem(key);
    else onKey(key);
  };
  const up = (event: Event) => {
    const e = event as KeyboardEvent;
    swallow(e);
    // On release, because Ctrl can also be the start of a combination.
    if (e.code === "ControlRight" && !e.altKey && !e.shiftKey) onKey(RIGHT_CTRL);
    else if (isModifier(e.key)) onProblem("Press another key together with it, or use Right Ctrl alone.");
  };
  target.addEventListener("keydown", down, true);
  target.addEventListener("keyup", up, true);
  return () => {
    target.removeEventListener("keydown", down, true);
    target.removeEventListener("keyup", up, true);
  };
}
