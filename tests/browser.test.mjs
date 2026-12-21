// SPDX-License-Identifier: AGPL-3.0-or-later
// Наскрізний тест зібраного сайту (dist/) у headless Chromium:
// результат зі сторінки має бути побайтово тим самим (крім випадкової частини /ID), що дає порт у Node з тими самими опціями,
// а сторінка не має звертатися ні до кого, крім себе. Запуск: npm run test:browser
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as mupdf from "mupdf";
import { chromium } from "playwright";
import { crop } from "../src/pdfcropmargins/core.mjs";
import { DEFAULTS, buildArgs } from "../src/web/options.mjs";

const root = path.resolve(import.meta.dirname, "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pdf-cropping-"));
const PORT = 8800 + Math.floor(Math.random() * 400);
const BASE = `http://127.0.0.1:${PORT}/`;

/** PDF з текстом і прямокутником, щоб було що обрізати. */
function makePdf(encrypt, pages = 3) {
  const doc = new mupdf.PDFDocument();
  const font = doc.addSimpleFont(new mupdf.Font("Helvetica"));
  for (let i = 0; i < pages; i++) {
    const res = doc.addObject({ Font: { F1: font } });
    const content = `BT /F1 14 Tf ${90 + 10 * i} 700 Td (Page ${i + 1} of a test document) Tj ET 0.2 g ${120 + 5 * i} 180 ${330 - 10 * i} 420 re f`;
    doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res, content));
  }
  return doc.saveToBuffer(encrypt ? "encrypt=aes-256,user-password=secret,owner-password=owner" : "").asUint8Array().slice();
}
const plain = path.join(tmp, "plain.pdf"), locked = path.join(tmp, "locked.pdf");
fs.writeFileSync(plain, makePdf(false));
fs.writeFileSync(locked, makePdf(true));
const long = path.join(tmp, "long.pdf");
fs.writeFileSync(long, makePdf(false, 14));
const single = path.join(tmp, "single.pdf");
fs.writeFileSync(single, makePdf(false, 1));
const huge = path.join(tmp, "huge.pdf");                    // обрізається довго: є час натиснути Cancel
fs.writeFileSync(huge, makePdf(false, 400));
const DEFAULT_ARGV = ["-s", "-u", "-cs", "-p4", "30", "3", "30", "3"];

/** Читає ZIP без стиснення (такий, як робить сайт): ім'я -> байти. */
function readZip(buf) {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map();
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(p), 0x02014b50);
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), nameLen = buf.readUInt16LE(p + 28);
    const extra = buf.readUInt16LE(p + 30), comment = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42);
    assert.equal(method, 0);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    out.set(name, buf.subarray(start, start + size));
    p += 46 + nameLen + extra + comment;
  }
  return out;
}

// /ID у трейлері випадковий: MuPDF (і PyMuPDF в оригіналі) оновлює другу половину при кожному
// збереженні, а якщо /ID не було, PyMuPDF додає обидві половини випадковими. Порівнюємо все, крім /ID.
// Рядок у PDF записується або як <hex>, або як (літерал) — залежно від байтів.
const PDF_STRING = String.raw`(?:<[0-9A-Fa-f\s]*>|\((?:\\[\s\S]|[^\\)])*\))`;
const ID_RE = new RegExp(String.raw`/ID\s*\[\s*${PDF_STRING}\s*${PDF_STRING}\s*\]`, "g");
const maskId = (u8) => Buffer.from(u8).toString("latin1").replace(ID_RE, "/ID[<><>]");
const expected = (file, argv, opts) => maskId(crop(mupdf, new Uint8Array(fs.readFileSync(file)), argv, path.basename(file), opts).output);

let server, browser, context, page;
const external = [], problems = [];

