// Run 10: visible word count of <main> per page, to measure the text reduction (spec §5).
//   node scripts/r10-words.mjs <baseUrl> [<baseUrl> ...]
import { chromium } from "playwright";
const browser = await chromium.launch();
const out = {};
for (const base of process.argv.slice(2)) {
  out[base] = {};
  for (const path of ["/", "/portfolio", "/trade"]) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(base.replace(/\/$/, "") + path, { waitUntil: "networkidle", timeout: 90_000 });
    await page.waitForFunction(() => !document.querySelector("[data-loading]"), null, { timeout: 60_000 }).catch(() => {});
    await page.waitForTimeout(2500);
    out[base][path] = (await page.locator("main").first().innerText()).split(/\s+/).filter(Boolean).length;
    await page.close();
  }
}
await browser.close();
console.log(JSON.stringify(out, null, 2));
