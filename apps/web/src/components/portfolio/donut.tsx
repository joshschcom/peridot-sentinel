"use client";
/**
 * The allocation donut. Drawn in SVG from the plan's basis points: the ring has a path length of 10 000, so every
 * arc is the weight itself and no float decides a length. Colour comes from the tokens only: one ink at stepped
 * opacities, the reserve as a pale arc, and what is not allocated yet as the empty track.
 *
 * Motion: arcs grow and move with a CSS transition. `prefers-reduced-motion` switches every transition off
 * globally (globals.css), and the final state never depends on the animation.
 *
 * Accessibility: the SVG is one image whose description lists every slice in words, and the legend next to it
 * carries the same numbers as text.
 */
import { useId } from "react";
import { cx } from "@/components/ui/core";
import { BPS_TOTAL, percentText } from "@/lib/portfolio/plan";

export interface DonutSlice {
  id: string;
  label: string;
  bps: number;
}

/** Ink steps for the slices, darkest first. Neighbours always differ; after six the steps repeat. */
export const SHADES = ["opacity-100", "opacity-70", "opacity-50", "opacity-35", "opacity-25", "opacity-15"] as const;
export const shadeOf = (index: number): string => SHADES[index % SHADES.length]!;

const GAP = 60; // basis points of ring left open between two arcs

export function AllocationDonut({ slices, reserveBps, budget, size = "lg", className }: { slices: DonutSlice[]; reserveBps: number; budget?: string; size?: "sm" | "lg"; className?: string }) {
  const titleId = useId();
  const descId = useId();
  const allocated = slices.reduce((sum, slice) => sum + slice.bps, 0);
  const assigned = allocated + reserveBps;
  const open = BPS_TOTAL - assigned;
  const parts = [...slices.map((slice, index) => ({ ...slice, tone: cx("stroke-fg", shadeOf(index)) })), ...(reserveBps > 0 ? [{ id: "reserve", label: "Reserve", bps: reserveBps, tone: "stroke-line-strong" }] : [])];
  let start = 0;
  const arcs = parts.map((part) => {
    const from = start;
    start += part.bps;
    // A sliver stays visible; a full ring has no gap.
    const length = Math.max(part.bps - (parts.length > 1 || open > 0 ? GAP : 0), Math.min(part.bps, 12));
    return { ...part, from, length };
  });
  const description = slices.length === 0 ? "No asset chosen yet." : `${slices.map((slice) => `${slice.label} ${percentText(slice.bps)}%`).join(", ")}${reserveBps > 0 ? `, reserve ${percentText(reserveBps)}%` : ""}${open > 0 ? `, ${percentText(open)}% not allocated` : open < 0 ? `, ${percentText(-open)}% over 100%` : ""}.`;
  return (
    <div className={cx("relative mx-auto aspect-square w-full", size === "lg" ? "max-w-[17.5rem]" : "max-w-[9.5rem]", className)} data-testid="builder-donut" data-allocated={allocated} data-reserve={reserveBps} data-slices={slices.length}>
      <svg viewBox="0 0 120 120" role="img" aria-labelledby={`${titleId} ${descId}`} className="block size-full -rotate-90">
        <title id={titleId}>Target allocation</title>
        <desc id={descId}>{description} {budget && `Target capital ${budget}.`}</desc>
        <circle cx="60" cy="60" r="50" fill="none" strokeWidth={size === "lg" ? 11 : 13} className="stroke-raised" />
        {open < 0
          ? null
          : arcs.map((arc) => (
              <circle key={arc.id} cx="60" cy="60" r="50" fill="none" pathLength={BPS_TOTAL} strokeWidth={size === "lg" ? 11 : 13} strokeDasharray={`${arc.length} ${BPS_TOTAL - arc.length}`} strokeDashoffset={-arc.from} className={cx("transition-[stroke-dasharray,stroke-dashoffset] duration-500 ease-out", arc.tone)} data-slice={arc.id} />
            ))}
      </svg>
      <div className="pointer-events-none absolute inset-0 grid place-items-center text-center" aria-hidden="true">
        <div className="max-w-[72%]">
          <p className={cx("num break-words font-semibold leading-none tracking-[-0.04em]", size === "lg" ? (budget && budget.length > 10 ? "text-xl" : "text-3xl") : (budget ? "text-sm" : "text-xl"), open < 0 ? "text-danger" : "")} data-testid="builder-donut-total">
            {budget ?? `${percentText(Math.max(assigned, 0))}%`}
          </p>
          <p className={cx("text-muted", size === "lg" ? "mt-1.5 text-[0.8125rem]" : "mt-0.5 text-[0.6875rem]")}>{open === 0 ? (budget ? "target capital" : "allocated") : open > 0 ? `${percentText(open)}% left` : "over 100%"}</p>
        </div>
      </div>
    </div>
  );
}
