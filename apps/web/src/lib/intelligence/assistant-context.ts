import type { QueryClient, QueryKey } from "@tanstack/react-query";
import type { DiscoveryResponse } from "@onchainos/discovery.mjs";
import { formatAmount, formatBps } from "../amount.ts";
import { consumerStrategy, productAction, productStatus, CONSUMER_STRATEGIES, UPCOMING_STRATEGIES } from "../consumer-strategies.ts";
import { EXPANSION } from "../expansion.ts";
import { recentHeartbeat, type RuntimeHealth } from "../runner-status.ts";
import type { Maybe } from "../maybe.ts";
import { formatUsdString, STALE_AFTER_MS, type OkxNetworkView, type OkxQuoteView } from "../okx-portfolio.ts";
import { allocationProblem, formatMoney, parseMoney, percentText, readDraft, toPortfolioConfig, type PortfolioDraft } from "../portfolio/plan.ts";
import { CAPABILITIES } from "../portfolio/capabilities.ts";
import { CURATED, budgetAsset, formatDuration } from "../strategy.ts";
import { observation, ratePercent, liquidationThreshold, trailingShareChange } from "../../services/chain/market-metrics.ts";
import type { Market, SentinelAccount, WalletState } from "../../services/types.ts";
import type { readVenueQuote } from "../../services/chain/expansion.ts";
import type { readVenuePreview } from "../../services/chain/venue-preview.ts";
import type { Answer, AssistantContext, AssistantPage } from "./assistant.ts";