test.before(async () => {
  if (!fs.existsSync(path.join(root, "dist/index.html"))) throw new Error("Run `npm run build` first.");
  server = spawn(process.execPath, [path.join(root, "scripts/serve.mjs")], { env: { ...process.env, PORT: String(PORT) } });
  await new Promise((res, rej) => { server.stdout.once("data", res); server.once("exit", rej); });
  browser = await chromium.launch();
  context = await browser.newContext({ acceptDownloads: true });
  page = await context.newPage();
  page.on("request", r => { if (!r.url().startsWith(BASE) && !r.url().startsWith("blob:") && !r.url().startsWith("data:")) external.push(r.url()); });
  page.on("pageerror", e => problems.push(String(e)));
  page.on("console", m => { if (/Content Security Policy|Refused to/i.test(m.text())) problems.push(m.text()); });
  await page.goto(BASE);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
});
test.after(async () => { await browser?.close(); server?.kill(); fs.rmSync(tmp, { recursive: true, force: true }); });

async function dropAndWait(files) {
  await page.setInputFiles("#file", files);
  await page.waitForFunction(() => !window.__pdfCropping.busy, null, { timeout: 60000 });
}
async function downloadLast() {
  const link = page.locator(".results li").last().locator("a.download");
  const [dl] = await Promise.all([page.waitForEvent("download"), link.click()]);
  return { name: dl.suggestedFilename(), bytes: maskId(fs.readFileSync(await dl.path())) };
}
const lastStatus = () => page.locator(".results li").last().locator(".status").textContent();

test("default settings give the same file as the port in Node", async () => {
  assert.equal(await page.inputValue("#cmd"), "-s -u -cs -p4 30 3 30 3");
  await dropAndWait([plain]);
  const { name, bytes } = await downloadLast();
  assert.equal(name, "plain_cropped.pdf");
  assert.deepEqual(bytes, expected(plain, ["-s", "-u", "-cs", "-p4", "30", "3", "30", "3"]));
});

test("changing a margin changes the options and the result", async () => {
  await page.fill("#m-left", "0");
  await page.uncheck("#o-uniform");
  assert.equal(await page.inputValue("#cmd"), "-s -cs -p4 0 3 30 3");
  await dropAndWait([plain]);
  assert.deepEqual((await downloadLast()).bytes, expected(plain, ["-s", "-cs", "-p4", "0", "3", "30", "3"]));
  await page.click("#defaults");
  assert.equal(await page.inputValue("#cmd"), "-s -u -cs -p4 30 3 30 3");
});

test("protected PDF asks for the password and works after retry", async () => {
  await dropAndWait([locked]);
  assert.match(await lastStatus(), /protected/);
  await page.fill("#password", "secret");
  await page.locator(".results li").last().getByRole("button", { name: "Try again" }).click();
  await page.waitForFunction(() => !window.__pdfCropping.busy);
  assert.match(await lastStatus(), /Cropped/);
  const { bytes } = await downloadLast();
  assert.deepEqual(bytes, expected(locked, DEFAULT_ARGV, { password: "secret" }));
  await page.fill("#password", "");
  // перегляд використовує пароль, з яким файл обрізано, а не поточне поле
  const row = page.locator(".results li").last();
  await row.getByRole("button", { name: "Show pages" }).click();
  await row.locator("figure").nth(2).waitFor();
});

test("custom command-line options are validated and used", async () => {
  await page.click("#advanced summary");
  await page.fill("#cmd", "-p abc");
  assert.match(await page.textContent("#cmd-status"), /not valid/);
  await dropAndWait([plain]);
  assert.match(await lastStatus(), /fix the command-line options/);
  await page.fill("#cmd", "-p 0 -u");
  assert.ok(await page.isDisabled("#m-left"));
  await dropAndWait([plain]);
  assert.deepEqual((await downloadLast()).bytes, expected(plain, ["-p", "0", "-u"]));
  await page.click("#cmd-reset");
  assert.ok(!(await page.isDisabled("#m-left")));
});

test("a file that is not a PDF fails cleanly", async () => {
  const bad = path.join(tmp, "notes.pdf");
  fs.writeFileSync(bad, "just text");
  await dropAndWait([bad]);
  assert.match(await lastStatus(), /could not be read/);
});

