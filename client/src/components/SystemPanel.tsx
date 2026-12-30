import { TIERS } from "@edith/shared/routing";
import { useHud } from "../lib/store";
import { Quirks } from "./Quirks";

const W = 100;
const H = 30;

function points(values: number[]): [number, number][] {
  // Scaled to its own range, but never to less than 20 points, so idle noise stays small.
  const low = Math.min(...values);
  const high = Math.max(...values);
  const mid = (low + high) / 2;
  const span = Math.max(20, high - low);
  return values.map((v, i) => [
    (i / Math.max(1, values.length - 1)) * W,
    H / 2 - ((v - mid) / span) * (H - 8),
  ]);
}

function Spark({ label, values, color }: { label: string; values: number[]; color: string }) {
  const now = values.at(-1);
  const line = points(values);
  const path = line.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`).join("");
  const end = line.at(-1);
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <p className="micro flex items-center gap-2">
          <span className="led scale-75" style={{ color }} />
          {label}
        </p>
        <p className="hero text-[1.625rem] leading-none font-medium! tabular-nums">
          {now === undefined ? <span className="text-slate-600">--</span> : Math.round(now)}
          {now !== undefined && <span className="ml-0.5 text-xs text-slate-500">%</span>}
        </p>
      </div>
      <div className="relative mt-1.5 mr-1 h-[clamp(1.25rem,calc((100vh-52rem)*0.22),4rem)]" aria-hidden>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="size-full overflow-visible" style={{ color }}>
          <defs>
            <linearGradient id={`fill-${label}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="currentColor" stopOpacity="0.22" />
              <stop offset="1" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
          </defs>
          {line.length > 1 && (
            <>
              <path d={`${path}L${W} ${H}L${line[0]![0]} ${H}Z`} fill={`url(#fill-${label})`} />
              <path d={path} fill="none" stroke="currentColor" strokeWidth="1.25" vectorEffect="non-scaling-stroke" />
            </>
          )}
        </svg>
        {end && (
          <span
            className="led absolute right-0 translate-x-1/2 -translate-y-1/2 transition-[top] duration-500"
            style={{ top: `${(end[1] / H) * 100}%`, color }}
          />
        )}
      </div>
    </div>
  );
}

const rate = (bytes: number | null | undefined) => {
  if (typeof bytes !== "number") return "--";
  const kb = bytes / 1024;
  return kb < 1000 ? `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB/s` : `${(kb / 1024).toFixed(1)} MB/s`;
};

/** Which model answers, and how hard this computer is working. */
export function SystemPanel() {
  const route = useHud((s) => s.route);
  const local = useHud((s) => s.local);
  const pick = useHud((s) => s.pick);
  const { cpu, ram } = useHud((s) => s.history);
  const t = useHud((s) => s.telemetry);
  return (
    <div className="flex flex-col gap-3.5">
      <div title={local ? undefined : route?.reason}>
        <p className="hero truncate text-[0.9375rem] leading-tight tracking-[0.04em]">
          <span className="text-ice">{local || pick ? "MANUAL" : "AUTO"}</span>
          <span className="mx-1.5 text-slate-600">//</span>
          {local ? "LOCAL MODEL" : route ? TIERS[route.tier].badge.replace(/[[\]]/g, "") : pick ? TIERS[pick].pick : "STANDBY"}
        </p>
        <p className="meta mt-1 truncate">
          {local ? "Runs on this computer" : route ? route.reason : pick ? "Chosen by you for the next command" : "Picks a model for each command"}
        </p>
      </div>
      <Spark label="CPU" values={cpu} color="var(--color-ice)" />
      <Spark label="RAM" values={ram} color="var(--color-violet)" />
      <p className="meta flex justify-between">
        <span>
          <span className="mr-1.5 text-teal">↓</span>
          {rate(t?.netDown)}
        </span>
        <span>
          <span className="mr-1.5 text-ice">↑</span>
          {rate(t?.netUp)}
        </span>
      </p>
      <Quirks />
    </div>
  );
}
