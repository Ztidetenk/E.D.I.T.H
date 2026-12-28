import { FaceDetector, ObjectDetector, type Detection as RawDetection } from "@mediapipe/tasks-vision";
import wasmLoaderPath from "@mediapipe/tasks-vision/vision_wasm_internal.js?url";
import wasmBinaryPath from "@mediapipe/tasks-vision/vision_wasm_internal.wasm?url";
import type { Detection } from "./targets";

/*
 * Runs in this page, on the CPU. Pictures never leave it.
 *
 * Keep @mediapipe/tasks-vision below 1.0.0. From that version on it reports usage
 * to Google every minute, with no switch to turn it off. The runtime comes from
 * the installed package instead of a CDN, so it cannot change on its own.
 */
const MODELS = "https://storage.googleapis.com/mediapipe-models";
const OBJECTS = `${MODELS}/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite`;
const FACES = `${MODELS}/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite`;

/** Downloads a model the first time and keeps it, so tracking works offline afterwards. */
async function loadModel(url: string): Promise<Uint8Array> {
  const cache = await caches.open("edith-models");
  let response = await cache.match(url);
  if (!response) {
    response = await fetch(url);
    if (!response.ok) throw new Error(`The model download answered ${response.status}.`);
    await cache.put(url, response.clone());
  }
  return new Uint8Array(await response.arrayBuffer());
}

export interface Detector {
  /** `now` has to increase with every call. */
  detect(video: HTMLVideoElement, now: number): Detection[];
  close(): void;
}

export async function loadDetector(): Promise<Detector> {
  const wasm = { wasmLoaderPath, wasmBinaryPath };
  const [objectModel, faceModel] = await Promise.all([loadModel(OBJECTS), loadModel(FACES)]);
  const objects = await ObjectDetector.createFromOptions(wasm, {
    baseOptions: { modelAssetBuffer: objectModel, delegate: "CPU" },
    runningMode: "VIDEO",
    scoreThreshold: 0.45,
    maxResults: 8,
  });
  const faces = await FaceDetector.createFromOptions(wasm, {
    baseOptions: { modelAssetBuffer: faceModel, delegate: "CPU" },
    runningMode: "VIDEO",
  });
  return {
    detect: (video, now) => [
      ...objects.detectForVideo(video, now).detections.flatMap((d) => read(d)),
      ...faces.detectForVideo(video, now).detections.flatMap((d) => read(d, "face")),
    ],
    close: () => {
      objects.close();
      faces.close();
    },
  };
}

function read({ categories, boundingBox: b }: RawDetection, label = categories[0]?.categoryName): Detection[] {
  if (!b || !label) return [];
  return [{ label, score: categories[0]?.score ?? 0, box: { x: b.originX, y: b.originY, w: b.width, h: b.height } }];
}
