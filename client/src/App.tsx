import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { BootCalibration } from "./components/BootCalibration";
import { CornerBrackets } from "./components/CornerBrackets";
import { Drawers, Launchers } from "./components/Drawers";
import { LeftWing } from "./components/LeftWing";
import { RightWing } from "./components/RightWing";
import { StatusBanner } from "./components/StatusBanner";
import { Subtitles } from "./components/Subtitles";
import { TopBar } from "./components/TopBar";
import { connect } from "./lib/link";
import { glassOpacity, useHud } from "./lib/store";
import { Globe } from "./scene/Globe";
import { GateSlot } from "./slots";

export function App() {
  const [booting, setBooting] = useState(true);
  const finishBoot = useCallback(() => setBooting(false), []);
  const opacity = useHud(glassOpacity);
  useEffect(connect, []);

  return (
    <>
      <div
        className="flex h-screen flex-col gap-3 overflow-hidden p-3"
        style={{ "--glass-alpha": opacity } as CSSProperties}
        inert={booting}
      >
        <TopBar />
        <div className="flex min-h-0 flex-1 gap-3 max-sm:flex-col">
          <LeftWing />
          <main className="relative min-h-0 min-w-0 flex-1">
            <Globe />
            <CornerBrackets />
            <div className="absolute inset-x-0 top-0 z-10 flex">
              <StatusBanner />
            </div>
            <GateSlot />
            <div className="absolute inset-x-0 bottom-0 z-10 flex flex-col gap-4">
              <Subtitles />
              <Launchers />
            </div>
            <Drawers />
          </main>
          <RightWing />
        </div>
      </div>
      <div className="scanlines" aria-hidden />
      {booting && <BootCalibration onDone={finishBoot} />}
    </>
  );
}
