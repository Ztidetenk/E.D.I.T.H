import { useEffect, useRef, type ReactNode } from "react";
import DecryptedText from "@/components/reactbits/DecryptedText";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ScrollText, SquareTerminal, X } from "lucide-react";
import { setHud, useHud, type Drawer, type Exchange } from "../lib/store";
import { stripHudTags } from "../lib/speech";
import { TerminalDeckSlot } from "../slots";
import { Pending } from "./Panel";

function Shell({ title, children }: { title: string; children: ReactNode }) {
  const close = () => setHud({ drawer: null });
  return (
    <div className="drawer absolute inset-x-0 bottom-0 z-20 h-[62%]">
      <section
        aria-label={title}
        className="glass flex h-full flex-col px-5 pt-3 pb-4"
        // Terminal programs need Esc, so only the log closes on it.
        onKeyDown={(e) => e.key === "Escape" && title === "Intel log" && close()}
      >
        <header className="mb-2 flex shrink-0 items-center justify-between">
          <h2 className="text-lg font-bold text-ice-soft">
            <DecryptedText text={title} animateOn="view" speed={35} maxIterations={8} />
          </h2>
          <button onClick={close} aria-label={`Close ${title}`} title="Close" className="p-1 text-ice-soft hover:text-optic">
            <X size={18} strokeWidth={1.5} />
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}

function Entry({ e }: { e: Exchange }) {
  return (
    <article className="border-t border-ice/20 py-3 first:border-0 first:pt-0">
      <div className="flex justify-between gap-4">
        <p className="min-w-0 font-semibold break-words whitespace-pre-wrap text-ice-soft">{e.prompt}</p>
        <time className="shrink-0 font-data text-xs text-ice-soft/80">
          {new Date(e.startedAt).toLocaleTimeString([], { hour12: false })}
        </time>
      </div>
      <div className="md mt-2">
        {e.hud && <p className="font-semibold">{e.hud}</p>}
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
          <p>Refused, because nobody could approve {e.denied.length === 1 ? "it" : "them"}:</p>
          <ul className="font-data text-[13px]">
            {e.denied.map((d, i) => (
              <li key={i} className="break-all">
                {d.name} {d.target}
              </li>
            ))}
          </ul>
        </div>
      )}
      {e.status === "error" && <p className="mt-2 text-crimson">{e.error}</p>}
      {e.status === "cancelled" && <p className="mt-2 text-ice-soft">Stopped.</p>}
    </article>
  );
}

function IntelLog() {
  const exchanges = useHud((s) => s.exchanges);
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

export function Launchers() {
  const drawer = useHud((s) => s.drawer);
  const item = (id: Exclude<Drawer, null>, label: string, Icon: typeof X) => (
    <button
      aria-expanded={drawer === id}
      onClick={() => setHud({ drawer: drawer === id ? null : id })}
      className="glass glass-hover flex items-center transition-transform duration-150 hover:-translate-y-0.5 active:translate-y-0 gap-2 px-5 py-2 text-[15px] font-semibold text-ice-soft hover:text-optic"
    >
      <Icon size={16} strokeWidth={1.5} />
      {label}
    </button>
  );
  return (
    <div className="flex justify-center gap-3">
      {item("intel", "INTEL LOG", ScrollText)}
      {item("terminal", "TERMINAL DECK", SquareTerminal)}
    </div>
  );
}
