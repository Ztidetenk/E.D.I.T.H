import { stripMood, type Persona, type PersonaSet } from "@edith/shared/mood";
import type { AttachmentProgress } from "@edith/shared/attachments";
import type { BrainCancel, BrainPrompt, CoreServerMessage, VisionFrame } from "@edith/shared/protocol";
import { TIERS } from "@edith/shared/routing";
import type { TelemetryMessage } from "@edith/shared/telemetry";
import { attachmentsSettled, getAttached, onProgress, takeAttached } from "../attachments/store";
import { captureFrame, getFeed, isLive } from "../vision/feed";
import { asksToLook } from "../vision/phrases";
import {
  canCommand,
  getHud,
  patchExchange,
  pushFeed,
  recordTelemetry,
  reticle,
  runningExchange,
  setHud,
  type Exchange,
} from "./store";

export type ServerMessage = CoreServerMessage | TelemetryMessage | AttachmentProgress;

/** For files that were sent without a word. */
const LOOK_AT_FILES = "Look at what I attached.";
const FILES_SHOWN = 4;
const FILE_EVENT = { added: "File added", changed: "File changed", removed: "File removed" };

type Handler = (msg: { type: string } & Record<string, unknown>) => void;

let socket: WebSocket | null = null;
const handlers = new Set<Handler>();
const openTools = new Set<string>();

/** The operator's choice of persona, until the server confirms it. */
let wanted: Persona | null = null;

/** Changes the HUD at once. The server follows, for replies from then on. */
export function setPersona(persona: Persona) {
  wanted = persona;
  setHud({ persona, mood: "SENTIENT_ROGUE", moodReason: "" });
  sendMessage({ type: "persona.set", persona } satisfies PersonaSet);
}

/** Lets other panels (drones, gate) share this socket. Returns an unsubscribe. */
export function onServerMessage(h: Handler) {
  handlers.add(h);
  return () => void handlers.delete(h);
}

/** Returns false when the server is not connected, so callers can say so. */
export function sendMessage(msg: object): boolean {
  if (socket?.readyState !== WebSocket.OPEN) return false;
  socket.send(JSON.stringify(msg));
  return true;
}

function endRun() {
  openTools.clear();
  setHud({ activeTools: 0 });
}

/** Marks a run as in progress, adding it if another window started it. */
function track(id: string, prompt: string, persona = getHud().persona, attachments?: Exchange["attachments"]) {
  const { exchanges } = getHud();
  if (exchanges.some((e) => e.id === id)) {
    patchExchange(id, () => ({ status: "running", error: undefined, persona }));
    return;
  }
  const added: Exchange = { id, prompt, attachments, text: "", hud: null, persona, status: "running", startedAt: Date.now() };
  setHud({ exchanges: [...exchanges, added] });
}

export function apply(msg: ServerMessage) {
  switch (msg.type) {
    case "hello":
      setHud({ operator: msg.operatorName, status: msg.status });
      pushFeed("system", "HUD server", "Connected");
      if (msg.status.state === "ready") pushFeed("system", "Claude Code", `Signed in, version ${msg.status.cliVersion ?? "unknown"}`);
      if (msg.activeRequestId) track(msg.activeRequestId, "Command already in progress");
      break;
    case "edith:mood":
      // Chosen while the server was away, so it does not know yet.
      if (wanted && wanted !== msg.persona && sendMessage({ type: "persona.set", persona: wanted } satisfies PersonaSet)) break;
      wanted = null;
      setHud({ mood: msg.mood, moodReason: msg.reason, persona: msg.persona });
      break;
    case "status":
      setHud({ status: msg.status });
      break;
    case "telemetry":
      recordTelemetry(msg);
      break;
    case "attachment.progress":
      onProgress(msg);
      break;
    case "brain.start":
      track(msg.requestId, msg.prompt, msg.persona);
      break;
    case "brain.route":
      setHud({ route: msg });
      pushFeed("system", "Route", `${TIERS[msg.tier].badge} ${msg.reason}`);
      break;
    case "brain.session":
      setHud({ sessionId: msg.sessionId });
      break;
    case "brain.delta":
      reticle.pulse = 1;
      patchExchange(msg.requestId, (e) => ({ text: e.text + msg.text }));
      break;
    case "brain.hud":
      // Shown and spoken by itself from here on.
      patchExchange(msg.requestId, (e) => ({ hud: msg.hud, mood: msg.mood, text: stripMood(e.text).replace(/<hud>[\s\S]*?<\/hud>\s*/gi, "") }));
      break;
    case "brain.thought":
      patchExchange(msg.requestId, () => ({ thought: msg.thought }));
      break;
    case "brain.timing":
      pushFeed("system", "Timing", msg.line);
      break;
    case "brain.tool":
      reticle.pulse = 1;
      openTools.add(msg.toolUseId);
      setHud({ activeTools: openTools.size });
      pushFeed("tool", msg.name, msg.target);
      break;
    case "brain.toolResult":
      openTools.delete(msg.toolUseId);
      setHud({ activeTools: openTools.size });
      if (msg.isError) pushFeed("error", "Tool call failed");
      break;
    case "brain.retry":
      pushFeed("system", `Retrying, ${msg.attempt} of ${msg.maxRetries}`, msg.reason);
      break;
    case "brain.result":
      patchExchange(msg.requestId, (e) => ({ status: "done", denied: msg.denied, hud: msg.hud, thought: msg.thought, mood: msg.mood, text: msg.text || (msg.hud ? "" : e.text) }));
      for (const { name, target } of msg.denied) pushFeed("error", `${name} not allowed`, target);
      setHud({ sessionId: msg.sessionId });
      endRun();
      break;
    case "brain.error": {
      const cancelled = msg.code === "cancelled";
      patchExchange(msg.requestId, () => (cancelled ? { status: "cancelled" } : { status: "error", error: msg.message }));
      if (!cancelled) pushFeed("error", "Command failed", msg.message);
      // "busy" rejects a second command while the first one carries on.
      if (msg.code !== "busy") endRun();
      break;
    }
    case "files.changed": {
      // A branch switch can touch hundreds of files, which must not bury the tool calls.
      const shown = msg.changes.slice(0, FILES_SHOWN);
      for (const { kind, path } of shown) pushFeed("file", FILE_EVENT[kind], path);
      const rest = msg.changes.length - shown.length + msg.omitted;
      if (rest > 0) pushFeed("file", `${rest} more file ${rest === 1 ? "change" : "changes"}`);
      break;
    }
    case "error":
      pushFeed("error", "Server refused a message", msg.message);
      break;
  }
}

