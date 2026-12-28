import { useEffect, useState } from "react";
import Counter from "@/components/reactbits/Counter";
import DecryptedText from "@/components/reactbits/DecryptedText";
import { Globe2, MonitorUp, ScanFace } from "lucide-react";
import { glassOpacity, pillOf, setHud, setOpacity, useHud, type Mode, type Pill } from "../lib/store";

const PILL_COLOR: Record<Pill, string> = {
  CONNECTING: "text-ice-soft/70",
  OFFLINE: "text-amber",
  ONLINE: "text-ice",
  LISTENING: "text-optic",
  ANALYZING: "text-ice-soft",
  EXECUTING: "text-optic",
  SPEAKING: "text-optic",
  ERROR: "text-crimson",
};

const MODES: { id: Mode; label: string; icon: typeof Globe2; ready: boolean }[] = [
  { id: "orbital", label: "ORBITAL HUD", icon: Globe2, ready: true },
  { id: "ar", label: "AR VISION", icon: ScanFace, ready: false },
  { id: "screen", label: "SCREEN INTEL", icon: MonitorUp, ready: false },
];

function Reading({ label, value, title }: { label: string; value: number | null | undefined; title?: string }) {
  return (
    <div className="flex flex-col leading-none" title={title ?? (value === null ? `${label} not reported by this machine` : label)}>
      <span className="text-xs font-semibold text-ice-soft">{label}</span>
      <span className={`mt-1 font-data text-[13px] tabular-nums ${typeof value === "number" ? "" : "text-ice-soft/60"}`}>
        {/* undefined: nothing received yet. null: this machine cannot report it. */}
        {typeof value === "number" ? (
          <Counter value={Math.round(value)} suffix="%" fontSize={13} fontWeight={400} motionBlur={false} />
        ) : value === null ? (
          "N/A"
        ) : (
          "--"
        )}
      </span>
    </div>
  );
}

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <time className="font-data text-[15px] tabular-nums" dateTime={now.toISOString()}>
      {now.toLocaleTimeString([], { hour12: false })}
    </time>
  );
}

export function TopBar() {
  const pill = useHud(pillOf);
  const mode = useHud((s) => s.mode);
  const opacity = useHud(glassOpacity);
  const t = useHud((s) => s.telemetry);
  const live = pill === "LISTENING" || pill === "ANALYZING" || pill === "EXECUTING" || pill === "SPEAKING";

  return (
    <header className="glass grid shrink-0 grid-cols-[1fr_auto_1fr] max-sm:grid-cols-2 items-center gap-4 px-5 py-2">
      <span key={pill} className="sweep" aria-hidden />
      <div className="flex min-w-0 items-center gap-4">
        <h1 className="text-2xl leading-none font-bold tracking-wider">E.D.I.T.H.</h1>
        <div className={`flex items-center gap-2 font-data text-xs font-medium ${PILL_COLOR[pill]}`} role="status">
          <span className={`led ${live ? "led-live" : ""}`} />
          <DecryptedText key={pill} text={pill} animateOn="view" speed={35} maxIterations={9} characters="ABCDEFGHIKLNORSTVXZ01/" />
        </div>
      </div>

      <nav className="flex max-sm:hidden" aria-label="HUD mode">
        {MODES.map(({ id, label, icon: Icon, ready }) => (
          <button
            key={id}
            disabled={!ready}
            aria-pressed={mode === id}
            aria-label={label}
            title={ready ? label : `${label} is not built yet`}
            onClick={() => setHud({ mode: id })}
            className={`flex items-center gap-2 border-b px-3 py-1.5 text-[15px] font-semibold whitespace-nowrap ${
              mode === id
                ? "border-ice text-optic"
                : "border-transparent text-ice-soft enabled:hover:text-optic disabled:cursor-not-allowed disabled:text-ice-soft/45"
            }`}
          >
            <Icon size={16} strokeWidth={1.5} />
            <span className="max-xl:hidden">{label}</span>
          </button>
        ))}
      </nav>

      <div className="flex items-center justify-end gap-4">
        <div className="flex gap-3.5 max-md:hidden">
          <Reading label="CPU" value={t?.cpu} />
          <Reading label="GPU" value={t?.gpu} />
          <Reading label="RAM" value={t?.ram} />
          <Reading label={t?.charging ? "BAT +" : "BAT"} value={t?.battery} title={t?.charging ? "Battery, charging" : undefined} />
        </div>
        <Clock />
        <label className="flex items-center gap-2 text-xs font-semibold text-ice-soft max-lg:hidden">
          GLASS
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={opacity}
            onChange={(e) => setOpacity(Number(e.target.value))}
            className="h-1 w-20 accent-ice"
            aria-label="HUD glass opacity"
          />
        </label>
      </div>
    </header>
  );
}
