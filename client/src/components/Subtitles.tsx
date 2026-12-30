import { useEffect, useState } from "react";
import BlurText from "@/components/reactbits/BlurText";
import ShinyText from "@/components/reactbits/ShinyText";
import { spokenLine } from "../lib/speech";
import { isLineHidden } from "../lib/mood";
import { useHud, type Exchange } from "../lib/store";

/** The line to show, or "" while there is not a whole one yet. */
function lineOf(e: Exchange): string {
  if (e.status === "error") return e.error ?? "The command failed.";
  if (e.status === "cancelled") return "Command stopped.";
  if (e.status === "running" && e.hud === null) return "";
  return spokenLine(e);
}

/** E.D.I.T.H.'s latest line above the command bar. It leaves once there was time to read it. */
export function Subtitles() {
  const last = useHud((s) => s.exchanges.at(-1));
  const tool = useHud((s) => (s.activeTools > 0 ? s.feed.findLast((f) => f.kind === "tool") : undefined));
  const speaking = useHud((s) => s.speaking);
  const still = useHud((s) => s.lowMotion);
  const hidden = useHud((s) => last !== undefined && last.status !== "error" && isLineHidden(last, s.persona));
  const line = !last || (hidden && (last.private || last.status === "running")) ? "" : hidden && last.hud ? "The reply is in the Intel log." : lineOf(last);
  const thought = !hidden && last?.status !== "error" && last?.persona !== "TACTICAL" ? last?.thought : undefined;
  const [faded, setFaded] = useState(false);
  const failed = last?.status === "error";
  useEffect(() => {
    setFaded(false);
    // An error stays until the next command. The full reply is always in the Intel log.
    if (!line || failed || speaking || last?.status === "running") return;
    const t = setTimeout(() => setFaded(true), 7000 + (line.length + (thought?.length ?? 0)) * 60);
    return () => clearTimeout(t);
  }, [last?.id, last?.status, line, thought, failed, speaking]);

  const running = last?.status === "running";
  if (!last || (!line && !running) || (hidden && last.private)) return null;
  return (
    <div
      role="status"
      data-faded={faded}
      className="caption glass glass-solid mx-auto w-fit max-w-[62rem] rounded-2xl px-5 py-2 text-center text-balance text-[0.9375rem] leading-snug text-optic"
    >
      {line ? (
        <span className={`line-clamp-5 ${failed ? "text-crimson" : ""}`} title={line}>
          {still || failed ? (
            line
          ) : (
            <BlurText key={last.id + line} text={line} delay={35} stepDuration={0.2} direction="bottom" className="justify-center" />
          )}
        </span>
      ) : (
        <ShinyText text={tool ? `Running ${tool.name}` : "Analyzing"} color="#38bdf8" shineColor="#f0f9ff" speed={1.4} />
      )}
      {line && thought && (
        <p className="monologue mt-1 line-clamp-2 text-[0.6875rem] leading-snug text-slate-300 italic">[Inner monologue: '{thought}']</p>
      )}
    </div>
  );
}
