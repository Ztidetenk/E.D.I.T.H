/**
 * With several HUD windows open, one of them speaks: the last one that was in view. It goes on speaking
 * when it is hidden, because Chrome also calls a window hidden when another one covers it.
 */

const LOCK = "edith.speaker";
let speaker = false;

function claim(steal: boolean): void {
  navigator.locks
    .request(LOCK, { steal }, () => {
      speaker = true;
      return new Promise(() => {}); // Held until the window closes or another one takes over.
    })
    .catch(() => {
      speaker = false;
      claim(false); // Next in line, for when the other window closes.
    });
}

const available = typeof document !== "undefined" && "locks" in navigator;
if (available) {
  claim(!document.hidden);
  const inView = () => {
    if (!document.hidden && !speaker) claim(true);
  };
  document.addEventListener("visibilitychange", inView);
  addEventListener("focus", inView);
}

export const isSpeaker = (): boolean => speaker || !available;
