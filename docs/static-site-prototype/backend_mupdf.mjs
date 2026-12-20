// SPDX-License-Identifier: AGPL-3.0-or-later  (через залежність mupdf.js)
// Бекенд 1: mupdf.js (офіційна WASM-збірка MuPDF, AGPL). Той самий рушій, що й у PyMuPDF.
import * as mupdf from "mupdf";
import { imageBBox, pixelToPdfBox, calculateCropList } from "./cropcore.mjs";

const num = o => o.asNumber();
const rect = o => [0, 1, 2, 3].map(i => num(o.get(i)));

export async function cropMupdf(bytes, opts) {
  const doc = mupdf.Document.openDocument(bytes, "application/pdf").asPDF();
  const n = doc.countPages();
  const pages = [];
  for (let i = 0; i < n; i++) {
    const page = doc.loadPage(i);
    const obj = page.getObject();
    let rot = obj.getInheritable("Rotate"); rot = rot.isNull() ? 0 : num(rot);
    rot = ((rot % 360) + 360) % 360;
    const mb = rect(obj.getInheritable("MediaBox"));
    const cbo = obj.getInheritable("CropBox");
    let full = mb;
    if (!cbo.isNull()) { const cb = rect(cbo);
      full = [Math.max(mb[0], cb[0]), Math.max(mb[1], cb[1]), Math.min(mb[2], cb[2]), Math.min(mb[3], cb[3])]; }
    obj.put("Rotate", 0);
    obj.put("MediaBox", full); obj.put("CropBox", full);
    pages.push({ obj, rotation: rot, fullBox: full });
  }
  for (let i = 0; i < n; i++) {
    const page = doc.loadPage(i); // перезавантажити після зміни боксів
    const pix = page.toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceGray, false);
    const img = { width: pix.getWidth(), height: pix.getHeight(), stride: pix.getStride(), data: pix.getPixels() };
    pages[i].bbox = pixelToPdfBox(imageBBox(img, opts.threshold ?? 191), img, pages[i].fullBox);
    pix.destroy?.();
  }
  const crops = calculateCropList(pages, opts);
  pages.forEach((p, i) => {
    for (const k of ["CropBox", "TrimBox", "BleedBox", "ArtBox"]) p.obj.delete(k);
    p.obj.put("MediaBox", crops[i]);
    p.obj.put("Rotate", p.rotation);
  });
  const out = doc.saveToBuffer("garbage,compress").asUint8Array().slice(); // копія з пам'яті WASM
  doc.destroy?.();
  return { out, crops, bboxes: pages.map(p => p.bbox) };
}
