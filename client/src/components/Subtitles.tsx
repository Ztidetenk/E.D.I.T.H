import BlurText from "@/components/reactbits/BlurText";
import ShinyText from "@/components/reactbits/ShinyText";
import { hudLine } from "../lib/speech";
import { useHud, type Exchange } from "../lib/store";

/** The line to show, or "" while there is not a whole one yet. */
function lineOf(e: Exchange): string {
  if (e.status === "error") return e.error ?? "The command failed.";
  if (e.status === "cancelled") return "Command stopped.";
  if (e.status === "running" && !/<\/hud>/i.test(e.text)) return "";
  return hudLine(e.hud ?? e.text);
}

export function Subtitles() {
  const last = useHud((s) => s.exchanges.at(-1));
  const tool = useHud((s) => (s.activeTools > 0 ? s.feed.findLast((f) => f.kind === "tool") : undefined));
  if (!last) return null;
  const line = lineOf(last);
  return (
    <div
      role="status"
      className="mx-auto max-w-2xl text-center text-xl leading-snug font-semibold"
    >
      {line ? (
        <BlurText
          key={last.id + line}
          text={line}
          delay={45}
          stepDuration={0.22}
          direction="bottom"
          className={`justify-center [text-shadow:0_0_12px_#040b16,0_0_4px_#040b16] ${last.status === "error" ? "text-crimson" : ""}`}
        />
      ) : last.status === "running" ? (
        <ShinyText text={tool ? `Running ${tool.name}` : "Analyzing"} color="#38bdf8" shineColor="#f0f9ff" speed={1.4} />
      ) : null}
    </div>
  );
}
