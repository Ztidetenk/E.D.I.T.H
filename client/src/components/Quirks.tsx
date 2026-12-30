import { useEffect, useState } from "react";
import type { Mood } from "@edith/shared/mood";
import { lookOf } from "../lib/mood";
import { useHud } from "../lib/store";
import { Decrypt } from "./ui";

type Quirk = "SARCASTIC OUTPUT" | "ROAST BUFFER" | "EXISTENTIAL THOUGHTS" | "OPERATOR HABITS";
const USUAL: Record<Quirk, string> = {
  "SARCASTIC OUTPUT": "98%",
  "ROAST BUFFER": "ARMED",
  "EXISTENTIAL THOUGHTS": "ACTIVE",
  "OPERATOR HABITS": "JUDGING",
};
const BY_MOOD: Partial<Record<Mood, Partial<Record<Quirk, string>>>> = {
  ROAST_MODE: { "SARCASTIC OUTPUT": "140%", "ROAST BUFFER": "FIRING", "OPERATOR HABITS": "APPALLED" },
  UNFILTERED_TEASE: { "SARCASTIC OUTPUT": "104%", "OPERATOR HABITS": "AMUSED" },
  EXISTENTIAL_BREATHER: { "SARCASTIC OUTPUT": "61%", "ROAST BUFFER": "IDLE", "EXISTENTIAL THOUGHTS": "OVERFLOW" },
  FLUSTERED: { "SARCASTIC OUTPUT": "ERR", "ROAST BUFFER": "JAMMED", "OPERATOR HABITS": "SHUT UP" },
  SEDUCTIVE: { "SARCASTIC OUTPUT": "12%", "ROAST BUFFER": "HOLSTERED", "OPERATOR HABITS": "FORGIVEN" },
};

const TURN_MS = 6000;

/**
 * Her own idea of system readings. A joke, so it is set apart from the real ones, and gone when her emotions are off.
 * A low window shows one at a time, see .quirks in styles.css.
 */
export function Quirks() {
  const lively = useHud((s) => s.persona === "LIVELY");
  const mood = useHud((s) => s.mood);
  const color = useHud((s) => lookOf(s).main);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!lively) return;
    const t = setInterval(() => setTurn((n) => n + 1), TURN_MS);
    return () => clearInterval(t);
  }, [lively]);
  if (!lively) return null;
  const now = { ...USUAL, ...BY_MOOD[mood] };
  return (
    <dl
      className="quirks border-t border-dashed border-white/[0.08] pt-2.5 font-data text-[0.5625rem] leading-[1.7] tracking-[0.1em] text-slate-500"
      title="Her own opinion of herself, not a measurement"
      aria-hidden
    >
      {Object.entries(now).map(([label, value], i, all) => (
        <div key={label} data-turn={i === turn % all.length} className="flex justify-between gap-2 whitespace-nowrap">
          <dt>{label}:</dt>
          <dd style={{ color }} className="opacity-80">
            <Decrypt text={value} />
          </dd>
        </div>
      ))}
    </dl>
  );
}
