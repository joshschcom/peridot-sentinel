#!/usr/bin/env node
import assert from "node:assert/strict";
import {mkdir, mkdtemp, readFile, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {resolve, join} from "node:path";
import {parseArgs} from "node:util";
import {chromium} from "playwright";

const {values: options} = parseArgs({options:{
  mainnet:{type:"string", default:"https://peridot-sentinel.vercel.app"},
  testnet:{type:"string", default:"https://peridot-sentinel-ubhj.vercel.app"},
  "expect-sha":{type:"string"}, out:{type:"string"}, executable:{type:"string"},
  "recorded-preflight":{type:"string"}, network:{type:"string"}, width:{type:"string"}, theme:{type:"string"}, help:{type:"boolean"},
}});
if (options.help) {
  console.log("node scripts/product-acceptance.mjs --expect-sha <7–40 hex> [--mainnet URL --testnet URL --out DIR --executable PATH --recorded-preflight DIR --network mainnet|testnet --width 1440|390|360 --theme light|dark]");
  process.exit(0);
}
assert.match(options["expect-sha"] ?? "", /^[0-9a-f]{7,40}$/i, "Pass the expected release commit with --expect-sha");
const origins = Object.fromEntries(["mainnet","testnet"].map(network => {
  const url = new URL(options[network]);
  assert.ok(url.protocol === "https:" || (url.protocol === "http:" && ["localhost","127.0.0.1"].includes(url.hostname)), "HTTPS origin or local test server required");
  assert.ok(!url.username && !url.password && url.href === url.origin + "/", "Pass origins without credentials, paths or query parameters");
  return [network,url.origin];
}));
assert.notEqual(origins.mainnet, origins.testnet, "Locked deployments must have separate origins");
const views = [{width:1440,height:900},{width:390,height:844},{width:360,height:560}];
const networks = Object.keys(origins).filter(n => !options.network || n === options.network);
const themes = ["light","dark"].filter(t => !options.theme || t === options.theme);
const sizes = views.filter(v => !options.width || String(v.width) === options.width);
assert.ok(networks.length && themes.length && sizes.length, "Unknown network, viewport or theme");
const out = options.out ? resolve(options.out) : await mkdtemp(join(tmpdir(),"sentinel-acceptance-"));
await mkdir(out, {recursive:true});
const report = {startedAt:new Date().toISOString(), expectedSha:options["expect-sha"], origins, builds:{}, results:[], diagnostics:[]};
async function persist() { await writeFile(join(out,"report.json"),JSON.stringify(report,null,2)+"\n"); }
const errorText = error => String(error instanceof Error ? error.message : error).slice(0,3200);
const storageKey = network => "peridot-portfolio-draft:" + network;
const opposite = network => network === "mainnet" ? "testnet" : "mainnet";
const id = (page, testid) => page.getByTestId(testid);
const captures = options["recorded-preflight"] ? resolve(options["recorded-preflight"]) : undefined;
if (captures) {
  const descriptor = JSON.parse(await readFile(join(captures,"capture.json"),"utf8"));
  assert.deepEqual(descriptor.origins,origins,"Capture origins differ from requested origins");
  assert.ok(Number.isFinite(Date.parse(descriptor.capturedAt)),"Missing capture timestamp");
  report.preflight = {source:"recorded HTTPS responses",capturedAt:descriptor.capturedAt};
} else { report.preflight = {source:"live HTTPS"}; }
async function read(path,origin) {
  if (captures) {
    const url = new URL(path,origin);
    assert.equal(url.origin,origin);
    const files = {"/api/build":"build.body","/manifest.webmanifest":"manifest.body","/sw.js":"sw.body",
      "/icons/sentinel-192.png":"sentinel-192.png","/icons/sentinel-512.png":"sentinel-512.png"};
    const filename = files[url.pathname];
    assert.ok(filename,"Unknown preflight response "+url.pathname);
    const network = Object.keys(origins).find(n=>origins[n]===origin);
    return new Response(await readFile(join(captures,network+"-"+filename)));
  }
  const response = await fetch(new URL(path,origin),{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});
  assert.equal(response.status,200,path + " HTTP " + response.status);
  return response;
}
async function inspectBuild(network) {
  const build = await (await read("/api/build",origins[network])).json();
  report.builds[network] = build;
  assert.match(build.commitSha,/^[0-9a-f]{40}$/i);
  assert.ok(build.commitSha.startsWith(report.expectedSha.toLowerCase()), "Unexpected deployed commit " + build.commitSha);
  assert.equal(build.lockedEnvironment,network);
  assert.equal(build.chainId,network === "mainnet" ? 196 : 1952);
  if (network === "mainnet") assert.equal(build.writesEnabled,false);
  return build.commitSha;
}
async function inspectManifest(network) {
  const origin = origins[network];
  const manifest = await (await read("/manifest.webmanifest",origin)).json();
  assert.equal(new URL(manifest.start_url,origin).href,origin+"/portfolio");
  assert.equal(new URL(manifest.scope,origin).href,origin+"/");
  assert.equal(manifest.display,"standalone");
  for (const size of ["192x192","512x512"]) {
    const icon = manifest.icons.find(i => i.sizes.split(" ").includes(size));
    assert.ok(icon,"Missing " + size + " icon");
    const url = new URL(icon.src,origin);
    assert.equal(url.origin,origin);
    const response = await read(url,origin);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.ok(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])));
    assert.equal(bytes.readUInt32BE(16),Number(size.split("x")[0]));
    assert.equal(bytes.readUInt32BE(20),Number(size.split("x")[1]));
  }
  assert.match(await (await read("/sw.js",origin)).text(),/addEventListener/);
  return manifest.start_url;
}
const checks = [
  ["builder",builder],["natural-language",naturalLanguage],["adopt",adopt],["draft-isolation",isolation],
  ["portfolio-guide",guide],["wallet-cancel",walletCancel],["wallet-rejection",walletRejection],["navigation",navigation],["trade",trade],["earn",s=>market(s,"earn")],
  ["borrow",s=>market(s,"borrow")],["agent",agent],["docs",docs],["offline",offline],
];
async function goto(s,path) {
  const resp = await s.page.goto(s.origin+path,{waitUntil:"load"});
  assert.ok(resp && resp.ok(),"Navigation " + path + " returned " + resp?.status());
  assert.equal(new URL(s.page.url()).origin,s.origin);
}
async function layout(s) {
  const {client,width,theme} = await s.page.evaluate(()=>({
    client:document.documentElement.clientWidth,width:document.documentElement.scrollWidth,theme:document.documentElement.dataset.theme,
  }));
  assert.equal(theme,s.theme);
  assert.ok(client>0 && width <= client+1,"Horizontal overflow " + width + " vs " + client);
}
async function step(s,n) {
  await s.page.locator('[data-testid="portfolio-builder"][data-step="'+n+'"][data-env="'+s.network+'"]').waitFor();
  await layout(s);
}
async function next(s,n) { await id(s.page,"builder-next").click(); await step(s,n); }
const saved = (page,network) => page.evaluate(key=>localStorage.getItem(key),storageKey(network));
async function weightedRows(page) {
  return page.locator('[data-testid^="builder-row-"]').evaluateAll(rows=>rows.map(r=>Number(r.dataset.bps)));
}
async function pickAssets(s) {
  const p = s.page;
  await goto(s,"/portfolio/create?step=1");
  await step(s,1);
  const assets = p.locator('button[data-testid^="builder-asset-"]');
  await assets.first().waitFor();
  const ids = await assets.evaluateAll(a=>a.filter(b=>!b.disabled).slice(0,2).map(b=>b.dataset.testid));
  assert.equal(ids.length,2);
  for (const key of ids) await id(p,key).click();
  assert.deepEqual(await Promise.all(ids.map(k=>id(p,k).getAttribute("aria-pressed"))),["true","true"]);
  await id(p,ids[1].replace("builder-asset-","builder-remove-")).click();
  assert.equal(await id(p,ids[1]).getAttribute("aria-pressed"),"false");
  await id(p,ids[1]).click();
  await id(p,"builder-split-evenly").click();
  assert.deepEqual(await weightedRows(p),[5000,5000]);
  const weights = p.locator('input[data-testid^="builder-weight-"]');
  await weights.nth(0).fill("60");
  await weights.nth(0).blur();
  assert.ok(await id(p,"builder-next").isDisabled(),"Invalid allocation must block continuation");
  await weights.nth(1).fill("40");
  await weights.nth(1).blur();
  assert.deepEqual(await weightedRows(p),[6000,4000]);
}
async function builder(s) {
  const p = s.page;
  await pickAssets(s);
  await next(s,2);
  await id(p,"builder-strategies").waitFor();
  const strategyCards = p.locator('button[data-testid^="builder-product-"]:enabled');
  assert.ok(await strategyCards.count()>=2);
  await strategyCards.nth(1).click();
  assert.equal(await strategyCards.nth(1).getAttribute("aria-pressed"),"true");
  await next(s,3);
  const reinvest = p.getByRole("switch",{name:"Reinvest rewards"});
  if (!await reinvest.isVisible()) await p.locator("summary").filter({hasText:"Automate"}).first().click();
  const before = await reinvest.getAttribute("aria-checked");
  await reinvest.click();
  assert.notEqual(await reinvest.getAttribute("aria-checked"),before);
  await next(s,4);
  const management = id(p,"builder-management").getByRole("radio").first();
  await management.click();
  assert.equal(await management.getAttribute("aria-checked"),"true");
  await next(s,5);
  const name = "Acceptance "+s.network+" "+s.viewport.width+" "+s.theme;
  await id(p,"builder-name").fill(name);
  await id(p,"builder-save-draft").click();
  await p.waitForFunction(([key,value])=>localStorage.getItem(key)?.includes(value),[storageKey(s.network),name]);
  await p.reload({waitUntil:"domcontentloaded"});
  await step(s,5);
  await p.waitForFunction(value=>document.querySelector('[data-testid="builder-name"]')?.value===value,name);
  await next(s,6);
  const funding = p.getByRole("radiogroup",{name:"Funding method"}).getByRole("radio").first();
  await funding.click();
  assert.equal(await funding.getAttribute("aria-checked"),"true");
  await next(s,7);
  const activationText = await p.locator('[data-testid="builder-step-root-activation"]').innerText();
  assert.match(activationText,s.network==="mainnet" ? /draft|closed pilot|preview/i : /connect|wallet|testnet/i);
  await id(p,"builder-back").click();
  await step(s,6);
  return "Two assets, deselection, 50/50, invalid 110%, 60/40, seven steps, saved-name reload and Back";
}
async function naturalLanguage(s) {
  const p = s.page;
  await goto(s,"/portfolio/create?assistant=draft");
  const original = await saved(p,s.network);
  const planner = id(p,"draft-planner");
  const prompt = s.network==="mainnet"
    ? "Invest $2,400. Lend 70% USDC and hold 30% WOKB. Rebalance monthly at 5% drift."
    : "Invest $2,400. Hold 70% mUSDC and 30% mWOKB. Rebalance weekly at 5% drift.";
  await planner.getByRole("textbox",{name:"Your investment plan"}).fill(prompt);
  await planner.getByRole("button",{name:"Preview draft"}).click();
  const proposal = planner.getByRole("region",{name:"Proposed portfolio"});
  await proposal.waitFor();
  assert.equal(await saved(p,s.network),original,"Preview changed the draft");
  await proposal.getByRole("button",{name:/Open in Portfolio Builder|Replace saved draft and review/i}).click();
  await step(s,5);
  await id(p,"builder-review-assets").waitFor();
  await p.waitForFunction(key=>localStorage.getItem(key)!==null,storageKey(s.network));
  const draft = JSON.parse(await saved(p,s.network));
  assert.deepEqual(draft.allocations.map(r=>r.weightBps),[7000,3000]);
  assert.equal(Number(draft.targetAmount.replaceAll(",","")),2400);
  return prompt;
}
async function adopt(s) {
  const p = s.page;
  const test = s.network==="testnet";
  const product = test ? "debt-protection" : "everyday-savings";
  const target = test ? "xlayer-1952:mcol" : "xlayer-196:usdc";
  const symbol = test ? "mCOL" : "USDC";
  await goto(s,"/discover/"+product);
  const action = id(p,"product-action");
  assert.ok((await action.getAttribute("href")).includes("product="+product));
  await action.click();
  await step(s,2);
  await p.getByRole("button",{name:"Go to assets"}).click();
  await step(s,1);
  await id(p,"builder-asset-"+target).click();
  await next(s,2);
  const selection = id(p,"builder-catalogue-selection");
  await selection.getByRole("button",{name:"Add to "+symbol,exact:true}).click();
  assert.ok(await selection.getByRole("button",{name:"Added to "+symbol,exact:true}).isDisabled());
  await p.waitForFunction(([key,asset,net])=>{
    const row = JSON.parse(localStorage.getItem(key) || "{}").allocations?.find(r=>r.assetId===asset);
    return row?.weightBps===10000 && (net==="testnet" ? row.strategy.profile==="debt-protection-v1"
      : row.strategy.choice==="planned" && row.strategy.category==="vault-allocation");
  },[storageKey(s.network),target,s.network]);
  s.checkpoint("Adopted strategy persisted on the selected row at 100% allocation");
  for (const n of [3,4,5]) await next(s,n);
  const text = await id(p,"builder-review-assets").innerText();
  assert.match(text,test?/debt protection/i:/vault/i);
  await id(p,"builder-save-draft").click();
  s.checkpoint("Saved plan with adopted strategy in Review");
  await goto(s,"/portfolio");
  const plan = id(p,"portfolio-device-plan");
  assert.match(await plan.innerText(),test?/debt protection/i:/vault/i);
  await plan.getByRole("link",{name:/review saved plan/i}).click();
  await step(s,5);
  await goto(s,"/discover/monthly-investor");
  await id(p,"discover-details").waitFor();
  assert.equal(await id(p,"product-action").count(),0,"Upcoming strategy exposes an actionable adoption control");
  return product+" adopted to "+symbol+" and restored without funding or wallet access";
}
async function isolation(s) {
  const p = s.page;
  await goto(s,"/portfolio/create?step=1");
  await step(s,1);
  await p.locator('button[data-testid^="builder-asset-"]:enabled').first().click();
  await p.waitForFunction(key=>localStorage.getItem(key)!==null,storageKey(s.network));
  const baseline = await saved(p,s.network);
  const other = opposite(s.network);
  const target = {...s, network:other, origin:origins[other]};
  await goto(target,"/portfolio/create?step=1&env="+s.network);
  await step(target,1);
  assert.equal(await saved(p,other),null);
  assert.equal(await saved(p,s.network),null);
  assert.deepEqual(await weightedRows(p),[]);
  await goto(s,"/portfolio/create?step=1&env="+other);
  await step(s,1);
  assert.equal(await saved(p,s.network),baseline);
  assert.equal(await saved(p,other),null);
  return "Same context, independent origins and storage keys, contrary env query stayed locked";
}
async function guide(s) {
  const p = s.page;
  await goto(s,"/portfolio/create?step=1");
  await step(s,1);
  await p.locator('button[data-testid^="builder-asset-"]:enabled').first().click();
  await p.waitForFunction(key=>!!localStorage.getItem(key),storageKey(s.network));
  await goto(s,"/portfolio");
  const guide = id(p,"portfolio-guide");
  const toggle = guide.locator('button[aria-controls="portfolio-guide-steps"]');
  await id(p,"portfolio-device-plan").getByRole("link",{name:/review saved plan/i}).waitFor();
  assert.equal(await toggle.getAttribute("aria-expanded"),"true");
  await toggle.click();
  assert.equal(await toggle.getAttribute("aria-expanded"),"false");
  await p.reload({waitUntil:"domcontentloaded"});
  await p.waitForFunction(()=>document.querySelector('[aria-controls="portfolio-guide-steps"]')?.getAttribute("aria-expanded")==="false");
  await toggle.click();
  assert.equal(await toggle.getAttribute("aria-expanded"),"true");
  await id(p,"portfolio-device-plan").getByRole("link",{name:/review saved plan/i}).click();
  await step(s,5);
  await id(p,"builder-review-assets").waitFor();
  return "Restored saved plan from Portfolio and dismissed, reloaded and reopened its guide";
}
async function walletCancel(s) {
  const p = s.page;
  await goto(s,"/portfolio");
  const before = await saved(p,s.network);
  const connect = p.locator('button[data-testid^="wallet-connect"]:visible').first();
  await connect.click();
  const dialog = p.getByRole("dialog");
  await dialog.waitFor();
  if (s.viewport.width<600) {
    const link = id(p,"wallet-open-okx");
    await link.waitFor();
    assert.ok((await link.getAttribute("href")).includes("okx"));
  }
  await p.keyboard.press("Escape");
  await dialog.waitFor({state:"hidden"});
  await connect.waitFor();
  assert.equal(await saved(p,s.network),before);
  return "Dismissed the connection chooser; no physical wallet, account request or signature";
}
// Instrument an isolated test provider. It has no accounts, keys or transport.
function installDecliningWallet(chainId) {
  window.__acceptanceWalletMethods = [];
  const provider = {
    on() {}, removeListener() {},
    async request({method}) {
      window.__acceptanceWalletMethods.push(method);
      if (method === "eth_accounts") return [];
      if (method === "eth_chainId") return "0x"+chainId.toString(16);
      if (method === "eth_requestAccounts" || method === "wallet_requestPermissions") {
        throw Object.assign(new Error("User rejected the connection"),{code:4001});
      }
      throw Object.assign(new Error("Unsupported test provider method"),{code:4200});
    },
  };
  const detail = Object.freeze({info:{uuid:"7a25819e-5b27-4d24-9770-a7ae23f01099",name:"Acceptance wallet",rdns:"invalid.acceptance.wallet",
    icon:"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII="},provider});
  const announce = ()=>window.dispatchEvent(new CustomEvent("eip6963:announceProvider",{detail}));
  window.addEventListener("eip6963:requestProvider",announce);
  announce();
}
async function walletRejection(s) {
  const p = s.page;
  await s.context.addInitScript(installDecliningWallet,s.network==="mainnet"?196:1952);
  await goto(s,"/portfolio");
  await p.locator('button[data-testid^="wallet-connect"]:visible').first().click();
  const dialog = p.getByRole("dialog");
  await dialog.getByRole("button",{name:"Acceptance wallet"}).click();
  await dialog.getByText(/Connection declined/i).waitFor();
  const calls = await p.evaluate(()=>window.__acceptanceWalletMethods);
  assert.ok(calls.some(m=>["eth_requestAccounts","wallet_requestPermissions"].includes(m)));
  assert.ok(calls.every(m=>!(/sign|sendTransaction|sendRawTransaction|sendCalls/i.test(m))));
  assert.equal(await id(p,"wallet-connected").count(),0);
  return "Local EIP-6963 provider returned 4001; hosted UI stayed disconnected";
}
async function navigation(s) {
  const p = s.page;
  await goto(s,"/portfolio");
  const initial = new URL(p.url()).pathname;
  const links = p.locator('a[data-nav="discover"]:visible');
  await links.first().click();
  await p.waitForURL(/\/discover(?:\?|$)/);
  await layout(s);
  await p.goBack();
  assert.equal(new URL(p.url()).pathname,initial);
  return "Portfolio → Discover → browser Back";
}
async function trade(s) {
  const p = s.page;
  await goto(s,"/trade");
  if (s.network==="mainnet") {
    assert.equal(await id(p,"mainnet-trade").getAttribute("data-writes-enabled"),"false");
    const form = id(p,"mainnet-quote-form");
    await form.getByRole("textbox").first().fill("1");
    const amount = form.getByRole("textbox").first();
    const before = await amount.getAttribute("aria-label");
    await form.getByRole("button",{name:"Reverse token pair"}).click();
    assert.notEqual(await amount.getAttribute("aria-label"),before);
    await form.getByRole("button",{name:"Reverse token pair"}).click();
    const request = form.locator('button[type="submit"]');
    if (await request.isDisabled()) {
      assert.match(await form.innerText(),/quotes are disabled in this build/i);
      s.checkpoint("Build explicitly disables indicative quotes");
    } else {
      await request.click();
      await p.waitForFunction(()=> {
        const form = document.querySelector('[data-testid="mainnet-quote-form"]');
        const status = form?.querySelector('[role=status]')?.textContent || "";
        return !!status && !/Reading the quote|Request a quote to see/i.test(status) && !form.querySelector('button[type=submit]').disabled;
      },null,{timeout:20000});
      s.checkpoint("Wallet-free indicative quote request returned a result or explicit provider status");
    }
    assert.equal(await id(p,"wallet-connected").count(),0);
  } else {
    await id(p,"trade").waitFor();
    assert.match(await p.locator("main").innerText(),/testnet|test token/i);
    await id(p,"v2-deployment").waitFor();
  }
  await layout(s);
}
async function market(s,mode) {
  const p = s.page;
  await goto(s,"/markets?view="+mode);
  if (s.network==="mainnet") {
    const section = id(p,"mainnet-area-"+mode);
    assert.equal(await section.getAttribute("data-writes-enabled"),"false");
    const text = await section.innerText();
    assert.match(text,/Aave/i);
    if (mode==="earn") assert.match(text,/Spark/i);
  } else {
    await p.locator("main").getByText(/testnet|test token|mUSDC/i).first().waitFor();
    assert.match(await p.locator("main").innerText(),/testnet|test token|mUSDC/i);
    assert.match(await p.locator("main").innerText(),mode==="earn"?/earn|lend|deposit|supply/i:/borrow|debt/i);
  }
  await layout(s);
}
async function agent(s) {
  await goto(s,"/strategies/agent");
  const main = s.page.locator("main");
  assert.match(await main.innerText(),/agent/i);
  await main.getByRole("heading",{name:"Agent permissions"}).waitFor();
  const modes = main.locator('input[name="agent-mode"]');
  assert.equal(await modes.count(),3);
  await modes.nth(1).check();
  assert.ok(await modes.nth(1).isChecked());
  await modes.nth(2).check();
  assert.ok(await modes.nth(2).isChecked());
  assert.match(await main.innerText(),/grant|permission|operator/i);
  await layout(s);
}
async function docs(s) {
  const p = s.page;
  await goto(s,"/docs");
  const search = p.getByRole("searchbox",{name:"Search documentation"});
  if (!await search.first().isVisible()) await id(p,"docs-nav-open").click();
  await p.locator('input[aria-label="Search documentation"]:visible').fill("Financial");
  await p.getByRole("link",{name:/Financial products/i}).first().click();
  await p.waitForURL(/\/docs\/financial-products/);
  assert.match(await p.locator("main").innerText(),/Aave/i);
  await layout(s);
}
async function offline(s) {
  const p = s.page;
  await goto(s,"/portfolio/create?step=1");
  await step(s,1);
  await p.locator('button[data-testid^="builder-asset-"]:enabled').first().click();
  await p.waitForFunction(key=>!!localStorage.getItem(key),storageKey(s.network));
  const baseline = await saved(p,s.network);
  await p.waitForFunction(()=>!!navigator.serviceWorker?.controller,null,{timeout:15000});
  await s.context.setOffline(true);
  try {
    const response = await p.goto(s.origin+"/portfolio?acceptance=offline",{waitUntil:"domcontentloaded"});
    assert.equal(response?.status(),503);
    assert.match(await p.locator("h1").innerText(),/offline/i);
    assert.equal(await saved(p,s.network),baseline);
  } finally { await s.context.setOffline(false); }
  await goto(s,"/portfolio/create?step=1");
  await step(s,1);
  await p.locator('[data-testid^="builder-row-"]').first().waitFor();
  assert.equal(await saved(p,s.network),baseline);
  return "Controlled navigation offline produced 503 and draft survived reconnection";
}

