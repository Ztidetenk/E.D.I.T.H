import type { ReactNode } from "react";
import ClickSpark from "@/components/reactbits/ClickSpark";
import TargetCursor from "@/components/reactbits/TargetCursor";
import { useHud } from "../lib/store";

const TARGETS = "button:enabled, a, summary, select, input:enabled:not([type=range]), textarea:not(.xterm textarea)";
const still = matchMedia("(prefers-reduced-motion: reduce)");

/** Brackets that lock onto whatever can be clicked, and sparks on every press. */
export function Feedback({ children }: { children: ReactNode }) {
  const locked = useHud((s) => s.gate !== null);
  const drawer = useHud((s) => s.drawer);
  const color = locked ? "#ef4444" : "#7dd3fc";
  return (
    <ClickSpark sparkColor={[color, "#f0f9ff"]} sparkCount={10} sparkRadius={26} sparkSize={11} sparkWidth={1.5} duration={420} glow={0.6} ring>
      {children}
      {!still.matches && (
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
          size={64}
          cornerSize={9}
          thickness={1.5}
          padding={5}
          dotSize={0}
          showLabel={false}
        />
      )}
    </ClickSpark>
  );
}
