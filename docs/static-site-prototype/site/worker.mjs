// SPDX-License-Identifier: AGPL-3.0-or-later
// Обрізання у Web Worker: файл не залишає браузер, UI не блокується.
import * as mupdf from "./vendor/mupdf/mupdf.js";
import { crop } from "./pdfcropmargins/core.mjs";

self.onmessage = ({ data: { bytes, argv, name } }) => {
  const t = performance.now();
  const r = crop(mupdf, new Uint8Array(bytes), argv, name, {
    onProgress: (i, n) => self.postMessage({ progress: [i, n] }),
  });
  const msg = { done: true, ms: performance.now() - t, exitCode: r.exitCode, outputName: r.outputName,
                cropDataText: r.cropDataText, warnings: r.warnings, error: r.error, output: r.output,
                firstBox: r.cropList?.[0] ?? null };
  self.postMessage(msg, r.output ? [r.output.buffer] : []);
};
// mupdf.js ініціалізує WASM через top-level await: повідомлення, надіслане раніше, загубилося б.
self.postMessage({ ready: true });
