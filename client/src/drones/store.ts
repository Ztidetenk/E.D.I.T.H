import { useSyncExternalStore } from "react";
import type { DroneClientMessage, DroneInfo, DroneKind, DroneServerMessage } from "@edith/shared/drones";
import { onServerMessage, sendMessage } from "../lib/link";
import { openTerminalDeck, pushFeed, useHud } from "../lib/store";

interface DroneState {
  drones: DroneInfo[];
  notice: { text: string; failed: boolean } | null;
}

/** Shared by the panel and the deck, and kept while the deck is closed. */
let state: DroneState = { drones: [], notice: null };
const listeners = new Set<() => void>();
function set(patch: Partial<DroneState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
function notify(text: string, failed: boolean) {
  set({ notice: { text, failed } });
  pushFeed(failed ? "error" : "system", "Drones", text);
}

export function onDroneMessage(listener: (message: DroneServerMessage) => void): () => void {
  return onServerMessage((m) => {
    if (m.type.startsWith("drone.")) listener(m as unknown as DroneServerMessage);
  });
}

export const sendDrone = (message: DroneClientMessage) => sendMessage(message);

onDroneMessage((m) => {
  switch (m.type) {
    case "drone.list":
      set({ drones: m.drones });
      break;
    case "drone.deployed":
      set({ notice: null });
      openTerminalDeck(m.id);
      break;
    case "drone.error":
      notify(m.message, true);
      break;
    case "drone.stoodDown":
      if (m.failed) notify(`${m.stopped} drones stood down. ${m.failed} did not stop.`, true);
      else notify(m.stopped ? `All drones stood down (${m.stopped}).` : "No drones were deployed.", false);
      break;
  }
});

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export function useDrones() {
  const { drones, notice } = useSyncExternalStore(subscribe, () => state);
  const active = useHud((s) => s.activeDroneId);
  const connected = useHud((s) => s.link === "open");
  const selected = drones.some((d) => d.id === active) ? active : (drones[0]?.id ?? null);
  return { drones, notice, selected, connected };
}

export const deployDrone = (kind: DroneKind, cwd: string) =>
  sendDrone({ type: "drone.deploy", kind, ...(cwd ? { cwd } : {}) });

/** The kill switch. It stops every drone that this server started. */
export function standDown() {
  if (!sendDrone({ type: "drone.standDown" })) notify("The HUD server is not connected, so the drones could not be stopped.", true);
}
