import { isRunning, useHud } from "../lib/store";

const CORNERS = [
  { side: "top-0 left-0", turn: 0, x: 1, y: 1 },
  { side: "top-0 right-0", turn: 90, x: -1, y: 1 },
  { side: "right-0 bottom-0", turn: 180, x: -1, y: -1 },
  { side: "bottom-0 left-0", turn: 270, x: 1, y: -1 },
];

/** Frames the center stage. Closes in while a command runs, crimson while one waits for approval. */
export function CornerBrackets() {
  const running = useHud(isRunning);
  const locked = useHud((s) => s.gate !== null);
  const shift = running || locked ? 6 : 0;
  return CORNERS.map(({ side, turn, x, y }) => (
    <svg
      key={turn}
      aria-hidden
      viewBox="0 0 26 26"
      className={`corner ${side}`}
      style={{
        rotate: `${turn}deg`,
        translate: `${x * shift}px ${y * shift}px`,
        stroke: locked ? "var(--color-crimson)" : undefined,
      }}
    >
      <path pathLength={1} d="M.5 26V.5H26" />
    </svg>
  ));
}
