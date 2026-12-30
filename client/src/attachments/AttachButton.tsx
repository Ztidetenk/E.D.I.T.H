import { useRef } from "react";
import { Paperclip } from "lucide-react";
import { attach, useAttached } from "./store";

export function AttachButton() {
  const input = useRef<HTMLInputElement>(null);
  const count = useAttached().length;
  return (
    <>
      <button
        type="button"
        className="icon-btn"
        aria-pressed={count > 0}
        aria-label="Attach files"
        title="Attach pictures, videos, sound or any other file. You can also drop them on the HUD or paste them"
        onClick={() => input.current!.click()}
      >
        <Paperclip />
      </button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          attach(e.target.files!);
          // So that the same file can be picked again after removing it.
          e.target.value = "";
        }}
      />
    </>
  );
}
