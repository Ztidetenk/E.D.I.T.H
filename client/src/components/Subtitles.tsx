import { hudLine } from "../lib/speech";
import { useHud } from "../lib/store";

export function Subtitles() {
  const last = useHud((s) => s.exchanges.at(-1));
  if (!last) return null;
  const failed = last.status === "error";
  const line = failed
    ? (last.error ?? "The command failed.")
    : last.status === "cancelled"
      ? "Command stopped."
      : hudLine(last.hud ?? last.text);
  if (!line) return null;
  return (
    <p
      role="status"
      className={`mx-auto line-clamp-3 max-w-2xl text-center text-xl leading-snug font-semibold text-balance [text-shadow:0_0_12px_#040b16,0_0_4px_#040b16] ${
        failed ? "text-crimson" : ""
      }`}
    >
      {line}
    </p>
  );
}
