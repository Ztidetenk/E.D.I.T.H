import { useCallback, useEffect, useRef, useState } from "react";
import { VoiceListener, type ListenerState } from "./listener.ts";
import { openMicMeter, type MicMeter } from "./micLevel.ts";
import { checkSupport, createLocalRecognition, installLanguage, type Support } from "./onDevice.ts";
import { isStandDown } from "./phrases.ts";
import { isSpeaking, onSpeakingChange, stopSpeaking } from "./speech.ts";

export interface VoiceOptions {
  lang?: string;
  /** A spoken command, without the wake word. */
  onCommand: (text: string) => void;
  /** "EDITH, stand down all drones". It skips the command bar, so it works while Claude is busy. */
  onStandDown: () => void;
  /** Sees each finished sentence first, for answers such as "Yes, execute". Return true to consume it. */
  onSentence?: (text: string) => boolean;
}

export interface Voice {
  support: Support | null;
  state: ListenerState;
  interim: string;
  error: string | null;
  wake: boolean;
  installing: boolean;
  meter: MicMeter | null;
  setWake: (on: boolean) => void;
  press: () => void;
  release: () => void;
  install: () => Promise<void>;
}

export function useVoice(options: VoiceOptions): Voice {
  const lang = options.lang ?? "en-US";
  const latest = useRef(options);
  latest.current = options;

  const [support, setSupport] = useState<Support | null>(null);
  const [state, setState] = useState<ListenerState>("off");
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [wake, setWakeState] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [meter, setMeter] = useState<MicMeter | null>(null);
  const listener = useRef<VoiceListener | null>(null);
  const ready = support?.state === "ready";

  useEffect(() => {
    let alive = true;
    void checkSupport(lang).then((s) => alive && setSupport(s));
    return () => {
      alive = false;
    };
  }, [lang]);

  useEffect(() => {
    if (!ready) return;
    const l = new VoiceListener({
      create: () => createLocalRecognition(lang),
      onSentence: (text) => {
        if (isStandDown(text)) {
          latest.current.onStandDown();
          return true;
        }
        return latest.current.onSentence?.(text) ?? false;
      },
      onCommand: (text) => latest.current.onCommand(text),
      onState: setState,
      onInterim: setInterim,
      onError: (message) => {
        setError(message);
        setWakeState(false);
      },
    });
    listener.current = l;
    if (isSpeaking()) l.setSpeaking(true);
    const off = onSpeakingChange((s) => l.setSpeaking(s));
    return () => {
      off();
      l.dispose();
      listener.current = null;
      setState("off");
      setWakeState(false);
    };
  }, [ready, lang]);

  // The microphone is open for the waveform only while E.D.I.T.H. is listening.
  const listening = state !== "off";
  useEffect(() => {
    if (!listening) return;
    let open: MicMeter | null = null;
    let alive = true;
    openMicMeter().then(
      (m) => {
        if (!alive) return m.close();
        open = m;
        setMeter(m);
      },
      () => undefined, // The recogniser reports a blocked microphone itself.
    );
    return () => {
      alive = false;
      open?.close();
      setMeter(null);
    };
  }, [listening]);

  const setWake = useCallback((on: boolean) => {
    if (!listener.current) return;
    setError(null);
    setWakeState(on);
    listener.current.setWake(on);
  }, []);
  const press = useCallback(() => {
    if (!listener.current) return;
    setError(null);
    stopSpeaking();
    listener.current.pressToTalk();
  }, []);
  const release = useCallback(() => listener.current?.releaseToTalk(), []);

  useEffect(() => {
    if (!ready) return;
    let held = false;
    // Capture phase, so the key also works while a terminal has the focus.
    const down = (e: KeyboardEvent) => {
      if (!e.altKey || e.code !== "Space") return;
      e.preventDefault();
      e.stopPropagation();
      if (!held) press();
      held = true;
    };
    const up = (e: KeyboardEvent) => {
      if (!held || (e.code !== "Space" && e.key !== "Alt")) return;
      e.preventDefault();
      e.stopPropagation();
      held = false;
      release();
    };
    const blur = () => {
      if (held) release();
      held = false;
    };
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
      window.removeEventListener("blur", blur);
    };
  }, [ready, press, release]);

  const install = useCallback(async () => {
    setInstalling(true);
    setError(null);
    const ok = await installLanguage(lang);
    if (!ok) setError("The speech download failed. Check your connection and try again.");
    setSupport(await checkSupport(lang));
    setInstalling(false);
  }, [lang]);

  return { support, state, interim, error, wake, installing, meter, setWake, press, release, install };
}
