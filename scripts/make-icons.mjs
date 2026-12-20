// SPDX-License-Identifier: AGPL-3.0-or-later
// Робить PNG-іконки для маніфесту з src/web/icon.svg (Chromium із Playwright). Запускати після зміни іконки:
//   node scripts/make-icons.mjs
// Маскована версія (для Android) — без заокруглення і з малюнком у безпечній зоні (центральні 80 %).
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const web = path.resolve(import.meta.dirname, "../src/web");
const svg = fs.readFileSync(path.join(web, "icon.svg"), "utf8");
const inner = svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "").replace(/<rect width="32" height="32" rx="4" fill="#2e5e4e"\/>/, "");
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="#2e5e4e"/>` +
  `<g transform="translate(16 16) scale(.72) translate(-16 -16)">${inner}</g></svg>`;
const full = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="#2e5e4e"/>${inner}</svg>`;

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, size, source] of [["icon-192.png", 192, svg], ["icon-512.png", 512, svg],
                                     ["maskable-512.png", 512, maskable], ["icon-180.png", 180, full]]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${source}`);
  fs.writeFileSync(path.join(web, "icons", name), await page.locator("svg").screenshot({ omitBackground: true }));
}
await browser.close();
console.log("icons written to src/web/icons/");
