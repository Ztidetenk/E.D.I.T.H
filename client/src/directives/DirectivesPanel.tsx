import { useEffect, useState } from "react";
import { Pending } from "../components/Panel";
import { toggle, useVault } from "./store";

/** The checklist in the vault's directives.md. */
export function DirectivesPanel() {
  const { vault, notice, connected } = useVault();
  if (!vault) return <Pending>Waiting for the vault.</Pending>;
  const { directives, problem, vaultPath } = vault;
  return (
    <div className="flex flex-col gap-1" title={vaultPath}>
      {notice && (
        <p role="alert" className="text-xs text-crimson">
          {notice}
        </p>
      )}
      {problem ? (
        <p role="alert" className="text-xs break-words text-amber">
          {problem}
        </p>
      ) : directives.length === 0 ? (
        <Pending>directives.md has no checklist yet. Add a line such as "- [ ] Check the logs".</Pending>
      ) : (
        <ul className="flex flex-col">
          {directives.map((d) => (
            <li key={d.line}>
              <button
                type="button"
                role="checkbox"
                aria-checked={d.done}
                disabled={!connected}
                onClick={() => toggle(vault, d)}
                className="flex w-full items-start gap-2.5 py-1.5 text-left transition-colors enabled:hover:text-optic"
              >
                <span className="tickbox" aria-hidden />
                <span className={`min-w-0 leading-snug break-words transition-colors ${d.done ? "text-slate-600 line-through" : ""}`}>
                  {d.text}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const minutes = (entry: string): number | null => {
  const time = /^(\d{1,2}):(\d{2})\b/.exec(entry);
  return time ? Number(time[1]) * 60 + Number(time[2]) : null;
};

/** The vault's schedule.md, with the next entry of today lit. */
export function SchedulePanel() {
  const { vault } = useVault();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  if (!vault) return null;
  const at = now.getHours() * 60 + now.getMinutes();
  const next = vault.schedule.findIndex((entry) => (minutes(entry) ?? -1) >= at);
  return (
    <ul className="flex flex-col gap-1.5">
      {vault.schedule.map((entry, i) => {
        const timed = minutes(entry) !== null;
        const [time, ...rest] = entry.split(" ");
        return (
          <li key={i} className={`flex gap-3 leading-snug ${i === next ? "text-optic" : "text-slate-500"}`}>
            {timed && (
              <span className={`shrink-0 font-data text-[0.6875rem] leading-[1.15rem] ${i === next ? "text-ice" : ""}`}>{time}</span>
            )}
            <span className="min-w-0 break-words">{timed ? rest.join(" ") : entry}</span>
          </li>
        );
      })}
    </ul>
  );
}
