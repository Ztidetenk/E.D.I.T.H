import { useCallback, useEffect, useRef, useState } from "react";
import { useHud } from "../lib/store";
import { Decrypt } from "./ui";

const BOOT_MS = 1600;
const FADE_MS = 450;
const SIZE = 1000;

/** Each ring is painted once with its glow, and only turned after that, so the lens stays smooth. */
type Paint = (g: CanvasRenderingContext2D) => void;

const arc = (g: CanvasRenderingContext2D, r: number, from: number, to: number) => {
  g.beginPath();
  g.arc(0, 0, r, from, to);
  g.stroke();
};
const TURN = Math.PI * 2;

function ticks(g: CanvasRenderingContext2D, count: number, inner: number, outer: number, long: number, every: number) {
  for (let i = 0; i < count; i++) {
    const a = (i / count) * TURN;
    const major = i % every === 0;
    g.globalAlpha = major ? 0.95 : 0.4;
    g.lineWidth = major ? 2 : 1.2;
    const end = major ? long : outer;
    g.beginPath();
    g.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
    g.lineTo(Math.cos(a) * end, Math.sin(a) * end);
    g.stroke();
  }
  g.globalAlpha = 1;
}

const outerRing: Paint = (g) => {
  ticks(g, 360, 462, 470, 480, 10);
  g.lineWidth = 1;
  g.globalAlpha = 0.35;
  arc(g, 452, 0, TURN);
  g.globalAlpha = 1;
  g.lineWidth = 2.5;
  for (const at of [0, 1, 2, 3]) arc(g, 490, (at / 4) * TURN + 0.12, (at / 4) * TURN + 0.5);
  g.font = "13px 'JetBrains Mono', monospace";
  g.textAlign = "center";
  g.globalAlpha = 0.7;
  for (let d = 0; d < 360; d += 30) {
    g.save();
    g.rotate((d / 360) * TURN);
    g.fillText(String(d).padStart(3, "0"), 0, -432);
    g.restore();
  }
};
const middleRing: Paint = (g) => {
  g.lineWidth = 1.2;
  g.globalAlpha = 0.5;
  arc(g, 392, 0, TURN);
  g.globalAlpha = 1;
  g.lineWidth = 7;
  g.strokeStyle = "rgb(56 189 248 / 0.55)";
  for (const [from, to] of [[0.1, 0.9], [1.3, 1.5], [2.2, 3.4], [4.1, 4.3], [4.7, 5.8]] as const) arc(g, 376, from, to);
  g.strokeStyle = "#7dd3fc";
  ticks(g, 120, 344, 352, 360, 5);
};
const innerRing: Paint = (g) => {
  g.lineWidth = 1.5;
  arc(g, 262, 0, TURN);
  g.globalAlpha = 0.5;
  arc(g, 272, 0.4, 2.6);
  arc(g, 272, 3.5, 5.7);
  g.globalAlpha = 1;
  ticks(g, 72, 276, 284, 294, 6);
};

/** A real iris: hundreds of fine fibres around a dark pupil with a burning rim. */
const iris: Paint = (g) => {
  g.shadowBlur = 0;
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  g.globalCompositeOperation = "lighter";
  for (let i = 0; i < 900; i++) {
    const a = random() * TURN;
    const from = 92 + random() * 26;
    const to = 150 + random() * 92;
    const bend = (random() - 0.5) * 0.12;
    const shade = random();
    g.strokeStyle = shade > 0.9 ? "#e0f2fe" : shade > 0.6 ? "#2dd4bf" : "#38bdf8";
    g.globalAlpha = 0.08 + random() * 0.3;
    g.lineWidth = 0.7 + random() * 1.6;
    g.beginPath();
    g.moveTo(Math.cos(a) * from, Math.sin(a) * from);
    const mid = (from + to) / 2;
    g.quadraticCurveTo(Math.cos(a + bend) * mid, Math.sin(a + bend) * mid, Math.cos(a) * to, Math.sin(a) * to);
    g.stroke();
  }
  g.globalAlpha = 1;
  const rim = g.createRadialGradient(0, 0, 70, 0, 0, 170);
  rim.addColorStop(0, "rgb(56 189 248 / 0)");
  rim.addColorStop(0.22, "rgb(186 230 253 / 0.75)");
  rim.addColorStop(0.32, "rgb(56 189 248 / 0.35)");
  rim.addColorStop(1, "rgb(56 189 248 / 0)");
  g.fillStyle = rim;
  g.fillRect(-250, -250, 500, 500);
};

