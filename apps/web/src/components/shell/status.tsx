"use client";
import { NetworkIcon } from "@/components/marks";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getBalance } from "wagmi/actions";
import { useState } from "react";
import { Button, cx } from "@/components/ui/core";
import { IconAlert, IconInfo } from "@/components/ui/icons";
import { Sheet } from "@/components/ui/sheet";
import { useEnvironment } from "@/hooks/use-environment";
import { useDeploymentCheck, useWallet } from "@/hooks/use-wallet";
import { FAUCET_URL, TARGET_DETAIL, TARGET_KIND, TARGET_LABEL, TARGET_LABEL_SHORT, WRITE_CHAIN, WRITE_CHAIN_ID, chainName } from "@/lib/chains";
import { TESTNET_APP_URL } from "@/lib/environment";
import { mapContractError } from "@/lib/errors";
import { RUNTIME, services } from "@/services";
import { resetDeploymentCheck } from "@/services/chain/client";
import { wagmiConfig } from "@/services/chain/wagmi";

/** Persistent network label reflecting the active environment (X Layer Testnet 1952 default, or X Layer Mainnet 196 read-only). */
export function NetworkPill({ className }: { className?: string }) {
  const { isMainnet } = useEnvironment();
  if (isMainnet) {
    return (
      <span
        className={cx("inline-flex h-8 items-center gap-2 rounded-full border border-line-strong px-3 text-xs font-medium whitespace-nowrap", className)}
        title="X Layer Mainnet, chain 196. Read-only portfolio, TapeOut native evaluation & restricted founder pilot. Unverified writes disabled."
        data-testid="network-pill"
        data-env="mainnet"
      >
        <NetworkIcon chainId={196} size={16} />
        <span className="sm:hidden">Mainnet</span>
        <span className="hidden sm:inline">Mainnet · Read-only</span>
        <span className="num hidden text-faint sm:inline">X Layer · 196</span>
      </span>
    );
  }
  return (
    <span className={cx("inline-flex h-8 items-center gap-2 rounded-full border border-line-strong px-3 text-xs font-medium whitespace-nowrap", className)} title={`${WRITE_CHAIN.name}, chain ${WRITE_CHAIN_ID}. Test tokens only.`} data-testid="network-pill" data-env="testnet">
      <NetworkIcon chainId={WRITE_CHAIN_ID} size={16} />
      <span className="sm:hidden">{TARGET_LABEL_SHORT}</span>
      <span className="hidden sm:inline">{TARGET_LABEL}</span>
      <span className="num hidden text-faint sm:inline">{TARGET_DETAIL}</span>
    </span>
  );
}

/**
 * Shown whenever the user selects X Layer Mainnet (196). Keeps read-only & restricted founder pilot boundaries
 * visible across every route and offers a one-click return to interactive Testnet (1952).
 */
export function MainnetPilotBanner() {
  const { isMainnet, locked, setEnv } = useEnvironment();
  if (!isMainnet) return null;
  return (
    <div role="status" data-testid="mainnet-banner" className="border-b border-line bg-subtle">
      <div className="mx-auto grid min-h-10 max-w-[100rem] grid-cols-[auto_1fr] items-center gap-x-3 px-4 py-1.5 text-[0.8125rem] sm:flex sm:flex-wrap sm:gap-y-1 sm:px-6">
        <span className="shrink-0 rounded bg-success-soft px-1.5 py-0.5 text-[0.6875rem] leading-4 font-semibold tracking-wider text-success uppercase">Mainnet · 196</span>
        <span className="col-span-2 row-start-2 min-w-0 flex-1 text-fg">
          <span className="font-medium">Read-only &amp; restricted founder pilot.</span>{" "}
          <span className="hidden text-muted md:inline">Live OKX portfolio &amp; TapeOut circuit evaluator. Unverified mainnet writes are disabled; no third-party deposits invited.</span>
        </span>
        {locked ? (
          <a
            href={TESTNET_APP_URL}
            target="_blank"
            rel="noreferrer"
            className="col-start-2 row-start-1 inline-flex min-h-11 shrink-0 justify-self-end sm:min-h-8 items-center rounded-md px-1 font-medium text-fg underline underline-offset-4 hover:opacity-80"
            data-testid="mainnet-banner-switch"
          >
            Open Testnet (1952) ↗
          </a>
        ) : (
          <button type="button" onClick={() => setEnv("testnet")} className="col-start-2 row-start-1 inline-flex min-h-11 shrink-0 justify-self-end sm:min-h-8 items-center rounded-md px-1 font-medium text-fg underline underline-offset-4 hover:opacity-80" data-testid="mainnet-banner-switch">
            Switch to Testnet (1952)
          </button>
        )}
      </div>
    </div>
  );
}

