import { BrainCircuit, Plus, X } from "lucide-react";
import { useState } from "react";
import { MAX_FACT } from "@edith/shared/mind";
import { Popover } from "../components/ui";
import { useHud } from "../lib/store";
import { sendMind, useMind } from "./store";

/** The character she plays, and what she remembers about the operator. */
export function MindControl() {
  const mind = useMind();
  const lively = useHud((s) => s.persona === "LIVELY");
  const [text, setText] = useState("");
  const add = () => {
    if (text.trim() && sendMind({ type: "mind.remember", text })) setText("");
  };
  const characters = [{ id: null, label: "Herself" }, ...(mind?.characters ?? [])];
  return (
    <Popover label="Memory and characters" icon={BrainCircuit} className="w-96 max-w-[90vw] bg-[#04080f]! py-3 pr-2 pl-3.5">
      <div className="mb-3 border-b border-white/[0.06] pr-2 pb-3">
        <p className="micro mb-2">Character</p>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Character">
          {characters.map(({ id, label }) => {
            const on = id === (mind?.character ?? null);
            return (
              <button
                key={label}
                type="button"
                className={`btn min-h-0! px-2! py-1! text-[0.6875rem]! ${on ? "border-ice/50! bg-ice/15! text-optic!" : ""}`}
                aria-pressed={on}
                disabled={!mind}
                onClick={() => sendMind({ type: "mind.character", character: id })}
              >
                {label}
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-[0.6875rem] leading-relaxed text-slate-400">
          {lively ? "Or say “talk like a noir detective” and “be yourself again”." : "Emotions are off, so she speaks neutrally until you turn them on."}
        </p>
      </div>
      <p className="micro mb-2">She remembers{mind?.facts.length ? ` (${mind.facts.length})` : ""}</p>
      {!mind?.facts.length ? (
        <p className="pr-2 text-xs leading-relaxed text-slate-400">Nothing yet. She picks things up as you talk, or say “remember that...”.</p>
      ) : (
        <ul className="max-h-[36vh] overflow-y-auto">
          {mind.facts.toReversed().map(({ id, text: fact, at }) => (
            <li key={id} className="flex items-start gap-2 border-t border-white/[0.06] py-1.5 first:border-0 first:pt-0">
              <p className="min-w-0 flex-1 text-xs leading-relaxed break-words text-optic" title={new Date(at).toLocaleString()}>
                {fact}
              </p>
              <button type="button" className="icon-btn" aria-label={`Forget: ${fact}`} title="Forget this" onClick={() => sendMind({ type: "mind.forget", id })}>
                <X />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="mt-2 flex items-center gap-1.5 pr-2"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input
          aria-label="Something to remember"
          placeholder="Tell her something to remember"
          value={text}
          maxLength={MAX_FACT}
          onChange={(e) => setText(e.target.value)}
          className="min-w-0 flex-1 rounded-lg border border-white/[0.08] bg-black/30 px-2.5 py-1.5 text-xs text-optic outline-none placeholder:text-slate-600 focus:border-sky-400/45"
        />
        <button type="submit" className="icon-btn" aria-label="Remember this" title="Remember this" disabled={!text.trim()}>
          <Plus />
        </button>
      </form>
    </Popover>
  );
}
