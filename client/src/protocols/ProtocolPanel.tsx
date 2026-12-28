import { ChevronRight, Lock, Square } from "lucide-react";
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
    <div className="flex flex-col gap-2">
      {notice && (
        <p role={notice.failed ? "alert" : "status"} className={`text-xs break-words ${notice.failed ? "text-crimson" : "text-slate-400"}`}>
          {notice.text}
        </p>
      )}
      <ul className="-mt-1 flex flex-col">
        {protocols.map((p) => {
          const current = active?.id === p.id;
          return (
            <li key={p.id} className="flex items-center gap-1 border-b border-white/[0.04] last:border-0">
              <button
                type="button"
                title={details(p)}
                disabled={!connected || active !== null || (p.usesBrain && !brainReady)}
                onClick={() => trigger(p.id)}
                data-active={current}
                className={`row flex min-w-0 flex-1 items-center gap-2.5 rounded-lg py-2 pr-1 pl-3 text-left text-[0.8125rem] ${
                  current ? "" : "disabled:opacity-40"
                }`}
              >
                <span className="min-w-0 flex-1 truncate">{p.name}</span>
                {p.requireConfirmation && (
                  <Lock className="size-3 shrink-0 text-crimson drop-shadow-[0_0_5px_rgb(239_68_68/0.7)]" aria-label="Asks before it starts" />
                )}
                {current ? (
                  <span className="micro text-teal!">{active.phase}</span>
                ) : (
                  <ChevronRight className="size-3.5 shrink-0 text-slate-600" aria-hidden />
                )}
              </button>
              {current && (
                <button
                  type="button"
                  aria-label={`Stop ${p.name}`}
                  title="Stop"
                  onClick={stopProtocol}
                  className="icon-btn"
                >
                  <Square />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {problems.map((problem) => (
        <p key={problem} role="alert" className="text-xs break-words text-amber">
          {problem}
        </p>
      ))}
      {connected && protocols.length === 0 && problems.length === 0 && (
        <Pending>config/protocols.json has no protocols yet.</Pending>
      )}
    </div>
  );
}