export interface PageReads {
  page: AssistantPage;
  pathname: string;
  template: string | null;
  step: string | null;
  network: "mainnet" | "testnet";
  wallet: WalletState;
  draftText: string | null;
  cache: QueryClient;
  walletRead?: OkxNetworkView;
  accountSource: "chain" | "fixture";
  marketSource: "chain" | "fixture";
  okxSource: "route" | "example";
  now: number;
}
const stepLabels = ["Assets", "Strategy", "Automation", "Management", "Review", "Funding", "Activation"];
const stepNotes = [
  "Select assets, enter a budget if you have one, and assign weights or leave an explicit reserve.",
  "Choose how each allocation is managed. Hold, lending and vault plans can be reviewed individually.",
  "Review automation, Sentinel Signals and protection. Enable a preference to inspect its limits.",
  "Choose a manager. Runtime enrollment and signed permissions are independent decisions.",
  "Check the proposed weights, limits and funding source before saving the draft.",
  "Choose the funding source and review supported testnet deposits in Earn.",
  "Review each milestone and its supporting evidence before confirming an action.",
];
const answer = (title: string, lines: string[], label: string, href: string): Answer => ({ title, lines, sources:[{label,href}] });
const iso = (value: number) => new Date(value).toISOString();
function activeRead<T>(cache: QueryClient, match: (key: QueryKey) => boolean) {
  // A disabled, user-requested quote can have observers. Ignore inactive historical inputs and old wallet keys.
  const entries = cache.getQueryCache().findAll({predicate:q => q.getObserversCount() > 0 && match(q.queryKey)});
  if (entries.length !== 1) return null;
  const entry = entries[0]!;
  if (entry.state.status !== "success" || entry.state.fetchStatus !== "idle") return null;
  return { data:entry.state.data as T, at:entry.state.dataUpdatedAt };
}
function allocation(draft: PortfolioDraft | null) {
  if (!draft) return answer("Your planned allocation",["No saved allocation is available on this device. Choose assets in the Builder to start a plan."],"Open Portfolio Builder","/portfolio/create");
  const catalogue=CAPABILITIES[draft.environment].assets;
  const rows=draft.allocations.map(row => `${catalogue.find(asset=>asset.id===row.assetId)?.symbol ?? row.assetId} ${percentText(row.weightBps)}%`);
  const cents=parseMoney(draft.targetAmount);
  const plan=toPortfolioConfig(draft);
  return answer(draft.name || "Your plan",[
    rows.length ? `Target weights: ${rows.join(", ")}. Reserve: ${percentText(draft.reserveBps)}%.` : "There are no assets in this draft.",
    cents === null ? "The budget is unspecified." : `The target budget is ${formatMoney(cents,draft.displayCurrency)}.`,
    plan.ok ? "The draft passes plan validation. Its target weights do not establish current holdings." : `Draft validation: ${plan.error}`,
  ],"Review saved allocation","/portfolio/create?step=1");
}
function accountOverview(input: PageReads) {
  const {wallet}=input;
  if (wallet.status !== "connected") return answer("Your portfolio",["Your wallet is disconnected. I can explain a draft saved on this device. A wallet balance requires a connected account and a successful read."],"Open Portfolio","/portfolio");
  if (input.network === "mainnet") {
    const row=input.walletRead;
    if (!row || row.chainIndex!=="196" || row.address.toLowerCase()!==wallet.address.toLowerCase()) return answer("Mainnet wallet holdings",["Choose Read X Layer wallet balances to request a current wallet-token observation for your connected address."],"Portfolio balances","/portfolio");
    if (row.status !== "ok" && row.status !== "empty") return answer("Wallet read unavailable",[`The lookup returned ${row.status}. A missing valuation cannot establish a zero balance.`],"Portfolio balances","/portfolio");
    const timestamp=Date.parse(row.observedAt ?? "");
    const stale=!Number.isFinite(timestamp) || input.now-timestamp>STALE_AFTER_MS || timestamp>input.now+5000;
    return answer("X Layer wallet holdings",[
      `${input.okxSource==="example" ? "Example data" : "OKX wallet-token read"} · ${row.observedAt ?? "time unavailable"}${stale ? " · stale or unverified time" : ""}.`,
      row.status==="empty" ? "The provider returned no tokens for this address on X Layer." : `${row.tokens.length} token balances returned. ${row.walletUsd === null ? "Total USD valuation unavailable." : `Reported wallet-token value: ${formatUsdString(row.walletUsd)}.`}`,
      ...row.tokens.slice(0,4).map(token=>`${token.symbol}: ${token.balance}.`),
      "This observation covers wallet tokens on X Layer. Lending positions and other chains need separate reads.",
    ],"Portfolio balances","/portfolio");
  }
  if (wallet.chainId!==1952) return answer("Wallet network mismatch",["The Portfolio view is on X Layer testnet. Its account positions require a wallet on chain 1952."],"Portfolio accounts","/portfolio#accounts");
  const source=input.accountSource;
  const accounts=activeRead<Maybe<SentinelAccount[]>>(input.cache,key=>key[0]==="account" && key[1]===source && key[2]===`${wallet.address}:${wallet.chainId}` && key[3]==="list");
  if (accounts?.data?.status!=="ok") return answer("Testnet positions",["The current page has no successful account read for this wallet. Its positions and permissions are unavailable."],"Portfolio accounts","/portfolio#accounts");
  const own=accounts.data.value.filter(account=>account.owner.status==="ok" && account.owner.value.toLowerCase()===wallet.address.toLowerCase());
  return answer("Testnet account positions",[
    `${source==="fixture" ? "Example fixture" : "Testnet account read"} · ${iso(accounts.at)}. ${own.length} Sentinel lending accounts matched the current wallet.`,
    `${own.filter(account=>account.position.debt>0n).length} of those accounts report outstanding debt. ${own.filter(account=>account.autoRepayTriggerBps>0).length} have a repayment trigger configured. A trigger alone does not establish an active operator grant.`,
  ],"Portfolio accounts","/portfolio#accounts");
}
function marketTopics(input: PageReads): {markets: Answer; risk: Answer} {
  const borrow=input.page==="Borrow";
  const href=borrow ? "/markets?view=borrow" : "/markets?view=earn";
  if(input.network==="mainnet") {
    const {aave,spark,from,to}=observation;
    const change=trailingShareChange(spark.fromAssetsRaw,spark.toAssetsRaw);
    const risk=borrow ? aave.collaterals.map(asset=>`${asset.symbol} had a liquidation threshold of ${formatBps(liquidationThreshold(asset.configuration))} at block ${to.number}.`) : ["Spark’s share value measures the USDC backing each share. Deposits and redemptions depend on the vault.","Aave’s supply APR varies with borrowing demand. A quoted APR can change before withdrawal."];
    const previews = (["aave","spark"] as const).flatMap(venue=>{
      const read=activeRead<Awaited<ReturnType<typeof readVenuePreview>>>(input.cache,key=>key[0]==="venue-preview" && key[1]===196 && key[2]===venue);
      if(!read) return [];
      const metric=venue==="aave" ? "Aave reserve liquidity" : "Spark shares quoted for 100 USDC";
      return [`${metric}: ${read.data.amount} ${read.data.symbol} at block ${read.data.blockNumber}. Read at ${iso(read.at)}.`];
    });
    return { markets:answer(borrow ? "Aave variable borrowing rate" : "Aave and Spark measure different things",[
      `At recorded X Layer block ${to.number} (${to.utc}), Aave's USDC ${borrow ? "variable borrowing" : "supply"} APR was ${ratePercent(borrow ? aave.variableBorrowRateRay : aave.liquidityRateRay)}%.`,
      borrow ? "A variable borrowing rate accrues against outstanding debt. Collateral prices also affect loan-to-value." : `Spark's USDC backing per vault share changed ${change ?? "unavailable"}${change===null ? "" : "%"} between ${from.utc.slice(0,10)} and ${to.utc.slice(0,10)}. This period change is not an annual rate.`,
      "The rate figures are historical observations. Aave supply accrues interest at a variable rate; a Spark withdrawal converts redeemed shares back to underlying assets.",
      ...previews,
    ],"Inspect market observations",href), risk:answer(borrow ? "Collateral and liquidation" : "How to read yield",risk,"Market details",href)};
  }
  const who=input.wallet.status==="connected" ? `${input.wallet.address}:${input.wallet.chainId}` : "nobody";
  const id=input.pathname.startsWith("/markets/") ? input.pathname.split("/")[2] : null;
  const base=(key: QueryKey)=>key[0]==="market" && key[1]===input.marketSource && key[2]===who;
  const list=activeRead<Maybe<Market[]>>(input.cache,key=>base(key) && key[3]==="list");
  const one=id ? activeRead<Maybe<Market>>(input.cache,key=>base(key) && key[3]==="one" && key[4]===id) : null;
  const markets=one?.data.status==="ok" ? [one.data.value] : list?.data.status==="ok" ? list.data.value.filter(m=>!id || m.id===id) : [];
  const stamp=one?.at ?? list?.at;
  return {
    markets:answer("Testnet market rates",markets.length ? [
      `${input.marketSource==="fixture" ? "Example fixture" : "Testnet read"} · ${stamp ? iso(stamp) : "timestamp unavailable"}. Test tokens have no monetary value.`,
      ...markets.slice(0,3).map(m=>{const rate=borrow ? m.debt.borrowAprBps : m.debt.supplyAprBps; return `${m.collateral.token.symbol}/${m.debt.token.symbol} · ${rate.status==="ok" ? formatBps(rate.value) : "unavailable"} ${borrow ? "borrow" : "supply"} APR.`;}),
    ] : ["No current market read is available for this screen. Rates must come from its market service."],"Inspect testnet market",href),
    risk:answer(borrow ? "Loan-to-value limits" : "Lending risk",markets.length ? markets.slice(0,3).map(m=>`${m.collateral.token.symbol}/${m.debt.token.symbol} · maximum borrowing LTV ${formatBps(m.limits.borrowLtvBps)}; liquidation threshold ${formatBps(m.limits.liquidationLtvBps)}. Lower collateral prices increase LTV.`) : ["LTV is debt value divided by collateral value. A current market read is needed to state its borrowing and liquidation thresholds."],"Inspect market limits",href),
  };
}

