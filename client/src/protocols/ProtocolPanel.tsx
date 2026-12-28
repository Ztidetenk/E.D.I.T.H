import { Play, ShieldAlert, Square } from "lucide-react";
import type { ProtocolInfo } from "@edith/shared/protocols";
import { Pending } from "../components/Panel";
import { canCommand, useHud } from "../lib/store";
import { stopProtocol, trigger, useProtocols } from "./store";

function details({ description, steps, requireConfirmation }: ProtocolInfo): string {
  return [description, ...steps.map((s, i) => `${i + 1}. ${s}`), ...(requireConfirmation ? ["Asks before it starts."] : [])]
    .filter(Boolean)
    .join("\n");
}

export function ProtocolPanel() {
  const { protocols, problems, active, notice, connected } = useProtocols();
  const brainReady = useHud(canCommand);
  return (
    <div className="flex flex-col gap-2 text-sm">
      {notice && (
        <p role={notice.failed ? "alert" : "status"} className={`break-words ${notice.failed ? "text-crimson" : "text-ice-soft"}`}>
          {notice.text}
        </p>
      )}
      <ul className="flex flex-col gap-1">
        {protocols.map((p) => {
          const current = active?.id === p.id;
          return (
            <li key={p.id} className="flex gap-1">
              <button
                type="button"
                title={details(p)}
                disabled={!connected || active !== null || (p.usesBrain && !brainReady)}
                onClick={() => trigger(p.id)}
                className={`flex min-w-0 flex-1 items-center gap-2 border px-2 py-1.5 text-left text-optic enabled:hover:bg-ice/15 ${
                  current ? "border-ice" : "border-ice/20 disabled:opacity-40"
                }`}
              >
                <Play size={14} strokeWidth={1.5} className="shrink-0 text-ice" />
                <span className="min-w-0 flex-1 truncate">{p.name}</span>
                {current ? (
                  <span className="text-optic/70 uppercase">{active.phase}</span>
                ) : (
                  p.requireConfirmation && (
                    <ShieldAlert size={14} strokeWidth={1.5} className="shrink-0 text-ice-soft" aria-label="Asks before it starts" />
                  )
                )}
              </button>
              {current && (
                <button
                  type="button"
                  aria-label={`Stop ${p.name}`}
                  title="Stop"
                  onClick={stopProtocol}
                  className="border border-optic/60 px-2 text-optic hover:bg-ice/15"
                >
                  <Square size={14} strokeWidth={1.5} />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {problems.map((problem) => (
        <p key={problem} role="alert" className="break-words text-amber">
          {problem}
        </p>
      ))}
      {connected && protocols.length === 0 && problems.length === 0 && (
        <Pending>config/protocols.json has no protocols yet.</Pending>
      )}
    </div>
  );
}
