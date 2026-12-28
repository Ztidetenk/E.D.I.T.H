import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { VoiceListener, type ListenerState } from "./listener";
import { openMicMeter, type MicMeter } from "./micLevel";
import { checkSupport, createLocalRecognition, installLanguage, type Support } from "./onDevice";
import { isStandDown } from "./phrases";
import { holdSpeech, stopSpeaking } from "./speech";
import { keyLabel, onTalkKeyChange, talkKey, watchTalkKey } from "./talkKey";

export interface VoiceOptions {
  lang?: string;
  /** A spoken command. */
  onCommand: (text: string) => void;
  /** "Stand down all drones". It skips the command bar, so it works while Claude is busy. */
  onStandDown: () => void;
  /** Sees what was said first, for answers such as "Yes, execute". Return true to consume it. */
  onSentence?: (text: string) => boolean;
}

export interface Voice {
  support: Support | null;
  state: ListenerState;
  interim: string;
  error: string | null;
  installing: boolean;
  meter: MicMeter | null;
  press: () => void;
  release: () => void;
  clearError: () => void;
  /** The name of the talk key, such as "Ctrl+Space". */
  keyName: string;
  /** Stops following the talk key while a new one is being chosen. */
  setChoosing: (on: boolean) => void;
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
  const [installing, setInstalling] = useState(false);
  const [meter, setMeter] = useState<MicMeter | null>(null);
  const listener = useRef<VoiceListener | null>(null);
  const [choosing, setChoosing] = useState(false);
  const key = useSyncExternalStore(onTalkKeyChange, talkKey);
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
      onSaid: (text) => {
        if (!text) setError(`Nothing was heard. Keep ${keyLabel(talkKey())} or the button held while you speak.`);
        else if (isStandDown(text)) latest.current.onStandDown();
        else if (!latest.current.onSentence?.(text)) latest.current.onCommand(text);
      },
      onState: (next) => {
        // E.D.I.T.H. waits with speaking until the microphone is off, so it never hears her.
        holdSpeech(next === "talking");
        setState(next);
      },
      onInterim: setInterim,
      onError: setError,
    });
    listener.current = l;
    return () => {
      l.dispose();
      listener.current = null;
    };
  }, [ready, lang]);

  // The microphone is open for the waveform only while the operator talks.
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

  const press = useCallback(() => {
    if (!listener.current) {
      // Never do nothing: say what is missing, and look again in case it has changed.
      setError(support && "message" in support ? support.message : "Still checking speech recognition. Try again in a moment.");
      if (support?.state === "unsupported") void checkSupport(lang).then(setSupport);
      return;
    }
    setError(null);
    stopSpeaking();
    listener.current.press();
  }, [support, lang]);
  const release = useCallback(() => listener.current?.release(), []);

  const cancel = useCallback(() => listener.current?.dispose(), []);
  const clearError = useCallback(() => setError(null), []);

  // Also when listening is not possible, so that the key can say why.
  useEffect(() => (choosing ? undefined : watchTalkKey(key, { press, release, cancel })), [choosing, key, press, release, cancel]);

  const install = useCallback(async () => {
    setInstalling(true);
    setError(null);
    const ok = await installLanguage(lang);
    if (!ok) setError("The speech download failed. Check your connection and try again.");
    setSupport(await checkSupport(lang));
    setInstalling(false);
  }, [lang]);

  return { support, state, interim, error, installing, meter, press, release, clearError, keyName: keyLabel(key), setChoosing, install };
}