async function record(key, fn) {
  const result = {...key,status:"pass"};
  try { result.detail = await fn(); }
  catch (error) {
    result.status = error instanceof TypeError && /fetch failed/i.test(error.message) ? "blocked" : "fail";
    result.detail = [errorText(error), error?.cause?.message].filter(Boolean).join(" — ");
  }
  report.results.push(result);
  await persist();
  return result;
}
const eligible = new Set();
for (const network of Object.keys(origins)) {
  const result = await record({network,name:"build"},()=>inspectBuild(network));
  if (result.status==="pass" && !captures) eligible.add(network);
  await record({network,name:"manifest"},()=>inspectManifest(network));
}
let browser;
let unavailable;
try { if (!captures) browser = await chromium.launch({executablePath:options.executable,headless:true}); }
catch (error) { unavailable=errorText(error); report.launchError=unavailable; }
try {
  for (const network of networks) for (const viewport of sizes) for (const theme of themes) {
    const mobile = viewport.width<600;
    for (const [name,check] of checks) {
      const key = {network,deployedSha:report.builds[network]?.commitSha,viewport:viewport.width+"x"+viewport.height,theme,name};
      if (!browser || !eligible.has(network) || (name==="draft-isolation" && !eligible.has(opposite(network)))) {
        report.results.push({...key,status:"blocked",detail:captures?"Recorded HTTP only; live browser build unverified":browser?"Expected hosted build unverified":"Browser launch unavailable"});
        continue;
      }
      const context = await browser.newContext({viewport,colorScheme:theme,serviceWorkers:"allow",isMobile:mobile,hasTouch:mobile,
        ...(mobile ? {userAgent:"Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36"} : {})});
      try {
        await context.addInitScript(selected=>{try {localStorage.setItem("peridot-theme",selected);} catch {}},theme);
        const page = await context.newPage();
        page.setDefaultTimeout(7500);
        page.setDefaultNavigationTimeout(20000);
        const errors = [];
        page.on("pageerror",error=>errors.push(errorText(error)));
        const checkpoints = [];
        const result = await record(key,async()=>{
          const detail = await check({origin:origins[network],network,viewport,theme,page,context,checkpoint:label=>checkpoints.push(label)});
          assert.deepEqual(errors,[],"Uncaught page errors");
          return detail;
        });
        if (checkpoints.length) result.checkpoints = checkpoints;
        if (result.status!=="pass" || ["builder","trade","adopt"].includes(name)) {
          const file = [network,viewport.width,theme,name].join("-")+".png";
          try { await page.screenshot({path:join(out,file),timeout:5000}); result.screenshot=file; }
          catch (error) { report.diagnostics.push({...key,screenshotError:errorText(error)}); }
        }
        if (errors.length) report.diagnostics.push({...key,pageErrors:errors});
      } finally { await context.close(); }
    }
    await persist();
  }
} finally { await browser?.close(); }
if (browser) {
  for (const network of eligible) {
    const original = report.builds[network].commitSha;
    const final = await record({network,name:"build-after-browser"},async()=>{
      const current = await (await read("/api/build",origins[network])).json();
      assert.equal(current.commitSha,original,"Deployment changed while acceptance was running");
      assert.equal(current.lockedEnvironment,network);
      return current.commitSha;
    });
    if (final.status!=="pass") {
      for (const item of report.results) {
        if (item.viewport && (item.network===network || item.name==="draft-isolation") && item.status==="pass") {
          item.status="blocked"; item.detail="Deployment consistency could not be verified after the browser run";
        }
      }
    }
  }
}
report.finishedAt = new Date().toISOString();
report.counts = Object.fromEntries(["pass","fail","blocked"].map(status=>[status,report.results.filter(r=>r.status===status).length]));
await persist();
console.log(JSON.stringify({report:join(out,"report.json"),builds:report.builds,counts:report.counts}));
process.exitCode = report.counts.fail ? 1 : report.counts.blocked ? 2 : 0;