function strategyTopics(input: PageReads) {
  const profile=input.pathname.startsWith("/discover/") ? input.pathname.split("/")[2] : input.template;
  const product=consumerStrategy(profile ?? null);
  if (product) {
    const target="/discover/"+product.slug;
    const action=productAction(product);
    return {
      overview:answer(product.name,[product.description,product.mechanics,productStatus(product)],action?.label ?? "Read the roadmap details",action?.href ?? target),
      risk:answer(product.name+" risks",[product.risk,product.fees],"Review the strategy",target),
      permissions:answer(product.name+" access",[product.manager,action ? "Opening this product or editing its plan grants no account permissions." : "This roadmap entry has no adoption or execution flow."],"Review availability",target),
    };
  }
  const template=CURATED.find(item=>item.template.profile===profile)?.template;
  if (!template) return {overview:answer("Strategy templates",CURATED.map(({template:t})=>`${t.name}: ${t.objective}`),"Explore strategies","/discover")};
  const asset=budgetAsset(template);
  const target="/discover/"+template.profile;
  const perCall="perCallRaw" in template.budget ? `Per operation: ${formatAmount(BigInt(template.budget.perCallRaw),asset.decimals)} ${asset.symbol}. ` : "";
  const total=formatAmount(BigInt(template.budget.cumulativeRaw),asset.decimals);
  const risk=template.profile==="debt-protection-v1"
    ? `The template uses a ${formatBps(template.risk.triggerLtvBps)} LTV trigger. Repayment requires idle debt tokens and a valid grant.`
    : "A swap can revert if the price moves beyond the policy bound or the mock venue has insufficient inventory.";
  return {
    overview:answer(template.name,[template.objective,`Source: curated X Layer testnet template (1952). ${template.description}`],"Inspect template",target),
    permissions:answer("Suggested template limits",[`${perCall}Cumulative allowance: ${total} ${asset.symbol}. Suggested duration: ${formatDuration(template.expirySeconds)}.`,"These are template defaults. Actual authority requires checking the signed account grant and its remaining budget and expiry."],"Template permission details",target),
    risk:answer("When the strategy may fail",[risk,"The recorded deployment uses test tokens and mock prices."],"Template risk details",target),
  };
}
function tradeTopics(input: PageReads) {
  let quote: Answer;
  if (input.network==="mainnet") {
    const read=activeRead<OkxQuoteView>(input.cache,key=>key[0]==="mainnet-rate");
    const result=read?.data;
    const venue=activeRead<Awaited<ReturnType<typeof readVenuePreview>>>(input.cache,key=>key[0]==="venue-preview" && key[1]===196 && key[2]==="uniswap");
    const lines: string[]=[];
    if(result?.status==="ok") {
      const age=input.now-Date.parse(result.observedAt);
      lines.push(`${input.okxSource==="example" ? "Example quote" : "Indicative OKX quote"} at ${result.observedAt}: ${result.amountIn} for ${result.amountOut}. ${age < 0 || age > STALE_AFTER_MS || !Number.isFinite(age) ? "This observation is stale or its time is unverified." : "This is an indicative observation."}`);
    } else lines.push(result ? `The submitted OKX quote returned ${result.status}.` : "There is no successful quote for the active input. Request a quote in Trade to inspect its observed output.");
    if(venue) lines.push(`The separate Uniswap V3 read returned ${venue.data.amount} ${venue.data.symbol} for 1 WOKB at block ${venue.data.blockNumber}.`);
    quote=answer("Mainnet swap preview",lines,"Inspect Trade quote","/trade");
  } else {
    const read=activeRead<Awaited<ReturnType<typeof readVenueQuote>>>(input.cache,key=>key[0]==="v2-quote");
    const token = EXPANSION.manifest.status === "ok" ? EXPANSION.manifest.value.tokens.usdc : null;
    const lines=read && token ? [`The mock testnet venue returned an expected ${formatAmount(read.data.expectedOut,token.decimals)} ${token.symbol}. Its floor was ${formatAmount(read.data.floorOut,token.decimals)} ${token.symbol} at block ${read.data.block.number}.`,`Price timestamp: ${new Date(Number(read.data.priceTime)*1000).toISOString()}. Check freshness and permitted slippage before reviewing a transaction.`] : ["A verified testnet deployment and an active input quote are needed to report output and policy floor. The page has no successful quote for this input."];
    quote=answer("Testnet swap preview",lines,"Inspect mock venue quote","/trade");
  }
  return {quote,risk:answer("What affects swap output",["An estimate describes a particular input, venue and observation time. Liquidity and prices may move before a transaction is included.","Compare the quoted output with the minimum the route will accept, then review the fee and expiry. Public mainnet Trade is read-only."],"Quote and policy details","/trade")};
}