/** One-line reason for the banner, derived from the resolved manifest state so it cannot go stale. */
const FIXTURE_SHORT_REASON =
  RUNTIME.manifest.state === "deployed"
    ? RUNTIME.live && !RUNTIME.live.ok
      ? "The deployment manifest failed a safety check, so it is not used."
      : "Contracts are deployed, but this build does not read them yet."
    : RUNTIME.manifest.state === "invalid"
      ? "The deployment manifest was rejected."
      : TARGET_KIND === "local"
        ? "No local deployment is available to this build."
        : "No contract is deployed on testnet yet.";

/**
 * FIXTURE MODE banner. Rendered whenever any data service resolves to fixture data
 * (derived from RUNTIME, the same object the service registry and the write lock use).
 * It is not dismissible.
 */
export function FixtureBanner() {
  const [open, setOpen] = useState(false);
  if (!RUNTIME.fixture) return null;
  const modes = Object.entries(RUNTIME.modes);
  return (
    <>
      <div role="status" data-testid="fixture-banner" className="border-b border-warning bg-warning-soft">
        <div className="mx-auto flex min-h-10 max-w-[100rem] items-center gap-x-3 gap-y-1 px-4 py-1.5 text-[0.8125rem] sm:px-6">
          <span className="shrink-0 rounded bg-warning px-1.5 py-0.5 text-[0.6875rem] leading-4 font-semibold tracking-wider text-bg uppercase">Fixture mode</span>
          <span className="min-w-0 flex-1 text-fg">
            <span className="font-medium">Example data, not live chain data.</span> <span className="hidden text-muted sm:inline">{FIXTURE_SHORT_REASON} Writes are disabled.</span>
          </span>
          <button type="button" onClick={() => setOpen(true)} className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-md px-1 font-medium text-warning underline-offset-4 hover:underline">
            <IconInfo size={15} /> Why?
          </button>
        </div>
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} title="This build shows example data">
        <div className="space-y-4 text-sm">
          <p className="text-muted">
            Every balance, market, position and activity entry in the app is an explicitly labelled example. Nothing is read from X Layer, no transaction can be sent, and example records have no addresses or transaction hashes.
          </p>
          <div className="rounded-control border border-line p-3.5">
            <div className="eyebrow mb-1.5">Reason</div>
            <p>{RUNTIME.fixtureReason}</p>
          </div>
          <dl className="divide-y divide-line rounded-control border border-line px-3.5">
            {modes.map(([name, mode]) => (
              <div key={name} className="flex items-center justify-between gap-4 py-2.5">
                <dt className="capitalize">{name} data</dt>
                <dd className={cx("text-xs font-medium tracking-wide uppercase", mode.source === "fixture" ? "text-warning" : "text-success")}>{mode.source === "fixture" ? "Fixture" : "Live"}</dd>
              </div>
            ))}
          </dl>
          <p className="text-faint">
            The app switches to live data per feature once <code className="font-mono text-xs">packages/chain-config/deployments/{WRITE_CHAIN_ID}.json</code> reports a verified deployment. Policy hashes, gate counts and circuit previews are real compiler output even in this mode.
          </p>
        </div>
      </Sheet>
    </>
  );
}

/**
 * Chain mode only: shown when the in-browser deployment check fails (wrong chain id behind the RPC, an address
 * without bytecode, a template root that differs, or an unreachable RPC). Reads are then "unavailable" everywhere
 * and writes are blocked. The app does NOT fall back to example data here: that would look like live data.
 */
