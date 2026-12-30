import { useSyncExternalStore } from "react";
import { getHud, setCharacter, type Character } from "../lib/store";

/** The bytes of a character, ready to show. */
export interface AvatarFile {
  key: string;
  character: Character;
  data: ArrayBuffer;
}

export const LOOKS: { value: Exclude<Character, "own">; label: string; detail: string }[] = [
  { value: "ice", label: "Ice", detail: "Silver, black suit" },
  { value: "midnight", label: "Midnight", detail: "Dark hair, steel suit" },
  { value: "ember", label: "Ember", detail: "Copper, gold lines" },
];

const MAX_BYTES = 200 * 1024 * 1024;

/** Why these bytes cannot be a VRM model, or null. The loader finds deeper faults. */
export function vrmProblem(data: ArrayBuffer): string | null {
  if (data.byteLength > MAX_BYTES) return "This model is larger than 200 MB.";
  const view = new DataView(data);
  // Every VRM is a binary glTF file.
  if (data.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67) return "This is not a VRM file.";
  const head = new Uint8Array(data, 20, Math.min(view.getUint32(12, true), data.byteLength - 20));
  const json = new TextDecoder().decode(head);
  return json.includes('"VRMC_vrm"') || json.includes('"VRM"') ? null : "This is a 3D model, but not a VRM character.";
}

/* The operator's own file stays in this browser, on this computer. */

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("edith.avatar", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("files");
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}

interface OwnFile {
  name: string;
  blob: Blob;
}

async function store<T>(mode: IDBTransactionMode, use: (files: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database();
  try {
    return await new Promise<T>((resolve, reject) => {
      const work = db.transaction("files", mode);
      const request = use(work.objectStore("files"));
      work.oncomplete = () => resolve(request.result);
      work.onerror = work.onabort = () => reject(work.error);
    });
  } finally {
    db.close();
  }
}

interface State {
  file: AvatarFile | null;
  error: string | null;
  loading: boolean;
  /** The name of the operator's own file, once known. */
  own: string | null;
}
let state: State = { file: null, error: null, loading: false, own: null };
const listeners = new Set<() => void>();
function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

let wanted: Character | null = null;
let version = 0;

async function read(character: Character): Promise<ArrayBuffer> {
  if (character === "own") {
    const own = await store<OwnFile | undefined>("readonly", (files) => files.get("own"));
    if (!own) throw new Error("There is no model of yours in this browser yet.");
    set({ own: own.name });
    return own.blob.arrayBuffer();
  }
  const res = await fetch(`/avatars/edith-${character}.vrm`);
  if (!res.ok) throw new Error(`Her model could not be loaded (${res.status}).`);
  return res.arrayBuffer();
}

function load(character: Character | null) {
  if (character === wanted) return;
  wanted = character;
  const mine = ++version;
  if (!character) return set({ file: null, error: null, loading: false });
  // The character on screen stays until the next one is here.
  set({ loading: true, error: null });
  read(character)
    .then((data) => {
      if (mine !== version) return;
      const problem = vrmProblem(data);
      if (problem) throw new Error(problem);
      set({ file: { key: `${character}-${mine}`, character, data }, loading: false });
    })
    .catch((error: unknown) => mine === version && refuse(error instanceof Error ? error.message : String(error)));
}

/** Shows why a character cannot appear. The particle core takes her place. */
export function refuse(error: string) {
  set({ file: null, loading: false, error });
}

export function useAvatarFile(character: Character | null): State {
  const now = useSyncExternalStore(subscribe, () => state);
  // Starting a download while drawing is safe here, as asking twice for the same one does nothing.
  if (character !== wanted) queueMicrotask(() => load(getHud().avatar ? getHud().character : null));
  return now;
}
export const useAvatarState = () => useSyncExternalStore(subscribe, () => state);

/** Keeps the operator's own model in this browser and shows it. */
export async function keepOwnFile(file: File): Promise<void> {
  try {
    const problem = vrmProblem(await file.arrayBuffer());
    if (problem) throw new Error(problem);
    await store("readwrite", (files) => files.put({ name: file.name, blob: file } satisfies OwnFile, "own"));
  } catch (error) {
    // The character on screen stays.
    return set({ error: error instanceof Error ? error.message : String(error) });
  }
  set({ own: file.name });
  setCharacter("own");
  wanted = null;
  load("own");
}
