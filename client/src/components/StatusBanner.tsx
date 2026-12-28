import { TriangleAlert } from "lucide-react";
import DecryptedText from "@/components/reactbits/DecryptedText";
import { useHud } from "../lib/store";

/** GUESS: amber, because crimson is kept for confirmations and errors. */
export function StatusBanner() {
  const link = useHud((s) => s.link);
  const status = useHud((s) => s.status);
  const [headline, detail] =
    link === "closed"
      ? ["HUD SERVER OFFLINE", "Start it with npm run dev in the project folder. Reconnecting automatically."]
      : [status?.banner, status?.detail];
  if (!headline) return null;
  return (
    <div className="banner mx-auto max-w-2xl">
      <div role="alert" className="glass glass-amber flex items-center gap-3 px-5 py-2.5 text-amber">
        <TriangleAlert size={22} strokeWidth={1.5} className="shrink-0" />
        <div className="leading-tight">
          <p className="text-lg font-bold tracking-wide"><DecryptedText key={headline} text={headline} animateOn="view" speed={30} maxIterations={10} /></p>
          {detail && <p className="text-[15px] text-optic">{detail}</p>}
        </div>
      </div>
    </div>
  );
}
