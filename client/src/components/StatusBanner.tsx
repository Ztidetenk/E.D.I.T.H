import { TriangleAlert } from "lucide-react";
import { useHud } from "../lib/store";
import { Decrypt } from "./ui";

/** Amber, because crimson is kept for confirmations and errors. */
export function StatusBanner() {
  const link = useHud((s) => s.link);
  const status = useHud((s) => s.status);
  const [headline, detail] =
    link === "closed"
      ? ["HUD SERVER OFFLINE", "Start it with npm run dev in the project folder. Reconnecting automatically."]
      : [status?.banner, status?.detail];
  if (!headline) return null;
  return (
    <div role="alert" className="caption glass glass-solid glass-amber mx-auto flex max-w-xl items-center gap-3.5 px-5 py-3">
      <TriangleAlert className="size-5 shrink-0 text-amber" strokeWidth={1.5} />
      <div>
        <p className="font-data text-xs tracking-[0.14em] text-amber">
          <Decrypt text={headline} />
        </p>
        {detail && <p className="mt-0.5 text-[0.8125rem] leading-snug text-body">{detail}</p>}
      </div>
    </div>
  );
}
