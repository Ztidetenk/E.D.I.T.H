import { ShieldCheck, ShieldOff, X } from 'lucide-react';
import { Popover, Switch } from '../components/ui';
import { sendMessage } from '../lib/link';
import { useHud } from '../lib/store';

/** The auto-approve switch, and everything the person always allows, each with a button to take it back. */
export function AllowedControl() {
  const allowed = useHud((hud) => hud.allowed);
  const auto = useHud((hud) => hud.autoApprove);
  return (
    <Popover
      label={auto ? 'Approvals: auto-approve is on' : 'Approvals'}
      icon={auto ? ShieldOff : ShieldCheck}
      buttonClass={auto ? 'bg-amber/15! text-amber!' : ''}
      className="w-96 max-w-[90vw] py-3 pr-2 pl-3.5"
    >
      <div className="mb-3 border-b border-white/[0.06] pr-2 pb-3">
        <Switch on={auto} onChange={(on) => sendMessage({ type: 'gate.auto', on })}>
          Auto-approve
        </Switch>
        <p className={`mt-1 text-[0.6875rem] leading-relaxed ${auto ? 'text-amber' : 'text-slate-500'}`}>
          {auto
            ? 'She runs scripts, writes any file, opens web pages and uses your connected tools without asking. Risky commands still wait for you.'
            : 'She asks before each new action. Turn this on to let her work while you are away.'}
        </p>
      </div>
      <p className="micro mb-2">Always allowed</p>
      {allowed.length === 0 ? (
        <p className="pr-2 text-xs leading-relaxed text-slate-400">
          Nothing yet. E.D.I.T.H. asks each time, until you pick Always allow on a question.
        </p>
      ) : (
        <ul className="max-h-[50vh] overflow-y-auto">
          {allowed.map(({ id, title, action, covers }) => (
            <li key={id} className="flex items-start gap-2 border-t border-white/[0.06] py-2 first:border-0 first:pt-0">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium break-words text-optic">{title}</p>
                <p className="mt-0.5 line-clamp-4 font-data text-[0.6875rem] break-all text-ice-soft" title={action}>
                  {action}
                </p>
                <p className="mt-0.5 text-[0.6875rem] text-slate-500">{covers}</p>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label={`Ask again: ${title}`}
                title="Take back, so that she asks again"
                onClick={() => sendMessage({ type: 'gate.forget', id })}
              >
                <X />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Popover>
  );
}
