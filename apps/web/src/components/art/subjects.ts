/** Stable art filenames. Family and product slots can be commissioned independently. */
export const FOUNDATION = ["automation", "strategies", "protection", "liquidity", "vaults", "studio", "connect", "multichain"] as const;

export const PRODUCTS = {
  "product-portfolio": { type: "Allocation", studioFile: "portfolio" },
  "product-automation": { type: "Rules", studioFile: "automation" },
  "product-alpha": { type: "Research", studioFile: "alpha" },
  "product-protection": { type: "Protection", studioFile: "protection" },
  "product-savings": { type: "Savings", studioFile: "savings" },
  "product-lending": { type: "Lending", studioFile: "lending" },
  "product-trading": { type: "Exchange", studioFile: "trading" },
  "product-studio": { type: "Workshop", studioFile: "studio" },
  "product-connect": { type: "Connect", studioFile: "connect" },
  "product-intelligence": { type: "Intelligence", studioFile: "intelligence" },
  "product-banking": { type: "Funding", studioFile: "banking" },
  "product-activation": { type: "Review", studioFile: "activation" },
  "product-docs": { type: "Guide" },
  "product-evidence": { type: "Receipts" },
  "product-yield": { type: "Yield", studioFile: "yield" },
} as const;

export const FAMILIES = {
  "everyday-savings": { type: "Reserve", studioFile: "savings" },
  "passive-income": { type: "Income", studioFile: "lending" },
  "balanced-portfolio": { type: "Balance", studioFile: "portfolio" },
  "stay-balanced": { type: "Rebalance", studioFile: "automation" },
  "alpha-hunter": { type: "Research", studioFile: "alpha" },
  "debt-protection": { type: "Debt cover", studioFile: "protection" },
  "smart-yield": { type: "Yield", studioFile: "yield" },
  "custom-strategy": { type: "Your rules", studioFile: "studio" },
  "monthly-investor": { type: "Monthly", studioFile: "monthly-investor" },
  "auto-compound": { type: "Reinvest", studioFile: "auto-compound" },
  "take-profit": { type: "Trim gains", studioFile: "take-profit" },
  "market-protection": { type: "Risk limits", studioFile: "market-protection" },
  "liquidity-income": { type: "Liquidity", studioFile: "liquidity-income" },
  "leveraged-growth": { type: "Leverage", studioFile: "leveraged-growth" },
} as const;

type Foundation = typeof FOUNDATION[number];
type Product = keyof typeof PRODUCTS;
type Family = keyof typeof FAMILIES;
export type ArtName = Foundation | Product | Family;

export const ART = [...FOUNDATION, ...(Object.keys(PRODUCTS) as Product[]), ...(Object.keys(FAMILIES) as Family[])];

const foundationSlots = {
  automation: { type: "Automation", studioFile: "automation" },
  strategies: { type: "Strategies", studioFile: "portfolio" },
  protection: { type: "Protection", studioFile: "protection" },
  liquidity: { type: "Trading", studioFile: "trading" },
  vaults: { type: "Savings", studioFile: "savings" },
  studio: { type: "Studio", studioFile: "studio" },
  connect: { type: "Connect", studioFile: "connect" },
  multichain: { type: "Networks" },
} satisfies Record<Foundation, { type: string; studioFile?: string }>;

const slots = { ...foundationSlots, ...PRODUCTS, ...FAMILIES };

export type ArtSource = { kind: "render" | "approved" | "fallback"; src: string } | { kind: "type"; label: string };
export function artworkSource(name: ArtName, theme: "light" | "dark", exists: (file: string) => boolean): ArtSource {
  for (const ext of ["avif", "webp", "png"]) {
    const file = name + "-" + theme + "." + ext;
    if (exists(file)) return { kind: "render", src: "/art/" + file };
  }
  const slot = slots[name];
  if ("studioFile" in slot) {
    // Preserve the published asset URLs used by saved pages and the founder review.
    const file = "candidates/" + slot.studioFile + ".webp";
    if (exists(file)) return { kind: "approved", src: "/art/" + file };
  }
  if (name in foundationSlots) {
    const file = name + "-" + theme + ".svg";
    if (exists(file)) return { kind: "fallback", src: "/art/" + file };
  }
  return { kind: "type", label: slot.type };
}
