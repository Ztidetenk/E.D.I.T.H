import { Mic, MicOff, Volume2 } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { NATURAL_VOICES, VOICE_DOWNLOAD_MB } from "@edith/shared/speech";
import type { ListenerState } from "./listener";
import type { MicMeter } from "./micLevel";
import {
  downloadNatural,
  localVoices,
  naturalKey,
  naturalStatus,
  onNaturalChange,
  pickNatural,
  pickVoice,
  savedVoice,
  saveVoice,
  speak,
} from "./speech";
import { useVoiceLink } from "./useVoiceLink";

const STATE_TEXT: Record<ListenerState, string> = {
  off: "MIC OFF",
  standby: 'SAY "EDITH"',
  armed: "GO AHEAD",
  talking: "LISTENING",
  muted: "PAUSED WHILE SPEAKING",
};

const BUTTON =
  "border border-ice/40 px-2 py-1.5 text-sm text-ice-soft hover:bg-ice/15 disabled:opacity-40 disabled:hover:bg-transparent";

function Waveform({ meter }: { meter: MicMeter | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const g = canvas.getContext("2d")!;
    const samples = new Float32Array(1024);
    let frame = 0;
    const draw = () => {
      const { width, height } = canvas;
      if (meter) meter.read(samples);
      else samples.fill(0);
      g.clearRect(0, 0, width, height);
      g.strokeStyle = meter ? "#38BDF8" : "rgba(56,189,248,.35)";
      g.lineWidth = 2;
      g.beginPath();
      for (let x = 0; x < width; x += 2) {
        const v = samples[Math.floor((x / width) * samples.length)]!;
        g.lineTo(x, height / 2 + Math.max(-1, Math.min(1, v * 3)) * (height / 2 - 2));
      }
      g.stroke();
      if (meter) frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [meter]);
  return <canvas ref={ref} width={480} height={80} className="h-10 w-full" aria-hidden />;
}

function VoiceSelect() {
  const [voices, setVoices] = useState(localVoices);
  const [chosen, setChosen] = useState(savedVoice);
  const natural = useSyncExternalStore(onNaturalChange, naturalStatus);
  useEffect(() => setChosen(savedVoice()), [natural]);
  useEffect(() => {
    if (typeof speechSynthesis === "undefined") return;
    const update = () => setVoices(localVoices());
    update();
    speechSynthesis.addEventListener("voiceschanged", update);
    return () => speechSynthesis.removeEventListener("voiceschanged", update);
  }, []);

  const naturalId = pickNatural(chosen, natural);
  const current = naturalId ? naturalKey(naturalId) : (pickVoice(voices, chosen)?.voiceURI ?? "");
  const usable = natural.state === "ready" || voices.length > 0;
  return (
    <div className="flex flex-col gap-1">
      {natural.state === "absent" && (
        <button type="button" className={BUTTON} onClick={downloadNatural}>
          Get natural voices ({VOICE_DOWNLOAD_MB} MB)
        </button>
      )}
      {natural.state === "absent" && natural.error && (
        <p role="alert" className="text-sm text-crimson">
          {natural.error}
        </p>
      )}
      {natural.state === "downloading" && <p className="text-sm text-ice-soft">Downloading natural voices: {natural.percent}%</p>}
      {natural.state === "loading" && <p className="text-sm text-ice-soft">Loading natural voices...</p>}
      {!usable && <p className="text-sm text-optic/70">No on-device voice is installed, so E.D.I.T.H. replies in text only.</p>}
      {usable && (
        <div className="flex gap-1">
          <select
            aria-label="E.D.I.T.H. voice"
            className="min-w-0 flex-1 border border-ice/40 bg-lens px-1 py-1.5 text-sm text-optic"
            value={current}
            onChange={(e) => {
              saveVoice(e.target.value);
              setChosen(e.target.value);
            }}
          >
            {!current && <option value="">Choose a voice</option>}
            {natural.state === "ready" && (
              <optgroup label="Natural">
                {NATURAL_VOICES.map((v) => (
                  <option key={v.id} value={naturalKey(v.id)}>
                    {v.name} ({v.detail})
                  </option>
                ))}
              </optgroup>
            )}
            {voices.length > 0 && (
              <optgroup label="This computer">
                {voices.map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          <button
            type="button"
            className={BUTTON}
            aria-label="Test voice"
            onClick={() => void speak("Good evening, Operator. All systems are online.")}
          >
            <Volume2 size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

function Option({ on, onChange, children }: { on: boolean; onChange: (on: boolean) => void; children: string }) {
  return (
    <label className="flex items-center gap-2 text-sm font-semibold text-ice-soft">
      <input type="checkbox" className="accent-ice" checked={on} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  );
}

export function VoicePanel() {
  const { voice, autoSend, setAutoSend, spoken, setSpoken } = useVoiceLink();
  const { support, state, interim, error, wake, installing, meter } = voice;
  const ready = support?.state === "ready";
  return (
    <div className="flex flex-col gap-2">
      <span role="status" className="font-data text-xs text-ice-soft">
        {ready ? STATE_TEXT[state] : "UNAVAILABLE"}
      </span>
      {support && support.state !== "ready" && (
        <div role="alert" className="border border-amber/60 p-2 text-sm leading-relaxed text-amber">
          <p>{support.message}</p>
          {support.state === "download" && (
            <button type="button" className={`${BUTTON} mt-2`} disabled={installing} onClick={() => void voice.install()}>
              {installing ? "Downloading..." : "Download speech pack"}
            </button>
          )}
        </div>
      )}
      <Waveform meter={meter} />
      {interim && <p className="text-sm text-optic">{interim}</p>}
      <div className="grid grid-cols-2 gap-1">
        <button type="button" className={BUTTON} disabled={!ready} aria-pressed={wake} onClick={() => voice.setWake(!wake)}>
          {wake ? "Wake word on" : "Wake word off"}
        </button>
        <button
          type="button"
          className={`${BUTTON} flex touch-none items-center justify-center gap-1 select-none`}
          disabled={!ready}
          title="Alt+Space"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            voice.press();
          }}
          onPointerUp={voice.release}
          onPointerCancel={voice.release}
        >
          {state === "off" ? <MicOff size={14} /> : <Mic size={14} />} Hold to talk
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-crimson">
          {error}
        </p>
      )}
      <VoiceSelect />
      <Option on={autoSend} onChange={setAutoSend}>
        Send spoken commands at once
      </Option>
      <Option on={spoken} onChange={setSpoken}>
        Speak replies
      </Option>
    </div>
  );
}
