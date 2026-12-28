import { MotionConfig } from "motion/react";
import { useEffect, type ReactNode } from "react";
import ClickSpark from "@/components/reactbits/ClickSpark";
import TargetCursor from "@/components/reactbits/TargetCursor";
import { useHud } from "../lib/store";

const TARGETS = "button:enabled, a, input:enabled:not([type=range])";

/** Fine brackets that lock onto whatever can be clicked, and a small spark on every press. */
export function Feedback({ children }: { children: ReactNode }) {
  const locked = useHud((s) => s.gate !== null);
  const drawer = useHud((s) => s.drawer);
  const still = useHud((s) => s.lowMotion);
  const cursor = useHud((s) => s.cursor);
  const color = locked ? "#ef4444" : "#7dd3fc";
  useEffect(() => {
    document.documentElement.classList.toggle("low-motion", still);
  }, [still]);
  return (
    <MotionConfig reducedMotion={still ? "always" : "never"}>
      <ClickSpark
        sparkColor={[color, "#f0f9ff"]}
        disabled={still}
        sparkCount={8}
        sparkRadius={18}
        sparkSize={7}
        sparkWidth={1}
        duration={380}
        glow={0.5}
        ring
      >
        {children}
        {!still && cursor && (
          // Invisible until it has a target, so nothing trails the normal pointer.
          // The key drops a target that an opening drawer has just covered.
          <TargetCursor
            key={drawer}
            targetSelector={TARGETS}
            cursorColor="transparent"
            cursorColorOnTarget={color}
            hideDefaultCursor={false}
            blendMode="normal"
            spinDuration={0}
            hoverDuration={0.16}
            size={48}
            cornerSize={6}
            thickness={1}
            padding={4}
            dotSize={0}
            showLabel={false}
          />
        )}
      </ClickSpark>
    </MotionConfig>
  );
}
