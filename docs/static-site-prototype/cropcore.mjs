// SPDX-License-Identifier: GPL-3.0-or-later
// Порт частини calculate_crop_list() з pdfCropMargins (GPL-3.0, (c) Allen Barker).
// Порт арифметики pdfCropMargins 2.2.x для підмножини опцій, що використовується
// у liboptions.py: -s -u -cs -p4 L B R T (+ -m, -t). Без залежностей: працює і в
// браузері, і в Node. Рендер сторінок робить бекенд (mupdf.js або pdf.js).

export const DEFAULTS = {
  percentRetain4: [10, 10, 10, 10],
  uniform: false,
  uniformOrderStat: 0, // -m n
  samePageSize: false,
  cropSafe: false,
  threshold: 191,
};

// Аналог Pillow: point(p < thr ? 255 : 0).getbbox() -> (l, t, r+1, b+1) у пікселях.
export function imageBBox({ width, height, data, stride }, threshold) {
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    for (let x = 0; x < width; x++) {
      if (data[row + x] < threshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        maxY = y;
      }
    }
  }
  if (maxX < 0) return [width / 2, height / 2, width / 2, height / 2];
  return [minX, minY, maxX + 1, maxY + 1];
}

// Піксельний bbox -> PDF-координати (lbrt), з корекцією на ненульовий origin.
export function pixelToPdfBox(pix, img, fullBox) {
  const [l, t, r, b] = pix;
  const sx = (fullBox[2] - fullBox[0]) / img.width;
  const sy = (fullBox[3] - fullBox[1]) / img.height;
  return [
    l * sx + fullBox[0],
    (img.height - b) * sy + fullBox[1],
    r * sx + fullBox[0],
    (img.height - t) * sy + fullBox[1],
  ];
}

function rotateLBRT(box, angle) {
  let b = box;
  for (let i = 0; i < ({ 0: 0, 90: 1, 180: 2, 270: 3 })[angle]; i++) b = [b[1], b[2], b[3], b[0]];
  return b;
}

// pages: [{ fullBox:[l,b,r,t], rotation, bbox:[l,b,r,t] }]  ->  [[l,b,r,t], ...]
export function calculateCropList(pages, opts) {
  const o = { ...DEFAULTS, ...opts };
  const n = pages.length;
  let full = pages.map(p => p.fullBox);
  const bboxes = pages.map(p => p.bbox);

  if (o.samePageSize) {
    const u = [
      Math.min(...full.map(f => f[0])), Math.min(...full.map(f => f[1])),
      Math.max(...full.map(f => f[2])), Math.max(...full.map(f => f[3])),
    ];
    full = full.map(() => u);
  }

  let deltas = pages.map((p, i) => {
    const pct = rotateLBRT(o.percentRetain4, p.rotation).map(v => v / 100);
    return [0, 1, 2, 3].map(m => Math.abs(bboxes[i][m] - full[i][m]) * (1 - pct[m]));
  });

  const ignored = [new Set(), new Set(), new Set(), new Set()];
  if (o.uniform || o.uniformOrderStat) {
    const mv = Math.max(0, Math.min(o.uniformOrderStat || 0, n - 1));
    // Python сортує кортежі (delta, page_num_from_1)
    const sorted = [0, 1, 2, 3].map(m =>
      deltas.map((d, i) => [d[m], i + 1]).sort((a, b) => a[0] - b[0] || a[1] - b[1]));
    if (o.cropSafe) for (let m = 0; m < 4; m++)
      for (const [, pg] of sorted[m].slice(0, mv)) ignored[m].add(pg - 1);
    const common = [0, 1, 2, 3].map(m => sorted[m][mv][0]);
    deltas = deltas.map(() => common);
  }

  let crop = full.map((f, i) => {
    const d = deltas[i];
    return [f[0] + d[0], f[1] + d[1], f[2] - d[2], f[3] - d[3]];
  });

  if (o.cropSafe) {
    crop = crop.map((c, p) => {
      c = [...c]; const b = bboxes[p];
      if (!ignored[0].has(p) && c[0] > b[0]) c[0] = b[0];
      if (!ignored[1].has(p) && c[1] > b[1]) c[1] = b[1];
      if (!ignored[2].has(p) && c[2] < b[2]) c[2] = b[2];
      if (!ignored[3].has(p) && c[3] < b[3]) c[3] = b[3];
      return c;
    });
    if (o.uniform || o.uniformOrderStat) {
      const pick = (m, fn) => fn(...crop.map((c, p) => ignored[m].has(p) ? null : c[m]).filter(v => v !== null));
      const u = [pick(0, Math.min), pick(1, Math.min), pick(2, Math.max), pick(3, Math.max)];
      crop = crop.map(() => u);
    }
  }
  return crop.map(c => c.map(v => Math.round(v * 1e8) / 1e8)); // round(v, 8) як в оригіналі
}
