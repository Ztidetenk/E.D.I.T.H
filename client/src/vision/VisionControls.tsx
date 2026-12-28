import { useState } from "react";
import { MonitorUp, ScanLine, Video } from "lucide-react";
import { canCommand, isRunning, useHud } from "../lib/store";
import { startFeed, useFeed, type FeedKind } from "./feed";
import { feedOf, scan } from "./scan";
import { useTracking } from "./VisionCanvas";
import type { Tracking } from "./useMediaPipeAR";

const BUTTON =
  "glass glass-hover flex items-center gap-2 px-5 py-2 text-[15px] font-semibold text-optic disabled:cursor-not-allowed disabled:text-ice-soft/60";

function trackingLine({ state, count }: Tracking): string {
  if (state === "failed") return "Target tracking could not start. The first use needs an internet connection. Scanning still works.";
  if (state !== "tracking") return "Loading target tracking...";
  return `Tracking ${count} ${count === 1 ? "target" : "targets"} on this computer. Lines marked SIM are decorative.`;
}

/** The center stage of AR Vision and Screen Intel. Empty in Orbital mode. */
export function VisionControls() {
  const kind = useHud((s) => feedOf[s.mode]);
  return kind && <Controls key={kind} kind={kind} />;
}

function Controls({ kind }: { kind: FeedKind }) {
  const feed = useFeed();
  const tracking = useTracking();
  const ready = useHud(canCommand);
  const running = useHud(isRunning);
  const [problem, setProblem] = useState<string | null>(null);
  const camera = kind === "camera";

  if (feed.status !== "live") {
    const waiting = feed.status === "starting";
    return (
      <div className="flex flex-col items-center gap-3 text-center">
        <p role="status" className="max-w-md text-lg leading-snug text-balance text-ice-soft">
          {waiting ? (camera ? "Waiting for the camera..." : "Choose a screen or window to share.") : feed.problem}
        </p>
        {!waiting && (
          <button type="button" className={BUTTON} onClick={() => void startFeed(kind)}>
            {camera ? <Video size={16} strokeWidth={1.5} /> : <MonitorUp size={16} strokeWidth={1.5} />}
            {camera ? "START CAMERA" : "SHARE A SCREEN"}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-2 text-center">
      <button
        type="button"
        className={BUTTON}
        disabled={!ready}
        title={`Sends one picture of ${camera ? "the camera" : "your screen"} to Claude Code`}
        onClick={() => setProblem(scan())}
      >
        <ScanLine size={16} strokeWidth={1.5} />
        {running ? "COMMAND IN PROGRESS" : camera ? "SCAN TARGET" : "SCAN SCREEN"}
      </button>
      <p className="glass px-4 py-1.5 text-sm text-ice-soft">
        {problem ?? (camera ? trackingLine(tracking) : "Your screen stays on this computer until you scan or attach it.")}
      </p>
    </div>
  );
}
