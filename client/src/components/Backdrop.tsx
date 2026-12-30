import type { CSSProperties } from "react";
import { MOODS } from "@edith/shared/mood";
import { MOOD_LOOK } from "../lib/mood";
import { useHud, pillOf } from "../lib/store";

// The same scatter on every visit.
const DUST = Array.from({ length: 190 }, (_, i) => {
  const at = (n: number) => Math.abs(Math.sin((i + 1) * n) * 43758.5453) % 1;
  return { x: at(12.9898) * 100, y: at(78.233) * 100, r: 0.4 + at(39.425) * 0.9, o: 0.12 + at(93.989) * 0.3 };
});

/**
 * Everything behind the HUD that does not move: glow, dust, vignette and grain.
 * One still layer, so the graphics card draws it once instead of on every frame.
 */
export function Backdrop() {
  const alarm = useHud((s) => s.gate !== null || pillOf(s) === "ERROR");
  const mood = useHud((s) => (s.persona === "LIVELY" ? s.mood : null));
  return (
    <div className="atmosphere" data-alarm={alarm} aria-hidden>
      {/* One still layer for each mood that only fades, as repainting a gradient this large would cost frames. */}
      {MOODS.filter((m) => m !== "SENTIENT_ROGUE").map((m) => (
        <div key={m} className="mood-light" data-on={m === mood} style={{ "--light": MOOD_LOOK[m].aura } as CSSProperties} />
      ))}
      <svg className="absolute size-full">
        {DUST.map(({ x, y, r, o }, i) => (
          <circle key={i} cx={`${x}%`} cy={`${y}%`} r={r} fill="#7dd3fc" opacity={o} />
        ))}
      </svg>
    </div>
  );
}
