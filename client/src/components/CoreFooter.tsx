import { TIERS } from "@edith/shared/routing";
import type { CSSProperties } from "react";
import { lookOf } from "../lib/mood";
import { flip, pillOf, prefersStill, useHud, type Pill } from "../lib/store";
import { CharacterMenu, FormSwitch, MovesMenu } from "../avatar";
import { Decrypt } from "./ui";

const STATES: { label: string; on: Pill[] }[] = [
  { label: "Idle", on: ["ONLINE"] },
  { label: "Listening", on: ["LISTENING"] },
  { label: "Working", on: ["ANALYZING", "EXECUTING"] },
  { label: "Speaking", on: ["SPEAKING"] },
];

/** The name under the core, the model that answered, and what E.D.I.T.H. is doing. */
export function CoreFooter() {
  const pill = useHud(pillOf);
  const route = useHud((s) => s.route);
  const local = useHud((s) => s.local);
  const still = useHud((s) => s.lowMotion);
  const auto = useHud((s) => s.pick === null && !s.local);
  const mood = useHud((s) => (s.persona === "LIVELY" ? s.mood : null));
  const reason = useHud((s) => s.moodReason);
  const light = useHud((s) => lookOf(s).main);
  return (
    <div className="pointer-events-none flex flex-col items-center text-center">
      <div className="mb-3 flex items-center gap-2">
        {mood && (
          <p
            className="mood-pill pointer-events-auto flex items-center gap-2 px-3 py-1 font-data text-[0.625rem] tracking-[0.18em]"
            style={{ "--light": light } as CSSProperties}
            title={reason}
          >
            <span className="led" aria-hidden />
            <span>
              MOOD <span className="opacity-50">//</span> <Decrypt text={mood} />
            </span>
          </p>
        )}
        <FormSwitch />
        <CharacterMenu />
        <MovesMenu />
      </div>
      <p className="hero pl-[0.42em] text-[2.375rem] leading-none font-medium! tracking-[0.42em]" aria-hidden>
        E.D.I.T.H.
      </p>
      <p className="micro mt-3" title={local ? undefined : route?.reason}>
        Stark AR core <span className="mx-1 text-slate-600">//</span> Route:{" "}
        <span className="text-ice-soft">
          <Decrypt text={local ? "LOCAL" : route ? TIERS[route.tier].badge : "AUTO"} />
        </span>
      </p>
      <ul className="mt-3 flex items-center gap-1" aria-label="State">
        {[...STATES.map((s) => ({ label: s.label, on: s.on.includes(pill) })), { label: "Auto", on: auto }].map(({ label, on }, i) => (
          <li key={label} className={i === STATES.length ? "ml-1 border-l border-white/[0.08] pl-2" : ""}>
            <span
              aria-current={on || undefined}
              title={label === "Auto" ? (on ? "E.D.I.T.H. picks the model for each command" : "You picked the model") : undefined}
              className={`block rounded-md border px-2.5 py-1 font-data text-[0.6875rem] transition-colors duration-300 ${
                on
                  ? "border-sky-400/30 bg-sky-400/12 text-optic shadow-[0_0_1rem_rgb(56_189_248/0.2)]"
                  : "border-transparent text-slate-500"
              }`}
            >
              {label}
            </span>
          </li>
        ))}
      </ul>
      {still && (
        // Said outright, because a core that stands still otherwise looks broken.
        <p className="pointer-events-auto mt-3 flex items-center gap-3 text-xs text-slate-400" role="status">
          {prefersStill ? "Motion is off because your system asks for less animation." : "Motion is off."}
          <button type="button" className="btn" onClick={() => flip("lowMotion")}>
            Turn motion on
          </button>
        </p>
      )}
    </div>
  );
}
