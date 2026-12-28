import { useSyncExternalStore } from "react";
import { setHud } from "../lib/store";
import type { VisionFrame } from "@edith/shared/protocol";
import { MAX_FRAME_LENGTH } from "@edith/shared/protocol";

/**
 * The live picture behind the HUD. It stays in this page. A single frame leaves
 * it only when captureFrame() is called for a command that asks for one.
 */
export type FeedKind = "camera" | "screen";

export interface Feed {
  kind: FeedKind | null;
  /** "starting" lasts until the first picture arrives, so "live" always has a frame to capture. */
  status: "off" | "starting" | "live";
  stream: MediaStream | null;
  /** Why there is no picture, for the operator. */
  problem: string | null;
}

const MAX_WIDTH = 1280;
const OFF: Feed = { kind: null, status: "off", stream: null, problem: null };

let feed = OFF;
let video: HTMLVideoElement | null = null;
/** Goes up on every start and stop, so that a late permission answer is recognised as stale. */
let run = 0;
const listeners = new Set<() => void>();

function set(next: Feed) {
  feed = next;
  listeners.forEach((l) => l());
}

export const getFeed = () => feed;
export const isLive = () => feed.status === "live";
export function useFeed(): Feed {
  return useSyncExternalStore((l) => {
    listeners.add(l);
    return () => void listeners.delete(l);
  }, getFeed);
}

/** The element that shows the feed, or null once it is gone. Frames are read from it. */
export function setFeedVideo(element: HTMLVideoElement | null) {
  video = element;
}

export function firstFrameArrived() {
  if (feed.status !== "starting") return;
  set({ ...feed, status: "live" });
  // Whoever shares a screen and asks "can you see this?" expects an answer about the screen.
  setHud({ attachFrame: feed.kind === "screen" });
}

function release() {
  run++;
  setHud({ attachFrame: false });
  feed.stream?.getTracks().forEach((track) => track.stop());
}

export function stopFeed() {
  release();
  set(OFF);
}

/** Call it from a click: browsers only show the screen picker then. */
export async function startFeed(kind: FeedKind): Promise<void> {
  release();
  const mine = run;
  const fail = (problem: string) => set({ ...OFF, kind, problem });
  // Browsers leave mediaDevices out of pages that are not on localhost or HTTPS.
  const devices: MediaDevices | undefined = navigator.mediaDevices;
  if (kind === "screen" && !devices?.getDisplayMedia) return fail("This browser cannot share a screen.");
  if (!devices) return fail("The camera needs the HUD to be opened at 127.0.0.1 or localhost.");
  set({ kind, status: "starting", stream: null, problem: null });
  let stream: MediaStream;
  try {
    stream =
      kind === "camera"
        ? await devices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } } })
        : // Sharing the HUD's own tab would show a tunnel of HUDs.
          await devices.getDisplayMedia({ video: true, selfBrowserSurface: "exclude" } as DisplayMediaStreamOptions);
  } catch (error) {
    if (mine === run) fail(explain(kind, error));
    return;
  }
  if (mine !== run) {
    stream.getTracks().forEach((track) => track.stop());
    return;
  }
  // Fires when the operator ends sharing in the browser or unplugs the camera, not on our own stop().
  stream.getVideoTracks()[0]!.addEventListener("ended", () => {
    if (mine !== run) return;
    release();
    fail(kind === "camera" ? "The camera was disconnected." : "Screen sharing has ended.");
  });
  set({ kind, status: "starting", stream, problem: null });
}

function explain(kind: FeedKind, error: unknown): string {
  const name = error instanceof Error ? error.name : "";
  if (name === "NotAllowedError") {
    return kind === "camera"
      ? "Camera access is blocked. Allow it for this page in the browser, and in your system's privacy settings."
      : "No screen was chosen.";
  }
  if (name === "NotFoundError") return kind === "camera" ? "No camera was found." : "There is no screen to share.";
  if (name === "NotReadableError") {
    return kind === "camera" ? "Another program is using the camera." : "The system refused to share that screen.";
  }
  return `The ${kind} could not start: ${error instanceof Error ? error.message : String(error)}`;
}

/** The picture as it is now, without any HUD drawing. null while nothing is live. */
export function captureFrame(): VisionFrame | null {
  if (!isLive() || !video?.videoWidth) return null;
  const scale = Math.min(1, MAX_WIDTH / video.videoWidth);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  const g = canvas.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(video, 0, 0, canvas.width, canvas.height);
  const data = canvas.toDataURL("image/jpeg", 0.92).split(",")[1] ?? "";
  return data && data.length <= MAX_FRAME_LENGTH ? { mediaType: "image/jpeg", data } : null;
}
