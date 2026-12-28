import { useHud, type FeedItem } from "../lib/store";

const COLOR: Record<FeedItem["kind"], string> = {
  tool: "text-ice",
  file: "text-teal",
  system: "text-violet",
  error: "text-crimson",
};

const clock = (at: number) => new Date(at).toLocaleTimeString("en-GB", { hour12: false }).slice(0, 5);

function Row({ item }: { item: FeedItem }) {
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
        <p className="mt-1 truncate text-xs text-slate-400" title={item.detail}>
          {item.detail}
        </p>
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
