import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DroneClientMessage, DroneInfo, DroneKind, DroneServerMessage } from "@edith/shared/drones";

export type { DroneInfo, DroneKind };

/** The part of the HUD's shared socket that drones use. */
export interface DroneLink {
  connected: boolean;
  send: (message: DroneClientMessage) => void;
  /** Calls back for every message from the server and returns an unsubscribe function. */
  subscribe: (listener: (message: DroneServerMessage) => void) => () => void;
}

export interface Drones {
  link: DroneLink;
  drones: DroneInfo[];
  selected: string | null;
  notice: { text: string; failed: boolean } | null;
  select: (id: string) => void;
  deploy: (kind: DroneKind, cwd?: string) => void;
  stop: (id: string) => void;
  remove: (id: string) => void;
  standDown: () => void;
}

export function useDrones(link: DroneLink, onOpen?: (id: string) => void): Drones {
  const [drones, setDrones] = useState<DroneInfo[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [notice, setNotice] = useState<Drones["notice"]>(null);
  const open = useRef(onOpen);
  open.current = onOpen;
  const { send, subscribe } = link;

  const select = useCallback((id: string) => {
    setSelected(id);
    open.current?.(id);
  }, []);

  useEffect(
    () =>
      subscribe((m) => {
        if (m.type === "drone.list") {
          setDrones(m.drones);
          setSelected((s) => (m.drones.some((d) => d.id === s) ? s : (m.drones[0]?.id ?? null)));
        } else if (m.type === "drone.deployed") {
          setNotice(null);
          select(m.id);
        } else if (m.type === "drone.error") {
          setNotice({ text: m.message, failed: true });
        } else if (m.type === "drone.stoodDown") {
          const text = m.failed
            ? `${m.stopped} drones stood down. ${m.failed} did not stop.`
            : m.stopped
              ? `All drones stood down (${m.stopped}).`
              : "No drones were deployed.";
          setNotice({ text, failed: m.failed > 0 });
        }
      }),
    [subscribe, select],
  );

  return useMemo(
    () => ({
      link,
      drones,
      selected,
      notice,
      select,
      deploy: (kind, cwd) => send({ type: "drone.deploy", kind, ...(cwd ? { cwd } : {}) }),
      stop: (id) => send({ type: "drone.stop", id }),
      remove: (id) => send({ type: "drone.remove", id }),
      standDown: () => send({ type: "drone.standDown" }),
    }),
    [link, drones, selected, notice, select, send],
  );
}
