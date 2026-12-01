"use client";
/**
 * Help: the one question-mark tooltip of the app (spec §13).
 *
 *   import { Help } from "@/components/ui/tooltip";
 *   <Help label="Loan-to-value" href="/docs/security-and-risks">Your debt as a share of your collateral.</Help>
 *
 * Props:
 *   label      string     the term being explained; the trigger's accessible name is "Help: <label>"
 *   children   ReactNode  one short plain sentence
 *   href?      string     optional docs section, shown as a "Learn more" link (for example "/docs/automation")
 *   topic?     string     value of data-help on the trigger; defaults to the label in kebab-case
 *   linkLabel? string     text of the link, default "Learn more"
 *   className? string     classes for the inline wrapper (spacing, alignment); default "ml-1.5"
 *
 * Behaviour: opens on mouse hover, on keyboard focus and on tap or click (which pins it); closes on Escape, when
 * focus leaves it, on a tap outside, and on a second tap. The link sits right after the trigger in the tab order,
 * so a keyboard user reaches it with one Tab.
 *
 * Accessibility: the trigger is a real <button> with aria-expanded, aria-controls and aria-describedby pointing at
 * the bubble, which stays in the document while closed (hidden), so the sentence is announced on focus. A bubble
 * without a link is role="tooltip"; one with a link is a small non-modal popover (role="note"), because a tooltip
 * must not hold interactive content.
 *
 * Layout: the trigger is an 18px inline circle drawn as an SVG, so it adds no text to its parent's innerText. The
 * bubble is position: fixed and placed from the trigger's rectangle: it never shifts layout, is never clipped by a
 * scrolling or overflow-hidden ancestor, and is clamped inside the viewport (12px margin) at any width, so it cannot
 * cause horizontal page overflow. It flips above the trigger when there is no room below.
 *
 * Do not nest it inside a <button>, an <a> or a <summary>: place it next to the label instead.
 */
import Link from "next/link";
import { type ReactNode, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { cx } from "./core";

export type HelpProps = {
  label: string;
  children: ReactNode;
  href?: string;
  topic?: string;
  linkLabel?: string;
  className?: string;
};

const MARGIN = 12;
const CLOSED = { hover: false, focus: false, pin: false };

function kebab(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function Help({ label, children, href, topic, linkLabel = "Learn more", className = "ml-1.5" }: HelpProps) {
  const id = useId();
  const wrapper = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLSpanElement>(null);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [why, setWhy] = useState(CLOSED);
  const open = why.hover || why.focus || why.pin;

  const close = useCallback(() => setWhy(CLOSED), []);
  const cancelLeave = () => {
    if (leaveTimer.current) clearTimeout(leaveTimer.current);
    leaveTimer.current = null;
  };

  /** Puts the bubble under (or above) the trigger, inside the viewport. Direct style writes: no re-render on scroll. */
  const place = useCallback(() => {
    const button = trigger.current;
    const box = bubble.current;
    if (!button || !box) return;
    const at = button.getBoundingClientRect();
    const viewportWidth = document.documentElement.clientWidth;
    const viewportHeight = window.innerHeight;
    const width = box.offsetWidth;
    const height = box.offsetHeight;
    const left = Math.max(MARGIN, Math.min(at.left + at.width / 2 - width / 2, viewportWidth - width - MARGIN));
    const above = at.bottom + height + MARGIN > viewportHeight && at.top - height >= MARGIN;
    box.style.left = `${Math.round(left)}px`;
    box.style.top = `${Math.round(above ? at.top - height : at.bottom)}px`;
    box.dataset.side = above ? "top" : "bottom";
  }, []);

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // The first Escape closes the bubble only, also inside a dialog.
      event.preventDefault();
      event.stopPropagation();
      if (bubble.current?.contains(document.activeElement)) trigger.current?.focus({ preventScroll: true });
      close();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapper.current?.contains(event.target as Node)) close();
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("scroll", place, { capture: true, passive: true });
    window.addEventListener("resize", place);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open, close, place]);

  useEffect(() => cancelLeave, []);

  return (
    <span
      ref={wrapper}
      className={cx("inline-flex shrink-0 align-middle", className)}
      onPointerEnter={(event) => {
        if (event.pointerType !== "mouse") return;
        cancelLeave();
        setWhy((now) => ({ ...now, hover: true }));
      }}
      onPointerLeave={(event) => {
        if (event.pointerType !== "mouse") return;
        cancelLeave();
        leaveTimer.current = setTimeout(() => setWhy((now) => ({ ...now, hover: false })), 120);
      }}
      onFocus={() => setWhy((now) => ({ ...now, focus: true }))}
      onBlur={(event) => {
        if (!wrapper.current?.contains(event.relatedTarget as Node | null)) close();
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-label={`Help: ${label}`}
        aria-expanded={open}
        aria-controls={id}
        aria-describedby={id}
        data-testid="help"
        data-help={topic ?? kebab(label)}
        data-state={open ? "open" : "closed"}
        onClick={(event) => {
          // Never activates a surrounding label, row link or form.
          event.preventDefault();
          event.stopPropagation();
          setWhy((now) => (now.pin ? CLOSED : { ...now, pin: true }));
        }}
        className={cx(
          "relative grid size-[1.125rem] place-items-center rounded-full border text-muted transition-colors before:absolute before:-inset-2.5 before:content-[''] hover:border-fg hover:text-fg",
          open ? "border-fg text-fg" : "border-line-strong",
        )}
      >
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M8.5 8.5a3.6 3.6 0 0 1 7 1.2c0 2.4-3.5 3-3.5 5.3M12 19.5h.01" />
        </svg>
      </button>
      {/* The outer span carries a transparent 6px bridge, so the pointer can travel from the trigger to the link. */}
      <span ref={bubble} id={id} role={href ? "note" : "tooltip"} hidden={!open} data-testid="help-bubble" className="fixed top-0 left-0 z-50 w-64 max-w-[calc(100vw-1.5rem)] py-1.5 text-left text-[0.8125rem] leading-5 font-normal tracking-normal whitespace-normal text-fg normal-case">
        <span className="block rounded-control border border-line-strong bg-surface px-3 py-2.5">
          <span className="block">{children}</span>
          {href ? (
            <Link href={href} onClick={close} aria-label={`${linkLabel}: ${label}`} className="mt-1.5 inline-flex min-h-6 items-center font-medium underline underline-offset-4">
              {linkLabel}
            </Link>
          ) : null}
        </span>
      </span>
    </span>
  );
}
