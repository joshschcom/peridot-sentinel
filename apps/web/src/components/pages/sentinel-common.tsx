"use client";
import { SourceTag } from "@/components/domain/policy-card";
import { services } from "@/services";

/**
 * Head of the pages that show a Sentinel account: one large title and at most one short line under it.
 * `eyebrow` is still accepted so existing callers compile; it is no longer rendered. The data-source tag is shown
 * only for example data: on a live deployment the network is already named in the shell.
 */
export function SentinelHeader({ title, description, actions }: { title: string; description: string; eyebrow?: string; actions?: React.ReactNode }) {
  const example = services.account.source === "fixture";
  return (
    <header className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="title">{title}</h1>
        <p className="mt-2 max-w-xl text-[0.9375rem] text-muted">{description}</p>
      </div>
      {example || actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {example ? <SourceTag source="fixture" /> : null}
          {actions}
        </div>
      ) : null}
    </header>
  );
}
