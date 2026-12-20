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

// Друга половина /ID у трейлері випадкова: MuPDF (і PyMuPDF в оригіналі) оновлює її при кожному
// збереженні документа, який мав /ID. Порівнюємо все, крім неї.
const maskId = (u8) => Buffer.from(u8).toString("latin1").replace(/\/ID\s*\[\s*<([0-9A-Fa-f]*)>\s*<[0-9A-Fa-f]*>\s*\]/g, "/ID[<$1><>]");
const expected = (file, argv) => maskId(crop(mupdf, new Uint8Array(fs.readFileSync(file)), argv, path.basename(file)).output);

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
  assert.deepEqual(bytes, expected(locked, ["-s", "-u", "-cs", "-p4", "30", "3", "30", "3", "--password=secret"]));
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
  assert.equal(await row.locator("figcaption").last().textContent(), "Page 14");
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
  assert.ok(await page.locator("#zip").isHidden());
  await dropAndWait([plain, plain, long]);
  assert.equal(await page.textContent("#zip"), "Download all as ZIP (3 files)");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#zip")]);
  assert.equal(dl.suggestedFilename(), "cropped-pdfs.zip");
  const files = readZip(fs.readFileSync(await dl.path()));
  assert.deepEqual([...files.keys()], ["plain_cropped.pdf", "plain_cropped (2).pdf", "long_cropped.pdf"]);
  assert.equal(maskId(files.get("plain_cropped (2).pdf")), expected(plain, DEFAULT_ARGV));
  assert.equal(maskId(files.get("long_cropped.pdf")), expected(long, DEFAULT_ARGV));
  await page.click("#clear");
  assert.ok(await page.locator("#zip").isHidden());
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

test("a new version is offered and loads after Reload", async () => {
  const swFile = path.join(root, "dist/sw.js");
  const original = fs.readFileSync(swFile, "utf8");
  const oldKeys = await page.evaluate(() => caches.keys());
  fs.writeFileSync(swFile, original.replace(/const VERSION = "([0-9a-f]+)"/, 'const VERSION = "$1-next"'));
  try {
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
    await page.locator("#update").waitFor();
    await Promise.all([page.waitForEvent("load"), page.click("#update-reload")]);
    assert.ok(await page.locator("#update").isHidden());
    await page.waitForFunction((old) => caches.keys().then(k => k.length === 1 && !old.includes(k[0])), oldKeys);
    assert.match((await page.evaluate(() => caches.keys()))[0], /-next$/);
  } finally {
    fs.writeFileSync(swFile, original);
  }
});

test("no requests leave the site and no CSP or script errors", () => {
  assert.deepEqual(external, []);
  assert.deepEqual(problems, []);
});
