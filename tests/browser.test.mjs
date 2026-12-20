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
function makePdf(encrypt) {
  const doc = new mupdf.PDFDocument();
  const font = doc.addSimpleFont(new mupdf.Font("Helvetica"));
  for (let i = 0; i < 3; i++) {
    const res = doc.addObject({ Font: { F1: font } });
    const content = `BT /F1 14 Tf ${90 + 10 * i} 700 Td (Page ${i + 1} of a test document) Tj ET 0.2 g ${120 + 5 * i} 180 ${330 - 10 * i} 420 re f`;
    doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res, content));
  }
  return doc.saveToBuffer(encrypt ? "encrypt=aes-256,user-password=secret,owner-password=owner" : "").asUint8Array().slice();
}
const plain = path.join(tmp, "plain.pdf"), locked = path.join(tmp, "locked.pdf");
fs.writeFileSync(plain, makePdf(false));
fs.writeFileSync(locked, makePdf(true));

// Друга половина /ID у трейлері випадкова: MuPDF (і PyMuPDF в оригіналі) оновлює її при кожному
// збереженні документа, який мав /ID. Порівнюємо все, крім неї.
const maskId = (u8) => Buffer.from(u8).toString("latin1").replace(/\/ID\s*\[\s*<([0-9A-Fa-f]*)>\s*<[0-9A-Fa-f]*>\s*\]/g, "/ID[<$1><>]");
const expected = (file, argv) => maskId(crop(mupdf, new Uint8Array(fs.readFileSync(file)), argv, path.basename(file)).output);

let server, browser, page;
const external = [], problems = [];

test.before(async () => {
  if (!fs.existsSync(path.join(root, "dist/index.html"))) throw new Error("Run `npm run build` first.");
  server = spawn(process.execPath, [path.join(root, "scripts/serve.mjs")], { env: { ...process.env, PORT: String(PORT) } });
  await new Promise((res, rej) => { server.stdout.once("data", res); server.once("exit", rej); });
  browser = await chromium.launch();
  page = await (await browser.newContext({ acceptDownloads: true })).newPage();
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

test("no requests leave the site and no CSP or script errors", () => {
  assert.deepEqual(external, []);
  assert.deepEqual(problems, []);
});
