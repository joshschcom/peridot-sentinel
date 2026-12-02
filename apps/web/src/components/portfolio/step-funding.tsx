"use client";
import { AssetIcon } from "@/components/marks";
import { useQuery } from "@tanstack/react-query";
import { erc20Abi } from "viem";
import { useState } from "react";
import { WalletButton } from "@/components/shell/wallet-button";
import { useMarkets } from "@/hooks/use-data";
import { useWallet } from "@/hooks/use-wallet";
import { formatAmount, usdValueE18 } from "@/lib/amount";
import { type FundingRail, formatMoney, parseMoney, usdE18ToCents, walletFunding } from "@/lib/portfolio/plan";
import { client } from "@/services/chain/client";
import { services } from "@/services";
import { BankFunding } from "./bank-funding";
import { Choice, HandoffLink, ROWS, StatusMark } from "./bits";
import { assetOf, type StepProps } from "./model";

export function StepFunding(props: StepProps) {
  const { draft, update, view, art } = props;
  const rail = view.funding.find((item) => item.id === draft.funding);
  const supply = draft.allocations.map((row) => assetOf(view,row.assetId)?.handoff).find((flow) => flow?.id === "supply");
  const deposit = props.plan.ok && view.environment === "testnet" && rail?.id === "wallet" && rail.activatable && supply;
  const cards = {
    wallet: { art: "product-connect", body: view.environment === "mainnet" ? "Save your wallet as a funding preference for this mainnet draft." : undefined },
    "crypto-transfer": { art: "product-trading", body: "Save a transfer preference. The Builder does not issue a receiving address." },
    "bridge-sepa": { art: "product-banking", body: "Bank deposits are planned. An IBAN is unavailable." },
  } as const;
  return (
    <div className="space-y-6">
      <div role="radiogroup" aria-label="Funding method" className="grid gap-3 sm:grid-cols-2">
        {view.funding.map((rail) => {
          if (!Object.hasOwn(cards, rail.id)) return null;
          const id = rail.id as FundingRail;
          const card = cards[id];
          return <Choice key={id} image={art?.[card.art]} selected={draft.funding === id}
            onSelect={() => update((now) => ({ ...now, funding: id }))} title={rail.label}
            body={card.body ?? rail.reason} aside={<StatusMark item={rail} />} quiet={!rail.activatable}
            testid={`builder-funding-${id}`} />;
        })}
      </div>
      {draft.funding === "bridge-sepa" && <BankFunding status={{state:"planned"}} />}
      {deposit && <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-subtle p-4"><div><p className="font-medium">Deposit test tokens</p><p className="text-sm text-muted">Review the asset and amount in Earn before signing.</p></div><HandoffLink step="6" to={deposit} label="Review testnet deposit" /></div>}
      {draft.funding === "wallet" && (view.environment === "testnet" ? <WalletAssets {...props} /> : <p className="text-sm text-muted">Public mainnet funding is closed. Wallet balances are available on Portfolio.</p>)}
    </div>
  );
}

function WalletAssets({ plan, view, draft }: StepProps) {
  const wallet = useWallet();
  const markets = useMarkets();
  const [excluded, setExcluded] = useState<string[]>([]);
  const owner = wallet.status === "connected" && wallet.chainId === view.chainId ? wallet.address : null;
  const assets = draft.allocations.map((entry) => assetOf(view, entry.assetId));
  const readable = assets.every((asset) => asset?.address && asset.chainId === view.chainId);
  const balances = useQuery({
    queryKey: ["builder-wallet-balances", view.chainId, owner, assets.map((asset) => asset?.address)],
    enabled: Boolean(owner && readable && plan.ok && services.market.source === "chain"),
    queryFn: async () => Promise.all(assets.map((asset) => client().readContract({ address: asset!.address!, abi: erc20Abi, functionName: "balanceOf", args: [owner!] }))),
    retry: false,
  });
  if (!plan.ok) return <p className="text-sm text-muted">Complete the plan to see its funding breakdown.</p>;
  if (!readable || services.market.source !== "chain") return <p className="text-sm text-muted">A live wallet breakdown is unavailable for one or more assets in this plan.</p>;
  if (!owner) return <div className="space-y-3"><p className="text-sm text-muted">Connect a wallet on X Layer testnet to read its available test tokens.</p><WalletButton prominent /></div>;
  if (!balances.data) return <p role="status" className="text-sm text-muted">{balances.isError ? "Wallet balances could not be read." : "Reading your testnet balances…"}</p>;

  const marketList = markets.data?.status === "ok" ? markets.data.value : [];
  const holdings = assets.map((asset, index) => {
    const balance = balances.data[index]!;
    const leg = marketList.flatMap((market) => [market.collateral, market.debt]).find(({ token, price }) => token.address.status === "ok" && token.address.value.toLowerCase() === asset!.address!.toLowerCase() && price.status === "ok" && price.value.fresh);
    const priced = draft.displayCurrency === "USD" && asset!.priceSource === "testnet-mock-price" && leg?.price.status === "ok" ? leg.price.value.usdE18 : null;
    return { assetId: asset!.id, valueCents: excluded.includes(asset!.id) ? 0n : priced === null ? null : usdE18ToCents(usdValueE18(balance, asset!.decimals, priced)) };
  });
  const held = holdings.reduce((sum, item) => sum + (item.valueCents ?? 0n), 0n);
  const target = parseMoney(draft.targetAmount) ?? held;
  const result = walletFunding(plan.config, holdings, target > held ? target - held : 0n);
  return (
    <section>
      <h3 className="font-semibold">Wallet funding breakdown</h3>
      <p className="mt-1 text-sm text-muted">Select the wallet balances to include. Any additional budget remains to be funded.</p>
      <ul className={`mt-3 ${ROWS}`}>
        {assets.map((asset, index) => {
          const row = result.ok ? result.rows.find((entry) => entry.assetId === asset!.id) : null;
          return <li key={asset!.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><label className="flex items-center gap-2">
            <input type="checkbox" checked={!excluded.includes(asset!.id)} onChange={(event) => {
              const include = event.target.checked;
              setExcluded((previous) => include ? previous.filter((id) => id !== asset!.id) : [...previous, asset!.id]);
            }} aria-label={`Use wallet ${asset!.symbol} for funding`} />
            <AssetIcon assetId={asset!.id} size={22}/><span>{formatAmount(balances.data[index]!, asset!.decimals)} {asset!.symbol}</span>
          </label>{row && <span className="text-muted">{row.action === "keep" ? "Keep on target" : (row.action === "reduce" ? "Above target by " : "Below target by ") + formatMoney(row.deltaCents < 0n ? -row.deltaCents : row.deltaCents, draft.displayCurrency)}</span>}</li>;
        })}
      </ul>
      {result.ok && target < held && <p className="mt-3 text-sm text-muted">Selected balances exceed your budget. Differences use their full value of {formatMoney(held, draft.displayCurrency)}.</p>}
      <p className="mt-3 text-sm text-muted">{result.ok ? "Target differences use mock test prices. Review each conversion, minimum output and network fee in its transaction form." : "Target differences require a fresh price for each chosen asset in your display currency."}</p>
    </section>
  );
}
