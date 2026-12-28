import { Mic, MicOff, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ListenerState } from "./listener.ts";
import type { MicMeter } from "./micLevel.ts";
import { localVoices, pickVoice, savedVoice, saveVoice, speak } from "./speech.ts";
import type { Voice } from "./useVoice.ts";

const STATE_TEXT: Record<ListenerState, string> = {
  off: "MIC OFF",
  standby: 'SAY "EDITH"',
  armed: "GO AHEAD",
  talking: "LISTENING",
  muted: "PAUSED WHILE SPEAKING",
};

const BUTTON =
  "border border-[#38BDF8]/40 px-2 py-1.5 text-xs text-[#7DD3FC] hover:bg-[#38BDF8]/15 disabled:opacity-40 disabled:hover:bg-transparent";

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
  useEffect(() => {
    if (typeof speechSynthesis === "undefined") return;
    const update = () => setVoices(localVoices());
    update();
    speechSynthesis.addEventListener("voiceschanged", update);
    return () => speechSynthesis.removeEventListener("voiceschanged", update);
  }, []);
  if (voices.length === 0) {
    return <p className="text-xs text-[#F0F9FF]/70">No on-device voice is installed, so E.D.I.T.H. replies in text only.</p>;
  }
  const current = pickVoice(voices, chosen);
  return (
    <div className="flex gap-1">
      <select
        aria-label="E.D.I.T.H. voice"
        className="min-w-0 flex-1 border border-[#38BDF8]/40 bg-[#040B16] px-1 py-1.5 text-xs text-[#F0F9FF]"
        value={current?.voiceURI ?? ""}
        onChange={(e) => {
          saveVoice(e.target.value);
          setChosen(e.target.value);
        }}
      >
        {!current && <option value="">Choose a voice</option>}
        {voices.map((v) => (
          <option key={v.voiceURI} value={v.voiceURI}>
            {v.name} ({v.lang})
          </option>
        ))}
      </select>
      <button type="button" className={BUTTON} aria-label="Test voice" onClick={() => void speak("E.D.I.T.H. online.")}>
        <Volume2 size={14} />
      </button>
    </div>
  );
}

export function VoicePanel({ voice }: { voice: Voice }) {
  const { support, state, interim, error, wake, installing, meter } = voice;
  const ready = support?.state === "ready";
  return (
    <section aria-label="Voice link" className="flex flex-col gap-2">
      <div className="flex items-center justify-between text-xs tracking-widest">
        <h2 className="text-[#7DD3FC]">VOICE LINK</h2>
        <span role="status" className="text-[#F0F9FF]/80">
          {ready ? STATE_TEXT[state] : "UNAVAILABLE"}
        </span>
      </div>
      {support && support.state !== "ready" && (
        <div role="alert" className="border border-amber-400/60 p-2 text-xs leading-relaxed text-amber-200">
          <p>{support.message}</p>
          {support.state === "download" && (
            <button type="button" className={`${BUTTON} mt-2`} disabled={installing} onClick={() => void voice.install()}>
              {installing ? "Downloading..." : "Download speech pack"}
            </button>
          )}
        </div>
      )}
      <Waveform meter={meter} />
      {interim && <p className="text-sm text-[#F0F9FF]">{interim}</p>}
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
        <p role="alert" className="text-xs text-[#EF4444]">
          {error}
        </p>
      )}
      <VoiceSelect />
    </section>
  );
}
