import { useSyncExternalStore } from "react";
import {
  type AttachmentKind,
  type AttachmentProgress,
  clock,
  isAttachmentKind,
  MAX_ATTACHMENTS,
  MAX_FILE_BYTES,
} from "@edith/shared/attachments";
import { pushFeed } from "../lib/store";
import { openMedia, readPicture, readSound } from "./media";

export interface Attached {
  /** Ours, until the server has given it an id. */
  key: number;
  name: string;
  kind: AttachmentKind;
  thumb: string | null;
  state: "working" | "ready" | "failed";
  /** What is happening, or what E.D.I.T.H. gets. */
  line: string;
  /** 0 to 1, or null when it cannot be measured. */
  progress: number | null;
  id: string | null;
}

let items: Attached[] = [];
let nextKey = 0;
const aborts = new Map<number, AbortController>();
const listeners = new Set<() => void>();

function set(next: Attached[]) {
  items = next;
  listeners.forEach((l) => l());
}
function patch(key: number, change: Partial<Attached>) {
  set(items.map((item) => (item.key === key ? { ...item, ...change } : item)));
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const getAttached = () => items;
export const useAttached = () => useSyncExternalStore(subscribe, getAttached);

/** Resolves once every file is read. False when one of them failed. */
export function attachmentsSettled(): Promise<boolean> {
  return new Promise((resolve) => {
    const check = () => {
      if (items.some((item) => item.state === "working")) return;
      stop();
      resolve(items.every((item) => item.state === "ready"));
    };
    const stop = subscribe(check);
    check();
  });
}

export function attach(files: Iterable<File>) {
  for (const file of files) {
    if (items.length >= MAX_ATTACHMENTS) return pushFeed("error", "Not attached", `At most ${MAX_ATTACHMENTS} files go with one command.`);
    if (file.size > MAX_FILE_BYTES) {
      pushFeed("error", "Not attached", `${file.name} is larger than 2 GB.`);
      continue;
    }
    const key = nextKey++;
    const abort = new AbortController();
    aborts.set(key, abort);
    set([...items, { key, name: file.name, kind: guess(file), thumb: null, state: "working", line: "Opening", progress: null, id: null }]);
    read(key, file, abort.signal)
      .then((line) => patch(key, { state: "ready", line, progress: null }))
      .catch((error) => {
        if (abort.signal.aborted) return;
        console.error("[attachments]", error);
        const line = error instanceof Error ? error.message : String(error);
        patch(key, { state: "failed", line, progress: null });
        pushFeed("error", `Not attached: ${file.name}`, line);
      })
      .finally(() => aborts.delete(key));
  }
}

export function detach(key: number) {
  const item = items.find((i) => i.key === key);
  aborts.get(key)?.abort();
  set(items.filter((i) => i.key !== key));
  if (item?.id) void fetch(`/api/attachments/${item.id}`, { method: "DELETE" }).catch(() => {});
}

/** Empties the tray after its files went out with a command. The server keeps them. */
export const takeAttached = () => set([]);

export function onProgress({ id, step, percent }: AttachmentProgress) {
  const item = items.find((i) => i.id === id);
  if (item?.state !== "working") return;
  patch(item.key, { line: step === "download" ? "Getting speech reader" : "Listening", progress: percent / 100 });
}

function guess(file: File): AttachmentKind {
  const kind = file.type.split("/")[0];
  return isAttachmentKind(kind) ? kind : "file";
}

/** Returns a line that says what E.D.I.T.H. gets. */
async function read(key: number, file: File, signal: AbortSignal): Promise<string> {
  const upload = async (kind: AttachmentKind, duration = 0) => {
    patch(key, { kind });
    const query = new URLSearchParams({ name: file.name, kind, duration: String(duration) });
    const reply = await post(`/api/attachments?${query}`, file, signal);
    const { id } = (await reply.json()) as { id: string };
    // Removed while it was on its way.
    if (signal.aborted) {
      void fetch(`/api/attachments/${id}`, { method: "DELETE" }).catch(() => {});
      signal.throwIfAborted();
    }
    patch(key, { id });
    return id;
  };

  const kind = guess(file);
  if (kind === "image") {
    const picture = await readPicture(file);
    if (picture) {
      patch(key, { thumb: picture.thumb });
      const id = await upload("image");
      await post(`/api/attachments/${id}/views`, picture.jpeg, signal);
      return "Picture";
    }
  } else if (kind === "video" || kind === "audio") {
    const media = await openMedia(file);
    if (media) {
      try {
        const { duration } = media;
        const id = await upload(media.hasPicture ? "video" : "audio", duration);
        let frames = 0;
        if (media.hasPicture) {
          patch(key, { line: "Watching", progress: 0 });
          for await (const frame of media.frames(signal, (progress) => patch(key, { progress }))) {
            // The first moment of many videos is black.
            if (frames < 2) patch(key, { thumb: frame.thumb });
            await post(`/api/attachments/${id}/views?at=${frame.at}`, frame.jpeg, signal);
            frames++;
          }
        }
        const seen = frames ? `${frames} ${frames === 1 ? "still" : "stills"}` : null;
        return [clock(duration), seen, await listen(key, id, file, duration, signal)].filter(Boolean).join(" · ");
      } finally {
        media.close();
      }
    }
  }
  await upload("file");
  // Claude can still open it with other tools, but does not see it.
  return kind === "file" ? size(file.size) : "Not viewable, sent as a file";
}

async function listen(key: number, id: string, file: File, duration: number, signal: AbortSignal): Promise<string> {
  patch(key, { line: "Listening", progress: null });
  const sound = await readSound(file, duration);
  if (sound === "too long") return "too long to listen";
  try {
    const reply = await post(`/api/attachments/${id}/sound`, new Blob(sound === "silent" ? [] : [sound], { type: "application/octet-stream" }), signal);
    const { lines } = (await reply.json()) as { lines: number };
    return lines ? "speech" : "no speech";
  } catch (error) {
    signal.throwIfAborted();
    // The pictures are still worth sending.
    pushFeed("error", `Could not listen to ${file.name}`, error instanceof Error ? error.message : String(error));
    return "sound not read";
  }
}

async function post(url: string, body: Blob, signal: AbortSignal): Promise<Response> {
  const reply = await fetch(url, { method: "POST", body, signal });
  if (reply.ok) return reply;
  const { error } = (await reply.json().catch(() => ({}))) as { error?: string };
  throw new Error(error ?? `The HUD server answered ${reply.status}.`);
}

function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}
