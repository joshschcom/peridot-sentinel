/** Stable art filenames. Family and product slots can be commissioned independently. */
export const FOUNDATION = ["automation", "strategies", "protection", "liquidity", "vaults", "studio", "connect", "multichain"] as const;

export const PRODUCTS = {
  "product-portfolio": { type: "Allocation", candidate: "portfolio" },
  "product-automation": { type: "Rules", candidate: "automation" },
  "product-alpha": { type: "Research", candidate: "alpha" },
  "product-protection": { type: "Protection", candidate: "protection" },
  "product-savings": { type: "Savings", candidate: "savings" },
  "product-lending": { type: "Lending", candidate: "lending" },
  "product-trading": { type: "Exchange", candidate: "trading" },
  "product-studio": { type: "Workshop", candidate: "studio" },
  "product-connect": { type: "Connect", candidate: "connect" },
  "product-intelligence": { type: "Intelligence", candidate: "intelligence" },
  "product-banking": { type: "Funding", candidate: "banking" },
  "product-activation": { type: "Review", candidate: "activation" },
  "product-docs": { type: "Guide" },
  "product-evidence": { type: "Receipts" },
  "product-yield": { type: "Yield", candidate: "yield" },
} as const;

export const FAMILIES = {
  "everyday-savings": { type: "Reserve", candidate: "savings" },
  "passive-income": { type: "Income", candidate: "lending" },
  "balanced-portfolio": { type: "Balance", candidate: "portfolio" },
  "stay-balanced": { type: "Rebalance", candidate: "automation" },
  "alpha-hunter": { type: "Research", candidate: "alpha" },
  "debt-protection": { type: "Debt cover", candidate: "protection" },
  "smart-yield": { type: "Yield", candidate: "yield" },
  "custom-strategy": { type: "Your rules", candidate: "studio" },
  "monthly-investor": { type: "Monthly", candidate: "monthly-investor" },
  "auto-compound": { type: "Reinvest", candidate: "auto-compound" },
  "take-profit": { type: "Trim gains", candidate: "take-profit" },
  "market-protection": { type: "Risk limits", candidate: "market-protection" },
  "liquidity-income": { type: "Liquidity", candidate: "liquidity-income" },
  "leveraged-growth": { type: "Leverage", candidate: "leveraged-growth" },
} as const;

type Foundation = typeof FOUNDATION[number];
type Product = keyof typeof PRODUCTS;
type Family = keyof typeof FAMILIES;
export type ArtName = Foundation | Product | Family;

export const ART = [...FOUNDATION, ...(Object.keys(PRODUCTS) as Product[]), ...(Object.keys(FAMILIES) as Family[])];

const scopedSlots = { ...PRODUCTS, ...FAMILIES };

export type ArtSource = { kind: "render" | "candidate" | "fallback"; src: string } | { kind: "type"; label: string };
export function artworkSource(name: ArtName, theme: "light" | "dark", exists: (file: string) => boolean): ArtSource {
  for (const ext of ["avif", "webp", "png"]) {
    const file = name + "-" + theme + "." + ext;
    if (exists(file)) return { kind: "render", src: "/art/" + file };
  }
  const slot = scopedSlots[name as Product | Family];
  if (slot) {
    if ("candidate" in slot) {
      const file = "candidates/" + slot.candidate + ".webp";
      if (exists(file)) return { kind: "candidate", src: "/art/" + file };
    }
    return { kind: "type", label: slot.type };
  }
  const file = name + "-" + theme + ".svg";
  return exists(file) ? { kind: "fallback", src: "/art/" + file } : { kind: "type", label: name };
}