test("pages can be previewed with the new edge marked", async () => {
  await dropAndWait([long]);
  const row = page.locator(".results li").last();
  const toggle = row.getByRole("button", { name: "Show pages" });
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  await toggle.click();
  await row.locator("figure").nth(11).waitFor();
  assert.equal(await row.locator("figure").count(), 12);
  await row.getByRole("button", { name: /Show more pages \(12 of 14 shown\)/ }).click();
  await row.locator("figure").nth(13).waitFor();
  assert.equal(await row.locator("figcaption span").last().evaluate(e => e.previousElementSibling.textContent), "Page 14");
  assert.match(await row.locator("figcaption .size").last().textContent(), /^\d+ × \d+ pt, was 595 × 842$/);
  // рамка лежить усередині сторінки і менша за неї, зображення справді намальоване
  const geo = await row.locator("figure svg").first().evaluate((svg) => {
    const img = svg.querySelector("image"), edge = svg.querySelector("rect.edge");
    const n = (e, a) => Number(e.getAttribute(a));
    return { iw: n(img, "width"), ih: n(img, "height"), x: n(edge, "x"), y: n(edge, "y"), w: n(edge, "width"), h: n(edge, "height"),
             loaded: img.href.baseVal.startsWith("blob:") };
  });
  assert.ok(geo.loaded);
  assert.ok(geo.x > 0 && geo.y > 0 && geo.x + geo.w < geo.iw && geo.y + geo.h < geo.ih, JSON.stringify(geo));
  await row.getByRole("button", { name: "Hide pages" }).click();
  assert.ok(await row.locator(".preview").isHidden());
});

test("several results download as one ZIP", async () => {
  await page.click("#clear");
  assert.ok(await page.locator("#zip").isDisabled());
  await dropAndWait([plain, plain, long]);
  assert.equal(await page.textContent("#zip-label"), "Download all as ZIP (3 files)");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#zip")]);
  assert.equal(dl.suggestedFilename(), "cropped-pdfs.zip");
  const files = readZip(fs.readFileSync(await dl.path()));
  assert.deepEqual([...files.keys()], ["plain_cropped.pdf", "plain_cropped (2).pdf", "long_cropped.pdf"]);
  assert.equal(maskId(files.get("plain_cropped (2).pdf")), expected(plain, DEFAULT_ARGV));
  assert.equal(maskId(files.get("long_cropped.pdf")), expected(long, DEFAULT_ARGV));
  await page.click("#clear");
  assert.ok(await page.locator("#zip").isDisabled());
  assert.equal(await page.locator(".results li").count(), 0);
});

test("results can keep the original file name", async () => {
  await dropAndWait([plain, long]);
  const link = page.locator(".results li").first().locator("a.download");
  assert.equal(await link.getAttribute("download"), "plain_cropped.pdf");
  await page.getByText("Output", { exact: true }).click();
  await page.check("#o-keepname");
  assert.equal(await page.inputValue("#cmd"), "-s -u -cs -p4 30 3 30 3");          // не опція
  assert.equal(await link.getAttribute("download"), "plain.pdf");                  // уже готові теж перейменовано
  assert.equal(await link.getAttribute("aria-label"), "Download plain.pdf");
  assert.equal((await downloadLast()).name, "long.pdf");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#zip")]);
  assert.deepEqual([...readZip(fs.readFileSync(await dl.path())).keys()], ["plain.pdf", "long.pdf"]);
  // готовий набір не скидає галочку; -o у власних опціях головніше
  await page.getByRole("button", { name: "Book pages" }).click();
  assert.ok(await page.isChecked("#o-keepname"));
  await page.click("#defaults");
  assert.ok(!(await page.isChecked("#o-keepname")));
  await page.check("#o-keepname");
  await page.evaluate(() => { document.getElementById("advanced").open = true; });
  await page.fill("#cmd", "-u -o named.pdf");
  assert.ok(!(await page.isDisabled("#o-keepname")));
  await page.click("#clear");
  await dropAndWait([plain]);
  assert.equal((await downloadLast()).name, "named.pdf");
  await page.click("#cmd-reset");
  await page.click("#defaults");
  await page.click("#clear");
});

