import { Pending } from "../components/Panel";
import { toggle, useVault } from "./store";

export function DirectivesPanel() {
  const { vault, notice, connected } = useVault();
  if (!vault) return <Pending>Waiting for the vault.</Pending>;
  const { directives, schedule, problem, vaultPath } = vault;
  const done = directives.filter((d) => d.done).length;
  return (
    <div className="flex flex-col gap-2 text-sm leading-snug" title={vaultPath}>
      {notice && (
        <p role="alert" className="text-crimson">
          {notice}
        </p>
      )}
      {problem ? (
        <p role="alert" className="break-words text-amber">
          {problem}
        </p>
      ) : directives.length === 0 ? (
        <Pending>directives.md has no checklist yet. Add a line such as "- [ ] Check the logs".</Pending>
      ) : (
        <>
          <p className="font-data text-xs text-ice-soft">
            {done} of {directives.length} done
          </p>
          <ul className="flex flex-col gap-1">
            {directives.map((d) => (
              <li key={d.line}>
                <label className="flex cursor-pointer items-start gap-2 text-optic">
                  <input
                    type="checkbox"
                    className="mt-0.5 shrink-0 accent-ice"
                    checked={d.done}
                    disabled={!connected}
                    onChange={() => toggle(vault, d)}
                  />
                  <span className={`min-w-0 break-words ${d.done ? "text-optic/60 line-through" : ""}`}>{d.text}</span>
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
      {schedule.length > 0 && (
        <section aria-label="Schedule">
          <h3 className="font-bold text-ice-soft">Schedule</h3>
          <ul className="flex flex-col gap-1 text-optic/85">
            {schedule.map((entry, i) => (
              <li key={i} className="break-words">
                {entry}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
