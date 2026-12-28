import { useSyncExternalStore } from "react";
import type { Directive, VaultServerMessage, VaultToggle, VaultUpdate } from "@edith/shared/vault";
import { onServerMessage, sendMessage } from "../lib/link";
import { pushFeed, useHud } from "../lib/store";

interface VaultState {
  vault: VaultUpdate | null;
  notice: string | null;
}

let state: VaultState = { vault: null, notice: null };
const listeners = new Set<() => void>();
function set(patch: Partial<VaultState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

onServerMessage((raw) => {
  if (!raw.type.startsWith("vault.")) return;
  const m = raw as unknown as VaultServerMessage;
  if (m.type === "vault.update") set({ vault: m });
  else {
    set({ notice: m.message });
    pushFeed("error", "Directives", m.message);
  }
});

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export function useVault() {
  const { vault, notice } = useSyncExternalStore(subscribe, () => state);
  const connected = useHud((s) => s.link === "open");
  return { vault, notice, connected };
}

/** The tick moves once the server has written it to the file. */
export function toggle(vault: VaultUpdate, { line, text, done }: Directive) {
  set({ notice: null });
  const message: VaultToggle = { type: "vault.toggle", rev: vault.rev, line, text, done: !done };
  sendMessage(message);
}
