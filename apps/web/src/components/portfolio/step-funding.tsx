"use client";
import Link from "next/link";
import { AssetIcon } from "@/components/marks";
import { useQuery } from "@tanstack/react-query";
import { erc20Abi, isAddress, zeroAddress } from "viem";
import { useState } from "react";
import { WalletButton } from "@/components/shell/wallet-button";
import { useMarkets } from "@/hooks/use-data";
import { useWallet } from "@/hooks/use-wallet";
import { handoff, TESTNET_FAUCET_URL } from "@/lib/portfolio/capabilities";
import { STRATEGY_CONTEXT, V2_OWNER_PARSED, VAULT_UI_ON } from "@/lib/strategy-context";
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
  const selectedWallet = props.plan.ok && view.environment === "testnet" && rail?.id === "wallet" && rail.activatable;
  const cards = {
    wallet: { art: "product-connect", body: view.environment === "mainnet" ? "Save your wallet as a funding preference for this mainnet draft." : undefined },
    "crypto-transfer": { art: "product-trading", body: "Save a transfer preference. The Builder does not issue a receiving address." },
    "bridge-sepa": { art: "product-banking", body: "Bank deposits are planned. An IBAN is unavailable." },
  } as const;
  return (
    <div className="space-y-6">
      {view.environment === "mainnet" ? <details className="rounded-control border border-line px-4 text-sm" data-testid="builder-beta-readiness">
        <summary className="min-h-11 cursor-pointer py-3 font-medium">When will mainnet funding open?</summary>
        <p className="pb-4 text-muted">The unsigned factory proposal starts with an allowlist capped at 10 accounts. Public deposits remain closed while the user-account factory awaits approved deployment and verification.</p>
      </details> : <div className="rounded-control border border-line p-4 text-sm" data-testid="builder-test-gas">
        <p className="font-semibold">Test OKB pays for network fees</p>
        <p className="mt-1 text-muted">{TESTNET_FAUCET_URL ? <>Request test OKB for your own wallet on X Layer testnet (1952). The market and vault screens provide their own mock assets. <a href={TESTNET_FAUCET_URL} target="_blank" rel="noreferrer" className="font-medium text-fg underline underline-offset-4">Open the X Layer gas faucet</a></> : "The public gas faucet is unavailable for this network profile."}</p>
      </div>}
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
      {selectedWallet && <TestnetFundingRoutes {...props}/>}
      {draft.funding === "wallet" && (view.environment === "testnet" ? <WalletAssets {...props} /> : <p className="text-sm text-muted">Public mainnet funding is closed. Wallet balances are available on Portfolio.</p>)}
    </div>
  );
}

function TestnetFundingRoutes({draft, view}: StepProps) {
  const allocations = draft.allocations.map(row => assetOf(view, row.assetId));
  const lending = allocations.some(asset => asset?.handoff?.id === "supply");
  const market = STRATEGY_CONTEXT.v1?.markets[0]?.controller;
  const controller = lending && typeof market === "string" && isAddress(market) && market !== zeroAddress ? market : null;
  const base = V2_OWNER_PARSED?.status === "ok" && V2_OWNER_PARSED.value.chainId === 1952 ? V2_OWNER_PARSED.value : null;
  const matches = (address?: string) => Boolean(address && allocations.some(asset => asset?.handoff?.id === "trade" && asset.address?.toLowerCase() === address.toLowerCase()));
  const baseToken = base?.writes && matches(base.tokens.wokb.address);
  const vaultToken = VAULT_UI_ON && matches(base?.vault?.asset.address);
  const swapToken = matches(base?.tokens.usdc.address);
  const repay = view.strategyCategories.find(category => category.sdkTemplate === "debt-protection-v1")?.handoff;
  const linkStyle = "inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4";
  return <section className="space-y-4 rounded-card border border-line bg-surface p-4" data-testid="builder-test-token-routes">
    <h3 className="font-semibold">Get test assets for this plan</h3>
    {controller && <div>
      <ol className="list-decimal space-y-2 pl-5 text-sm text-muted">
        <li>Open Supply in the mCOL / mUSD market. Choose “Mint test tokens to my wallet” and review two transactions for 1,000 of each mock token.</li>
        <li>Create your lending account in Portfolio, then select that account in the market to review a supply.</li>
        <li>To withdraw, first redeem supplied tokens in the market. Then withdraw idle tokens to your wallet from Portfolio.</li>
      </ol>
      <div className="mt-2 flex flex-wrap items-center gap-x-4">
        <HandoffLink step="6" to={{...handoff("supply"), href:`/markets/${controller}?view=earn`}} label="Review testnet deposit" />
        <Link className={linkStyle} href="/portfolio?builderStep=6#accounts">My lending account and withdrawals</Link>
        {repay && <Link className={linkStyle} href={`${repay.href}&builderStep=6`}>Optional repay-only grant</Link>}
      </div>
    </div>}
    {(baseToken || vaultToken || swapToken) && <div>
      <p className="text-sm text-muted">In Trade, connect your wallet and open your own test accounts. The reference quote shows the demo account separately.</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">
        {baseToken && <li>The base account can mint 1 mWOKB directly to itself. Review an optional spending-limited swap grant there.</li>}
        {vaultToken && <li>The vault account can mint 12 mUSDC to itself. Set deposit limits there. Withdrawals and redemptions return mUSDC to your vault account.</li>}
        {swapToken && !vaultToken && <li>The base account has no mUSDC mint button. Vault provisioning is unavailable for this plan in this build.</li>}
      </ul>
      <div className="mt-2"><HandoffLink step="6" to={handoff("trade")} label="Open my test accounts in Trade" /></div>
    </div>}
    {!controller && !baseToken && !vaultToken && !swapToken && <p className="text-sm text-muted">The assets in this plan have no verified public test-token funding route in this build. You can save the allocation as a draft.</p>}
  </section>;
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
      <p className="mt-1 text-sm text-muted">These balances cover your wallet only. Test tokens minted directly to a Sentinel account appear in that account.</p>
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