/** Opens the socket and keeps it open. Returns a function that stops it. */
export function connect(): () => void {
  let stopped = false;
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout>;

  const open = () => {
    const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
    socket = ws;
    ws.onopen = () => {
      attempt = 0;
      setHud({ link: "open" });
    };
    ws.onmessage = (e) => {
      let msg;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      if (typeof msg?.type !== "string") return;
      apply(msg);
      handlers.forEach((h) => h(msg));
    };
    ws.onclose = () => {
      if (stopped || socket !== ws) return;
      const cut = runningExchange(getHud());
      if (cut)
        patchExchange(cut.id, () => ({ status: "error", error: "Lost the connection to the HUD server mid-reply." }));
      endRun();
      // Old readings are not live any more, so clear them.
      setHud({ link: "closed", status: null, telemetry: null });
      timer = setTimeout(open, Math.min(1000 * 2 ** attempt++, 10_000));
    };
  };
  open();

  return () => {
    stopped = true;
    clearTimeout(timer);
    socket?.close();
    socket = null;
  };
}

/**
 * Sends the given text, or whatever is in the command bar. False if it could not be sent.
 * A camera or screen frame goes along when it is passed in, when "Attach vision frame" is on
 * (it turns itself on for a shared screen), or when the command itself asks to look.
 * Attached files go along too, except with a scan. While they are still being read, the command waits for them.
 */
export function submitCommand(text?: string, frame?: VisionFrame): boolean {
  const hud = getHud();
  // A picture passed in is what the command is about.
  const files = frame ? [] : getAttached();
  const prompt = (text ?? hud.command).trim() || (files.length > 0 ? LOOK_AT_FILES : "");
  if (!prompt || !canCommand(hud)) return false;
  if (files.some((file) => file.state === "working")) {
    if (hud.queued) return true;
    setHud({ command: text ?? hud.command, queued: true });
    void attachmentsSettled().then((allRead) => {
      if (!getHud().queued) return;
      setHud({ queued: false });
      if (allRead) submitCommand();
    });
    return true;
  }
  const id = crypto.randomUUID();
  const message: BrainPrompt = { type: "brain.prompt", requestId: id, text: prompt };
  if (hud.pick) message.tier = hud.pick;
  else if (hud.classify) message.classify = true;
  // The server knows which conversation that is, so all windows and protocols share it.
  if (hud.continueSession) message.continueLatest = true;
  // She only talks about her body while the operator can see it.
  message.body = hud.avatar ? "avatar" : "core";
  const look = asksToLook(prompt, getFeed().kind);
  const picture = frame ?? (isLive() && (hud.attachFrame || look) ? captureFrame() : null);
  if (picture) message.frame = picture;
  const ready = files.filter((file) => file.state === "ready");
  if (ready.length > 0) message.attachments = ready.map((file) => file.id!);
  if (!sendMessage(message)) return false;
  if (files.length > 0) takeAttached();
  setHud({ command: "", queued: false, attachFrame: hud.attachFrame && getFeed().kind === "screen", continueSession: true });
  if (picture) pushFeed("system", "Vision frame sent to Claude Code");
  else if (look && ready.length === 0) pushFeed("system", "No picture was attached", "Open AR Vision or Screen Intel first.");
  for (const file of ready) pushFeed("system", "Attached", `${file.name}, ${file.line}`);
  track(id, prompt, hud.persona, ready.map(({ name, kind, thumb }) => ({ name, kind, thumb })));
  return true;
}

export function cancelCommand() {
  const running = runningExchange(getHud());
  if (!running) return;
  const message: BrainCancel = { type: "brain.cancel", requestId: running.id };
  sendMessage(message);
}
