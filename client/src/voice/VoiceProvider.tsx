import { Mic, MicOff } from "lucide-react";
import { createContext, useContext, type ReactNode } from "react";
import { TALK_KEY } from "./talkKey";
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

/** Props for a button that listens while it is held, by pointer or by keyboard. */
export function useTalkButton() {
  const { voice } = useSharedVoice();
  const { press, release } = voice;
  const isPress = (e: React.KeyboardEvent) => e.key === "Enter" || e.key === " ";
  return {
    type: "button" as const,
    disabled: voice.support?.state !== "ready",
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      press();
    },
    onPointerUp: release,
    onPointerCancel: release,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (isPress(e) && !e.repeat) press();
    },
    onKeyUp: (e: React.KeyboardEvent) => {
      if (isPress(e)) release();
    },
    onBlur: release,
  };
}

/** The microphone in the command bar. */
export function MicButton() {
  const { voice } = useSharedVoice();
  const talk = useTalkButton();
  return (
    <button
      {...talk}
      className="icon-btn touch-none select-none"
      aria-pressed={voice.state === "talking"}
      aria-label="Microphone: hold to talk"
      title={
        !voice.support
          ? "Checking the microphone"
          : voice.support.state === "ready"
            ? `Hold to talk (${TALK_KEY})`
            : voice.support.message
      }
    >
      {talk.disabled ? <MicOff /> : <Mic />}
    </button>
  );
}
