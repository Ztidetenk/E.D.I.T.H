import type { ReactNode } from "react";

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
  return (
    <section className={`glass flex min-h-0 flex-col px-3.5 pt-2.5 pb-3 ${className}`}>
      <header className="mb-1.5 flex shrink-0 items-center justify-between gap-2">
        <h2 className="text-[15px] font-bold tracking-wide text-ice-soft">{title}</h2>
        {aside}
      </header>
      {children}
    </section>
  );
}

/** For anything that is not wired up yet, so it never looks like live data. */
export function Pending({ children }: { children: ReactNode }) {
  return <p className="text-sm leading-snug text-ice-soft/75">{children}</p>;
}
