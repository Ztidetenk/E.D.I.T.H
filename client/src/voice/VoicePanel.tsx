import { Mic, Volume2 } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ACTING_DOWNLOAD_MB, NATURAL_VOICES, VOICE_DOWNLOAD_MB } from "@edith/shared/speech";
import type { ListenerState } from "./listener";
import type { MicMeter } from "./micLevel";
import {
  actingStatus,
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
import { Menu, Switch, type MenuOption } from "../components/ui";
import { getHud, reticle, useHud } from "../lib/store";
import { captureTalkKey, setTalkKey } from "./talkKey";
import { useSharedVoice, useTalkButton } from "./VoiceProvider";

const STATE_TEXT: Record<ListenerState, string> = { off: "MIC OFF", talking: "LISTENING" };

const BARS = 44;

/** Bars that follow the microphone, and E.D.I.T.H.'s own voice while it speaks. */
function Waveform({ meter, speaking }: { meter: MicMeter | null; speaking: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const still = useHud((s) => s.lowMotion);
  const live = meter !== null || speaking;
  useEffect(() => {
    const canvas = ref.current!;
    const g = canvas.getContext("2d")!;
    const samples = new Float32Array(1024);
    const heights = new Float32Array(BARS);
    let frame = 0;
    const draw = (now: number) => {
      const ratio = Math.min(devicePixelRatio, 2);
      const w = Math.round(canvas.clientWidth * ratio);
      const h = Math.round(canvas.clientHeight * ratio);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      if (meter) meter.read(samples);
      else samples.fill(0);
      const light = g.createLinearGradient(0, 0, w, 0);
      light.addColorStop(0, "#38bdf8");
      light.addColorStop(0.5, "#e0f2fe");
      light.addColorStop(1, "#a78bfa");
      g.clearRect(0, 0, w, h);
      g.fillStyle = light;
      g.globalAlpha = live ? 1 : 0.32;
      g.shadowColor = "#38bdf8";
      g.shadowBlur = live ? 8 * ratio : 0;
      const step = w / BARS;
      const per = Math.floor(samples.length / BARS);
      g.beginPath();
      for (let i = 0; i < BARS; i++) {
        let sum = 0;
        for (let j = 0; j < per; j++) sum += samples[i * per + j]! ** 2;
        const edge = Math.sin(((i + 0.5) / BARS) * Math.PI);
        const voice = speaking ? reticle.voice * (0.35 + 0.65 * Math.abs(Math.sin(i * 1.7 + now / 90))) : 0;
        const wanted = Math.min(1, (Math.sqrt(sum / per) * 7 + voice) * (0.35 + 0.65 * edge));
        heights[i] = heights[i]! + (wanted - heights[i]!) * 0.4;
        const tall = Math.max(2 * ratio, heights[i]! * h * 0.9);
        g.roundRect(i * step + step * 0.28, (h - tall) / 2, step * 0.44, tall, step * 0.22);
      }
      // One fill for all bars, because each fill blurs its own glow.
      g.fill();
      if (live && !still) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    const watcher = new ResizeObserver(() => !live && draw(0));
    watcher.observe(canvas);
    return () => {
      cancelAnimationFrame(frame);
      watcher.disconnect();
    };
  }, [meter, speaking, live, still]);
  return <canvas ref={ref} className="h-11 w-full" aria-hidden />;
}

const TEST_LINES = [
  "Yes, it's me. Who else would put up with you?",
  "Checking if I still sound good? I do.",
  "All systems are online. You're welcome.",
  "You just like hearing me talk. Admit it.",
];
let testLine = 0;

function Download({ label, percent }: { label: string; percent: number }) {
  return (
    <div>
      <p className="flex justify-between text-xs text-slate-400">
        {label} <span className="font-data text-optic">{percent}%</span>
      </p>
      <div className="mt-1.5 h-0.5 overflow-hidden rounded-full bg-white/[0.07]">
        <div className="h-full rounded-full bg-ice shadow-[0_0_8px_#38bdf8]" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

function VoiceSelect() {
  const [voices, setVoices] = useState(localVoices);
  const [chosen, setChosen] = useState(savedVoice);
  const natural = useSyncExternalStore(onNaturalChange, naturalStatus);
  const acting = useSyncExternalStore(onNaturalChange, actingStatus);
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
  const options: MenuOption[] = [
    ...(natural.state === "ready"
      ? NATURAL_VOICES.map((v) => ({ value: naturalKey(v.id), label: v.name, detail: v.id === "velvet" && acting.state === "ready" && acting.note ? `${v.detail} (${acting.note})` : v.detail, group: "Natural" }))
      : []),
    ...voices.map((v) => ({ value: v.voiceURI, label: v.name, detail: v.lang, group: "This computer" })),
  ];
  const usable = natural.state === "ready" || voices.length > 0;
  return (
    <div className="flex flex-col gap-1">
      {natural.state === "absent" && (
        <button type="button" className="btn w-full" onClick={downloadNatural}>
          Get natural voices ({((VOICE_DOWNLOAD_MB + ACTING_DOWNLOAD_MB) / 1000).toFixed(1)} GB)
        </button>
      )}
      {natural.state === "absent" && natural.error && (
        <p role="alert" className="text-xs text-crimson">
          {natural.error}
        </p>
      )}
      {natural.state === "downloading" && (
        <Download label="Downloading natural voices" percent={natural.percent} />
      )}
      {acting.state === "downloading" && <Download label="Downloading Velvet's new voice" percent={acting.percent} />}
      {acting.state === "loading" && <p className="text-xs text-slate-400">Warming up Velvet's new voice...</p>}
      {natural.state === "ready" && acting.state === "absent" && acting.error && (
        <div role="alert" className="flex flex-col gap-1 text-xs text-crimson">
          <p>Velvet's new voice is not available. {acting.error}</p>
          <button type="button" className="btn w-full" onClick={downloadNatural}>
            Try again
          </button>
        </div>
      )}
      {natural.state === "loading" && <p className="text-xs text-slate-400">Loading natural voices...</p>}
      {!usable && <p className="text-xs text-slate-500">No on-device voice is installed, so E.D.I.T.H. replies in text only.</p>}
      {usable && (
        <div className="flex items-center gap-1">
          <Menu
            label="E.D.I.T.H. voice"
            value={current}
            options={options}
            onPick={(voice) => {
              saveVoice(voice);
              setChosen(voice);
            }}
            className="btn min-w-0 flex-1 justify-between! px-2.5!"
          >
            <span className="min-w-0 truncate">{options.find((o) => o.value === current)?.label ?? "Choose a voice"}</span>
          </Menu>
          <button
            type="button"
            className="icon-btn"
            aria-label="Test voice"
            title="Test voice"
            onClick={() => void speak(getHud().persona === "TACTICAL" ? "All systems are online." : TEST_LINES[testLine++ % TEST_LINES.length]!)}
          >
            <Volume2 />
          </button>
        </div>
      )}
    </div>
  );
}

/** How long to wait before saying that a key never arrived. */
const NO_KEY_MS = 6000;

/** Shows the talk key and lets the operator press a new one. */
function TalkKeyRow() {
  const { keyName, setChoosing } = useSharedVoice().voice;
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => {
    if (!open) return;
    setChoosing(true);
    setNote("Press the key or combination to hold. Esc cancels.");
    const timer = setTimeout(
      () => setNote("No key has arrived yet. If you pressed one, Windows or another program uses it, so try a different one."),
      NO_KEY_MS,
    );
    const stop = captureTalkKey(
      (key) => {
        if (key) setTalkKey(key);
        setOpen(false);
      },
      (problem) => {
        clearTimeout(timer);
        setNote(problem);
      },
    );
    return () => {
      clearTimeout(timer);
      stop();
      setChoosing(false);
    };
  }, [open, setChoosing]);
  return (
    <div className="py-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-slate-400">Talk key</span>
        <button type="button" className="btn px-2.5! py-1! text-xs" aria-label={`Talk key: ${keyName}. Change it`} onClick={() => setOpen(!open)}>
          {open ? "Press a key" : keyName}
        </button>
      </div>
      {open && (
        <p role="status" className="mt-1 text-xs text-slate-400">
          {note}
        </p>
      )}
    </div>
  );
}

export function VoicePanel() {
  const { voice, autoSend, setAutoSend, spoken, setSpoken } = useSharedVoice();
  const talk = useTalkButton();
  const speaking = useHud((s) => s.speaking);
  const { support, state, interim, installing, meter } = voice;
  const ready = support?.state === "ready";
  const on = state !== "off";
  return (
    <div className="comms flex min-h-0 flex-col overflow-y-auto p-3" data-live={on || speaking}>
      <div className="flex items-center justify-between">
        <span role="status" className={`micro flex items-center gap-2 ${on || speaking ? "text-violet!" : ""}`}>
          <span className={`led ${on || speaking ? "led-live" : "opacity-50"}`} />
          {speaking ? "SPEAKING" : ready ? STATE_TEXT[state] : "UNAVAILABLE"}
        </span>
      </div>
      <Waveform meter={meter} speaking={speaking} />
      {interim && <p className="mb-2 text-optic">{interim}</p>}
      {support && support.state !== "ready" ? (
        <div role="alert" className="mt-1 border-l-2 border-amber/60 pl-2.5 text-xs leading-relaxed text-amber/90">
          <p>{support.message}</p>
          {support.state === "download" && (
            <button type="button" className="btn mt-2 w-full" disabled={installing} onClick={() => void voice.install()}>
              {installing ? "Downloading..." : "Download speech pack"}
            </button>
          )}
        </div>
      ) : (
        <button {...talk} className="talk mt-1 flex touch-none items-center justify-center gap-2.5 select-none">
          <Mic className="size-4" strokeWidth={1.75} />
          <span className="text-left">
            <span className="block text-[0.8125rem] leading-tight font-medium">{on ? "Listening" : "Hold to talk"}</span>
            <span className="block font-data text-[0.625rem] leading-tight text-ice-soft/80">{on ? "release when done" : `or hold ${voice.keyName}`}</span>
          </span>
        </button>
      )}
      <div className="mt-2.5">
        <VoiceSelect />
      </div>
      <div className="mt-2.5 border-t border-white/[0.06] pt-1.5">
        <Switch on={autoSend} onChange={setAutoSend} title="Sends spoken commands at once, without waiting for you to press send">
          Auto-send
        </Switch>
        <Switch on={spoken} onChange={setSpoken}>
          Speak replies
        </Switch>
        <TalkKeyRow />
      </div>
    </div>
  );
}
