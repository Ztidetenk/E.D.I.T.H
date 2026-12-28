import { Check, ChevronDown, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import DecryptedText from "@/components/reactbits/DecryptedText";
import { useHud } from "../lib/store";

/** Text that decodes itself into place, or simply appears when motion is low. */
export function Decrypt({ text, speed = 35, steps = 9 }: { text: string; speed?: number; steps?: number }) {
  const still = useHud((s) => s.lowMotion);
  if (still) return <>{text}</>;
  return <DecryptedText key={text} text={text} animateOn="view" speed={speed} maxIterations={steps} characters="ABCDEFGHIKLNORSTVXZ01/" />;
}

/** A pill switch with its label. */
export function Switch({
  on,
  onChange,
  children,
  title,
  disabled,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  children: string;
  title?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      title={title}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="flex w-full items-center justify-between gap-3 py-1 text-left text-xs text-slate-400 transition-colors enabled:hover:text-optic disabled:opacity-40 aria-checked:text-body"
    >
      {children}
      <span className="switch" aria-hidden />
    </button>
  );
}

export interface MenuOption {
  value: string;
  label: string;
  detail?: string;
  group?: string;
}

/** A dark popover list: the HUD's own replacement for a native dropdown. */
export function Menu({
  label,
  value,
  options,
  onPick,
  className = "",
  children,
  footer,
  width = "14rem",
}: {
  label: string;
  value: string;
  options: MenuOption[];
  onPick: (value: string) => void;
  className?: string;
  children: ReactNode;
  footer?: ReactNode;
  width?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState<React.CSSProperties>({});
  const button = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();

  const show = () => {
    const r = button.current!.getBoundingClientRect();
    const up = r.top > innerHeight / 2;
    setPlace({
      width: `max(${r.width}px, ${width})`,
      ...(r.left > innerWidth / 2 ? { right: innerWidth - r.right } : { left: r.left }),
      ...(up ? { bottom: innerHeight - r.top + 8, maxHeight: r.top - 24 } : { top: r.bottom + 8, maxHeight: innerHeight - r.bottom - 24 }),
    });
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  };
  const choose = (i: number) => {
    const option = options[i];
    if (option) onPick(option.value);
    close();
  };

  useEffect(() => {
    if (!open) return;
    list.current?.focus();
    const away = (e: PointerEvent) => {
      const at = e.target as Node;
      if (!popover.current?.contains(at) && !button.current?.contains(at)) close(false);
    };
    const moved = () => close(false);
    addEventListener("pointerdown", away, true);
    addEventListener("resize", moved);
    return () => {
      removeEventListener("pointerdown", away, true);
      removeEventListener("resize", moved);
    };
  }, [open]);
  useEffect(() => {
    if (open) list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const onKey = (e: React.KeyboardEvent) => {
    const last = options.length - 1;
    const step: Record<string, () => void> = {
      ArrowDown: () => setActive((i) => Math.min(last, i + 1)),
      ArrowUp: () => setActive((i) => Math.max(0, i - 1)),
      Home: () => setActive(0),
      End: () => setActive(last),
      Enter: () => choose(active),
      " ": () => choose(active),
    };
    if (!step[e.key]) return;
    e.preventDefault();
    step[e.key]!();
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={() => (open ? close() : show())}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
          e.preventDefault();
          show();
        }}
        className={className}
      >
        {children}
        <ChevronDown className={`size-3 shrink-0 text-slate-500 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open &&
        createPortal(
          <div
            ref={popover}
            style={place}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                close();
              }
            }}
            className="menu glass glass-solid fixed z-50 flex flex-col overflow-hidden p-1"
          >
            <ul
              ref={list}
              role="listbox"
              aria-label={label}
              aria-activedescendant={`${id}-${active}`}
              tabIndex={0}
              onKeyDown={onKey}
              className="min-h-0 overflow-y-auto outline-none"
            >
              {options.map((o, i) => (
                <li key={o.value} role="presentation">
                  {o.group && o.group !== options[i - 1]?.group && (
                    <p className="micro px-2.5 pt-2.5 pb-1" aria-hidden>
                      {o.group}
                    </p>
                  )}
                  <div
                    id={`${id}-${i}`}
                    data-index={i}
                    role="option"
                    aria-selected={o.value === value}
                    onPointerMove={() => setActive(i)}
                    onClick={() => choose(i)}
                    className={`flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 ${i === active ? "bg-sky-400/12 text-optic" : ""}`}
                  >
                    <span className="min-w-0 flex-1 truncate">{o.label}</span>
                    {o.detail && <span className="meta shrink-0">{o.detail}</span>}
                    <Check className={`size-3.5 shrink-0 text-ice ${o.value === value ? "" : "invisible"}`} aria-hidden />
                  </div>
                </li>
              ))}
            </ul>
            {footer && <div className="mt-1 border-t border-white/[0.06] px-2.5 py-1">{footer}</div>}
          </div>,
          document.body,
        )}
    </>
  );
}

/** An icon button that opens a small panel under it. A click elsewhere or Esc closes it. */
export function Popover({
  label,
  icon: Icon,
  className,
  buttonClass = "",
  children,
}: {
  label: string;
  icon: LucideIcon;
  className: string;
  buttonClass?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    addEventListener("pointerdown", away, true);
    return () => removeEventListener("pointerdown", away, true);
  }, [open]);
  return (
    <div ref={root} className="relative" onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
      <button type="button" className={`icon-btn ${buttonClass}`} aria-expanded={open} aria-label={label} title={label} onClick={() => setOpen(!open)}>
        <Icon />
      </button>
      {open && <div className={`menu glass glass-solid absolute top-full right-0 z-50 mt-2 ${className}`}>{children}</div>}
    </div>
  );
}
