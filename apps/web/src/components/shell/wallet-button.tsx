"use client";
import { ProtocolIcon } from "@/components/marks";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { Button, Notice, buttonClass } from "@/components/ui/core";
import { IconAlert, IconChevronRight, IconWallet } from "@/components/ui/icons";
import { Sheet } from "@/components/ui/sheet";
import { useWallet, useWalletOptions } from "@/hooks/use-wallet";
import { WRITE_CHAIN, WRITE_CHAIN_ID, chainName } from "@/lib/chains";
import { useEnvironment } from "@/hooks/use-environment";
import { OKX_CONNECT_NAME, mobileWalletBrowser, okxOpenLink, walletConnectMessage, walletPageUrl } from "@/lib/mobile-wallet";
import { shortAddress } from "@/lib/format";
import { services } from "@/services";

const WalletDraftTransfer = dynamic(() => import("./wallet-draft-transfer"), { ssr: false });

/**
 * `prominent` is the same control as a page's primary action (the Portfolio welcome): larger, with a full label and
 * its own test id, so the header button stays the first `wallet-connect` on every page. Nothing else differs.
 */
export function WalletButton({ prominent = false }: { prominent?: boolean } = {}) {
  const wallet = useWallet();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  const { env } = useEnvironment();
  const connectors = useWalletOptions(open);
  const [mobile, setMobile] = useState(false);
  const [handoffPage, setHandoffPage] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "manual">("idle");
  const request = useRef(false);
  const [delayed, setDelayed] = useState(false);
  useEffect(() => {
    setDelayed(false);
    if (!pending && wallet.status !== "connecting") return;
    const timeout = window.setTimeout(() => setDelayed(true), 20_000);
    return () => window.clearTimeout(timeout);
  }, [pending, wallet.status]);

  useEffect(() => {
    if (prominent || services.wallet.source !== "chain") return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("walletReturn") !== "okx") return;
    url.searchParams.delete("walletReturn");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    setOpen(true);
  }, [prominent]);

  useEffect(() => {
    if (!open || services.wallet.source !== "chain") return;
    setMobile(mobileWalletBrowser(navigator.userAgent, navigator.maxTouchPoints));
    setHandoffPage(walletPageUrl(window.location.href, env));
    setCopyState("idle");
  }, [open, env]);

  const openSheet = () => { setError(null); setOpen(true); };
  const copyPage = async () => {
    if (!handoffPage) return;
    try { await navigator.clipboard.writeText(handoffPage); setCopyState("copied"); }
    catch { setCopyState("manual"); }
  };

  const connect = async (id: string) => {
    if (request.current) return;
    request.current = true;
    setPending(id);
    setError(null);
    try {
      await services.wallet.connect(id);
      setOpen(false);
    } catch (cause) {
      setError(walletConnectMessage(cause));
    } finally {
      request.current = false;
      setPending(null);
    }
  };

  if (wallet.status === "connected") {
    const wrong = wallet.chainId !== (env === "mainnet" ? 196 : WRITE_CHAIN_ID);
    return (
      <>
        <button type="button" onClick={openSheet} className="inline-flex h-10 items-center gap-2 rounded-full border border-line-strong pr-3.5 pl-3 text-sm font-medium hover:bg-raised" data-testid="wallet-connected">
          <span className={`size-2 rounded-full ${wrong ? "bg-danger" : "bg-success"}`} aria-hidden="true" />
          <span className="num font-mono text-[0.8125rem]">
            <span className="sm:hidden">…{wallet.address.slice(-4)}</span>
            <span className="hidden sm:inline">{shortAddress(wallet.address)}</span>
          </span>
        </button>
        <Sheet open={open} onClose={() => setOpen(false)} title="Wallet">
          <dl className="divide-y divide-line text-sm">
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-muted">Wallet</dt>
              <dd>{wallet.connectorName}</dd>
            </div>
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-muted">Address</dt>
              <dd className="font-mono text-[0.8125rem] break-all">{wallet.address}</dd>
            </div>
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-muted">Network</dt>
              <dd className={wrong ? "text-danger" : ""}>{chainName(wallet.chainId)}</dd>
            </div>
          </dl>
          {services.wallet.source === "fixture" ? (
            <Notice tone="warning" className="mt-4" title="Example wallet">
              A placeholder used for screenshots and tests. It cannot sign anything.
            </Notice>
          ) : null}
          {wallet.connectorName === OKX_CONNECT_NAME && <div className="mt-4 space-y-3">
            <p className="text-sm text-muted">OKX Connect keeps this app open while you review requests in your wallet.</p>
            {env === "testnet" && wallet.chainId !== 1952 && <Button variant="secondary" onClick={async () => {
              setError(null);
              try {await services.wallet.switchToWriteChain();} catch (cause) {setError(walletConnectMessage(cause));}
            }}>Use X Layer testnet</Button>}
            {error && <p role="status" className="text-sm text-warning">{error}</p>}
            {handoffPage && <a className="block text-sm font-medium underline underline-offset-4" href={okxOpenLink(handoffPage)} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">Open this page in the OKX Wallet browser</a>}
          </div>}
          {open && mobile && services.wallet.source === "chain" && <WalletDraftTransfer />}
          <Button
            variant="secondary"
            className="mt-5 w-full"
            onClick={async () => {
              await services.wallet.disconnect();
              setOpen(false);
            }}
          >
            Disconnect
          </Button>
        </Sheet>
      </>
    );
  }

  const showHandoff = services.wallet.source === "chain" && (mobile || connectors.length === 0);
  return (
    <>
      <Button size={prominent ? "lg" : "sm"} className={prominent ? undefined : "h-10 px-4"} onClick={openSheet} data-testid={prominent ? "wallet-connect-prominent" : "wallet-connect"}>
        <IconWallet size={prominent ? 18 : 16} />
        {wallet.status === "connecting" ? "Connecting…" : prominent ? "Connect wallet" : "Connect"}
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Connect a wallet">
        <p className="text-sm text-muted">Connect to view your account. {env === "mainnet" ? "Mainnet access is read-only." : `Transactions are reviewed separately on ${WRITE_CHAIN.name}.`}</p>
        <ul className="mt-4 space-y-2">
          {connectors.map((connector) => (
            <li key={connector.id}>
              <button
                type="button"
                onClick={() => connect(connector.id)}
                disabled={pending !== null || wallet.status === "connecting"}
                className="flex min-h-14 w-full items-center gap-3 rounded-control border border-line px-4 text-left text-[0.9375rem] font-medium hover:border-line-strong hover:bg-raised disabled:opacity-50"
              >
                {connector.brand === "okx" ? <ProtocolIcon protocol="okx" size={24} label="" /> : connector.icon?.startsWith("data:image/") ? (
                  // eslint-disable-next-line @next/next/no-img-element -- EIP-6963 icons are data URIs announced by the wallet
                  <img src={connector.icon} alt="" width={24} height={24} className="size-6 rounded" />
                ) : (
                  <IconWallet size={22} className="text-muted" />
                )}
                <span className="flex-1">{connector.name === "Injected" ? "Browser wallet" : connector.name}{connector.name === OKX_CONNECT_NAME && <span className="block text-xs font-normal text-muted">Connect the installed OKX Wallet app</span>}</span>
                <span className="text-faint">{pending === connector.id ? "Check wallet…" : <IconChevronRight size={18} />}</span>
              </button>
            </li>
          ))}
        </ul>
        {showHandoff && (
          <div className="mt-3 space-y-3">
            {connectors.length === 0 && <p className="text-sm text-muted" role="status">No wallet detected in this browser.</p>}
            {handoffPage ? <>
              <a className={buttonClass(connectors.length ? "secondary" : "primary", "md", "w-full")} href={okxOpenLink(handoffPage)} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" data-testid="wallet-open-okx">Open in OKX Wallet <IconChevronRight size={16} /></a>
              <p className="text-xs leading-relaxed text-muted">Open this page in OKX Wallet, or paste its link into another wallet’s DApp browser. Your original tab keeps its draft.</p>
              <button type="button" className="text-sm font-medium underline underline-offset-4" onClick={() => void copyPage()}>{copyState === "copied" ? "Page link copied" : "Copy page link"}</button>
              {copyState === "manual" && <input readOnly aria-label="Page link to copy" className="w-full rounded-control border border-line p-2 text-xs" value={handoffPage} onFocus={(event) => event.target.select()} />}
            </> : <p className="text-sm text-muted">Open the public HTTPS site in your wallet’s DApp browser, or use a browser with a wallet extension.</p>}
          </div>
        )}
        {open && services.wallet.source === "chain" && (mobile || showHandoff) && <WalletDraftTransfer />}
        {delayed && <div role="status" className="mt-4 text-sm text-muted">
          <p>Still waiting for your wallet. Check its address request. If you already responded, reload this tab to recover the session.</p>
          <Button size="sm" variant="secondary" className="mt-2" onClick={() => window.location.reload()}>Reload this tab</Button>
        </div>}
        {error ? (
          <Notice tone="danger" icon={<IconAlert size={18} />} className="mt-4" title="Could not connect">
            {error}
          </Notice>
        ) : null}
        <p className="mt-4 text-xs text-faint">Connecting shares your public address only. Peridot never asks for a seed phrase or private key.</p>
      </Sheet>
    </>
  );
}
