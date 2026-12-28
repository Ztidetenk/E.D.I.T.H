/** Ctrl+Space types nothing, and neither Chrome nor Windows uses it. Windows keeps Alt+Space for its window menu. */
export const TALK_KEY = "Ctrl+Space";

/** Calls press while Ctrl+Space is held, wherever the focus is in the HUD. Returns a function that stops it. */
export function watchTalkKey(press: () => void, release: () => void, target: EventTarget = window): () => void {
  let held = false;
  /** Letting go of Ctrl first must not leave a held Space typing into a text field. */
  let spaceDown = false;
  const swallow = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
  };
  const end = () => {
    if (held) release();
    held = false;
  };
  const down = (event: Event) => {
    const e = event as KeyboardEvent;
    if (e.code !== "Space") return;
    if (spaceDown) return swallow(e);
    if (!e.ctrlKey || e.altKey || e.shiftKey || e.metaKey || e.repeat) return;
    swallow(e);
    spaceDown = held = true;
    press();
  };
  const up = (event: Event) => {
    const e = event as KeyboardEvent;
    if (e.code === "Space" && spaceDown) {
      swallow(e);
      spaceDown = false;
      end();
    } else if (e.key === "Control") end();
  };
  const blur = () => {
    spaceDown = false;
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
    end();
  };
}
