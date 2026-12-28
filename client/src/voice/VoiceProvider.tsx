import { Mic, MicOff } from "lucide-react";
import { createContext, useContext, useRef, type ReactNode } from "react";
import { useVoiceLink } from "./useVoiceLink";

type VoiceLink = ReturnType<typeof useVoiceLink>;
const Context = createContext<VoiceLink | null>(null);

/** One voice link for the whole HUD, shared by the voice card and the command dock. */
export function VoiceProvider({ children }: { children: ReactNode }) {
  return <Context value={useVoiceLink()}>{children}</Context>;
}

export function useSharedVoice(): VoiceLink {
  const link = useContext(Context);
  if (!link) throw new Error("useSharedVoice needs a VoiceProvider around it");
  return link;
}

/** A shorter press than this turns listening on or off. A longer one is push to talk. */
const TAP_MS = 250;

/** Props for a button that starts or stops voice when tapped, and is push to talk while held. */
export function useTalkButton() {
  const { voice } = useSharedVoice();
  const pressedAt = useRef<number | null>(null);
  const { wake, setWake, press, release } = voice;
  const end = (tap: boolean) => {
    if (pressedAt.current === null) return;
    const held = performance.now() - pressedAt.current;
    pressedAt.current = null;
    release();
    if (tap && held < TAP_MS) setWake(!wake);
  };
  return {
    type: "button" as const,
    disabled: voice.support?.state !== "ready",
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      pressedAt.current = performance.now();
      press();
    },
    onPointerUp: () => end(true),
    onPointerCancel: () => end(false),
    // Enter and Space arrive as a click without a pointer.
    onClick: (e: React.MouseEvent) => {
      if (e.detail === 0) setWake(!wake);
    },
  };
}

/** The microphone in the command bar. */
export function MicButton() {
  const { voice } = useSharedVoice();
  const talk = useTalkButton();
  const on = voice.state !== "off";
  const label = on ? "Stop voice" : "Start voice";
  return (
    <button
      {...talk}
      className="icon-btn touch-none select-none"
      aria-pressed={on}
      aria-label={`Microphone: ${label.toLowerCase()}, or hold to talk`}
      title={
        !voice.support
          ? "Checking the microphone"
          : voice.support.state === "ready"
            ? `${label}, or hold to talk (Alt+Space)`
            : voice.support.message
      }
    >
      {talk.disabled ? <MicOff /> : <Mic />}
    </button>
  );
}
