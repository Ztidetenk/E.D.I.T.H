/** How sharply the core is drawn, best first. The motion is the same at every level. */
export const DETAIL = [1, 0.8, 0.64, 0.5];

/** Slower than this per frame, in ms, counts as not keeping up with 60 fps. */
const SLOW = 18;
const WINDOW = 1000;
/** Longer pauses come from a hidden tab or a blocked page, not from drawing. */
const GAP = 250;

/**
 * Picks the detail level from the time between frames. It steps down while the
 * machine is late, and tries one level up again after a calm spell.
 */
export class Pacer {
  private time = 0;
  private frames = 0;
  private late = 0;
  private calm = 0;
  /** Seconds of calm before trying a sharper level. Doubles each time that fails. */
  private patience = 20;
  private climbed = false;
  /** Average before the first step down, to see whether stepping down helps at all. */
  private before = 0;
  private hold = 0;

  constructor(public level = 0) {}

  /** Takes the ms since the last frame. Returns true when the level changed. */
  frame(ms: number): boolean {
    if (ms > GAP) {
      this.time = this.frames = 0;
      return false;
    }
    this.time += ms;
    this.frames++;
    if (this.time < WINDOW) return false;
    const average = this.time / this.frames;
    this.time = this.frames = 0;
    if (this.hold > 0) {
      this.hold--;
      return false;
    }
    return average > SLOW ? this.slow(average) : this.fine();
  }

  private slow(average: number): boolean {
    this.calm = 0;
    // One slow second can be anything. Two in a row is the machine.
    if (++this.late < 2) return false;
    this.late = 0;
    if (this.climbed) {
      this.climbed = false;
      this.patience = Math.min(this.patience * 2, 600);
    }
    if (this.level < DETAIL.length - 1) {
      this.before ||= average;
      this.level++;
      return true;
    }
    // The softest picture is no faster, so something else limits the rate
    // (a 30 fps cap, or other work). Give the sharpness back and wait.
    if (this.before && average > this.before * 0.9) {
      this.before = 0;
      this.hold = 60;
      this.level = 0;
      return true;
    }
    return false;
  }

  private fine(): boolean {
    this.late = 0;
    this.before = 0;
    if (++this.calm < this.patience || this.level === 0) return false;
    this.calm = 0;
    this.climbed = true;
    this.level--;
    return true;
  }
}

/** What the core last reported, for the frame rate readout. */
export const rendering = { detail: 1, gpu: "" };

/** "ANGLE (Intel, Intel(R) UHD Graphics 620 (0x5917) Direct3D11 vs_5_0 ps_5_0, D3D11)" is the chip in the middle. */
export function chipName(renderer: string): string {
  const inner = /^ANGLE \([^,]+, (.+?)(?:, [^,]*)?\)$/.exec(renderer)?.[1] ?? renderer;
  return inner
    .replace(/ \(0x[0-9a-f]+\).*$/i, "")
    .replace(/ Direct3D.*$/, "")
    .replace(/\((?:R|TM)\)/gi, "")
    .trim();
}
