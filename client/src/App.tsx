import { useCallback, useEffect, type CSSProperties } from "react";
import { BootCalibration } from "./components/BootCalibration";
import { CornerBrackets } from "./components/CornerBrackets";
import { Drawers, Launchers } from "./components/Drawers";
import { Feedback } from "./components/Feedback";
import { LeftWing } from "./components/LeftWing";
import { RightWing } from "./components/RightWing";
import { StatusBanner } from "./components/StatusBanner";
import { Subtitles } from "./components/Subtitles";
import { TopBar } from "./components/TopBar";
import { connect } from "./lib/link";
import { glassOpacity, setHud, useHud } from "./lib/store";
import { Globe } from "./scene/Globe";
import { GateSlot, VisionControlSlot, VisionSlot } from "./slots";

export function App() {
  const booted = useHud((s) => s.booted);
  const finishBoot = useCallback(() => setHud({ booted: true }), []);
  const opacity = useHud(glassOpacity);
  const orbital = useHud((s) => s.mode === "orbital");
  useEffect(connect, []);

  return (
    <Feedback>
      <VisionSlot />
      <div
        className={`hud flex h-screen flex-col gap-3 overflow-hidden p-3 ${orbital ? "" : "over-video"}`}
        style={{ "--glass-alpha": opacity } as CSSProperties}
        inert={!booted}
        data-booted={booted}
      >
        <TopBar />
        <div className="flex min-h-0 flex-1 gap-3 max-sm:flex-col">
          <LeftWing />
          <main className="relative min-h-0 min-w-0 flex-1">
            {orbital && <Globe />}
            <CornerBrackets />
            <div className="absolute inset-x-0 top-0 z-10 flex">
              <StatusBanner />
            </div>
            <GateSlot />
            <div className="absolute inset-x-0 bottom-0 z-10 flex flex-col gap-4">
              <VisionControlSlot />
              <Subtitles />
              <Launchers />
            </div>
            <Drawers />
          </main>
          <RightWing />
        </div>
      </div>
      <div className="scanlines" aria-hidden />
      {!booted && <BootCalibration onDone={finishBoot} />}
    </Feedback>
  );
}
