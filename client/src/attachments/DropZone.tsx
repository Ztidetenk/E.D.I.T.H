import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Paperclip } from "lucide-react";
import { pushFeed } from "../lib/store";
import { attach } from "./store";

const carriesFiles = (data: DataTransfer | null) => Boolean(data?.types.includes("Files"));

/** Takes files that are dropped or pasted anywhere on the HUD. */
export function DropZone() {
  const [over, setOver] = useState(false);

  useEffect(() => {
    // Every element the pointer crosses sends its own enter and leave.
    let depth = 0;
    const on = <K extends "dragenter" | "dragover" | "dragleave" | "drop">(type: K, handle: (e: DragEvent) => void) => {
      const listener = (e: DragEvent) => carriesFiles(e.dataTransfer) && handle(e);
      window.addEventListener(type, listener);
      return () => window.removeEventListener(type, listener);
    };
    const offs = [
      on("dragenter", (e) => {
        e.preventDefault();
        depth++;
        setOver(true);
      }),
      on("dragover", (e) => {
        // Without this the browser opens the file and leaves the HUD.
        e.preventDefault();
        e.dataTransfer!.dropEffect = "copy";
      }),
      on("dragleave", () => {
        depth = Math.max(0, depth - 1);
        if (depth === 0) setOver(false);
      }),
      on("drop", (e) => {
        e.preventDefault();
        depth = 0;
        setOver(false);
        const dropped = [...e.dataTransfer!.items].filter((item) => item.kind === "file");
        const files = dropped.filter((item) => !item.webkitGetAsEntry()?.isDirectory).flatMap((item) => item.getAsFile() ?? []);
        if (files.length < dropped.length) pushFeed("error", "Folder not attached", "Drop the files in it instead, or tell her where it is.");
        attach(files);
      }),
    ];
    const paste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])];
      // Copied text from Office also brings a picture of itself.
      if (files.length === 0 || e.clipboardData!.types.includes("text/plain")) return;
      if (e.target instanceof Element && e.target.closest(".xterm")) return;
      e.preventDefault();
      attach(files);
    };
    window.addEventListener("paste", paste);
    return () => {
      offs.forEach((off) => off());
      window.removeEventListener("paste", paste);
    };
  }, []);

  return (
    <AnimatePresence>
      {over && (
        <motion.div
          className="drop-zone"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
        >
          <motion.div
            className="drop-frame"
            initial={{ scale: 1.12 }}
            animate={{ scale: 1 }}
            exit={{ scale: 0.94 }}
            transition={{ type: "spring", stiffness: 380, damping: 26 }}
          >
            <Paperclip className="size-7 text-ice" strokeWidth={1.25} aria-hidden />
            <p className="hero text-2xl">Drop it here</p>
            <p className="micro">Pictures, videos, sound or any file</p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
