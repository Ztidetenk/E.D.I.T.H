import { useSyncExternalStore } from "react";
import type {
  ActiveProtocol,
  ProtocolClientMessage,
  ProtocolFinished,
  ProtocolInfo,
  ProtocolServerMessage,
} from "@edith/shared/protocols";
import { onServerMessage, sendMessage } from "../lib/link";
import { type Exchange, getHud, pushFeed, setHud, useHud } from "../lib/store";
import { spokenProtocol } from "./phrases";

interface ProtocolState {
  protocols: ProtocolInfo[];
  problems: string[];
  active: ActiveProtocol | null;
  notice: { text: string; failed: boolean } | null;
}

let state: ProtocolState = { protocols: [], problems: [], active: null, notice: null };
const listeners = new Set<() => void>();
function set(patch: Partial<ProtocolState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
function notify(text: string, failed: boolean) {
  set({ notice: { text, failed } });
  pushFeed(failed ? "error" : "system", "Protocols", text);
}

/** Puts output in the Intel Log and under the reticle, next to E.D.I.T.H.'s own replies. */
function log({ name, outcome, message, hud, text }: ProtocolFinished) {
  const entry: Exchange = {
    id: crypto.randomUUID(),
    prompt: `${name} protocol`,
    text: text ?? "",
    hud: outcome === "failed" ? null : hud,
    startedAt: Date.now(),
    ...(outcome === "failed" ? { status: "error", error: message } : { status: "done" }),
  };
  setHud({ exchanges: [...getHud().exchanges, entry] });
}

onServerMessage((raw) => {
  if (!raw.type.startsWith("protocol.")) return;
  const m = raw as unknown as ProtocolServerMessage;
  switch (m.type) {
    case "protocol.list":
      set({ protocols: m.protocols, problems: m.problems });
      break;
    case "protocol.state":
      set(m.active ? { active: m.active, notice: null } : { active: null });
      break;
    case "protocol.finished":
      notify(m.outcome === "aborted" ? `${m.name}: ${m.message}` : m.message, m.outcome === "failed");
      if (m.text || m.hud) log(m);
      break;
    case "protocol.refused":
      notify(m.message, true);
      break;
  }
});

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export function useProtocols() {
  const current = useSyncExternalStore(subscribe, () => state);
  const connected = useHud((s) => s.link === "open");
  return { ...current, connected };
}

const send = (message: ProtocolClientMessage) => sendMessage(message);

export function trigger(id: string) {
  set({ notice: null });
  if (!send({ type: "protocol.trigger", id })) notify("The HUD server is not connected.", true);
}

export const stopProtocol = () => send({ type: "protocol.stop" });

/** Starts the protocol a spoken command names. Returns false when it names none. */
export function runSpokenProtocol(text: string): boolean {
  const protocol = spokenProtocol(text, state.protocols);
  if (!protocol) return false;
  trigger(protocol.id);
  return true;
}
