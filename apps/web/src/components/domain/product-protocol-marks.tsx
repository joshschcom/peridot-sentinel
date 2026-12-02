import { AssetIcon, ProtocolIcon } from "@/components/marks";
import { CURATED } from "@/lib/strategy";
import { observation } from "@/services/chain/market-metrics";
import type { ConsumerStrategy } from "@/lib/consumer-strategies";

const providers: Partial<Record<ConsumerStrategy["slug"], readonly ("aave" | "spark" | "peridot" | "onchainos")[]>> = {
  "everyday-savings": ["spark"],
  "passive-income": ["aave"],
  "smart-yield": ["aave", "spark"],
  "balanced-portfolio": ["peridot"],
  "stay-balanced": ["peridot"],
  "debt-protection": ["peridot"],
  "alpha-hunter": ["onchainos"],
  "custom-strategy": ["peridot"],
};

export function ProductProtocolMarks({ product }: { product: ConsumerStrategy }) {
  return providers[product.slug]?.map(protocol => <ProtocolIcon key={protocol} protocol={protocol} size={20} />) ?? null;
}

export function ProductAssetMarks({ product }: { product: ConsumerStrategy }) {
  if (product.assetIds?.length) {
    return product.assetIds.map(id => <AssetIcon key={id} assetId={id} size={20} />);
  }
  if (product.slug === "smart-yield") {
    return <>
      <AssetIcon chainId={observation.chainId} address={observation.spark.asset} symbol="USDC" size={20} />
      <AssetIcon chainId={observation.chainId} address={observation.spark.vault} symbol="spUSDC" size={20} />
    </>;
  }
  const template = product.profile && CURATED.find(entry => entry.template.profile === product.profile)?.template;
  return template ? template.allowedAssets.map(asset =>
    <AssetIcon key={asset.address} chainId={template.chainId} address={asset.address} symbol={asset.symbol} size={20} />
  ) : null;
}
