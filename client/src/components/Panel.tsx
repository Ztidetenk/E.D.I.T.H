import type { CSSProperties, ReactNode } from "react";
import { useHud } from "../lib/store";
import { Decrypt } from "./ui";

/** A section of a rail: a small label, a hairline that fades out, and no box around it. */
export function Panel({
  title,
  note,
  aside,
  children,
  className = "",
  order = 0,
}: {
  title: string;
  /** A quieter word after the title, such as a count. */
  note?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Position in the arrival sequence. */
  order?: number;
}) {
  const booted = useHud((s) => s.booted);
  return (
    <section aria-label={title} className={`flex min-h-0 flex-col ${className}`} style={{ "--i": order } as CSSProperties}>
      <header className="mb-2.5 flex h-6 shrink-0 items-center gap-2.5">
        <span className="tick" aria-hidden />
        <h2 className="micro whitespace-nowrap text-slate-300/90!">
          <Decrypt key={String(booted)} text={title} speed={45} steps={16} />
        </h2>
        {note && <span className="micro tracking-[0.12em]! whitespace-nowrap text-slate-500!">{note}</span>}
        <span className="section-rule" aria-hidden />
        {aside}
      </header>
      {children}
    </section>
  );
}

/** For anything with nothing to show yet, so it never looks like live data. */
export function Pending({ children }: { children: ReactNode }) {
  return <p className="text-xs leading-relaxed text-slate-500">{children}</p>;
}
