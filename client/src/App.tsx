import { useCallback, useEffect, type CSSProperties } from "react";
import { DropZone } from "./attachments";
import { Backdrop } from "./components/Backdrop";
import { BootCalibration } from "./components/BootCalibration";
import { CommandDock } from "./components/CommandDock";
import { CoreFooter } from "./components/CoreFooter";
import { Drawers } from "./components/Drawers";
import { Feedback } from "./components/Feedback";
import { FrameReadout } from "./components/FrameReadout";
import { LeftRail, RightRail } from "./components/Rails";
import { StatusBanner } from "./components/StatusBanner";
import { Subtitles } from "./components/Subtitles";
import { TopBar } from "./components/TopBar";
import { connect } from "./lib/link";
import { glassOpacity, setHud, useHud } from "./lib/store";
import { OrbitalReticle } from "./scene/OrbitalReticle";
import { GateSlot, VisionControlSlot, VisionSlot, VoiceNoticeSlot, VoiceProvider } from "./slots";

export function App() {
  const booted = useHud((s) => s.booted);
  const finishBoot = useCallback(() => setHud({ booted: true }), []);
  const opacity = useHud(glassOpacity);
  const orbital = useHud((s) => s.mode === "orbital");
  useEffect(connect, []);

  return (
    <Feedback>
      <VoiceProvider>
        {orbital && <Backdrop />}
        <VisionSlot />
        <div
          className={`hud relative flex h-screen flex-col overflow-hidden ${orbital ? "" : "over-video"}`}
          style={{ "--glass-alpha": opacity } as CSSProperties}
          inert={!booted}
          data-booted={booted}
        >
          {/* Sits behind the rails, and centres itself on data-core below. */}
          {orbital && <OrbitalReticle />}
          {!orbital && <div className="vignette" aria-hidden />}
          <TopBar />
          <div className="relative flex min-h-0 flex-1 justify-between gap-6 px-7 max-sm:px-3">
            <LeftRail />
            <main className="relative flex min-h-0 min-w-0 flex-1 flex-col pb-5">
              <span className="corners top-4! bottom-5!" aria-hidden />
              <FrameReadout />
              <div className="absolute inset-x-0 top-3 z-10">
                <StatusBanner />
              </div>
              <div className="relative flex min-h-0 flex-1 flex-col">
                <div data-core className="min-h-0 flex-1" />
                <div data-stage-floor className="z-10 flex flex-col items-center">
                  {orbital ? <CoreFooter /> : <VisionControlSlot />}
                  {/* A fixed height, so that a long line does not resize the core. */}
                  <div className="flex h-20 w-full shrink-0 items-center justify-center">
                    <Subtitles />
                  </div>
                </div>
                <Drawers />
              </div>
              <VoiceNoticeSlot />
              <CommandDock />
            </main>
            <RightRail />
          </div>
          <GateSlot />
        </div>
        {booted && <DropZone />}
        <BootCalibration onDone={finishBoot} />
      </VoiceProvider>
    </Feedback>
  );
}
