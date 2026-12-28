/** Turns per-frame detections into targets that keep their identity, and works out where to draw them. */

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Detection {
  /** What the model calls it, such as "person" or "laptop". Faces come from a second model. */
  label: string;
  /** 0 to 1. */
  score: number;
  /** In pixels of the video. */
  box: Box;
}

export interface Target extends Detection {
  id: number;
  firstSeen: number;
  lastSeen: number;
}

/** Detectors miss a frame now and then. Without this, targets would flicker. */
const KEEP_MS = 400;
const SAME_TARGET = 0.3;
/** The object model can give one thing two names. Boxes this alike are the same thing. */
const SAME_THING = 0.7;
/** How far a box moves towards each new detection. Lower is smoother and slower. */
const FOLLOW = 0.5;

function overlap(a: Box, b: Box): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / (a.w * a.h + b.w * b.h - w * h);
}

const mix = (from: number, to: number) => from + (to - from) * FOLLOW;

/** A face lies on a person, so the two are never the same target. */
const sameSort = (a: Detection, b: Detection) => (a.label === "face") === (b.label === "face");

let nextId = 1;

export function follow(targets: Target[], detections: Detection[], now: number): Target[] {
  const free = new Set(targets);
  const seen = [...detections]
    .sort((a, b) => b.score - a.score)
    .filter((d, i, all) => !all.slice(0, i).some((o) => sameSort(d, o) && overlap(d.box, o.box) > SAME_THING))
    .map((found): Target => {
      let best: Target | null = null;
      let bestOverlap = SAME_TARGET;
      for (const target of free) {
        const shared = sameSort(target, found) ? overlap(target.box, found.box) : 0;
        if (shared > bestOverlap) [best, bestOverlap] = [target, shared];
      }
      if (!best) return { ...found, id: nextId++, firstSeen: now, lastSeen: now };
      free.delete(best);
      const { box } = best;
      return {
        ...best,
        label: found.label,
        score: found.score,
        lastSeen: now,
        box: {
          x: mix(box.x, found.box.x),
          y: mix(box.y, found.box.y),
          w: mix(box.w, found.box.w),
          h: mix(box.h, found.box.h),
        },
      };
    });
  return [...seen, ...[...free].filter((target) => now - target.lastSeen < KEEP_MS)];
}

/** A face on a person who is already tagged needs brackets, not a second tag. */
export function isTaggedFace(face: Target, targets: Target[]): boolean {
  if (face.label !== "face") return false;
  const x = face.box.x + face.box.w / 2;
  const y = face.box.y + face.box.h / 2;
  return targets.some(
    ({ label, box }) => label === "person" && x > box.x && x < box.x + box.w && y > box.y && y < box.y + box.h,
  );
}

/** Maps video pixels to a view that the video covers completely, as `object-fit: cover` does. */
export function coverView(video: { w: number; h: number }, view: { w: number; h: number }): (box: Box) => Box {
  const scale = Math.max(view.w / video.w, view.h / video.h);
  const dx = (view.w - video.w * scale) / 2;
  const dy = (view.h - video.h * scale) / 2;
  return ({ x, y, w, h }) => ({ x: x * scale + dx, y: y * scale + dy, w: w * scale, h: h * scale });
}

/**
 * Finds room for a target's tag inside `area`: right of the target, else left of
 * it, else on top of it. Moves down past the tags in `taken`. null when it is full.
 */
export function placeTag(target: Box, size: { w: number; h: number }, area: Box, taken: Box[], gap = 32): Box | null {
  const right = area.x + area.w;
  let x = target.x + target.w + gap;
  if (x + size.w > right) x = Math.min(target.x - gap, right) - size.w;
  if (x < area.x) x = Math.max(area.x, Math.min(right, target.x + target.w) - size.w - 14);
  const bottom = area.y + area.h - size.h;
  let y = Math.max(area.y, Math.min(bottom, target.y + 14));
  for (const other of [...taken].sort((a, b) => a.y - b.y)) {
    if (x < other.x + other.w && x + size.w > other.x && y < other.y + other.h + 6 && y + size.h + 6 > other.y) {
      y = other.y + other.h + 6;
    }
  }
  return y > bottom ? null : { x, y, ...size };
}
