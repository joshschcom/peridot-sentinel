// Run 10: dry run of the DOM reads that chain-checks.mjs `testnet-live` makes with its edited locators, against a
// running build. It needs no local chain. It does NOT replace chain-checks: no wallet, no RPC comparison.
//   BASE_URL=http://127.0.0.1:3310 node scripts/r10-dryrun.mjs
import { chromium } from "playwright";
const BASE = process.env.BASE_URL ?? "http://127.0.0.1:3310";
const failures = [];
const expect = (condition, message) => void (condition ? null : failures.push(message));
const EXPECT = {
  sections: [["automation", "Let your AI do the work."], ["discovery", "Find your strategy."], ["creation", "Build something of your own."], ["control", "Always your rules."]],
  groups: { primary: ["portfolio", "strategies", "discover", "trade", "studio"], more: ["connect", "activity", "docs", "evidence"], markets: ["earn", "borrow", "circuits"] },
  tabs: ["portfolio", "discover", "trade", "earn"],
};
const browser = await chromium.launch();
const open = async (path, width) => {
  const page = await browser.newPage({ viewport: { width, height: width < 500 ? 844 : 900 } });
  await page.goto(BASE + path, { waitUntil: "networkidle" });
  await page.waitForFunction(() => !document.querySelector("[data-loading]"), null, { timeout: 90_000 }).catch(() => {});
  page.setDefaultTimeout(5000);
  return page;
};
const out = {};
{
  const page = await open("/", 1440);
  const landing = await page.evaluate(() => {
    const text = (id) => (document.querySelector(`[data-testid="${id}"]`)?.textContent ?? "").replace(/\s+/g, " ").trim();
    const href = (id) => document.querySelector(`[data-testid="${id}"]`)?.getAttribute("href") ?? null;
    return { title: document.title, brand: text("brand"), tagline: text("tagline"), positioning: text("positioning"), headline: (document.querySelector('[data-testid="headline"]')?.innerText ?? "").replace(/\s+/g, " ").trim(), supporting: text("supporting"), availability: text("hero-availability"), start: { text: text("cta-start"), href: href("cta-start") }, explore: { text: text("cta-explore"), href: href("cta-explore") }, sections: [...document.querySelectorAll('[data-testid="landing-section"]')].map((node) => [node.dataset.section, (node.querySelector("h2")?.textContent ?? "").trim()]), templates: [...document.querySelectorAll('[data-testid="landing-templates"] > li')].length, main: document.querySelector("main").innerText };
  });
  out.landing = { ...landing, main: undefined };
  expect(/Peridot Sentinel/.test(landing.title) && landing.brand.includes("sentinel.") && landing.brand.includes("By Peridot"), `landing wordmark: ${landing.brand}`);
  expect(landing.headline === "Your finances. On autopilot.", `headline: ${landing.headline}`);
  expect(landing.supporting === "Build a portfolio plan, compare USDC savings and lending, and preview swaps on X Layer.", `supporting: ${landing.supporting}`);
  expect(/Your money\.\s*Your rules\.\s*Your intelligence\./.test(landing.tagline) && landing.positioning.includes("Your automated DeFi portfolio"), `tagline/positioning: ${landing.tagline} / ${landing.positioning}`);
  expect(landing.start.text === "Get started" && landing.start.href === "/portfolio" && landing.explore.text === "Explore strategies" && landing.explore.href === "/discover", `ctas: ${JSON.stringify([landing.start, landing.explore])}`);
  expect(JSON.stringify(landing.sections) === JSON.stringify(EXPECT.sections), `sections: ${JSON.stringify(landing.sections)}`);
  expect(/mainnet.*founder pilot|testnet.*test tokens/i.test(landing.availability), `availability: ${landing.availability}`);
  expect(landing.templates >= 2, `templates: ${landing.templates}`);
  expect(/founder pilot/i.test(landing.main) && /mock tokens, a mock price feed/i.test(landing.main) && /development reference processor/i.test(landing.main) && !/No Peridot contract is deployed/.test(landing.main), "landing status text");
  await page.close();
}
{
  const page = await open("/portfolio", 1440);
  await page.locator('[data-testid="app-header"] [data-nav="more"]').click();
  await page.locator('[data-testid="more-menu"]').waitFor({ timeout: 5000 });
  const rail = await page.locator('[data-testid="app-header"] [data-nav]:not([data-nav="more"])').evaluateAll((nodes) => nodes.map((node) => ({ key: node.dataset.nav, group: node.closest("[data-nav-group]")?.dataset.navGroup ?? null, status: node.dataset.navStatus, link: node.tagName === "A", href: node.getAttribute("href"), current: node.getAttribute("aria-current"), text: node.innerText.replace(/\s+/g, " ").trim() })));
  out.rail = rail.map((item) => `${item.group}:${item.key}:${item.status}:${item.current ?? ""}`);
  expect(rail.map((item) => item.key).join(",") === [...EXPECT.groups.primary, ...EXPECT.groups.more, ...EXPECT.groups.markets].join(","), `nav items: ${rail.map((item) => item.key).join(",")}`);
  for (const [group, keys] of Object.entries(EXPECT.groups)) expect(rail.filter((item) => item.group === group).map((item) => item.key).join(",") === keys.join(","), `group ${group}`);
  const labels = await page.locator('[data-testid="app-header"] [data-nav-group]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label")));
  expect(labels.join(",") === "Primary,More,Markets", `group labels: ${labels.join(",")}`);
  expect(rail.find((item) => item.key === "portfolio")?.current === "page" && rail.filter((item) => item.current === "page").length === 1, "portfolio is not the one current item");
  expect(rail.every((item) => !/^\/(sentinel|automate|app)(\/|$|\?)/.test(item.href ?? "")), "old URL in nav");
  const trade = rail.find((item) => item.key === "trade");
  expect(trade && trade.link && trade.status === "development" && /In development/.test(trade.text), `trade: ${JSON.stringify(trade)}`);
  const connect = rail.find((item) => item.key === "connect");
  expect(connect?.link === true && connect.status === "live" && !/In development|Planned/.test(connect.text), `connect: ${JSON.stringify(connect)}`);
  await page.keyboard.press("Escape");
  expect((await page.locator('[data-testid="more-menu"]').count()) === 0, "Escape does not close the More menu");
  expect((await page.locator("h1").first().innerText()) === "Portfolio", "h1 is not Portfolio");
  expect((await page.locator('[data-testid="network-pill"]:visible').first().innerText()).includes("Testnet"), "network pill");
  await page.close();
}
{
  const page = await open("/markets?view=borrow", 1440);
  await page.locator('[data-testid="app-header"] [data-nav="more"]').click();
  await page.locator('[data-testid="more-menu"]').waitFor({ timeout: 5000 });
  expect((await page.locator('[data-testid="more-menu"] [data-nav="borrow"][aria-current="page"]').count()) === 1 && (await page.locator('[data-testid="more-menu"] [data-nav="earn"][aria-current="page"]').count()) === 0, "Borrow is not the active nav item");
  await page.close();
}
{
  const page = await open("/portfolio", 390);
  const tabs = await page.locator('[data-testid="tab-bar"]:visible [data-nav]').evaluateAll((nodes) => nodes.map((node) => ({ key: node.dataset.nav, link: node.tagName === "A", status: node.dataset.navStatus ?? null })));
  out.tabs = tabs;
  expect(tabs.map((item) => item.key).join(",") === [...EXPECT.tabs, "more"].join(","), `tabs: ${tabs.map((item) => item.key).join(",")}`);
  expect(tabs.find((item) => item.key === "trade")?.link === true && tabs.find((item) => item.key === "trade")?.status === "development", "trade tab");
  await page.locator('[data-nav="more"]:visible').click();
  const more = await page.locator('[data-testid="more-nav"] [data-nav]').evaluateAll((nodes) => nodes.map((node) => ({ key: node.dataset.nav, link: node.tagName === "A", text: node.innerText.replace(/\s+/g, " ").trim() })));
  out.more = more.map((item) => item.key);
  expect(more.map((item) => item.key).join(",") === ["strategies", "studio", ...EXPECT.groups.more, "borrow", "circuits"].join(",") && more.every((item) => item.link), `more: ${JSON.stringify(more)}`);
  await page.locator("dialog[open]").getByRole("button", { name: "Close" }).click();
  await page.close();
}
{
  const page = await open("/trade", 1440);
  await page.getByTestId("v2-quote-amount").fill("1");
  await page.waitForFunction(() => ["ok", "error"].includes(document.querySelector('[data-testid="v2-account"]')?.getAttribute("data-state") ?? "") && ["ok", "error"].includes(document.querySelector('[data-testid="v2-quote"]')?.getAttribute("data-state") ?? ""), null, { timeout: 90_000 }).catch(() => {});
  const main = (await page.locator("main").innerText()).replace(/\s+/g, " ");
  expect(/Testnet mock swap/i.test(main) && /inventory-backed mock swap venue/.test((await page.locator('[data-testid="trade-label"] [data-testid="trade-scope-detail"]').textContent().catch(() => "")) ?? "") && /not an OKX quote/.test(main), "trade mock-venue labels");
  const card = page.locator('[data-testid="v2-account"]');
  out.trade = { deployment: await page.locator('[data-testid="v2-deployment"]').getAttribute("data-state"), account: await card.getAttribute("data-state"), block: await card.getAttribute("data-block"), usdc: await card.getAttribute("data-usdc"), wokb: await card.getAttribute("data-wokb"), operators: await card.getAttribute("data-operators"), operatorNodes: await card.locator("[data-v2-operator]").count(), quote: await page.locator('[data-testid="v2-quote"]').getAttribute("data-state"), expected: await page.locator('[data-testid="v2-quote"]').getAttribute("data-expected"), inputs: await page.locator('[data-testid="trade"] input').count(), buttons: await page.locator('[data-testid="trade"] button').count(), notYet: await page.locator('[data-testid="trade-not-yet"]').getAttribute("data-owner-writes"), ownerRoot: await page.locator('[data-testid="v2-owner"]').count() };
  expect(out.trade.deployment === "ok" && out.trade.account === "ok" && String(out.trade.operatorNodes) === out.trade.operators, `trade reads: ${JSON.stringify(out.trade)}`);
  expect((await page.locator('[data-testid="trade-evidence-link"]').getAttribute("href")) === "/evidence#swap" && (await page.locator('[data-testid="v2-receipts"]').count()) === 0, "trade does not hand the receipts over");
  await page.goto(BASE + "/evidence", { waitUntil: "networkidle" });
  await page.locator('[data-testid="v2-receipts"]').waitFor({ timeout: 60_000 }).catch(() => {});
  expect((await page.locator('[data-testid="evidence"] [data-testid="v2-deployment"]').getAttribute("data-state").catch(() => null)) === "ok", "evidence deployment check");
  const receipts = await page.locator('[data-testid="v2-receipts"] [data-receipt]').evaluateAll((nodes) => nodes.map((node) => ({ kind: node.dataset.receipt, hash: node.dataset.hash, href: node.querySelector("a")?.getAttribute("href") ?? null, text: node.innerText.replace(/\s+/g, " ") })));
  const byKind = Object.fromEntries(receipts.map((row) => [row.kind, row]));
  out.receipts = receipts.map((row) => `${row.kind}:${row.hash.slice(0, 10)}`);
  expect(/Operator execution · mock venue/.test(byKind["operator-swap"]?.text ?? "") && /Mined revert/.test(byKind["mined-denial"]?.text ?? "") && /ExecutionPolicyDenied/.test(byKind["mined-denial"]?.text ?? "") && byKind["simulated-denial"]?.href === null && /Simulated rejection · nothing sent/.test(byKind["simulated-denial"]?.text ?? "") && /Owner action · emergency stop/.test(byKind["emergency-revoke"]?.text ?? "") && /Owner action · not operator execution/.test(byKind["owner-setup-swap"]?.text ?? ""), `receipts: ${JSON.stringify(receipts.map((row) => row.kind))}`);
  await page.close();
}
await browser.close();
console.log(JSON.stringify(out, null, 1));
console.log(failures.length ? `dry run: ${failures.length} FAILED:\n- ${failures.join("\n- ")}` : "dry run: all DOM reads match the edited chain-checks expectations (selectors only; chain-checks itself was not run).");
process.exit(failures.length ? 1 : 0);
