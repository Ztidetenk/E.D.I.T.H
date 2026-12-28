import type { ReactNode } from "react";
import DecryptedText from "@/components/reactbits/DecryptedText";
import SpotlightCard from "@/components/reactbits/SpotlightCard";
import { useHud } from "../lib/store";

const UNSTYLED = { "--spotlight-card-surface": "transparent", "--spotlight-card-border": "none", "--spotlight-card-shadow": "none" };

export function Panel({
  title,
  aside,
  children,
  className = "",
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const booted = useHud((s) => s.booted);
  return (
    <section className={`glass flex min-h-0 flex-col ${className}`}>
      <SpotlightCard
        spotlightColor="#38bdf8"
        intensity={0.2}
        spotlightSize={260}
        borderGlow={1}
        proximity={0}
        smoothing={0.15}
        style={UNSTYLED as React.CSSProperties}
        className="flex min-h-0 flex-1 flex-col rounded-none! px-3.5! pt-2.5! pb-3!"
      >
        <header className="mb-1.5 flex shrink-0 items-center justify-between gap-2">
          <h2 className="text-[15px] font-bold tracking-wide text-ice-soft">
            {/* The key restarts the decryption as the panel flies in. */}
            <DecryptedText key={String(booted)} text={title} animateOn="view" speed={45} maxIterations={16} />
          </h2>
          {aside}
        </header>
        {children}
      </SpotlightCard>
    </section>
  );
}

/** For anything that is not wired up yet, so it never looks like live data. */
export function Pending({ children }: { children: ReactNode }) {
  return <p className="text-sm leading-snug text-ice-soft/75">{children}</p>;
}