test("settings can be saved to a file and loaded back", async () => {
  await page.fill("#m-left", "12");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#settings-export")]);
  assert.equal(dl.suggestedFilename(), "pdf-cropping-settings.json");
  const saved = path.join(tmp, "settings.json");
  fs.copyFileSync(await dl.path(), saved);
  assert.equal(JSON.parse(fs.readFileSync(saved, "utf8")).settings.left, 12);

  await page.click("#defaults");
  assert.equal(await page.inputValue("#cmd"), "-s -u -cs -p4 30 3 30 3");
  await page.setInputFiles("#settings-file", saved);
  await page.waitForFunction(() => document.getElementById("settings-status").textContent.includes("loaded"));
  assert.equal(await page.inputValue("#cmd"), "-s -u -cs -p4 12 3 30 3");
  assert.equal(await page.inputValue("#m-left"), "12");

  const junk = path.join(tmp, "junk.json");
  fs.writeFileSync(junk, "{\"hello\": 1}");
  await page.setInputFiles("#settings-file", junk);
  await page.waitForFunction(() => document.getElementById("settings-status").classList.contains("error"));
  assert.match(await page.textContent("#settings-status"), /doesn't contain settings.*not changed/);
  assert.equal(await page.inputValue("#cmd"), "-s -u -cs -p4 12 3 30 3");

  // налаштування пам'ятаються після перезавантаження
  await page.reload();
  assert.equal(await page.inputValue("#cmd"), "-s -u -cs -p4 12 3 30 3");
  await page.click("#defaults");
});

test("presets set the controls and show which one is active", async () => {
  await page.getByRole("button", { name: "Book pages" }).click();
  assert.equal(await page.inputValue("#cmd"), "-s -u -cs -p4 30 3 30 3 -e");
  assert.ok(await page.isChecked("#o-evenodd"));
  assert.equal(await page.getAttribute("[data-preset=book]", "aria-pressed"), "true");
  await page.getByRole("button", { name: "E-reader 3:4" }).click();
  assert.equal(await page.inputValue("#o-ratio"), "3:4");
  assert.equal(await page.inputValue("#m-left"), "10");
  await page.fill("#m-left", "11");
  assert.equal(await page.locator("[data-preset][aria-pressed=true]").count(), 0);
  await page.click("#defaults");
  assert.equal(await page.getAttribute("[data-preset=default]", "aria-pressed"), "true");
});

test("each setting explains itself on hover and with its ? button", async () => {
  const tip = page.locator("#tip-evenodd");
  const visible = () => tip.evaluate(e => getComputedStyle(e).visibility === "visible");
  assert.equal(await visible(), false);
  await page.locator("label.check", { hasText: "Crop odd and even pages separately" }).hover();
  await page.waitForFunction(() => getComputedStyle(document.getElementById("tip-evenodd")).visibility === "visible");
  await page.mouse.move(5, 5);
  await page.waitForFunction(() => getComputedStyle(document.getElementById("tip-evenodd")).visibility === "hidden");
  const q = page.locator(".field:has(#o-evenodd) button.q");
  assert.equal(await q.getAttribute("aria-expanded"), "false");
  await q.click();
  assert.equal(await q.getAttribute("aria-expanded"), "true");
  await page.mouse.move(5, 5);
  assert.equal(await visible(), true);
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => getComputedStyle(document.getElementById("tip-evenodd")).visibility === "hidden");
  // кожне налаштування має пояснення, і поле на нього посилається
  const missing = await page.evaluate(() => [...document.querySelectorAll("[data-key]")]
    .filter(c => !(c.getAttribute("aria-describedby") || c.closest("[aria-describedby]")?.getAttribute("aria-describedby") || "")
      .split(" ").some(id => document.getElementById(id)?.classList.contains("tip")))
    .map(c => c.id));
  assert.deepEqual(missing, []);
});

