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

const CHECK_TIMEOUT_MS = 10_000;
const INSTALL_TIMEOUT_MS = 5 * 60_000;
const NO_SERVER = "E.D.I.T.H. will not send your voice to a server, so listening is off.";
const USE = "Use desktop Chrome 139 or later, or desktop Firefox 160 or later.";

interface BrowserIdentity {
  userAgent?: string;
  userAgentData?: { brands: { brand: string }[] };
}

/**
 * Chromium's on-device recogniser is a Chrome and Edge component. Plain Chromium and Electron still expose the
 * API, and merely calling available() there has crashed the whole page (seen in Chromium 159, fixed in newer
 * Electron versions). So other Chromium browsers are turned away by name, before anything is called.
 */
function mayAsk(browser: BrowserIdentity | undefined): boolean {
  const brands = browser?.userAgentData?.brands;
  if (brands) return brands.some((b) => b.brand === "Google Chrome" || b.brand === "Microsoft Edge");
  return !/Chrom(e|ium)\//.test(browser?.userAgent ?? "");
}

export function getLocalRecognition(scope: object = globalThis): RecognitionConstructor | null {
  if (!mayAsk((scope as { navigator?: BrowserIdentity }).navigator)) return null;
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
  let result: Availability | "silent";
  try {
    const timeout = new Promise<"silent">((resolve) => setTimeout(() => resolve("silent"), CHECK_TIMEOUT_MS));
    result = await Promise.race([ctor.available({ langs: [lang], processLocally: true }), timeout]);
  } catch {
    result = "unavailable";
  }
  if (result === "silent") {
    return { state: "unsupported", message: "The browser did not say whether it can recognise speech on this device. Restart the browser and try again." };
  }
  if (result === "available") return { state: "ready" };
  if (result === "downloadable" || result === "downloading") {
    return { state: "download", message: `Speech recognition for ${lang} needs a one-time download. After that it runs on this device.` };
  }
  return {
    state: "unsupported",
    message: `This browser has no on-device speech recognition for ${lang}. ${NO_SERVER} ${USE}`,
  };
}

export async function installLanguage(lang: string, scope: object = globalThis): Promise<boolean> {
  const ctor = getLocalRecognition(scope);
  if (!ctor) return false;
  try {
    // Some browsers never settle this promise when they cannot download the pack.
    const timeout = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), INSTALL_TIMEOUT_MS));
    return await Promise.race([ctor.install({ langs: [lang], processLocally: true }), timeout]);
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
