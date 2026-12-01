// Contact sheet of the art collection on both studio tiles, for visual review (reads public/art from disk):
//   node scripts/art-preview.mjs <out.png>          NAMES=automation,vaults limits the sheet
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
const dir = join(dirname(fileURLToPath(import.meta.url)), "../public/art");
const names = (process.env.NAMES ?? "automation,strategies,protection,liquidity,vaults,studio,connect,multichain").split(",");
const uri = (name, theme) => `data:image/svg+xml;base64,${readFileSync(join(dir, `${name}-${theme}.svg`)).toString("base64")}`;
const row = (theme, page, tile) => `<div style="background:${page};padding:16px;display:grid;grid-template-columns:repeat(${Math.min(4, names.length)},1fr);gap:16px">${names.map((name) => `<img src="${uri(name, theme)}" style="width:100%;border-radius:32px;background:${tile}">`).join("")}</div>`;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: Number(process.env.WIDTH ?? 1800), height: 900 } });
await page.setContent(`<body style="margin:0">${row("light", "#ffffff", "#f6f6f6")}${row("dark", "#0a0a0a", "#111111")}</body>`, { waitUntil: "load" });
await page.waitForTimeout(300);
await page.screenshot({ path: process.argv[2] ?? "art-preview.png", fullPage: true });
await browser.close();
