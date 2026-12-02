import { IconConnect, IconCircuit, IconDocs, IconMarkets, IconPortfolio, IconShield, IconTrade, PeridotMark } from "../ui/icons";
import {
  resolveAsset,
  resolveNetwork,
  resolveProtocol,
  type AssetReference,
  type ChainRef,
  type Mark,
} from "../../lib/mark-identity";
import { LocalImage } from "./local-image";

export type { AssetReference, ChainRef } from "../../lib/mark-identity";

interface Presentation {
  size?: number;
  className?: string;
  /** Supply an empty label when surrounding text already conveys the entire identity. */
  label?: string;
}
export type AssetIconProps = AssetReference & Presentation;
export type ProtocolIconProps = Presentation & { protocol: string };
export type NetworkIconProps = Presentation & { chainId: ChainRef | undefined };

const vectors = new Set([
  "btc",
  "eth",
  "sol",
  "usdc",
  "usdt",
  "eurc",
  "pyusd",
  "dai",
  "avax",
  "xlm",
  "bnb",
  "sui",
  "aave",
  "spark",
  "base",
  "okx",
  "xlayer",
]);
const lightBacking = new Set(["okx", "xlayer", "xlm", "eth"]);

function Fallback({ mark, size }: { mark: Mark; size: number }) {
  const glyphSize = Math.round(size * 0.64);
  if (mark.id === "uniswap") return <IconTrade size={glyphSize} />;
  if (mark.id === "peridot") return <PeridotMark size={glyphSize} />;
  switch (mark.glyph) {
    case "collateral":
      return <IconShield size={glyphSize} />;
    case "security":
      return <IconMarkets size={glyphSize} />;
    case "treasury":
      return <IconDocs size={glyphSize} />;
    case "vault":
      return <IconPortfolio size={glyphSize} />;
    case "wrapped":
      return "W";
    case "euro":
      return "€";
    case "dollar":
      return "$";
    case "network":
      return <IconCircuit size={glyphSize} />;
    case "unknown":
      return "?";
    case "token":
      return mark.name.slice(0, 1);
  }
}

function Face({ mark, size }: { mark: Mark; size: number }) {
  const stem = mark.icon;
  const src = stem === "okb" ? "/marks/okb.png" : stem && vectors.has(stem) ? `/marks/${stem}.svg` : null;
  const fallback = <Fallback mark={mark} size={size} />;
  return (
    <span
      aria-hidden="true"
      className="grid h-full w-full place-items-center overflow-hidden rounded-full bg-subtle font-semibold leading-none text-muted"
      style={{ fontSize: Math.max(8, Math.round(size * 0.57)) }}
    >
      {src ? (
        <LocalImage key={src} src={src} size={size} lightBacking={lightBacking.has(stem ?? "")}>
          {fallback}
        </LocalImage>
      ) : (
        fallback
      )}
    </span>
  );
}

function MarkIcon({
  mark,
  testnet = false,
  network,
  size: requestedSize = 24,
  label,
  className = "",
}: Presentation & {
  mark: Mark;
  testnet?: boolean;
  network?: Mark | null;
}) {
  const size = Number.isFinite(requestedSize) ? Math.min(256, Math.max(8, requestedSize)) : 24;
  const wrapper = mark.icon && mark.glyph === "wrapped";
  const share = mark.icon && mark.glyph === "vault";
  const parts = [label ?? mark.name, wrapper ? "Wrapped asset" : share ? "Vault share" : null, network?.name];
  const description = label === "" ? "" : parts.filter(Boolean).join(" · ");
  const title = description && testnet && !/test(net)?\b/i.test(description) ? `${description} · Testnet` : description;
  const badgeSize = Math.max(9, Math.round(size * 0.44));
  return (
    <span
      role={title ? "img" : undefined}
      aria-label={title || undefined}
      aria-hidden={title ? undefined : true}
      title={title || undefined}
      data-mark={mark.id}
      data-network-badge={network?.id}
      data-mark-testnet={testnet || undefined}
      className={`relative inline-flex shrink-0 align-middle ${className}`}
      style={{ width: size, height: size }}
    >
      <Face mark={mark} size={size} />
      {(wrapper || share) && (
        <span
          aria-hidden="true"
          data-instrument={wrapper ? "wrapped" : "vault-share"}
          className="absolute -left-px -bottom-px grid place-items-center rounded-full border border-surface bg-inverse text-on-inverse"
          style={{ width: badgeSize, height: badgeSize }}
        >
          {wrapper ? (
            <IconConnect size={badgeSize - 2} strokeWidth={2.5} />
          ) : (
            <IconPortfolio size={badgeSize - 2} strokeWidth={2.5} />
          )}
        </span>
      )}
      {testnet && (
        <span
          aria-hidden="true"
          className="absolute -top-px -right-px rounded-sm border border-surface bg-warning-soft px-px font-semibold leading-none text-warning"
          style={{ fontSize: Math.max(6, Math.min(9, size * 0.28)) }}
        >
          {size >= 21 ? "Test" : "T"}
        </span>
      )}
      {network && (
        <span
          aria-hidden="true"
          className="absolute -right-px -bottom-px rounded-full border border-surface bg-surface"
          style={{ width: badgeSize, height: badgeSize }}
        >
          <Face mark={network} size={badgeSize} />
        </span>
      )}
    </span>
  );
}

export function AssetIcon({ size, className, label, ...ref }: AssetIconProps) {
  const asset = resolveAsset(ref);
  return <MarkIcon mark={asset} testnet={asset.testnet} size={size} className={className} label={label} />;
}
export function AssetNetworkBadge({ size, className, label, ...ref }: AssetIconProps) {
  const asset = resolveAsset(ref);
  return (
    <MarkIcon
      mark={asset}
      network={resolveNetwork(asset.network)}
      testnet={asset.testnet}
      size={size}
      className={className}
      label={label}
    />
  );
}
export function NetworkIcon({ chainId, ...props }: NetworkIconProps) {
  const network = resolveNetwork(chainId);
  return (
    <MarkIcon
      mark={network ?? { id: "unknown", name: "Unverified network", icon: null, glyph: "unknown" }}
      testnet={network?.testnet}
      {...props}
    />
  );
}
export function ProtocolIcon({ protocol, ...props }: ProtocolIconProps) {
  return <MarkIcon mark={resolveProtocol(protocol)} {...props} />;
}