function Ring({ paint, className }: { paint: Paint; className: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const g = ref.current!.getContext("2d")!;
    g.setTransform(1, 0, 0, 1, SIZE / 2, SIZE / 2);
    g.clearRect(-SIZE / 2, -SIZE / 2, SIZE, SIZE);
    g.save();
    g.strokeStyle = g.fillStyle = "#7dd3fc";
    g.shadowColor = "#38bdf8";
    g.shadowBlur = 14;
    paint(g);
    g.restore();
  }, [paint]);
  return <canvas ref={ref} width={SIZE} height={SIZE} className={className} />;
}

/** The lens waking up. It uncovers the HUD, then fades away over it. */
export function BootCalibration({ onDone }: { onDone: () => void }) {
  const operator = useHud((s) => s.operator);
  const linked = useHud((s) => s.link === "open");
  const [phase, setPhase] = useState<"scan" | "accepted" | "leaving" | "gone">("scan");

  const skip = useCallback(() => {
    onDone();
    setPhase("gone");
  }, [onDone]);

  useEffect(() => {
    if (phase === "gone") return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && skip();
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [phase, skip]);

  useEffect(() => {
    const at = (ms: number, run: () => void) => setTimeout(run, ms);
    const timers = [
      at(BOOT_MS * 0.4, () => setPhase((p) => (p === "scan" ? "accepted" : p))),
      at(BOOT_MS, () => {
        onDone();
        setPhase((p) => (p === "gone" ? p : "leaving"));
      }),
      at(BOOT_MS + FADE_MS, () => setPhase("gone")),
    ];
    return () => timers.forEach(clearTimeout);
  }, [onDone]);

  if (phase === "gone") return null;
  const accepted = phase !== "scan";
  return (
    <div
      onClick={skip}
      data-leaving={phase === "leaving"}
      className="boot fixed inset-0 z-50 flex cursor-pointer flex-col items-center justify-center gap-[4vh] overflow-hidden"
    >
      <div className="lens" aria-hidden>
        <div className="lens-pulse" />
        <div className="lens-sweep" />
        <Ring paint={outerRing} className="lens-a" />
        <Ring paint={middleRing} className="lens-b" />
        <Ring paint={innerRing} className="lens-a" />
        <Ring paint={iris} className="lens-c" />
        <Telemetry side="right-[calc(100%+1.5rem)]! left-auto! text-right" lines={["SYS.AUTH: 99.8%", "IRIS.MAP: 900 PT"]} />
        <Telemetry side="left-[calc(100%+1.5rem)]! right-auto! text-left" lines={["LENS.SYNC: OK", "FOV: 104.0 DEG"]} />
      </div>
      <div className="flex h-24 flex-col items-center gap-2.5 text-center" role="status">
        <p className="hero text-lg font-medium! tracking-[0.24em]">
          {accepted ? (
            <Decrypt text="RETINAL & BIOMETRIC SCAN // ACCEPTED" speed={18} steps={6} />
          ) : (
            <Decrypt text="RETINAL & BIOMETRIC SCAN" speed={18} steps={6} />
          )}
        </p>
        {accepted && (
          <>
            <p className="micro boot-line text-ice-soft!">
              {/* Only claims the link once the HUD server has answered. */}
              <Decrypt text={`STARK GLOBAL NETWORK // ${linked ? "LINKED" : "LINKING"}`} speed={18} steps={7} />
            </p>
            <p className="boot-line text-sm text-slate-400" style={{ animationDelay: "0.12s" }}>
              Welcome back, {operator}.
            </p>
          </>
        )}
      </div>
      <p className="micro absolute bottom-7 text-slate-600!">Esc or click to skip</p>
    </div>
  );
}

/** Decoration for the sequence, as in the films. None of it is measured. */
function Telemetry({ side, lines }: { side: string; lines: string[] }) {
  return (
    <div className={`micro top-1/2! bottom-auto! h-auto! w-48! -translate-y-1/2 text-slate-400! max-md:hidden ${side}`}>
      {lines.map((line) => (
        <p key={line} className="py-1">
          <Decrypt text={line} speed={20} steps={9} />
        </p>
      ))}
    </div>
  );
}
