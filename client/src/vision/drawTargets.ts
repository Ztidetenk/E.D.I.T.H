import { coverView, isTaggedFace, placeTag, type Box, type Target } from "./targets";

const ICE = "#38bdf8";
const ICE_SOFT = "#7dd3fc";
const OPTIC = "#f0f9ff";
const TAG = { w: 216, h: 80 };

/** Made up for the look of it, so it is always drawn dim and marked SIM. */
function decoration(id: number): string {
  const code = ((id * 40503) % 65536).toString(16).toUpperCase().padStart(4, "0");
  return `SIM // SIGNATURE ${code.slice(0, 2)}-${code.slice(2)}`;
}

export interface Scene {
  targets: Target[];
  video: { w: number; h: number };
  view: { w: number; h: number };
  /** The part of the view that no HUD panel covers. */
  clear: Box;
  now: number;
}

export function drawTargets(g: CanvasRenderingContext2D, { targets, video, view, clear, now }: Scene) {
  g.clearRect(0, 0, view.w, view.h);
  const toView = coverView(video, view);
  const taken: Box[] = [];
  g.shadowColor = "rgb(4 11 22 / 0.9)";
  g.shadowBlur = 4;
  // Oldest first, so that tags which make room for each other do not trade places.
  for (const target of [...targets].sort((a, b) => a.id - b.id)) {
    const box = toView(target.box);
    const tagged = isTaggedFace(target, targets);
    drawBrackets(g, box, tagged ? 1 : 2);
    if (tagged) continue;
    const tag = placeTag(box, TAG, clear, taken);
    if (!tag) continue;
    taken.push(tag);
    drawLeader(g, box, tag);
    drawTag(g, tag, target, video, now);
  }
}

function drawBrackets(g: CanvasRenderingContext2D, { x, y, w, h }: Box, width: number) {
  const arm = Math.min(26, w / 4, h / 4);
  g.strokeStyle = ICE;
  g.lineWidth = width;
  g.beginPath();
  for (const [cx, cy, dx, dy] of [
    [x, y, arm, arm],
    [x + w, y, -arm, arm],
    [x + w, y + h, -arm, -arm],
    [x, y + h, arm, -arm],
  ] as const) {
    g.moveTo(cx + dx, cy);
    g.lineTo(cx, cy);
    g.lineTo(cx, cy + dy);
  }
  g.stroke();
}

function drawLeader(g: CanvasRenderingContext2D, box: Box, tag: Box) {
  const y = tag.y + 14;
  const from = tag.x >= box.x + box.w ? box.x + box.w : tag.x + tag.w <= box.x ? box.x : null;
  if (from === null) return; // The tag sits on its target.
  g.strokeStyle = ICE_SOFT;
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(from, Math.max(box.y, Math.min(box.y + box.h, y)));
  g.lineTo(tag.x >= from ? tag.x : tag.x + tag.w, y);
  g.stroke();
}

function drawTag(g: CanvasRenderingContext2D, tag: Box, target: Target, video: Scene["video"], now: number) {
  const { x, y, w, h } = tag;
  const cut = 9;
  g.beginPath();
  g.moveTo(x + cut, y);
  g.lineTo(x + w, y);
  g.lineTo(x + w, y + h - cut);
  g.lineTo(x + w - cut, y + h);
  g.lineTo(x, y + h);
  g.lineTo(x, y + cut);
  g.closePath();
  g.fillStyle = "rgb(4 11 22 / 0.62)";
  g.fill();
  g.strokeStyle = "rgb(56 189 248 / 0.5)";
  g.lineWidth = 1;
  g.stroke();

  const human = target.label === "person" || target.label === "face";
  const share = Math.round(((target.box.w * target.box.h) / (video.w * video.h)) * 100);
  g.textBaseline = "top";
  g.fillStyle = OPTIC;
  g.font = "700 16px Rajdhani, sans-serif";
  g.fillText(human ? "SUBJECT DETECTED" : target.label.toUpperCase(), x + 10, y + 7, w - 20);
  g.font = "400 11px 'JetBrains Mono', monospace";
  g.fillStyle = ICE_SOFT;
  g.fillText(`CONF ${Math.round(target.score * 100)}%  FILLS ${Math.min(100, share)}%`, x + 10, y + 27);
  g.fillText(`TRACKED ${((now - target.firstSeen) / 1000).toFixed(1)}s`, x + 10, y + 43);
  g.fillStyle = "rgb(125 211 252 / 0.6)";
  g.fillText(decoration(target.id), x + 10, y + 60);
}
