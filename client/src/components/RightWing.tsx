import { useEffect, useRef } from "react";
import StarBorder from "@/components/reactbits/StarBorder";
import { FileText, SendHorizontal, Square, TriangleAlert, Wrench, Radio } from "lucide-react";
import { canCommand, isRunning, setCommand, setHud, useHud, type FeedItem } from "../lib/store";
import { cancelCommand, submitCommand } from "../lib/link";
import { VoiceSlot } from "../slots";
import { useFeed } from "../vision/feed";
import { asksToLook } from "../vision/phrases";
import { Panel, Pending } from "./Panel";

const ICON = { tool: Wrench, file: FileText, system: Radio, error: TriangleAlert };

function FeedRow({ item }: { item: FeedItem }) {
  const Icon = ICON[item.kind];
  return (
    <li className={`feed-row flex gap-2 py-1 text-sm leading-tight ${item.kind === "error" ? "text-crimson" : ""}`}>
      <Icon size={14} strokeWidth={1.5} className="mt-0.5 shrink-0 text-ice" />
      <div className="min-w-0">
        <span className="font-semibold">{item.name}</span>
        {item.detail && (
          <span className="block truncate font-data text-[11px] text-ice-soft/85" title={item.detail}>
            {item.detail}
          </span>
        )}
      </div>
    </li>
  );
}

function IntelFeed() {
  const feed = useHud((s) => s.feed);
  const end = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  useEffect(() => {
    if (pinned.current) end.current?.scrollIntoView({ block: "end" });
  }, [feed]);
  return (
    <div
      ref={list}
      className="min-h-0 flex-1 overflow-y-auto"
      onScroll={() => {
        const el = list.current!;
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
      }}
    >
      {feed.length === 0 ? (
        <Pending>Tool calls and file changes appear here while Claude Code works.</Pending>
      ) : (
        <ul>
          {feed.map((f) => (
            <FeedRow key={f.id} item={f} />
          ))}
        </ul>
      )}
      <div ref={end} />
    </div>
  );
}

function Toggle({
  on,
  onChange,
  disabled,
  title,
  children,
}: {
  on: boolean;
  onChange?: () => void;
  disabled?: boolean;
  title: string;
  children: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      title={title}
      onClick={onChange}
      className={`flex items-center gap-2 text-left text-sm font-semibold disabled:cursor-not-allowed disabled:text-ice-soft/45 ${
        on ? "text-optic" : "text-ice-soft enabled:hover:text-optic"
      }`}
    >
      <span className={`size-2.5 shrink-0 border border-current ${on ? "bg-ice" : ""}`} />
      {children}
    </button>
  );
}

export function CommandBar() {
  const command = useHud((s) => s.command);
  const ready = useHud(canCommand);
  const running = useHud(isRunning);
  const continueSession = useHud((s) => s.continueSession);
  const sessionId = useHud((s) => s.sessionId);
  const attachFrame = useHud((s) => s.attachFrame);
  const feed = useFeed();
  const live = feed.status === "live";
  const look = asksToLook(command, feed.kind);
  return (
    <form
      className="flex shrink-0 flex-col gap-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        submitCommand();
      }}
    >
      <StarBorder
        as="div"
        color="#7dd3fc"
        trailColor="#38bdf8"
        borderColor="rgb(56 189 248 / 0.3)"
        backgroundColor="transparent"
        radius={0}
        thickness={1}
        duration={running ? 1.2 : 7}
        trailLength={running ? 0.45 : 0.2}
        stars={running ? 2 : 1}
        glow={running ? 0.8 : 0.35}
        hover="none"
        className="flex! items-end! gap-2 px-2.5! py-2! text-left!"
      >
        <textarea
          rows={2}
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submitCommand();
            }
          }}
          placeholder="Command E.D.I.T.H...."
          aria-label="Command E.D.I.T.H."
          className="max-h-32 min-w-0 flex-1 resize-none bg-transparent text-base leading-snug outline-none [field-sizing:content] placeholder:text-ice-soft/70"
        />
        {running ? (
          <button type="button" onClick={cancelCommand} aria-label="Stop" title="Stop" className="p-1 text-optic">
            <Square size={18} strokeWidth={1.5} />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!ready || !command.trim()}
            aria-label="Send command"
            title="Send command"
            className="p-1 text-ice hover:text-optic disabled:cursor-not-allowed disabled:text-ice-soft/35"
          >
            <SendHorizontal size={18} strokeWidth={1.5} />
          </button>
        )}
      </StarBorder>
      <Toggle
        on={live && (attachFrame || look)}
        disabled={!live || look}
        onChange={() => setHud({ attachFrame: !attachFrame })}
        title={
          !live
            ? "Open AR Vision or Screen Intel first"
            : look
              ? "Your command asks E.D.I.T.H. to look, so the picture goes along"
              : "Sends one picture along with your next command"
        }
      >
        Attach vision frame
      </Toggle>
      <Toggle
        on={continueSession}
        onChange={() => setHud({ continueSession: !continueSession })}
        title={sessionId ? `Resumes session ${sessionId}` : "Continues your most recent Claude Code session"}
      >
        Continue session
      </Toggle>
    </form>
  );
}

export function RightWing() {
  return (
    <aside className="flex min-h-0 w-[280px] shrink-0 flex-col gap-3 max-sm:w-full" aria-label="Voice, command and intel feed">
      <Panel title="Voice link" className="max-h-[40%] shrink-0 max-sm:hidden">
        <div className="min-h-0 overflow-y-auto">
          <VoiceSlot />
        </div>
      </Panel>
      <Panel title="Live intel feed" className="flex-1 max-sm:hidden">
        <IntelFeed />
      </Panel>
      <Panel title="Command" className="shrink-0">
        <CommandBar />
      </Panel>
    </aside>
  );
}
