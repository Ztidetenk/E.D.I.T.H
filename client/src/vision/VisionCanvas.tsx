import { useEffect, useRef, useSyncExternalStore } from "react";
import { firstFrameArrived, setFeedVideo, useFeed } from "./feed";
import { useMediaPipeAR, type Tracking } from "./useMediaPipeAR";

let tracking: Tracking = { state: "off", count: 0 };
const listeners = new Set<() => void>();
/** What the target tracker is doing, for the controls in the center stage. */
export function useTracking(): Tracking {
  return useSyncExternalStore((l) => {
    listeners.add(l);
    return () => void listeners.delete(l);
  }, () => tracking);
}

/** The camera or the shared screen, filling the window behind the HUD. */
export function VisionCanvas() {
  const feed = useFeed();
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const camera = feed.kind === "camera";
  const state = useMediaPipeAR(video, canvas, camera && feed.status === "live");

  useEffect(() => {
    tracking = state;
    listeners.forEach((l) => l());
  }, [state]);

  const { stream } = feed;
  useEffect(() => {
    const element = video.current;
    if (!stream || !element) return;
    element.srcObject = stream;
    setFeedVideo(element);
    return () => {
      element.srcObject = null;
      setFeedVideo(null);
    };
  }, [stream]);

  if (!stream) return null;
  return (
    <div className="fixed inset-0" aria-hidden>
      <video
        ref={video}
        autoPlay
        muted
        playsInline
        onLoadedData={firstFrameArrived}
        className={`size-full ${camera ? "object-cover" : "object-contain"}`}
      />
      <canvas ref={canvas} className="absolute inset-0 size-full" />
    </div>
  );
}
