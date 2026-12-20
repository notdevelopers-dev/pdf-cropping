// SPDX-License-Identifier: AGPL-3.0-or-later
// Обрізання у Web Worker: файл не залишає браузер, сторінка не зависає.
import * as mupdf from "./vendor/mupdf/mupdf.js";
import { crop } from "./pdfcropmargins/core.mjs";

self.onmessage = ({ data: { id, bytes, argv, name } }) => {
  const t = performance.now();
  let r;
  try {
    r = crop(mupdf, new Uint8Array(bytes), argv, name, {
      onProgress: (page, pages) => self.postMessage({ id, progress: { page, pages } }),
    });
  } catch (e) {
    r = { exitCode: "exception", error: String(e?.message ?? e), warnings: [] };
  }
  const msg = { id, done: true, ms: performance.now() - t, exitCode: r.exitCode, outputName: r.outputName,
                cropDataText: r.cropDataText, warnings: r.warnings, error: r.error, reason: r.reason,
                output: r.output };
  self.postMessage(msg, r.output ? [r.output.buffer] : []);
};
// mupdf.js ініціалізує WASM через top-level await: повідомлення, надіслане раніше, загубилося б.
self.postMessage({ ready: true });
