// Run 10 (premium redesign) before/after screenshots.
//   BASE_URL=http://127.0.0.1:3310 OUT=<dir> [SET=core|all|states] [PREFIX=local] node scripts/r10-shots.mjs
//
// Fresh browser profile per shot, no wallet unless a state asks for the watch-only test wallet (a PUBLIC address,
// nothing can be signed). Read-only: the script only navigates and takes pictures.
//   core    "/", Portfolio and Trade at 1440, 768, 390 and 360 in light and dark, plus every other primary route at
//           1440 and 390.
//   states  mainnet environment, connected demo owner (watch-only), testnet RPC unreachable.
//   all     both.
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { connectWallet, installTestWallet } from "./lib/test-wallet.mjs";

const BASE = (process.env.BASE_URL ?? "http://127.0.0.1:3310").replace(/\/$/, "");
const OUT = resolve(process.env.OUT ?? "shots");
const SET = process.env.SET ?? "all";
const PREFIX = process.env.PREFIX ?? "local";
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const WATCH = "0x8C1741a53d5FB97D74C1d105b0fbFbb4740d5D67"; // public demo owner address (AGENTS.md); no key is used
mkdirSync(OUT, { recursive: true });

const CORE = [
  ["landing", "/"],
  ["portfolio", "/portfolio"],
  ["trade", "/trade"],
];
const OTHER = [
  ["strategies", "/strategies"],
  ["discover", "/discover"],
  ["studio", "/studio"],
  ["connect", "/connect"],
  ["activity", "/activity"],
  ["markets", "/markets"],
  ["circuits", "/circuits"],
  ...(process.env.EXTRA_ROUTES ? process.env.EXTRA_ROUTES.split(",").map((path) => [path.replace(/\W+/g, "") || "root", path]) : []),
];
const THEMES = ["light", "dark"];

const jobs = [];
if (SET === "core" || SET === "all") {
  for (const [name, path] of CORE) for (const width of [1440, 768, 390, 360]) for (const scheme of THEMES) jobs.push({ name, path, width, scheme });
  for (const [name, path] of OTHER) for (const width of [1440, 390]) for (const scheme of THEMES) jobs.push({ name, path, width, scheme });
}
if (SET === "states" || SET === "all") {
  for (const width of [1440, 390]) {
    for (const scheme of THEMES) {
      for (const [name, path] of CORE.slice(1)) jobs.push({ name: `${name}-mainnet`, path: `${path}?env=mainnet`, width, scheme });
      jobs.push({ name: "portfolio-connected", path: "/portfolio", width, scheme, wallet: true });
      jobs.push({ name: "trade-connected", path: "/trade", width, scheme, wallet: true });
    }
    jobs.push({ name: "portfolio-rpc-down", path: "/portfolio", width, scheme: "light", wallet: true, block: ["testrpc.xlayer.tech"] });
    jobs.push({ name: "trade-rpc-down", path: "/trade", width, scheme: "light", block: ["testrpc.xlayer.tech"] });
  }
}

// pass3: the surfaces of the third pass only, at 1440 and 390, saved as JPEG (quality 80) to keep the repository small.
if (SET === "pass3") {
  for (const width of [1440, 390]) {
    for (const scheme of THEMES) {
      jobs.push({ name: "portfolio-connected", path: "/portfolio", width, scheme, wallet: true });
      jobs.push({ name: "trade", path: "/trade", width, scheme });
      jobs.push({ name: "landing", path: "/", width, scheme });
    }
  }
}
// r11: every page restyled in run 11, at 1440 and 390, light and dark, as JPEG. GROUP=<name> limits it to one group.
if (SET === "r11") {
  const R11 = {
    strategies: [["strategies", "/strategies", false], ["strategies-connected", "/strategies", true], ["policy", "/sentinel/policy", true]],
    discover: [["discover", "/discover", false]],
    studio: [["studio", "/studio", false], ["studio-create", "/studio/create", false]],
    connect: [["connect", "/connect", false]],
    markets: [["earn", "/markets", false], ["borrow", "/markets?view=borrow", false], ...(process.env.MARKET_ID ? [["market", `/markets/${process.env.MARKET_ID}`, true]] : [])],
    records: [["activity", "/activity", true], ["circuits", "/circuits", false], ["evidence", "/evidence", false], ["docs", "/docs", false]],
  };
  for (const [group, pages] of Object.entries(R11)) {
    if (process.env.GROUP && !process.env.GROUP.split(",").includes(group)) continue;
    for (const [name, path, wallet] of pages) for (const width of [1440, 390]) for (const scheme of THEMES) jobs.push({ name, path, width, scheme, wallet });
  }
}
const JPEG = process.env.JPEG === "1" || SET === "pass3" || SET === "r11";
const EXT = JPEG ? "jpg" : "png";
const IMAGE = JPEG ? { type: "jpeg", quality: 80 } : {};

const browser = await chromium.launch();
const report = [];
for (const job of jobs) {
  const file = `${PREFIX}-${job.name}-${job.width}-${job.scheme}.${EXT}`;
  if (ONLY && !ONLY.test(file)) continue;
  const context = await browser.newContext({ viewport: { width: job.width, height: job.width < 500 ? 844 : job.width < 1000 ? 1024 : 900 }, colorScheme: job.scheme, reducedMotion: "reduce", deviceScaleFactor: 1 });
  if (job.wallet) await installTestWallet(context, { account: WATCH, walletChainId: "0x7a0", watchOnly: true });
  for (const host of job.block ?? []) await context.route(`**://${host}/**`, (route) => route.abort("connectionrefused"));
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error).slice(0, 200)));
  let status = 0;
  try {
    const response = await page.goto(BASE + job.path, { waitUntil: "networkidle", timeout: 90_000 });
    status = response?.status() ?? 0;
    if (job.wallet) await connectWallet(page).catch((error) => errors.push(`connect: ${String(error).slice(0, 120)}`));
    await page.waitForFunction(() => !document.querySelector("[data-loading]"), null, { timeout: 60_000 }).catch(() => {});
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(job.wallet || job.block ? 5000 : 1800);
    // Walk the page once so lazily loaded artwork is in the picture, then return to the top.
    await page.evaluate(async () => {
      for (let y = 0; y < document.documentElement.scrollHeight; y += 600) {
        window.scrollTo(0, y);
        await new Promise((resolve) => setTimeout(resolve, 60));
      }
      window.scrollTo(0, 0);
    });
    await page.waitForTimeout(400);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    await page.screenshot({ path: `${OUT}/${file}`, fullPage: true, ...IMAGE });
    // The first screen on its own: what a visitor sees before scrolling.
    if (process.env.FOLD === "1") await page.screenshot({ path: `${OUT}/${file.replace(/\.(png|jpg)$/, "-fold.$1")}`, ...IMAGE });
    report.push({ file, path: job.path, status, overflow, errors });
    console.log(`${overflow > 0 ? "OVERFLOW " + overflow + "px " : ""}${errors.length ? "ERRORS " : ""}${file}`);
  } catch (error) {
    report.push({ file, path: job.path, status, failed: String(error).slice(0, 200) });
    console.log(`FAILED ${file}: ${String(error).slice(0, 160)}`);
  }
  await context.close();
}
await browser.close();
writeFileSync(`${OUT}/${PREFIX}-shots.json`, JSON.stringify({ base: BASE, at: new Date().toISOString(), set: SET, shots: report }, null, 2) + "\n");
const bad = report.filter((entry) => entry.failed || entry.overflow > 0 || (entry.errors ?? []).length);
console.log(`${report.length} shots, ${bad.length} with a failure, overflow or page error`);