test("extra settings are checked and give the same file as the port", async () => {
  await page.getByText("Pages", { exact: true }).click();
  await page.fill("#o-pages", "1-2, x");
  assert.match(await page.textContent("#err-pages"), /page numbers and ranges/);
  await dropAndWait([plain]);
  assert.match(await lastStatus(), /fix the settings marked in red/);
  await page.fill("#o-pages", "1-2");
  assert.equal(await page.textContent("#err-pages"), "");
  await page.getByText("Content detection").click();
  await page.fill("#o-threshold", "150");
  await page.selectOption("#o-center", "both");
  await page.fill("#a-left", "-6");
  const argv = buildArgs({ ...DEFAULTS, pages: "1-2", threshold: 150, centerText: "both", offsetLeft: -6 });
  assert.equal(await page.inputValue("#cmd"), argv.join(" "));
  await page.locator(".results li").last().getByRole("button", { name: "Try again" }).click();
  await page.waitForFunction(() => !window.__pdfCropping.busy);
  assert.deepEqual((await downloadLast()).bytes, expected(plain, argv));
  await page.click("#defaults");
});

test("changed settings mark older results, which can be cropped again or removed", async () => {
  await page.click("#clear");
  await dropAndWait([plain, long]);
  assert.equal(await page.locator(".results li.stale").count(), 0);
  await page.fill("#m-top", "50");
  assert.equal(await page.locator(".results li.stale").count(), 2);
  assert.match(await page.textContent("#summary"), /settings changed after 2 files were cropped/);
  await page.getByRole("button", { name: "Crop all again" }).click();
  await page.waitForFunction(() => !window.__pdfCropping.busy);
  assert.equal(await page.locator(".results li.stale").count(), 0);
  assert.deepEqual((await downloadLast()).bytes, expected(long, buildArgs({ ...DEFAULTS, top: 50 })));
  // ZIP зі старими результатами — лише після підтвердження
  await page.fill("#m-top", "40");
  await page.click("#zip");
  assert.ok(await page.locator("#zip-confirm").isVisible());
  assert.match(await page.textContent("#zip-confirm-text"), /2 files were cropped with older settings/);
  assert.equal(await page.evaluate(() => document.activeElement.id), "zip-anyway");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#zip-anyway")]);
  assert.equal(dl.suggestedFilename(), "cropped-pdfs.zip");
  assert.ok(await page.locator("#zip-confirm").isHidden());
  await page.fill("#m-top", "50");
  await page.getByRole("button", { name: "Remove long.pdf from the list" }).click();
  assert.equal(await page.locator(".results li").count(), 1);
  assert.match(await page.textContent("#summary"), /^1 file: 1 cropped\.$/);
  await page.click("#defaults");
  await page.click("#clear");
});

test("only PDFs are added, and the rest is counted", async () => {
  const txt = path.join(tmp, "notes.txt");
  fs.writeFileSync(txt, "not a pdf");
  await dropAndWait([plain, txt]);
  assert.equal(await page.locator(".results li").count(), 1);
  assert.match(await page.textContent("#summary"), /1 of 2 items was skipped: only PDF files can be cropped\./);
  await page.click("#clear");
  await dropAndWait([txt]);
  assert.equal(await page.textContent("#summary"), "Only PDF files can be cropped.");
});

test("keyboard focus stays in the list when rows are removed", async () => {
  await dropAndWait([plain, single]);
  await page.getByRole("button", { name: "Remove plain.pdf from the list" }).focus();
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Remove single.pdf from the list");
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => document.activeElement.id), "add");
  assert.equal(await page.locator(".results li").count(), 0);
});

test("a long crop can be cancelled and tried again", async () => {
  await page.setInputFiles("#file", [huge]);
  const cancel = page.getByRole("button", { name: "Cancel huge.pdf" });
  await page.waitForFunction(() => document.querySelector(".results li.working progress")?.max > 1);
  await cancel.focus();
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => !window.__pdfCropping.busy);
  assert.equal(await lastStatus(), "Cancelled.");
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Try again: huge.pdf");
  await page.waitForFunction(() => /huge\.pdf: Cancelled\. All files finished\./.test(document.getElementById("announce").textContent));
  await page.click("#clear");
  await dropAndWait([plain]);                                 // рушій запускається наново
  assert.match(await lastStatus(), /Cropped/);
  await page.click("#clear");
});

