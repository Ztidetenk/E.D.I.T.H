import { motion } from "motion/react";
import { Briefcase, Contrast, Crosshair, Gauge, Globe2, MonitorUp, ScanFace, Sparkles, Waves } from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";
import Counter from "@/components/reactbits/Counter";
import { setPersona } from "../lib/link";
import { flip, glassOpacity, pillOf, setHud, setOpacity, useHud, type Mode, type Pill } from "../lib/store";
import { AllowedControl } from "../gate";
import { MindControl } from "../mind";
import { Decrypt, Popover } from "./ui";

export const PILL_COLOR: Record<Pill, string> = {
  CONNECTING: "text-slate-400",
  OFFLINE: "text-amber",
  ONLINE: "text-ice",
  LISTENING: "text-violet",
  ANALYZING: "text-teal",
  EXECUTING: "text-teal",
  SPEAKING: "text-optic",
  ERROR: "text-crimson",
};

const MODES: { id: Mode; label: string; icon: typeof Globe2 }[] = [
  { id: "orbital", label: "ORBITAL HUD", icon: Globe2 },
  { id: "ar", label: "AR VISION", icon: ScanFace },
  { id: "screen", label: "SCREEN INTEL", icon: MonitorUp },
];

function Reading({ label, value, color, title }: { label: string; value: number | null | undefined; color: string; title?: string }) {
  const known = typeof value === "number";
  // A high load turns amber. For the battery it is the other way round.
  const strained = known && (label === "BAT" ? value < 20 : value > 85);
  return (
    <div className="w-12" title={title ?? (value === null ? `${label} not reported by this machine` : label)}>
      <div className="flex items-baseline justify-between gap-1">
        <span className="micro text-[0.5625rem]! tracking-[0.1em]!">{label}</span>
        <span className={`font-data text-[0.6875rem] tabular-nums ${known ? "text-optic" : "text-slate-600"}`}>
          {/* undefined: nothing received yet. null: this machine cannot report it. */}
          {known ? (
            <Counter value={Math.round(value)} fontSize={rem(11)} fontWeight={400} motionBlur={false} />
          ) : value === null ? (
            "N/A"
          ) : (
            "--"
          )}
        </span>
      </div>
      <div className="mt-1 h-0.5 overflow-hidden rounded-full bg-white/[0.07]" aria-hidden>
        <div
          className="h-full origin-left rounded-full transition-transform duration-700"
          style={{
            transform: `scaleX(${known ? value / 100 : 0})`,
            background: strained ? "var(--color-amber)" : color,
            boxShadow: `0 0 6px ${strained ? "var(--color-amber)" : color}`,
          }}
        />
      </div>
    </div>
  );
}

/** Pixels for a size given at the 16px base, for the few parts that cannot take rem. */
export const rem = (px: number) =>
  Math.round((px / 16) * parseFloat(getComputedStyle(document.documentElement).fontSize));

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const [h, m, s] = now.toLocaleTimeString("en-GB", { hour12: false }).split(":");
  return (
    <time className="font-data text-lg leading-none text-optic tabular-nums" dateTime={now.toISOString()}>
      {h}:{m}
      <span className="sec text-xs">:{s}</span>
    </time>
  );
}

function GlassControl() {
  const opacity = useHud(glassOpacity);
  return (
    <Popover label="Glass opacity" icon={Contrast} className="w-52 px-3.5 py-3">
      <p className="mb-1.5 flex justify-between">
        <span className="micro">Glass</span>
        <span className="meta">{Math.round(opacity * 100)}%</span>
      </p>
      <input
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={opacity}
        onChange={(e) => setOpacity(Number(e.target.value))}
        className="slider"
        style={{ "--at": `${opacity * 100}%` } as CSSProperties}
        aria-label="HUD glass opacity"
      />
    </Popover>
  );
}

/** One press puts her in serious mode, for when somebody else can see the screen. */
function PersonaToggle() {
  const lively = useHud((s) => s.persona === "LIVELY");
  return (
    <button
      type="button"
      role="switch"
      aria-checked={lively}
      aria-label="Emotions"
      title={lively ? "Her moods, teasing and pet names are on. Click to turn them off, for example around other people." : "Neutral words, voice and colours, safe around other people. Click to bring her emotions back."}
      onClick={() => setPersona(lively ? "TACTICAL" : "LIVELY")}
      className="btn min-h-0! gap-2! rounded-md! px-2.5! py-1! font-data text-[0.625rem]! tracking-[0.14em] max-2xl:gap-1! max-2xl:px-2! max-2xl:tracking-[0.04em]"
    >
      {lively ? <Sparkles className="size-3 text-ice-soft max-2xl:hidden" /> : <Briefcase className="size-3 text-slate-400 max-2xl:hidden" />}
      <span className="text-slate-500">EMOTIONS:</span>
      <Decrypt text={lively ? "ON" : "OFF"} />
    </button>
  );
}

