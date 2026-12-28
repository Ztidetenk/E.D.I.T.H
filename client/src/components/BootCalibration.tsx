import { useEffect, useState } from "react";
import { useHud } from "../lib/store";

/** GUESS: 1.8s from Edith.md 0.3. The project goal says 1.5s. */
const BOOT_MS = 1800;

export function BootCalibration({ onDone }: { onDone: () => void }) {
  const operator = useHud((s) => s.operator);
  const [accepted, setAccepted] = useState(false);

  useEffect(() => {
    const swap = setTimeout(() => setAccepted(true), BOOT_MS * 0.4);
    const end = setTimeout(onDone, BOOT_MS);
    const key = (e: KeyboardEvent) => e.key === "Escape" && onDone();
    addEventListener("keydown", key);
    return () => {
      clearTimeout(swap);
      clearTimeout(end);
      removeEventListener("keydown", key);
    };
  }, [onDone]);

  return (
    <div
      onClick={onDone}
      className="fixed inset-0 z-50 flex cursor-pointer flex-col items-center justify-center gap-8 bg-lens px-6"
    >
      <svg viewBox="-110 -110 220 220" className="w-[min(46vh,70vw)] text-ice" fill="none" stroke="currentColor">
        <g className="iris-spin">
          <circle r="96" strokeWidth="1" strokeDasharray="1.5 5.04" />
          <circle r="84" strokeWidth="1.5" strokeDasharray="92 40" />
        </g>
        <g className="iris-spin-back">
          <circle r="66" strokeWidth="1" strokeDasharray="30 8 4 8" />
          {Array.from({ length: 48 }, (_, i) => (
            <line key={i} y1="-34" y2={i % 3 ? "-50" : "-58"} strokeWidth="0.8" transform={`rotate(${i * 7.5})`} />
          ))}
        </g>
        <g className="iris-lock">
          <circle r="28" strokeWidth="1.5" />
          <path d="M-104-78v-26h26M104-78v-26h-26M-104 78v26h26M104 78v26h-26" strokeWidth="1.5" />
        </g>
        {accepted && <circle r="9" fill="#F0F9FF" stroke="none" />}
      </svg>
      <div className="h-28 max-w-2xl text-center text-xl leading-snug sm:text-2xl" role="status">
        {accepted ? (
          <p key="ok" className="boot-line">
            Retinal and biometric scan accepted. Hello, {operator}. I am E.D.I.T.H., Tony Stark's augmented-reality
            security and defense system.
          </p>
        ) : (
          <p key="scan" className="boot-line text-ice-soft">
            Stand by for retinal and biometric scan...
          </p>
        )}
      </div>
      <p className="absolute bottom-6 text-sm text-ice-soft/80">Press Esc or click to skip</p>
    </div>
  );
}