export function DeploymentBanner() {
  const { isMainnet } = useEnvironment();
  const check = useDeploymentCheck();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  if (isMainnet || !check.data || check.data.ok) return null;
  const retry = async () => {
    setBusy(true);
    resetDeploymentCheck();
    await queryClient.invalidateQueries();
    setBusy(false);
  };
  return (
    <div role="alert" data-testid="deployment-banner" className="border-b border-danger bg-danger-soft">
      <div className="mx-auto flex max-w-[100rem] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 text-sm sm:px-6">
        <IconAlert size={18} className="shrink-0 text-danger" />
        <p className="min-w-0 flex-1 break-words">
          <span className="font-medium">Live data unavailable.</span> The deployment on {WRITE_CHAIN.name} could not be verified, so nothing is read from it and transactions are blocked. <span className="text-muted">{check.data.reason}.</span>
        </p>
        <Button size="sm" variant="secondary" onClick={retry} disabled={busy || check.isFetching}>
          {busy || check.isFetching ? "Checking…" : "Check again"}
        </Button>
      </div>
    </div>
  );
}

/**
 * Chain mode: a connected wallet on the right network with no native token cannot pay a network fee, so every write
 * would fail in the wallet. Say so up front, with the faucet on testnet. Reads are unaffected.
 */
export function GasBanner() {
  const { isMainnet } = useEnvironment();
  const wallet = useWallet();
  const address = !isMainnet && wallet.status === "connected" && wallet.chainId === WRITE_CHAIN_ID ? wallet.address : null;
  const enabled = address !== null && !RUNTIME.fixture && services.wallet.source === "chain";
  const balance = useQuery({ queryKey: ["native-balance", address], queryFn: () => getBalance(wagmiConfig, { address: address!, chainId: WRITE_CHAIN.id }), enabled, staleTime: 30_000, retry: 2 });
  if (!enabled || !balance.data || balance.data.value > 0n) return null;
  const symbol = WRITE_CHAIN.nativeCurrency.symbol;
  return (
    <div role="status" data-testid="gas-banner" className="border-b border-warning bg-warning-soft">
      <div className="mx-auto flex max-w-[100rem] flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-sm sm:px-6">
        <IconInfo size={18} className="shrink-0 text-warning" />
        <p className="min-w-0 flex-1">
          <span className="font-medium">Your wallet has no test {symbol}.</span> Transactions need a little {symbol} for the network fee, so they cannot be sent yet. You can still look around.
        </p>
        {FAUCET_URL ? (
          <a href={FAUCET_URL} target="_blank" rel="noreferrer" className="font-medium underline underline-offset-4">
            Get test {symbol} from the faucet
          </a>
        ) : null}
      </div>
    </div>
  );
}

/** Blocks writes and offers a switch whenever a connected wallet is not on chain 1952 (mainnet 196 included). */
export function WrongNetworkBanner() {
  const { isMainnet } = useEnvironment();
  const wallet = useWallet();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (isMainnet || wallet.status !== "connected" || wallet.chainId === WRITE_CHAIN_ID) return null;
  const switchNetwork = async () => {
    setBusy(true);
    setError(null);
    try {
      await services.wallet.switchToWriteChain();
    } catch (cause) {
      setError(mapContractError(cause).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div role="alert" data-testid="wrong-network-banner" className="border-b border-danger bg-danger-soft">
      <div className="mx-auto flex max-w-[100rem] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 text-sm sm:px-6">
        <IconAlert size={18} className="shrink-0 text-danger" />
        <p className="min-w-0 flex-1">
          <span className="font-medium">Wrong network.</span> Your wallet is on {chainName(wallet.chainId)}. Transactions are blocked until you switch to {WRITE_CHAIN.name}.
          {error ? <span className="mt-0.5 block text-danger">{error}</span> : null}
        </p>
        <Button size="sm" onClick={switchNetwork} disabled={busy}>
          {busy ? "Switching…" : "Switch network"}
        </Button>
      </div>
    </div>
  );
}