test("a crashed engine is reported and the next try starts a new one", async () => {
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  const p = await ctx.newPage();
  try {
    await p.route("**/worker.mjs", (route) => route.fulfill({
      contentType: "text/javascript", body: "postMessage({ ready: true }); onmessage = () => { throw new Error('boom'); };" }));
    await p.goto(BASE);
    await p.setInputFiles("#file", [plain]);
    await p.waitForFunction(() => !window.__pdfCropping.busy);
    const status = p.locator(".results li .status");
    assert.equal(await status.textContent(), "The cropping engine stopped unexpectedly. Try again; if it happens again, reload the page.");
    await p.unroute("**/worker.mjs");
    await p.getByRole("button", { name: "Try again: plain.pdf" }).click();
    await p.waitForFunction(() => !window.__pdfCropping.busy);
    assert.match(await status.textContent(), /Cropped/);
  } finally {
    await ctx.close();
  }
});

test("the local server rejects a malformed path", async () => {
  const r = await fetch(BASE + "%E0%A4%A");
  assert.equal(r.status, 400);
});

test("settings that pdfCropMargins can't use on a file are explained", async () => {
  await page.getByRole("button", { name: "Book pages" }).click();
  await dropAndWait([single]);
  assert.match(await lastStatus(), /odd and even pages can't be cropped separately in a document with one page/);
  await page.click("#defaults");
  await page.locator(".results li").last().getByRole("button", { name: "Try again" }).click();
  await page.waitForFunction(() => !window.__pdfCropping.busy);
  assert.match(await lastStatus(), /Cropped/);
  await page.click("#clear");
});

test("works offline after the first visit", async () => {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  assert.ok(await page.locator("#offline").isVisible());
  await context.setOffline(true);
  try {
    await page.reload();
    await dropAndWait([plain]);
    assert.match(await lastStatus(), /Cropped/);
    assert.deepEqual((await downloadLast()).bytes, expected(plain, DEFAULT_ARGV));
  } finally {
    await context.setOffline(false);
  }
});

test("a new version is offered and loads after Reload; other tabs learn about it", async () => {
  const swFile = path.join(root, "dist/sw.js");
  const original = fs.readFileSync(swFile, "utf8");
  const oldKeys = await page.evaluate(() => caches.keys());
  const other = await context.newPage();                      // друга вкладка старої версії
  await other.goto(BASE);
  await other.waitForFunction(() => !!navigator.serviceWorker.controller);
  fs.writeFileSync(swFile, original.replace(/const VERSION = "([0-9a-f]+)"/, 'const VERSION = "$1-next"'));
  try {
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
    await page.locator("#update").waitFor();
    await Promise.all([page.waitForEvent("load"), page.click("#update-reload")]);
    assert.ok(await page.locator("#update").isHidden());
    await page.waitForFunction((old) => caches.keys().then(k => k.length === 1 && !old.includes(k[0])), oldKeys);
    assert.match((await page.evaluate(() => caches.keys()))[0], /-next$/);
    // інша вкладка: пропонує перезавантажитися і не запускає рушій нової версії під старою сторінкою
    await other.locator("#update").waitFor();
    assert.match(await other.textContent("#update-text"), /updated in another tab/);
    await other.setInputFiles("#file", [plain]);
    await other.waitForFunction(() => !window.__pdfCropping.busy);
    assert.match(await other.locator(".results li .status").textContent(), /updated in another tab\. Reload/);
  } finally {
    fs.writeFileSync(swFile, original);
    await other.close();
  }
});

test("no requests leave the site and no CSP or script errors", () => {
  assert.deepEqual(external, []);
  assert.deepEqual(problems, []);
});