export function readAssistantContext(input: PageReads): AssistantContext {
  const {page, network}=input;
  const topics: AssistantContext["topics"]={};
  const draft=input.draftText ? readDraft(input.draftText,CAPABILITIES.testnet.assets.map(asset=>asset.id)) : null;
  topics.permissions=answer("Plan and account authority",["Saving a draft or importing a strategy does not create an on-chain grant. Review the operator, operation, cumulative budget and expiry in Agent settings.","Pausing monitoring stops scheduled evaluations. Revoking a grant requires owner confirmation and the resulting on-chain state."],"Review agent settings","/strategies/agent");
  if (page==="Portfolio" || page==="Portfolio Builder") {
    topics.allocation=allocation(draft);
    topics.overview=accountOverview(input);
    if(page==="Portfolio Builder") {
      const step=/^[1-7]$/.test(input.step ?? "") ? Number(input.step) : 1;
      topics.overview=answer(`Step ${step} · ${stepLabels[step-1]}`,[stepNotes[step-1]!,draft ? `Your saved draft has ${draft.allocations.length} selected assets; ${percentText(draft.reserveBps)}% is reserved.` : "No draft has been saved on this device."],"Builder guide","/docs/portfolio-creation");
    }
    const largest=draft && [...draft.allocations].sort((a,b)=>b.weightBps-a.weightBps)[0];
    const asset=largest && CAPABILITIES.testnet.assets.find(a=>a.id===largest.assetId);
    topics.risk=answer("Allocation and safeguards",[
      largest ? `Largest planned allocation: ${asset?.symbol ?? largest.assetId}, ${percentText(largest.weightBps)}%. Its price would have the largest direct effect on the targeted mix.` : "Choose assets before evaluating concentration.",
      draft ? allocationProblem(draft) ?? "Allocation weights and explicit reserve total 100%." : "No saved target weights are available.",
      draft?.automation.leverageOptIn || draft?.automation.loopsOptIn ? "This draft includes a leveraged position or lending loop. Losses and liquidation exposure may increase." : "Unallocated reserve is a planning target. Verify your available cash separately.",
    ],"Allocation and reserve","/docs/assets-and-allocations");
  }
  if(page==="Discover") {
    const read=activeRead<DiscoveryResponse>(input.cache,key=>key[0]==="opportunities");
    const feed=read?.data;
    const current=feed && Number.isFinite(Date.parse(feed.receivedAt)) && input.now-Date.parse(feed.receivedAt)>=0 && input.now-Date.parse(feed.receivedAt)<=STALE_AFTER_MS;
    topics.discovery=answer("Opportunity signals",feed ? [
      `OKX Onchain OS · chain ${feed.chain} · ${feed.category} · received ${feed.receivedAt}.`,
      feed.status==="ok" && current ? `${feed.items.length} observations returned. ${feed.items.slice(0,3).map(item=>item.symbol+" ("+item.risk+" risk)").join(", ")}.` : `Usable signals unavailable: ${feed.status==="ok" ? "stale" : feed.status}.`,
    ] : [`${CONSUMER_STRATEGIES.length} consumer strategies and ${UPCOMING_STRATEGIES.length} upcoming products are listed alongside ${CURATED.length} curated templates on testnet. Open Market opportunities for chain-specific liquidity, launch and risk observations.`],"Open market opportunities","/discover/opportunities");
    topics.risk=answer("Read discovery signals",["A trending rank or provider flag describes a market observation. Token age, concentration and the exact chain and contract identity determine whether it matches your research filters.","Reported pool liquidity does not guarantee executable size, a particular price, or an exit."],"Sentinel Signals limits","/docs/alpha-hunting");
  }
  if(page==="Strategy") Object.assign(topics,strategyTopics(input));
  if(page==="Earn" || page==="Borrow") Object.assign(topics,marketTopics(input));
  if(page==="Trade") Object.assign(topics,tradeTopics(input));
  if(page==="Agent settings") {
    topics.decisions=answer("Read the account decision",
      network==="testnet" ? ["Open the runtime section and verify the account status with its owner wallet. Expand “Explain the latest decisions” beside the returned history.",
        "The explanation uses each recorded outcome, observation block and receipt. A simulation, skipped proposal or missing observation cannot establish an executed transaction."] :
        ["Account decision history is available for verified X Layer testnet jobs. Public mainnet views contain no personal runner decision history."],
      "Account decision history","/strategies/agent#runtime");
    const read=activeRead<{health?:RuntimeHealth|null}>(input.cache,key=>key[0]==="runner" && key[1]==="aggregate");
    const health=network==="testnet" ? read?.data.health : null;
    topics.runtime=answer("Monitoring runtime",health?.heartbeatAt ? [`${recentHeartbeat(health,input.now) ? "Recent" : "Stale"} aggregate runner heartbeat: ${health.heartbeatAt}. ${health.pendingProposals} proposals awaiting review across its enrolled accounts.`,"Use an owner-verified snapshot in Agent settings to inspect the selected account's enrollment, schedule and decisions."] : ["There is no successful runner heartbeat available from this page. A stored monitoring preference alone cannot confirm enrollment."],"Runtime and private account status","/strategies/agent#runtime");
  }
  return {page,network,topics};
}