export function TopBar() {
  const pill = useHud(pillOf);
  const mode = useHud((s) => s.mode);
  const t = useHud((s) => s.telemetry);
  const cursor = useHud((s) => s.cursor);
  const lowMotion = useHud((s) => s.lowMotion);
  const fps = useHud((s) => s.fps);
  const live = pill === "LISTENING" || pill === "ANALYZING" || pill === "EXECUTING" || pill === "SPEAKING";

  return (
    <header className="topbar z-30 grid h-14 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-6 px-7 max-sm:grid-cols-[1fr_auto] max-sm:px-4">
      <div className="flex min-w-0 items-center gap-5">
        <h1 className="hero flex items-baseline gap-2 text-xl leading-none font-bold tracking-[0.2em]">
          E.D.I.T.H.
          <span className="font-data text-[0.625rem] font-normal tracking-[0.1em] whitespace-nowrap text-slate-500 [text-shadow:none] max-[90rem]:hidden">/ V2</span>
        </h1>
        <div className={`flex items-center gap-2 ${PILL_COLOR[pill]}`} role="status">
          <span className={`led ${live ? "led-live" : ""}`} />
          <span className="micro text-current!">
            <Decrypt text={pill} />
          </span>
        </div>
        <PersonaToggle />
      </div>

      <nav
        className="flex rounded-xl border border-white/[0.06] bg-black/35 p-1 shadow-[inset_0_1px_0_rgb(255_255_255/0.04)] backdrop-blur-md max-sm:hidden"
        aria-label="HUD mode"
      >
        {MODES.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={mode === id}
            aria-label={label}
            title={label}
            onClick={() => setHud({ mode: id })}
            className={`relative flex items-center gap-2 rounded-lg px-4 py-1.5 font-data text-[0.6875rem] font-medium tracking-[0.12em] whitespace-nowrap transition-colors ${
              mode === id ? "text-slate-950" : "text-slate-400 hover:text-optic"
            }`}
          >
            {mode === id && (
              <motion.span
                layoutId="mode"
                transition={{ type: "spring", bounce: 0.18, duration: 0.5 }}
                className="absolute inset-0 rounded-lg bg-linear-to-b from-white to-sky-100 shadow-[0_0_1.5rem_rgb(56_189_248/0.45)]"
              />
            )}
            <Icon className="relative size-3.5" strokeWidth={1.75} />
            <span className="relative max-[86rem]:hidden">{label}</span>
          </button>
        ))}
      </nav>

      <div className="flex items-center justify-end gap-5">
        <div className="flex gap-4 max-lg:hidden">
          <Reading label="CPU" value={t?.cpu} color="var(--color-ice)" />
          <Reading label="GPU" value={t?.gpu} color="var(--color-teal)" />
          <Reading label="RAM" value={t?.ram} color="var(--color-violet)" />
          <Reading label="BAT" value={t?.battery} color="#e0f2fe" title={t?.charging ? "Battery, charging" : undefined} />
        </div>
        <Clock />
        <div className="flex gap-0.5 max-md:hidden">
          <button
            type="button"
            className="icon-btn"
            aria-pressed={cursor}
            aria-label="HUD cursor"
            title={cursor ? "HUD cursor on" : "HUD cursor off"}
            onClick={() => flip("cursor")}
          >
            <Crosshair />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-pressed={lowMotion}
            aria-label="Low motion"
            title={lowMotion ? "Low motion on" : "Low motion off"}
            onClick={() => flip("lowMotion")}
          >
            <Waves />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-pressed={fps}
            aria-label="Frame rate"
            title={fps ? "Hide frame rate" : "Show frame rate"}
            onClick={() => flip("fps")}
          >
            <Gauge />
          </button>
          <MindControl />
          <AllowedControl />
          <GlassControl />
        </div>
      </div>
    </header>
  );
}
