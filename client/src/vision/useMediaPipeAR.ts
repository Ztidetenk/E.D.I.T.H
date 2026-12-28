import { useEffect, useState, type RefObject } from "react";
import type { Detector } from "./detector";
import { drawTargets } from "./drawTargets";
import { follow, type Target } from "./targets";

export interface Tracking {
  state: "off" | "loading" | "tracking" | "failed";
  /** Targets in view. */
  count: number;
}

const OFF: Tracking = { state: "off", count: 0 };

/** Finds faces and objects in the video while `active`, and draws them on the canvas. */
export function useMediaPipeAR(
  video: RefObject<HTMLVideoElement | null>,
  canvas: RefObject<HTMLCanvasElement | null>,
  active: boolean,
): Tracking {
  const [tracking, setTracking] = useState(OFF);

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let detector: Detector | null = null;
    let frame = 0;
    let targets: Target[] = [];
    let lastVideoTime = -1;
    let nextRun = 0;

    const fail = (error: unknown) => {
      console.error("Target tracking stopped", error);
      setTracking({ state: "failed", count: 0 });
    };

    const tick = () => {
      const source = video.current;
      const target = canvas.current;
      const now = performance.now();
      if (!source?.videoWidth || !target || !detector) {
        frame = requestAnimationFrame(tick);
        return;
      }
      if (source.currentTime !== lastVideoTime && now >= nextRun) {
        lastVideoTime = source.currentTime;
        try {
          targets = follow(targets, detector.detect(source, now), now);
        } catch (error) {
          target.getContext("2d")!.clearRect(0, 0, target.width, target.height);
          fail(error);
          return;
        }
        // Detection blocks the page, so on a slow machine it gets at most half the time.
        const done = performance.now();
        nextRun = done + (done - now);
        const count = targets.length;
        setTracking((was) => (was.state === "tracking" && was.count === count ? was : { state: "tracking", count }));
      }
      paint(target, source, targets, now);
      frame = requestAnimationFrame(tick);
    };

    setTracking({ state: "loading", count: 0 });
    // Loaded here so that the 10 MB runtime is only fetched for AR Vision.
    import("./detector")
      .then(({ loadDetector }) => loadDetector())
      .then((loaded) => {
        if (stopped) return loaded.close();
        detector = loaded;
        tick();
      })
      .catch((error: unknown) => {
        if (!stopped) fail(error);
      });

    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      detector?.close();
      setTracking(OFF);
    };
  }, [active, video, canvas]);

  return tracking;
}

function paint(canvas: HTMLCanvasElement, video: HTMLVideoElement, targets: Target[], now: number) {
  const view = { w: canvas.clientWidth, h: canvas.clientHeight };
  const ratio = Math.min(devicePixelRatio, 2);
  const width = Math.round(view.w * ratio);
  const height = Math.round(view.h * ratio);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const g = canvas.getContext("2d")!;
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  // The center stage is the part of the window between the HUD's wings, above the scan button.
  const stage = document.querySelector("main")?.getBoundingClientRect();
  const floor = document.querySelector("[data-stage-floor]")?.getBoundingClientRect();
  const clear = stage && floor ? { x: stage.x + 8, y: stage.y + 8, w: stage.width - 16, h: floor.y - stage.y - 16 } : { x: 0, y: 0, ...view };
  drawTargets(g, { targets, video: { w: video.videoWidth, h: video.videoHeight }, view, clear, now });
}
