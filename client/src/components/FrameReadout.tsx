import { useEffect, useRef } from "react";
import { rendering } from "../lib/frameRate";
import { useHud } from "../lib/store";

/** Measured frame rate, how sharply the core is drawn, and the chip that draws it. */
export function FrameReadout() {
  const shown = useHud((s) => s.fps);
  const orbital = useHud((s) => s.mode === "orbital");
  const box = useRef<HTMLDListElement>(null);
  useEffect(() => {
    if (!shown) return;
    const [rate, worst, detail, chip] = box.current!.querySelectorAll("dd");
    let frame = requestAnimationFrame(function first(now) {
      let since = now;
      let last = now;
      let count = 0;
      let longest = 0;
      const tick = (at: number) => {
        frame = requestAnimationFrame(tick);
        count++;
        longest = Math.max(longest, at - last);
        last = at;
        if (at - since < 1000) return;
        // Written straight to the page, so that measuring does not re-render the HUD.
        rate!.textContent = String(Math.round((count * 1000) / (at - since)));
        worst!.textContent = `${Math.round(longest)} ms`;
        detail!.textContent = `${Math.round(rendering.detail * 100)}%`;
        chip!.textContent = rendering.gpu || "Not reported";
        since = at;
        count = longest = 0;
      };
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [shown, orbital]);
  if (!shown) return null;
  return (
    <dl ref={box} className="pointer-events-none absolute top-8 left-4 z-10 grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-1">
      <dt className="micro">FPS</dt>
      <dd className="hero text-xl leading-none tabular-nums">--</dd>
      <dt className="micro">Slowest</dt>
      <dd className="meta">--</dd>
      <dt className={`micro ${orbital ? "" : "hidden"}`}>Detail</dt>
      <dd className={`meta ${orbital ? "" : "hidden"}`}>--</dd>
      <dt className={`micro ${orbital ? "" : "hidden"}`}>Chip</dt>
      <dd className={`meta max-w-44 ${orbital ? "" : "hidden"}`}>--</dd>
    </dl>
  );
}
