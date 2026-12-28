import { X } from "lucide-react";
import { useEffect } from "react";
import { createPortal } from "react-dom";
import { useSharedVoice } from "./VoiceProvider";

/** Says above the command bar what the talk key is doing, or why it cannot listen. */
export function VoiceNotice() {
  const { voice } = useSharedVoice();
  const { state, interim, error, installing, support, clearError, install } = voice;
  const on = state !== "off";
  const download = support?.state === "download" || installing;
  useEffect(() => {
    if (!error || on || download) return;
    const t = setTimeout(clearError, 12_000);
    return () => clearTimeout(t);
  }, [error, on, download, clearError]);
  if (!on && !error) return null;
  return createPortal(
    <div
      role={on ? "status" : "alert"}
      className="glass glass-solid fixed bottom-24 left-1/2 z-[60] flex w-max max-w-3xl -translate-x-1/2 items-center gap-3 rounded-2xl px-4 py-2 text-sm text-optic"
    >
      {on ? (
        <>
          <span className="led led-live" />
          <span>{interim || "Listening. Release when done."}</span>
        </>
      ) : (
        <>
          <span className="text-amber">{error}</span>
          {download && (
            <button type="button" className="btn shrink-0" disabled={installing} onClick={() => void install()}>
              {installing ? "Downloading..." : "Download speech pack"}
            </button>
          )}
          <button type="button" className="icon-btn shrink-0" aria-label="Dismiss" onClick={clearError}>
            <X />
          </button>
        </>
      )}
    </div>,
    document.body,
  );
}
