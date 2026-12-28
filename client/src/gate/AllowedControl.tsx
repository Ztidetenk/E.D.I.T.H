import { ShieldCheck, X } from 'lucide-react';
import { Popover } from '../components/ui';
import { sendMessage } from '../lib/link';
import { useHud } from '../lib/store';

/** Everything the person allowed from now on, each with a button to take it back. */
export function AllowedControl() {
  const allowed = useHud((hud) => hud.allowed);
  return (
    <Popover label="Always allowed" icon={ShieldCheck} className="w-96 max-w-[90vw] py-3 pr-2 pl-3.5">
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
