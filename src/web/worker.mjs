// SPDX-License-Identifier: AGPL-3.0-or-later
// Обрізання й попередній перегляд у Web Worker: файл не залишає браузер, сторінка не зависає.
import * as mupdf from "./vendor/mupdf/mupdf.js";
import { crop } from "./pdfcropmargins/core.mjs";
import { crc32 } from "./zip.mjs";

function cropJob({ id, bytes, argv, name, password }) {
  const t = performance.now();
  let r;
  try {
    // Пароль — окремо від argv: так він не потрапить у текст помилки розбору опцій.
    r = crop(mupdf, new Uint8Array(bytes), argv, name, {
      password,
      onProgress: (page, pages) => self.postMessage({ id, progress: { page, pages } }),
    });
  } catch (e) {
    r = { exitCode: "exception", error: `${e?.name ?? "Error"}: ${e?.message ?? e}`, warnings: [] };
  }
  const msg = { id, done: true, ms: performance.now() - t, exitCode: r.exitCode, outputName: r.outputName,
                cropDataText: r.cropDataText, warnings: r.warnings, error: r.error, reason: r.reason,
                output: r.output, crc: r.output ? crc32(r.output) : undefined };
  self.postMessage(msg, r.output ? [r.output.buffer] : []);
}

function open(bytes, password) {
  const doc = mupdf.Document.openDocument(new Uint8Array(bytes), "application/pdf");
  if (doc.needsPassword() && !doc.authenticatePassword(password ?? "")) {
    doc.destroy();
    throw new Error("password");
  }
  return doc;
}

/**
 * Малює сторінки оригіналу й переносить на них видиму область тих самих сторінок результату.
 * Координати рамки переходять через простір PDF: результат → PDF (обернена матриця сторінки
 * результату) → оригінал (матриця сторінки оригіналу), тож поворот і зсув початку враховано.
 */
function previewJob({ id, input, output, password, from, count, size }) {
  const docs = [];
  try {
    const src = open(input, password); docs.push(src);
    const dst = open(output, password); docs.push(dst);
    const total = src.countPages();
    if (dst.countPages() !== total) throw new Error("The cropped file has a different number of pages.");
    const pages = [], transfer = [];
    for (let i = from; i < Math.min(total, from + count); i++) {
      const a = src.loadPage(i), b = dst.loadPage(i);
      try {
        const bounds = a.getBounds();
        const s = size / Math.max(bounds[2] - bounds[0], bounds[3] - bounds[1], 1);
        const scale = mupdf.Matrix.scale(s, s);
        const toPdf = mupdf.Matrix.invert(b.getTransform());
        const cut = mupdf.Rect.transform(mupdf.Rect.transform(b.getBounds(), toPdf),
                                         mupdf.Matrix.concat(a.getTransform(), scale));
        const pix = a.toPixmap(scale, mupdf.ColorSpace.DeviceRGB, false, true);
        const png = pix.asPNG().slice();
        pages.push({ index: i, png, image: [pix.getX(), pix.getY(), pix.getWidth(), pix.getHeight()], cut, scale: s });
        transfer.push(png.buffer);
        pix.destroy();
      } finally { a.destroy(); b.destroy(); }
    }
    self.postMessage({ id, done: true, total, pages }, transfer);
  } catch (e) {
    self.postMessage({ id, done: true, error: String(e?.message ?? e) });
  } finally {
    for (const d of docs) d.destroy();
  }
}

self.onmessage = ({ data }) => (data.preview ? previewJob(data) : cropJob(data));
// mupdf.js ініціалізує WASM через top-level await: повідомлення, надіслане раніше, загубилося б.
self.postMessage({ ready: true });
