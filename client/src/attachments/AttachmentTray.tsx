import { AnimatePresence, motion } from "motion/react";
import { AudioLines, FileText, Film, ImageIcon, X } from "lucide-react";
import type { AttachmentKind } from "@edith/shared/attachments";
import { useHud } from "../lib/store";
import { type Attached, detach, useAttached } from "./store";

const ICON = { image: ImageIcon, video: Film, audio: AudioLines, file: FileText };

export function AttachmentThumb({ kind, thumb, className = "" }: { kind: AttachmentKind; thumb: string | null; className?: string }) {
  const Icon = ICON[kind];
  return (
    <span className={`attachment-thumb ${className}`}>
      {thumb && <img src={thumb} alt="" draggable={false} />}
      {(!thumb || kind === "video") && <Icon className={thumb ? "attachment-badge" : "size-4 text-ice-soft"} strokeWidth={1.5} aria-hidden />}
    </span>
  );
}

function Tile({ item }: { item: Attached }) {
  const working = item.state === "working";
  const percent = item.progress === null ? "" : ` ${Math.round(item.progress * 100)}%`;
  return (
    <div className="attachment" data-state={item.state} title={`${item.name}\n${item.line}`}>
      <AttachmentThumb kind={item.kind} thumb={item.thumb} className={working ? "attachment-scan" : ""} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs text-optic">{item.name}</p>
        <p className={`truncate font-data text-[0.625rem] ${item.state === "failed" ? "text-crimson" : working ? "text-ice-soft" : "text-slate-400"}`}>
          {item.line}
          {percent}
        </p>
      </div>
      <button type="button" className="icon-btn size-6!" aria-label={`Remove ${item.name}`} title="Remove" onClick={() => detach(item.key)}>
        <X />
      </button>
      {working && <span className="attachment-bar" style={{ transform: `scaleX(${item.progress ?? 0.08})` }} aria-hidden />}
    </div>
  );
}

/** The files that go with the next command, inside the command bar. */
export function AttachmentTray() {
  const items = useAttached();
  const queued = useHud((s) => s.queued);
  if (items.length === 0) return null;
  return (
    <div className="mr-2 mb-1 -ml-2">
      <ul aria-label="Attached files" className="grid max-h-32 grid-cols-2 gap-1.5 overflow-y-auto">
        <AnimatePresence mode="popLayout">
          {items.map((item) => (
            <motion.li
              key={item.key}
              layout
              initial={{ opacity: 0, scale: 0.85, y: 14 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.85 }}
              transition={{ type: "spring", stiffness: 520, damping: 34 }}
            >
              <Tile item={item} />
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      {queued && (
        <p role="status" className="micro mt-1.5 ml-1 text-ice-soft!">
          Sends when the files are read
        </p>
      )}
    </div>
  );
}
