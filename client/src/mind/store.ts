import { useSyncExternalStore } from "react";
import type { MindClientMessage, MindServerMessage, MindUpdate } from "@edith/shared/mind";
import { onServerMessage, sendMessage } from "../lib/link";
import { pushFeed } from "../lib/store";

let state: MindUpdate | null = null;
const listeners = new Set<() => void>();

onServerMessage((raw) => {
  if (!raw.type.startsWith("mind.")) return;
  const m = raw as unknown as MindServerMessage;
  if (m.type === "mind.note") {
    pushFeed("system", m.kind === "remembered" ? "Remembered" : "Forgot", m.text);
    return;
  }
  state = m;
  listeners.forEach((l) => l());
});

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** null until the server says. */
export const useMind = () => useSyncExternalStore(subscribe, () => state);

export const sendMind = (message: MindClientMessage) => sendMessage(message);
