// SPDX-License-Identifier: AGPL-3.0-or-later
// Відтворення тих операцій Pillow 13, які використовує pdfCropMargins для
// L-зображень (8 біт, 1 канал), біт у біт:
//   Image.filter(ImageFilter.BLUR / SMOOTH_MORE)  -> libImaging/Filter.c, ImagingFilter5x5
//   Image.point(lambda)                           -> таблиця з 256 значень
//   Image.getbbox()                               -> (x0, y0, x1+1, y1+1) ненульових пікселів
// Фільтр рахується у float32, як у C (без FMA: офіційні колеса x86-64 зібрані без нього).

const f32 = Math.fround;

// filterargs з PIL/ImageFilter.py: ((5,5), scale, offset, kernel)
export const BLUR = { scale: 16, offset: 0, kernel: [
  1, 1, 1, 1, 1,
  1, 0, 0, 0, 1,
  1, 0, 0, 0, 1,
  1, 0, 0, 0, 1,
  1, 1, 1, 1, 1] };
export const SMOOTH_MORE = { scale: 100, offset: 0, kernel: [
  1, 1, 1, 1, 1,
  1, 5, 5, 5, 1,
  1, 5, 44, 5, 1,
  1, 5, 5, 5, 1,
  1, 1, 1, 1, 1] };

/** img: {width, height, data: Uint8Array (stride = width)} -> нове зображення */
export function filter5x5(img, { scale, offset, kernel }) {
  const { width: xs, height: ys, data: src } = img;
  if (xs < 5 || ys < 5) return { width: xs, height: ys, data: src.slice() }; // ImagingCopy
  // _imaging.c: kerneldata[i] /= divisor   (float32)
  const k = kernel.map(v => f32(f32(v) / f32(scale)));
  const off = f32(f32(offset) + 0.5);            // "Add one time for rounding"
  const out = new Uint8Array(xs * ys);
  out.set(src.subarray(0, 2 * xs));              // перші два рядки копіюються
  const row = (y) => y * xs;
  // KERNEL1x5(in, x, kern) = in[x-2]*k0 + in[x-1]*k1 + in[x]*k2 + in[x+1]*k3 + in[x+2]*k4
  const k1x5 = (r, x, b) => {
    let s = f32(src[r + x - 2] * k[b]);
    s = f32(s + f32(src[r + x - 1] * k[b + 1]));
    s = f32(s + f32(src[r + x] * k[b + 2]));
    s = f32(s + f32(src[r + x + 1] * k[b + 3]));
    s = f32(s + f32(src[r + x + 2] * k[b + 4]));
    return s;
  };
  let y;
  for (y = 2; y < ys - 2; y++) {
    const in_2 = row(y - 2), in_1 = row(y - 1), in0 = row(y), in1 = row(y + 1), in2 = row(y + 2), o = row(y);
    out[o] = src[in0]; out[o + 1] = src[in0 + 1];
    let x;
    for (x = 2; x < xs - 2; x++) {
      let ss = off;
      ss = f32(ss + k1x5(in2, x, 0));             // ядро «перевернуте»: in2 з kernel[0..4]
      ss = f32(ss + k1x5(in1, x, 5));
      ss = f32(ss + k1x5(in0, x, 10));
      ss = f32(ss + k1x5(in_1, x, 15));
      ss = f32(ss + k1x5(in_2, x, 20));
      ss = ss < 0 ? 0 : ss; ss = ss > 255 ? 255 : ss;  // clip8
      out[o + x] = ss | 0;                         // (UINT8) — відкидання дробу
    }
    out[o + x] = src[in0 + x]; out[o + x + 1] = src[in0 + x + 1];
  }
  out.set(src.subarray(row(y), row(y) + 2 * xs), row(y)); // останні два рядки
  return { width: xs, height: ys, data: out };
}

/** Image.point(lambda p: 255 if p < thr else 0) або (>=) для темного фону. */
export function thresholdImage(img, threshold, darkBackground) {
  const lut = new Uint8Array(256);
  for (let p = 0; p < 256; p++) lut[p] = darkBackground ? (p >= threshold ? 255 : 0) : (p < threshold ? 255 : 0);
  const data = new Uint8Array(img.data.length);
  for (let i = 0; i < data.length; i++) data[i] = lut[img.data[i]];
  return { width: img.width, height: img.height, data };
}

/** Image.getbbox(): (left, upper, right+1, lower+1) або null. */
export function getbbox({ width, height, data }) {
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++) {
    const r = y * width;
    let first = -1, last = -1;
    for (let x = 0; x < width; x++) if (data[r + x]) { first = x; break; }
    if (first < 0) continue;
    for (let x = width - 1; x >= first; x--) if (data[r + x]) { last = x; break; }
    if (y < y0) y0 = y;
    y1 = y;
    if (first < x0) x0 = first;
    if (last > x1) x1 = last;
  }
  return x1 < 0 ? null : [x0, y0, x1 + 1, y1 + 1];
}
