import { useEffect, useState } from "react";
import { standDown } from "../drones";
import { gateVoiceLink } from "../gate";
import { onServerMessage, submitCommand } from "../lib/link";
import { spokenLine } from "../lib/speech";
import { runSpokenProtocol } from "../protocols";
import { getHud, reticle, setCommand, setHud, useHud } from "../lib/store";
import type { Mood, Persona } from "@edith/shared/mood";
import { isScan, scan } from "../vision";
import { withoutName } from "./phrases";
import { ReplyVoice } from "./replyVoice";
import { isSpeaker } from "./speaker";
import { onSpeakingChange, speak, stopSpeaking } from "./speech";
import { useVoice } from "./useVoice";

// The gate asks its question through E.D.I.T.H.'s voice, so holding the talk key stops it like any other speech.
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
      const phrase = withoutName(text);
      if (runSpokenProtocol(phrase)) return;
      if (isScan(phrase)) {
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
  const { state, meter, support, keyName } = voice;

  useEffect(() => {
    gateVoiceLink.talkKey = support?.state === "ready" ? keyName : null;
  }, [support, keyName]);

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
    const reply = new ReplyVoice();
    let written: Persona = "LIVELY";
    return onServerMessage((m) => {
      if (m.type === "protocol.finished" && typeof m.hud === "string") {
        if (isSpeaker()) void speak(spokenLine({ hud: m.hud }));
        return;
      }
      if (m.type === "brain.start") written = m.persona as Persona;
      const line = reply.next(m);
      const { persona, mood } = getHud();
      // A line she wrote before her personality was turned off is not for whoever is listening now.
      if (!line || !isSpeaker() || (persona === "TACTICAL" && written === "LIVELY")) return;
      void speak(line, persona === "TACTICAL" ? undefined : ((m.mood as Mood | undefined) ?? (written === "LIVELY" ? mood : undefined)));
    });
  }, [spoken]);

  const persona = useHud((s) => s.persona);
  useEffect(() => {
    if (persona === "TACTICAL") stopSpeaking();
  }, [persona]);

  return { voice, autoSend, setAutoSend, spoken, setSpoken };
}
