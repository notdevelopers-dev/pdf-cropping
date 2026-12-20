// SPDX-License-Identifier: GPL-3.0-or-later  (через cropcore.mjs)
// Бекенд 2: pdf.js (рендер, Apache-2.0) + pdf-lib (запис боксів, MIT). Чистий JS.
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { PDFDocument, PDFName, PDFNumber } from "pdf-lib";
import { imageBBox, pixelToPdfBox, calculateCropList } from "./cropcore.mjs";

export async function cropPdfjs(bytes, opts, createCanvas) {
  const task = pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, disableFontFace: true });
  const pdf = await task.promise;
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const full = page.view;                 // MediaBox ∩ CropBox, як у pdfCropMargins
    const vp = page.getViewport({ scale: 1, rotation: 0 }); // без /Rotate
    const w = Math.round(vp.width), h = Math.round(vp.height);
    const canvas = createCanvas(w, h);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
    await page.render({ canvas, canvasContext: ctx, viewport: vp, annotationMode: pdfjs.AnnotationMode.ENABLE }).promise;
    const rgba = ctx.getImageData(0, 0, w, h).data;
    const gray = new Uint8Array(w * h);
    for (let p = 0, q = 0; q < gray.length; p += 4, q++) // luma як у MuPDF/Pillow L
      gray[q] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
    const img = { width: w, height: h, stride: w, data: gray };
    pages.push({ fullBox: full, rotation: ((page.rotate % 360) + 360) % 360,
                 bbox: pixelToPdfBox(imageBBox(img, opts.threshold ?? 191), img, full) });
    page.cleanup();
  }
  await task.destroy();
  const crops = calculateCropList(pages, opts);
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  doc.getPages().forEach((pg, i) => {
    for (const k of ["CropBox", "TrimBox", "BleedBox", "ArtBox"]) pg.node.delete(PDFName.of(k));
    const [l, b, r, t] = crops[i];
    pg.setMediaBox(l, b, r - l, t - b);
  });
  const out = await doc.save();
  return { out, crops, bboxes: pages.map(p => p.bbox) };
}
