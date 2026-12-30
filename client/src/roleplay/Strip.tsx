import { Download, Eraser, Pencil, X } from "lucide-react";
import { useEffect, useState } from "react";
import { MAX_CHARACTER, type RoleplayServerMessage, ROLEPLAY_DOWNLOAD_GB } from "@edith/shared/roleplay";
import { leaveLocal, onServerMessage, sendMessage } from "../lib/link";
import { useHud } from "../lib/store";

const FIELD =
  "w-full rounded-lg border border-white/[0.08] bg-black/30 px-2.5 py-1.5 text-xs text-optic outline-none placeholder:text-slate-500 focus:border-sky-400/45";

function Editor({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    const stop = onServerMessage((raw) => {
      const m = raw as unknown as RoleplayServerMessage;
      if (m.type === "roleplay.character") {
        setName(m.name);
        setText(m.text);
      } else if (m.type === "roleplay.saved") {
        if (m.problem) setProblem(m.problem);
        else onDone();
      }
    });
    sendMessage({ type: "roleplay.readCharacter" });
    return stop;
  }, []);
  const save = () => {
    setProblem(null);
    if (!sendMessage({ type: "roleplay.saveCharacter", name, text })) setProblem("The HUD server is not connected.");
  };
  // Enter in the name field would otherwise send the command bar's form.
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") onDone();
    if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault();
  };
  return (
    <div className="mt-2 flex flex-col gap-2" onKeyDown={keys}>
      <input aria-label="Character name" placeholder="Name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} className={FIELD} autoFocus />
      <textarea
        aria-label="Who they are and how they talk"
        placeholder="Who they are and how they talk"
        rows={8}
        value={text}
        maxLength={MAX_CHARACTER}
        onChange={(e) => setText(e.target.value)}
        className={`${FIELD} resize-none leading-relaxed`}
      />
      {problem && (
        <p role="alert" className="text-xs text-amber">
          {problem}
        </p>
      )}
      <div className="flex items-center justify-end gap-2">
        <p className="meta mr-auto">Kept on this computer. Adults only.</p>
        <button type="button" className="btn" onClick={onDone}>
          Cancel
        </button>
        <button type="button" className="btn" disabled={!name.trim() || !text.trim()} onClick={save}>
          Save
        </button>
      </div>
    </div>
  );
}

/** Above the command bar while the local model answers instead of Claude. */
export function RoleplayStrip() {
  const local = useHud((s) => s.local);
  const status = useHud((s) => s.roleplay);
  const [editing, setEditing] = useState(false);
  useEffect(() => setEditing(false), [local]);
  if (!local || !status) return null;
  const { state, character, percent, error } = status;
  const needsCharacter = "Click the pencil to write a character.";
  const line = {
    absent: "Runs on this computer. Nothing you say here goes to Claude.",
    downloading: `Downloading, ${percent}%`,
    off: character ? "Asleep until your next message." : needsCharacter,
    loading: "Waking up...",
    ready: character ? "Private. Stays on this computer." : needsCharacter,
  }[state];
  return (
    <div className="mb-1 border-b border-white/[0.06] pt-1 pr-3.5 pb-2">
      <div className="flex items-center gap-2 text-xs">
        <span className={`led text-violet ${state === "loading" || state === "downloading" ? "led-live" : ""}`} aria-hidden />
        <span className="max-w-40 shrink-0 truncate font-data text-[0.6875rem] tracking-[0.1em] text-optic">{character ?? "LOCAL MODEL"}</span>
        <span role="status" className="min-w-0 flex-1 truncate text-slate-400" title={line}>
          {line}
        </span>
        {state === "absent" && (
          <button type="button" className="btn shrink-0" onClick={() => sendMessage({ type: "roleplay.download" })}>
            <Download className="size-3.5" aria-hidden /> Download ({ROLEPLAY_DOWNLOAD_GB} GB)
          </button>
        )}
        <button type="button" className="icon-btn" aria-label="Edit character" title="Edit character" aria-expanded={editing} onClick={() => setEditing(!editing)}>
          <Pencil />
        </button>
        <button type="button" className="icon-btn" aria-label="New scene" title="New scene: forgets what was said" onClick={() => sendMessage({ type: "roleplay.newScene" })}>
          <Eraser />
        </button>
        <button type="button" className="icon-btn" aria-label="Back to E.D.I.T.H." title="Back to E.D.I.T.H." onClick={leaveLocal}>
          <X />
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-1.5 text-xs text-amber">
          {error}
        </p>
      )}
      {editing && <Editor onDone={() => setEditing(false)} />}
    </div>
  );
}
