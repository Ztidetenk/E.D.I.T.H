import { useEffect, useState } from "react";
import { standDown } from "../drones";
import { gateVoiceLink } from "../gate";
import { onServerMessage, submitCommand } from "../lib/link";
import { hudLine, unspokenLine } from "../lib/speech";
import { runSpokenProtocol } from "../protocols";
import { reticle, setCommand, setHud } from "../lib/store";
import { isScan, scan } from "../vision";
import { onSpeakingChange, speak, stopSpeaking } from "./speech";
import { useVoice } from "./useVoice";

// The gate asks its question through E.D.I.T.H.'s voice, so the microphone is paused meanwhile.
gateVoiceLink.speak = speak;

function useSaved(key: string, fallback: boolean) {
  const [value, setValue] = useState(() => {
    const saved = localStorage.getItem(key);
    return saved === null ? fallback : saved === "on";
  });
  const save = (next: boolean) => {
    setValue(next);
    localStorage.setItem(key, next ? "on" : "off");
  };
  return [value, save] as const;
}

/** Joins the voice hook to the command bar, the drones, the reticle and E.D.I.T.H.'s replies. */
export function useVoiceLink() {
  // Off at first: recognition makes mistakes, and a command can change files.
  const [autoSend, setAutoSend] = useSaved("edith.voice.autoSend", false);
  const [spoken, setSpoken] = useSaved("edith.voice.spoken", true);
  const voice = useVoice({
    onCommand: (text) => {
      if (runSpokenProtocol(text)) return;
      if (isScan(text)) {
        // Goes out at once: it only looks, and what it looks at changes.
        const problem = scan();
        if (problem) void speak(problem);
        return;
      }
      setCommand(text);
      // Stays in the bar when it cannot be sent yet.
      if (autoSend) submitCommand(text);
    },
    onStandDown: standDown,
    onSentence: (text) => gateVoiceLink.onSentence(text),
  });
  const { state, meter } = voice;

  useEffect(() => setHud({ listening: state !== "off" }), [state]);

  useEffect(() => {
    const stop = onSpeakingChange((speaking) => setHud({ speaking }));
    return () => {
      stop();
      setHud({ speaking: false });
    };
  }, []);

  useEffect(() => {
    if (!meter) return;
    let frame = 0;
    const tick = () => {
      reticle.level = meter.level();
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(frame);
      reticle.level = 0;
    };
  }, [meter]);

  useEffect(() => {
    if (!spoken) return stopSpeaking();
    let last = "";
    return onServerMessage((m) => {
      // With two HUD windows open, only the one in view speaks.
      if (document.hidden) return;
      if (m.type === "protocol.finished" && typeof m.hud === "string") void speak(hudLine(m.hud));
      if (m.type === "brain.start") last = "";
      if (m.type === "brain.hud" && typeof m.hud === "string") {
        // Speaks as soon as the line is there, while the details still stream in.
        last = m.hud;
        void speak(hudLine(last));
        return;
      }
      if (m.type !== "brain.result") return;
      const { hud, text } = m as { hud?: string | null; text?: string };
      const line = unspokenLine({ hud, text }, last);
      if (line) void speak(line);
    });
  }, [spoken]);

  return { voice, autoSend, setAutoSend, spoken, setSpoken };
}
