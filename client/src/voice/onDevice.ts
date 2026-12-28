/**
 * On-device speech recognition only.
 *
 * Without `processLocally`, browsers may send microphone audio to a server. A browser that lacks the property
 * accepts the assignment silently and ignores it, so support is read from the prototype before anything starts.
 */

export interface RecognitionResultEvent extends Event {
  resultIndex: number;
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
}

export interface Recognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally: boolean;
  phrases?: unknown;
  start(): void;
  stop(): void;
  abort(): void;
}

type Availability = "unavailable" | "downloadable" | "downloading" | "available";
interface LocalOptions {
  langs: string[];
  processLocally: true;
}
export interface RecognitionConstructor {
  new (): Recognition;
  prototype: Recognition;
  available(options: LocalOptions): Promise<Availability>;
  install(options: LocalOptions): Promise<boolean>;
}

export type Support =
  | { state: "ready" }
  | { state: "download"; message: string }
  | { state: "unsupported"; message: string };

const NO_SERVER = "E.D.I.T.H. will not send your voice to a server, so listening is off.";
const USE = "Use desktop Chrome 139 or later, or desktop Firefox 160 or later.";

export function getLocalRecognition(scope: object = globalThis): RecognitionConstructor | null {
  const s = scope as Record<string, unknown>;
  const ctor = (s.SpeechRecognition ?? s.webkitSpeechRecognition) as RecognitionConstructor | undefined;
  if (typeof ctor !== "function") return null;
  if (!("processLocally" in ctor.prototype)) return null;
  if (typeof ctor.available !== "function" || typeof ctor.install !== "function") return null;
  return ctor;
}

export async function checkSupport(lang: string, scope: object = globalThis): Promise<Support> {
  const ctor = getLocalRecognition(scope);
  if (!ctor) {
    return { state: "unsupported", message: `This browser cannot recognise speech on the device. ${NO_SERVER} ${USE}` };
  }
  let result: Availability;
  try {
    result = await ctor.available({ langs: [lang], processLocally: true });
  } catch {
    result = "unavailable";
  }
  if (result === "available") return { state: "ready" };
  if (result === "downloadable" || result === "downloading") {
    return { state: "download", message: `Speech recognition for ${lang} needs a one-time download. After that it runs on this device.` };
  }
  return {
    state: "unsupported",
    message: `This browser has no on-device speech recognition for ${lang}. ${NO_SERVER} The desktop overlay always reports this. ${USE}`,
  };
}

export async function installLanguage(lang: string, scope: object = globalThis): Promise<boolean> {
  const ctor = getLocalRecognition(scope);
  if (!ctor) return false;
  try {
    return await ctor.install({ langs: [lang], processLocally: true });
  } catch {
    return false;
  }
}

/** The only place a recogniser is created. It throws rather than return one that could use a server. */
export function createLocalRecognition(lang: string, scope: object = globalThis): Recognition {
  const ctor = getLocalRecognition(scope);
  if (!ctor) throw new Error("On-device speech recognition is not available.");
  const r = new ctor();
  r.processLocally = true;
  if (r.processLocally !== true) throw new Error("The browser refused on-device speech recognition.");
  r.lang = lang;
  r.continuous = true;
  r.interimResults = true;
  return r;
}
