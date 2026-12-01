/**
 * Hero product preview: a phone showing the Portfolio screen, drawn in markup so it follows the page theme.
 * Every figure in it is an illustration and is labelled as one; nothing here is read from a chain or an account.
 */
export function HeroPreview() {
  return (
    <figure className="relative w-full" aria-label="Illustrative preview with example numbers: a portfolio balance, two strategies and one refused action" data-testid="hero-preview">
      <div className="relative overflow-hidden rounded-tile bg-subtle px-6 pt-16 sm:px-10 sm:pt-20 lg:h-[40rem]">
        <figcaption className="absolute top-5 left-5 inline-flex h-7 items-center rounded-full border border-line-strong bg-bg px-3 text-xs font-medium text-muted sm:top-6 sm:left-6">
          <span data-testid="hero-preview-label">Illustrative · example numbers, not live data</span>
        </figcaption>

        {/* The phone runs off the bottom of the tile, so it reads as an object in a studio rather than a card. */}
        <div className="relative mx-auto -mb-24 w-full max-w-[20rem] rounded-[2.75rem] border-[0.625rem] border-device bg-bg sm:-mb-28 lg:max-w-[21.5rem]" aria-hidden="true">
          <div className="mx-auto mt-2.5 h-5 w-24 rounded-full bg-device" />
          <div className="px-5 pt-6 pb-32">
            <p className="text-[0.8125rem] font-medium text-muted">Portfolio</p>
            <p className="num mt-2 text-[2.5rem] leading-none font-semibold tracking-[-0.045em]">$12,480.00</p>
            <p className="mt-2 text-xs text-faint">Example balance</p>

            <div className="mt-6 flex h-1.5 gap-1 overflow-hidden rounded-full">
              <span className="w-[56%] rounded-full bg-fg" />
              <span className="w-[30%] rounded-full bg-line-strong" />
              <span className="w-[14%] rounded-full bg-raised" />
            </div>

            <div className="mt-7 divide-y divide-line border-y border-line">
              <PreviewRow title="Debt protection" detail="Repays when your limit is near" state="Active" tone="success" />
              <PreviewRow title="Agent swap" detail="Your AI, inside a budget" state="Active" tone="success" />
              <PreviewRow title="Borrow" detail="Outside your rules" state="Refused" tone="danger" />
            </div>
          </div>
        </div>
      </div>
    </figure>
  );
}

function PreviewRow({ title, detail, state, tone }: { title: string; detail: string; state: string; tone: "success" | "danger" }) {
  return (
    <div className="flex items-center justify-between gap-3 py-3.5">
      <div className="min-w-0">
        <p className="truncate text-[0.9375rem] font-medium">{title}</p>
        <p className="truncate text-xs text-faint">{detail}</p>
      </div>
      <span className={`inline-flex shrink-0 items-center gap-1.5 text-xs font-medium ${tone === "success" ? "text-success" : "text-danger"}`}>
        <span className="size-1.5 rounded-full bg-current" />
        {state}
      </span>
    </div>
  );
}
