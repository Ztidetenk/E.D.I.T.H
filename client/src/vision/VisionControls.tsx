import { useState } from "react";
import { MonitorUp, ScanLine, Video } from "lucide-react";
import { canCommand, isRunning, useHud } from "../lib/store";
import { startFeed, useFeed, type FeedKind } from "./feed";
import { feedOf, scan } from "./scan";
import { useTracking } from "./VisionCanvas";
import type { Tracking } from "./useMediaPipeAR";

const BUTTON =
  "btn glass-solid min-h-10! rounded-full! border-sky-400/40! px-6! font-data tracking-[0.14em] text-optic! shadow-[0_0_2rem_rgb(56_189_248/0.22)]";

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
  const attached = useHud((s) => s.attachFrame);
  const [problem, setProblem] = useState<string | null>(null);
  const camera = kind === "camera";

  if (feed.status !== "live") {
    const waiting = feed.status === "starting";
    return (
      <div className="flex flex-col items-center gap-3 text-center">
        <p role="status" className="glass glass-solid max-w-md px-5 py-3 text-[0.9375rem] leading-snug text-balance">
          {waiting ? (camera ? "Waiting for the camera..." : "Choose a screen or window to share.") : feed.problem}
        </p>
        {!waiting && (
          <button type="button" className={BUTTON} onClick={() => void startFeed(kind)}>
            {camera ? <Video className="size-4 text-ice" strokeWidth={1.5} /> : <MonitorUp className="size-4 text-ice" strokeWidth={1.5} />}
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
        <ScanLine className="size-4 text-ice" strokeWidth={1.5} />
        {running ? "COMMAND IN PROGRESS" : camera ? "SCAN TARGET" : "SCAN SCREEN"}
      </button>
      <p className="glass glass-solid rounded-full! px-4 py-1.5 text-xs text-slate-400">
        {problem ?? (camera ? trackingLine(tracking) : attached
            ? "E.D.I.T.H. gets one picture of this screen with each command. The eye in the command bar turns that off."
            : "Your screen stays on this computer until you scan or attach it.")}
      </p>
    </div>
  );
}
