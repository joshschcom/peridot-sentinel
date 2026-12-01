import assert from "node:assert/strict";
import test from "node:test";
import { availableConnectors, LEGACY_OKX, mobileWalletBrowser, okxOpenLink, walletConnectMessage, walletPageUrl } from "./mobile-wallet.ts";
import { emptyDraft, readDraft, serialiseDraft } from "./portfolio/plan.ts";
import { draftBackup, parseDraftBackup } from "./wallet-draft.ts";

const connector = (id: string, name: string) => ({ id, name });
const generic = connector("injected", "Injected");
const legacy = connector(LEGACY_OKX, "OKX Wallet");
const okx = connector("com.okex.wallet", "OKX Wallet");
const meta = connector("io.metamask", "MetaMask");
const api = () => ({ request() {}, on() {}, removeListener() {} });

test("OKX opens the same HTTPS origin and selected Builder step without forwarding arbitrary input", () => {
  const page = walletPageUrl("https://sentinel.example/portfolio/create?step=6&token=private&next=https://other.example&env=mainnet#plan=private", "testnet");
  assert.equal(page, "https://sentinel.example/portfolio/create?env=testnet&step=6&walletReturn=okx");
  const outer = new URL(okxOpenLink(page!));
  const inner = new URL(outer.searchParams.get("deeplink")!);
  assert.equal(outer.origin + outer.pathname, "https://web3.okx.com/download");
  assert.equal(inner.protocol + "//" + inner.host + inner.pathname, "okx://wallet/dapp/url");
  assert.equal(inner.searchParams.get("dappUrl"), page);
  assert.equal(outer.href.includes("private"), false);
  assert.equal(walletPageUrl("javascript:alert(1)", "testnet"), null);
  assert.equal(walletPageUrl("http://public.example/", "testnet"), null);
  assert.equal(walletPageUrl("https://user:pass@public.example/", "testnet"), null);
});

test("handed-off market routes keep valid navigation and discard unknown parameters", () => {
  assert.equal(walletPageUrl("https://sentinel.example/markets?view=borrow&builderStep=7&amount=100&wallet=0x1", "mainnet"), "https://sentinel.example/markets?env=mainnet&builderStep=7&view=borrow&walletReturn=okx");
  assert.equal(walletPageUrl("https://sentinel.example//evil.example?step=99", "testnet"), "https://sentinel.example/portfolio?env=testnet&walletReturn=okx");
});

test("unavailable injected endpoints are omitted, and the same OKX provider is listed once", () => {
  const providers = [generic, legacy], provider = api();
  assert.deepEqual(availableConnectors(providers, undefined), []);
  assert.deepEqual(availableConnectors(providers, { ethereum: {} }), []);
  assert.deepEqual(availableConnectors(providers, { ethereum: provider }), [generic]);
  assert.deepEqual(availableConnectors(providers, { okxwallet: { ethereum: provider }, ethereum: provider }), [legacy]);
  assert.deepEqual(availableConnectors([...providers, meta, okx], { ethereum: provider, okxwallet: provider }), [meta, okx]);
  assert.deepEqual(availableConnectors([...providers, meta], { okxwallet: provider }), [legacy, meta]);
});

test("mobile platforms, user rejection, and outstanding requests are represented explicitly", () => {
  for (const ua of ["iPhone", "Android 15", "iPad"]) assert.ok(mobileWalletBrowser(ua, 1));
  assert.equal(mobileWalletBrowser("Macintosh", 5), true);
  assert.equal(mobileWalletBrowser("Macintosh", 0), false);
  assert.match(walletConnectMessage({cause: {code: 4001}}), /declined/);
  assert.match(walletConnectMessage({code: -32002}), /already open/);
  assert.doesNotMatch(walletConnectMessage(new Error("provider diagnostics")), /diagnostics/);
});

test("unfinished Builder preferences transfer only in an explicit file and restore canonically", () => {
  const draft = { ...emptyDraft("mainnet", "local-test"), name: "Travel draft", targetAmount: "123.45" };
  const clean = serialiseDraft(draft);
  const file = draftBackup(clean, "6", []);
  assert.ok(file);
  const restored = parseDraftBackup(file, []);
  assert.deepEqual(restored, {name:draft.name, environment:"mainnet", step:"6", text:clean});
  assert.equal(readDraft(restored!.text, [])?.targetAmount, "123.45");
  assert.equal(parseDraftBackup(clean, []), null);
  assert.equal(parseDraftBackup("{", []), null);
  assert.equal(draftBackup("unreadable", "1", []), null);
  assert.equal(parseDraftBackup(file.replace('"step":"6"', '"step":"99"'), [])?.step, "1");
});

test("the app-session connector appears only on a public mobile browser, alongside distinct installed wallets",() => {
  const connector={id:"sentinel-okx-connect",name:"OKX Connect"};
  const generic={id:"injected",name:"Injected"};
  const meta={id:"io.metamask",name:"MetaMask"};
  const mobile={navigator:{userAgent:"Android Chrome",maxTouchPoints:1},location:{protocol:"https:"}};
  assert.deepEqual(availableConnectors([connector,generic],mobile),[connector]);
  assert.deepEqual(availableConnectors([connector,meta],mobile),[connector,meta]);
  assert.deepEqual(availableConnectors([connector],{...mobile,location:{protocol:"http:"}}),[]);
  assert.deepEqual(availableConnectors([connector],{...mobile,navigator:{userAgent:"desktop",maxTouchPoints:0}}),[]);
  const named={id:"com.okx.wallet",name:"OKX Wallet"};
  assert.deepEqual(availableConnectors([connector,named],mobile),[named]);
});
