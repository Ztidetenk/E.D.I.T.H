import { useEffect, useMemo, useRef, type ReactNode } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { X } from "lucide-react";
import { AttachmentThumb } from "../attachments";
import { setHud, useHud, type Exchange } from "../lib/store";
import { isEntryHidden, isLineHidden } from "../lib/mood";
import { stripHudTags } from "../lib/speech";
import { TerminalDeckSlot } from "../slots";
import { Pending } from "./Panel";
import { Decrypt } from "./ui";

function Shell({ title, children }: { title: string; children: ReactNode }) {
  const close = () => setHud({ drawer: null });
  return (
    <div className="drawer absolute inset-x-0 bottom-3 z-20 mx-auto h-[min(72%,44rem)] w-full max-w-[72rem]">
      <section
        aria-label={title}
        className="glass glass-solid flex h-full flex-col px-5 pt-3 pb-4"
        // Terminal programs need Esc, so only the log closes on it.
        onKeyDown={(e) => e.key === "Escape" && title === "Intel log" && close()}
      >
        <header className="mb-3 flex shrink-0 items-center gap-2.5">
          <span className="tick" aria-hidden />
          <h2 className="micro text-slate-300!">
            <Decrypt text={title} />
          </h2>
          <span className="section-rule" aria-hidden />
          <button type="button" onClick={close} aria-label={`Close ${title}`} title="Close" className="icon-btn -mr-1.5">
            <X />
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}

function Entry({ e }: { e: Exchange }) {
  const hidden = useHud((s) => isLineHidden(e, s.persona));
  return (
    <article className="border-t border-white/[0.06] py-4 first:border-0 first:pt-0">
      <div className="flex justify-between gap-4">
        <p className="min-w-0 font-medium break-words whitespace-pre-wrap text-ice-soft">{e.prompt}</p>
        <time className="meta shrink-0">
          {new Date(e.startedAt).toLocaleTimeString([], { hour12: false })}
        </time>
      </div>
      {!!e.attachments?.length && (
        <ul aria-label="Attached files" className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
          {e.attachments.map((file, i) => (
            <li key={i} className="meta flex items-center gap-2">
              <AttachmentThumb kind={file.kind} thumb={file.thumb} />
              <span className="max-w-56 truncate" title={file.name}>{file.name}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="md mt-2">
        {e.hud && !hidden && !e.private && <p className="text-[0.9375rem] text-optic">{e.hud}</p>}
        <Markdown
          remarkPlugins={[remarkGfm]}
          components={{
            a: ({ href, children }) => (
              <a href={href} target="_blank" rel="noreferrer">
                {children}
              </a>
            ),
            // Loading an image from a reply would call an outside server.
            img: ({ alt, src }) => <code>{`[image: ${alt || String(src)}]`}</code>,
          }}
        >
          {stripHudTags(e.text)}
        </Markdown>
      </div>
      {!!e.denied?.length && (
        <div className="mt-2 text-amber">
          <p>Not allowed, so it did not run:</p>
          <ul className="font-data text-xs">
            {e.denied.map((d, i) => (
              <li key={i} className="break-all">
                {d.name} {d.target}
              </li>
            ))}
          </ul>
        </div>
      )}
      {e.status === "error" && <p className="mt-2 text-crimson">{e.error}</p>}
      {e.status === "cancelled" && <p className="mt-2 text-slate-500">Stopped.</p>}
    </article>
  );
}

function IntelLog() {
  const all = useHud((s) => s.exchanges);
  const persona = useHud((s) => s.persona);
  const exchanges = useMemo(() => all.filter((e) => !isEntryHidden(e, persona)), [all, persona]);
  const list = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  useEffect(() => {
    list.current?.focus();
  }, []);
  useEffect(() => {
    if (pinned.current) list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [exchanges]);
  return (
    <Shell title="Intel log">
      <div
        ref={list}
        tabIndex={0}
        className="min-h-0 flex-1 overflow-y-auto pr-3 outline-none"
        onScroll={() => {
          const el = list.current!;
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 32;
        }}
      >
        {exchanges.length === 0 ? (
          <Pending>Full replies, code and diffs collect here once you send a command.</Pending>
        ) : (
          exchanges.map((e) => <Entry key={e.id} e={e} />)
        )}
      </div>
    </Shell>
  );
}

export function Drawers() {
  const drawer = useHud((s) => s.drawer);
  if (drawer === "intel") return <IntelLog />;
  if (drawer === "terminal")
    return (
      <Shell title="Terminal deck">
        <div className="min-h-0 flex-1">
          <TerminalDeckSlot />
        </div>
      </Shell>
    );
  return null;
}
