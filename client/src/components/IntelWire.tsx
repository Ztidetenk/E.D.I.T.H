import { Check, ChevronDown, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { useHud, type FeedItem } from "../lib/store";

const COLOR: Record<FeedItem["kind"], string> = {
  tool: "text-ice",
  file: "text-teal",
  system: "text-violet",
  error: "text-crimson",
};

const clock = (at: number) => new Date(at).toLocaleTimeString("en-GB", { hour12: false }).slice(0, 5);

function CopyButton({ text }: { text: string }) {
  const [result, setResult] = useState<"copied" | "failed" | null>(null);
  useEffect(() => {
    if (!result) return;
    const t = setTimeout(() => setResult(null), 1800);
    return () => clearTimeout(t);
  }, [result]);
  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => setResult("copied"),
      () => setResult("failed"),
    );
  return (
    <button type="button" className="btn mt-2" onClick={copy}>
      {result === "copied" ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
      <span aria-live="polite">{result === "copied" ? "Copied" : result === "failed" ? "Select the text to copy it" : "Copy"}</span>
    </button>
  );
}

function Row({ item }: { item: FeedItem }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="wire-row relative pb-3 pl-4">
      <span className={`node ${COLOR[item.kind]}`} aria-hidden />
      <div className="flex items-center justify-between gap-2">
        <span
          className={`truncate rounded-md bg-white/[0.05] px-1.5 py-px font-data text-[0.6875rem] ${
            item.kind === "error" ? "text-crimson" : "text-slate-200"
          }`}
        >
          {item.name}
        </span>
        <time className="meta shrink-0 text-[0.625rem]!">{clock(item.at)}</time>
      </div>
      {item.detail && (
        <>
          <button
            type="button"
            className="mt-1 flex w-full items-center gap-1.5 text-left text-xs text-slate-400 transition-colors hover:text-optic"
            aria-expanded={open}
            aria-label={`${open ? "Close" : "Open"} ${item.name}: ${item.detail}`}
            onClick={() => setOpen(!open)}
          >
            <span className="min-w-0 flex-1 truncate">{open ? "Full entry" : item.detail}</span>
            <ChevronDown className={`size-3 shrink-0 text-slate-600 transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
          {open && (
            <div className="caption mt-1.5">
              <p className="text-xs leading-relaxed break-words whitespace-pre-wrap text-body select-text">{item.detail}</p>
              <CopyButton text={`${item.name}: ${item.detail}`} />
            </div>
          )}
        </>
      )}
    </li>
  );
}

/** Tool calls and file changes as they happen, newest first. */
export function IntelWire() {
  const feed = useHud((s) => s.feed);
  return (
    <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto pt-1 pl-1 [mask-image:linear-gradient(#000_82%,transparent)]">
      <div className="min-h-full border-l border-sky-400/20">
        {feed.length === 0 ? (
          <div className="relative pl-4">
            <span className="node text-slate-600" aria-hidden />
            <p className="text-xs leading-relaxed text-slate-500">
              Standing by. Tool calls and file changes appear here while Claude Code works.
            </p>
          </div>
        ) : (
          <ul>
            {feed.toReversed().map((f) => (
              <Row key={f.id} item={f} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
