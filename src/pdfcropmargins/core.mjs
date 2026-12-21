// SPDX-License-Identifier: GPL-3.0-or-later AND AGPL-3.0-or-later
// (похідний від pdfCropMargins, тому частина під GPL-3.0 лишається такою; поєднання
//  з AGPL-кодом дозволяє розділ 13 GPLv3, а весь проєкт поширюється за AGPL-3.0)
// Порт pdfCropMargins 2.2.1 (GPL-3.0-or-later, (c) Allen Barker) на mupdf.js
// (AGPL-3.0). Структура і порядок дій навмисно повторюють оригінал рядок у рядок,
// включно з його особливостями: інакше результат не збігатиметься до біта.
//   main_pdfCropMargins.py:  process_command_line_arguments, process_pdf_file,
//                            calculate_crop_list, parse_page_range_specifiers, ...
//   pymupdf_routines.py:     get_box/set_box, MuPdfDocument.*
//   calculate_bounding_boxes.py
// а також поведінка PyMuPDF (JM_mediabox, JM_cropbox, _set_pagebox, set_metadata,
// Rect.intersect), від якої залежать числа.
//
// Не підтримується (немає сенсу або потрібні зовнішні програми):
//   -c p / -c gr / -c gb / -c o, -gs, -gsr, -gsf (pdftoppm, Ghostscript)
//   -gui, -pv, -sr, -gf, -i, -mo, -q, -ro, -nco, -nc, -gsp, -ppp (робота з файлами/GUI)

import { parseArgs, ArgError } from "./argparse.mjs";
import { filter5x5, BLUR, SMOOTH_MORE, thresholdImage, getbbox } from "./pillow.mjs";
import { f32, pyRound, pyRoundInt, pyRepr, pyListRepr, pyFloat, pyInt, pyIdx, pyMin, pyMax,
         pySorted, cmpTuple, PyError } from "./pyutil.mjs";

export const VERSION = "2.2.1";
const PRODUCER_MODIFIER = " (Cropped by pdfCropMargins.)";
const PRODUCER_MODIFIER_2 = " (Cropped by pdfCropMargins>=2.0.)";
const RESTORE_METADATA_KEY = "pdfCropMarginsRestoreData";
const DECIMAL_PRECISION = 8;
const FZ_MIN_INF_RECT = -0x80000000, FZ_MAX_INF_RECT = 0x7fffff80;

/** Аналог SystemExit: pdfCropMargins завершується через sys.exit(code). */
export class CropExit extends Error {
  constructor(code, msg = "") { super(msg || `exit ${code}`); this.exitCode = code; }
}

// ---------------------------------------------------------------- прямокутники
// Python Rect зберігає double; fz_rect у MuPDF — float32. Де саме відбувається
// перехід до float32, важливо для збігу чисел.

/** fz_min / fz_max з MuPDF: тернарні вирази (з NaN поводяться інакше, ніж Math.min/max). */
const fzMin = (a, b) => (a < b ? a : b);
const fzMax = (a, b) => (a > b ? a : b);
const isEmpty = (r) => r[0] >= r[2] || r[1] >= r[3];
const isInfinite = (r) => r[0] === FZ_MIN_INF_RECT && r[1] === FZ_MIN_INF_RECT &&
                          r[2] === FZ_MAX_INF_RECT && r[3] === FZ_MAX_INF_RECT;
/** PyMuPDF Rect.normalize (у double) */
const normalize = (r) => [r[2] < r[0] ? r[2] : r[0], r[3] < r[1] ? r[3] : r[1],
                          r[2] < r[0] ? r[0] : r[2], r[3] < r[1] ? r[1] : r[3]];

/** fz_intersect_rect над float32. */
function fzIntersect(a, b) {
  a = a.map(f32); b = b.map(f32);
  if (isInfinite(b)) return a;
  if (isInfinite(a)) return b;
  const r = [...a];
  if (r[0] < b[0]) r[0] = b[0];
  if (r[1] < b[1]) r[1] = b[1];
  if (r[2] > b[2]) r[2] = b[2];
  if (r[3] > b[3]) r[3] = b[3];
  return r;
}
/** PyMuPDF Rect.intersect (on self = a). */
function rectIntersect(a, b) {
  if (isInfinite(b)) return [...a];
  if (isInfinite(a)) return [...b];
  if (isEmpty(b)) return [...b];
  if (isEmpty(a)) return [...a];
  return fzIntersect(a, b);
}
/** pymupdf_routines.intersect_pdf_boxes */
const intersectPdfBoxes = (b1, b2) => rectIntersect(normalize(b1), normalize(b2));

/** pdf_to_rect: не масив -> null (порожній), інакше нормалізований float32. */
function pdfToRect(obj) {
  if (!obj || obj.isNull() || !obj.isArray()) return null;
  const v = [0, 1, 2, 3].map(i => { const o = obj.get(i); return o.isNull() ? 0 : f32(o.asNumber()); });
  return [fzMin(v[0], v[2]), fzMin(v[1], v[3]), fzMax(v[0], v[2]), fzMax(v[1], v[3])];
}
/** PyMuPDF JM_mediabox -> page.mediabox */
function pageMediabox(pobj) {
  let mb = pdfToRect(pobj.getInheritable("MediaBox"));
  if (!mb || isEmpty(mb) || isInfinite(mb)) mb = [0, 0, 612, 792];
  mb = [fzMin(mb[0], mb[2]), fzMin(mb[1], mb[3]), fzMax(mb[0], mb[2]), fzMax(mb[1], mb[3])];
  if (mb[2] - mb[0] < 1 || mb[3] - mb[1] < 1) mb = [0, 0, 1, 1];
  return mb;
}
/** PyMuPDF JM_cropbox -> page.cropbox (у координатах PyMuPDF: y від верху). */
function pageCropbox(pobj) {
  const mb = pageMediabox(pobj);
  let cb = pdfToRect(pobj.getInheritable("CropBox"));
  if (!cb || isInfinite(cb) || isEmpty(cb)) cb = [...mb];
  const y0 = f32(mb[3] - cb[3]), y1 = f32(mb[3] - cb[1]);
  return [cb[0], y0, cb[2], y1];
}
/** PyMuPDF page.artbox / trimbox / bleedbox */
function pageOtherBox(pobj, key) {
  const r = pdfToRect(pobj.get(key));
  if (!r || isInfinite(r)) return pageCropbox(pobj);
  const mb = pageMediabox(pobj);
  return [r[0], mb[3] - r[3], r[2], mb[3] - r[1]];
}
/** pymupdf.Rect(list): util_make_rect приймає лише 4 числа (2 -> розпаковка float -> TypeError). */
function pyRect(box) {
  if (box.length === 4) return box;
  if (box.length === 2) throw new PyError("TypeError", "'float' object is not iterable");
  throw new PyError("AssertionError", "");
}
const BOXKEY = { mediabox: "MediaBox", cropbox: "CropBox", trimbox: "TrimBox", artbox: "ArtBox", bleedbox: "BleedBox" };

/** pymupdf_routines.get_box */
function getBox(pobj, which) {
  if (which === "mediabox") return pageMediabox(pobj);
  const mb = pageMediabox(pobj);
  const b = which === "cropbox" ? pageCropbox(pobj) : pageOtherBox(pobj, BOXKEY[which]);
  return [b[0], b[1] + mb[1], b[2], b[3] + mb[1]];
}

// ---------------------------------------------------------------- xref_set_key
/**
 * PyMuPDF xref_set_key (JM_set_object_value) друкує весь об'єкт у текст і розбирає його знову.
 * Для чисел це не безслідно: дійсне друкується без коми, якщо воно ціле (NaN і -0 як "0",
 * ±inf як ±FLT_MAX), і тоді читається як ціле, а лексер MuPDF зводить ціле до int64 з
 * переповненням. Тут ті самі зміни вносяться прямо в об'єкт (рядки, імена й посилання після
 * такого кола не змінюються).
 */
function reparseNumbers(ctx, obj) {
  const fix = (o) => {
    if (!o.isReal() || o.isIndirect()) return null;
    const tmp = ctx.doc.newArray(); tmp.push(o);
    const text = tmp.toString().slice(1, -1);
    if (!/^-?\d+$/.test(text)) return null;
    const v = BigInt.asIntN(64, BigInt(text));
    return v >= -0x80000000n && v <= 0x7fffffffn ? ctx.doc.newInteger(Number(v)) : int64Object(ctx, v);
  };
  const walk = (o) => {
    if (o.isIndirect()) return;
    if (o.isArray()) {
      for (let i = 0; i < o.length; i++) { const c = o.get(i), n = fix(c); if (n) o.put(i, n); else walk(c); }
    } else if (o.isDictionary()) {
      const keys = []; o.forEach((v, k) => keys.push(k));
      for (const k of keys) { const c = o.get(k), n = fix(c); if (n) o.put(k, n); else walk(c); }
    }
  };
  walk(obj.isIndirect() ? obj.resolve() : obj);
}
/** Ціле поза int32 (mupdf.js newInteger приймає лише 32 біти): через розбір крихітного PDF. */
function int64Object(ctx, v) {
  const body = `1 0 obj\n[${v}]\nendobj\n`, head = "%PDF-1.7\n";
  const xref = head.length + body.length;
  const src = `${head}${body}xref\n0 2\n0000000000 65535 f \n${String(head.length).padStart(10, "0")} 00000 n \n` +
              `trailer\n<</Size 2/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
  const mini = ctx.mupdf.Document.openDocument(new TextEncoder().encode(src), "application/pdf").asPDF();
  try { return ctx.doc.graftObject(mini.newIndirect(1, 0).resolve()).get(0); } finally { mini.destroy(); }
}

function realArray(doc, r) {
  const a = doc.newArray();
  for (const v of r) a.push(doc.newReal(f32(v)));
  return a;
}
/** pymupdf_routines.set_box (з поведінкою PyMuPDF set_mediabox/_set_pagebox). */
function setBox(ctx, pobj, which, box) {
  let b = normalize(pyRect(box));
  if (which === "mediabox") {
    const r = b.map(f32);
    if (isEmpty(r) || isInfinite(r)) { ctx.warn(`The mediabox could not be written to page: bad rect`); return; }
    pobj.put("MediaBox", realArray(ctx.doc, r));
    for (const k of ["CropBox", "ArtBox", "BleedBox", "TrimBox"]) pobj.delete(k);
    return;
  }
  const mbY0 = pageMediabox(pobj)[1];
  b = [b[0], b[1] - mbY0, b[2], b[3] - mbY0];
  // Page._set_pagebox
  const mb = pageMediabox(pobj);
  const r = [b[0], mb[3] - b[3], b[2], mb[3] - b[1]];
  if (!(mb[0] <= r[0] && r[0] < r[2] && r[2] <= mb[2] && mb[1] <= r[1] && r[1] < r[3] && r[3] <= mb[3])) {
    ctx.warn(`The ${which} could not be written: ${BOXKEY[which]} not in MediaBox`); return;
  }
  pobj.put(BOXKEY[which], realArray(ctx.doc, r)); // "%g" у MuPDF = найкоротший float32
  reparseNumbers(ctx, pobj);                        // запис через xref_set_key
}
/**
 * MuPDF pdf_to_int: ціле PDF — int64, зведене до C int (молодші 32 біти); дійсне —
 * (int)floorf(f + 0.5f), а поза межами int на x86 це INT_MIN. Решта типів -> 0.
 */
const INT_MIN = -0x80000000;
function pdfToInt(o) {
  if (o.isInteger()) return Number(BigInt.asIntN(32, BigInt(o.resolve().toString())));
  if (o.isReal()) {
    const v = Math.floor(f32(f32(o.asNumber()) + 0.5));
    return v >= INT_MIN && v <= 0x7fffffff ? v : INT_MIN;
  }
  return 0;
}
/** PyMuPDF JM_norm_rotation (цикли while замінено остачею: для цілих це те саме). */
function normRotation(rot) {
  rot = ((rot % 360) + 360) % 360;
  return rot % 90 !== 0 ? 0 : rot;
}
/** PyMuPDF page.rotation = JM_page_rotation */
const pageRotation = (pobj) => normRotation(pdfToInt(pobj.getInheritable("Rotate")));
const setRotation = (pobj, rot) => pobj.put("Rotate", normRotation(rot));

/** pymupdf_routines.mod_box_for_rotation */
function modBoxForRotation(box, angle, undo = false) {
  const n = (undo ? { 0: 0, 90: 3, 180: 2, 270: 1 } : { 0: 0, 90: 1, 180: 2, 270: 3 })[angle];
  let b = box;
  for (let i = 0; i < n; i++) b = [b[1], b[2], b[3], b[0]];
  return b;
}

// ---------------------------------------------------------------- метадані
/** pymupdf.get_pdf_str -> байти PDF-рядка */
function pdfStrBytes(s) {
  if (!s) return [];
  const cps = [...s].map(c => c.codePointAt(0));
  if (cps.some(c => c > 255)) {
    const out = [0xfe, 0xff];
    for (let i = 0; i < s.length; i++) { const u = s.charCodeAt(i); out.push(u >> 8, u & 0xff); }
    return out;
  }
  return cps.map(c => (c > 31 && c < 127) || c > 127 || [8, 9, 10, 12, 13].includes(c) ? c : 0xb7);
}
function infoDict(doc) {
  const ref = doc.getTrailer().get("Info");
  if (!ref.isIndirect()) return null;
  // PyMuPDF xref_get_keys / xref_set_key: номер поза таблицею xref -> ValueError
  if (ref.asIndirect() < 1 || ref.asIndirect() >= doc.countObjects()) throw new PyError("ValueError", "bad xref");
  return ref;
}
/** Словник /Info; об'єкт, що не є словником (або відсутній), читається як порожній. */
function infoValues(info) {
  const d = info.resolve();
  return d.isDictionary() ? d : null;
}
/** PyMuPDF Document.set_metadata */
function setMetadata(ctx, m) {
  const doc = ctx.doc;
  const keymap = [["title", "Title"], ["author", "Author"], ["subject", "Subject"], ["keywords", "Keywords"],
    ["creator", "Creator"], ["producer", "Producer"], ["creationDate", "CreationDate"], ["modDate", "ModDate"],
    ["trapped", "Trapped"]];
  let info = infoDict(doc);
  if (!info) {
    info = doc.addObject(doc.newDictionary());
    doc.getTrailer().put("Info", info);
    reparseNumbers(ctx, doc.getTrailer());        // xref_set_key(-1, "Info", ...)
  }
  const d = info.resolve();
  // Посилання на відсутній об'єкт: mupdf.js повертає тут порожню обгортку, MuPDF у PyMuPDF — помилку.
  if (d.isNull()) throw new Error("not a dict (null)");
  for (const [k, pk] of keymap) {
    const val = m[k];
    if (!val || val === "none" || val === "null") d.put(pk, doc.newNull());
    else d.put(pk, doc.newByteString(pdfStrBytes(val)));
  }
  reparseNumbers(ctx, d);                         // кожен ключ — через xref_set_key
}
function getStandardMetadata(doc) {
  const g = (k) => doc.getMetaData(k) ?? "";
  return { format: g("format"), title: g("info:Title"), author: g("info:Author"), subject: g("info:Subject"),
    keywords: g("info:Keywords"), creator: g("info:Creator"), producer: g("info:Producer"),
    creationDate: g("info:CreationDate"), modDate: g("info:ModDate"), trapped: g("info:Trapped") };
}
/** get_xml_metadata_value: [value, hasXml, hasKey] */
function getXmlMetadataValue(doc, key) {
  const info = infoDict(doc);
  if (!info) return [null, false, false];
  const d = infoValues(info);
  if (!d || !hasKey(d, key)) return [null, true, false];
  const o = d.get(key);
  return [xrefKeyText(o), true, true];
}
/** Текст значення, як його дає PyMuPDF Document.xref_get_key (посилання не розкриваються). */
function xrefKeyText(o) {
  if (o.isIndirect()) return `${o.asIndirect()} 0 R`;
  if (o.isNull()) return "null";
  if (o.isInteger()) return String(pdfToInt(o));
  if (o.isString()) return o.asString();
  return o.toString();
}
function hasKey(dict, key) { let f = false; dict.forEach((v, k) => { if (k === key) f = true; }); return f; }
function setXmlMetadataItem(ctx, key, str) {
  const doc = ctx.doc;
  const info = infoDict(doc);
  if (!info) throw new PyError("ValueError", "PDF has no metadata, cannot set XML metadata.");
  // get_pdf_str("null") -> рядок (null), не PDF-null: так робить і оригінал
  info.resolve().put(key, doc.newByteString(pdfStrBytes(str)));
  reparseNumbers(ctx, info);
}
const serializeBoxlist = (l) => "[" + l.map(pyListRepr).join(", ") + "]";
function deserializeBoxlist(s) {
  if (s[0] !== "[" || s[s.length - 1] !== "]") return null;
  const parts = s.slice(2, -2).split("], [");
  const out = [];
  for (const box of parts) {
    try { out.push(box.split(",").map(pyFloat)); } catch { return null; }
  }
  return out;
}

// ---------------------------------------------------------------- аргументи
function parsePageRatio(arg) {
  const r = arg.split(":");
  if (r.length > 2) throw new CropExit(1, "Bad format in aspect ratio command line argument. Too many colons.");
  let a, b;
  try { a = pyFloat(r[0]); if (r.length === 2) b = pyFloat(r[1]); }
  catch { throw new CropExit(1, "Bad format in argument to setPageRatios. Cannot convert to a float."); }
  if (r.length === 2 && b === 0) throw new PyError("ZeroDivisionError", "float division by zero");
  const v = r.length === 2 ? a / b : a;
  if (v === 0 || v === Infinity) throw new CropExit(1, "Zero or infinite aspect ratios are not allowed.");
  return v;
}

const UNSUPPORTED = "This option needs external programs (Ghostscript or pdftoppm) and is not supported here.";

/** main_pdfCropMargins.process_command_line_arguments (частина, що впливає на результат). */
function processArgs(args, ctx) {
  if (args.prevCropped) { args.gui = false; args.verbose = false; }
  if (args.pdf_input_doc.length > 1) throw new CropExit(1, "Only one input PDF document is allowed.");
  if (args.uniform4) args.uniform = true;
  if (args.samePageSize4) args.samePageSize = true;
  if (args.absolutePreCrop?.length && !args.absolutePreCrop4) args.absolutePreCrop4 = Array(4).fill(args.absolutePreCrop[0]);
  if (args.percentRetain?.length && !args.percentRetain4) args.percentRetain4 = Array(4).fill(args.percentRetain[0]);
  if (args.absoluteOffset?.length && !args.absoluteOffset4) args.absoluteOffset4 = Array(4).fill(args.absoluteOffset[0]);
  if (args.uniformOrderStat?.length && !args.uniformOrderStat4?.length) args.uniformOrderStat4 = Array(4).fill(args.uniformOrderStat[0]);
  if (typeof args.setPageRatios === "string" && args.setPageRatios && !args.gui) args.setPageRatios = parsePageRatio(args.setPageRatios);
  if (args.pageRatioWeights?.length) for (const w of args.pageRatioWeights)
    if (w <= 0) throw new CropExit(1, "Non-positive weight argument passed to pageRatiosWeights.");
  if (args.gsRender) args.calcbb = "gr";
  if (args.gsBbox) args.calcbb = "gb";
  if (args.calcbb === "d") args.calcbb = "m";
  if (args.calcbb === "gb" && args.fullPageBox.length > 1) args.fullPageBox = [args.fullPageBox[0]];
  else if (args.calcbb === "gb" && !args.fullPageBox.length) args.fullPageBox = ["c"];
  else if (!args.fullPageBox.length) args.fullPageBox = ["m", "c"];
  if (args.calcbb !== "m" || args.gsFix) throw new CropExit(1, UNSUPPORTED);
  for (const k of ["gui", "preview", "modifyOriginal", "queryModifyOriginal", "replaceOriginal", "showImages"])
    if (args[k]) ctx.warn(`Option ${k} is ignored here.`);
}

/** main_pdfCropMargins.generate_output_filepath (лише ім'я файлу). */
export function outputFileName(args, inName, isCropped = true) {
  if (args.outfile?.length) return basename(args.outfile[0]);
  const fix = isCropped ? args.stringCropped : args.stringUncropped;
  let [stem, ext] = splitext(basename(inName));
  if (ext !== ".pdf" && ext !== ".PDF") ext += ".pdf";
  const sep = args.stringSeparator;
  return args.usePrefix ? fix + sep + stem + ext : stem + sep + fix + ext;
}

/** posixpath.basename і posixpath.splitext (еталон — pdfCropMargins під POSIX). */
const basename = (p) => p.slice(p.lastIndexOf("/") + 1);
function splitext(p) {
  const dot = p.lastIndexOf("."), sep = p.lastIndexOf("/");
  if (dot > sep) for (let i = sep + 1; i < dot; i++) if (p[i] !== ".") return [p.slice(0, dot), p.slice(dot)];
  return [p, ""];
}

function parsePageRangeSpecifiers(spec, numPages) {
  const set = new Set();
  for (const part of spec.split(",")) {
    const sp = part.split("-");
    if (sp.length === 1) set.add(pyInt(sp[0]) - 1);
    else {
      const l = pyInt(sp[0]) - 1, r = pyInt(sp[1]);
      if (l >= r) throw new PyError("ValueError", "bad range");
      // Перетин із наявними сторінками все одно відкидає решту: не перебираємо мільйони номерів.
      for (let p = Math.max(l, 0), end = Math.min(r, numPages); p < end; p++) set.add(p);
    }
  }
  const res = new Set([...set].filter(p => p >= 0 && p < numPages));
  if (!res.size) throw new PyError("ValueError", "empty");
  return res;
}

// ---------------------------------------------------------------- crop list
function combineWithMask(mask, defaults, optional) {
  return defaults.map((d, i) => { const n = [...d]; mask.forEach((c, j) => { if (c === "t") n[j] = optional[i][j]; }); return n; });
}

/** main_pdfCropMargins.calculate_crop_list — дослівно, включно з мутаціями args. */
function calculateCropList(args, fullPageBoxList, bboxList, angleList, pageNumsToCrop, ctx) {
  const numPages = bboxList.length;
  const numToCrop = pageNumsToCrop.size;
  const range = [...Array(numPages).keys()];

  let orderN = 0;
  if (args.samePageSizeOrderStat?.length) {
    args.samePageSize = true;
    orderN = Math.max(Math.min(args.samePageSizeOrderStat[0], numToCrop - 1), 0);
  }
  if (args.samePageSize || args.setSamePageSize?.length) {
    let same;
    if (args.samePageSize) {
      const sel = [...pageNumsToCrop].sort((a, b) => a - b);
      const lists = [0, 1, 2, 3].map(m => pySorted(sel.map(pg => fullPageBoxList[pg][m]), m >= 2));
      same = lists.map(l => pyIdx(l, orderN));
    } else same = args.setSamePageSize.map(Number);
    let sameList = range.map(() => same);
    if (args.samePageSize4) sameList = combineWithMask(args.samePageSize4, fullPageBoxList, sameList);
    fullPageBoxList = fullPageBoxList.map((f, p) => (pageNumsToCrop.has(p) ? sameList[p] : f));
  }

  if (args.evenodd) {
    const even = new Set([...pageNumsToCrop].filter(p => p % 2 === 0));
    const odd = new Set([...pageNumsToCrop].filter(p => p % 2 !== 0));
    const uniformWithEvenOdd = !!args.uniform;
    args.evenodd = false; args.uniform = true;
    const [evenList, dEven] = calculateCropList(args, fullPageBoxList, bboxList, angleList, even, ctx);
    const [oddList, dOdd] = calculateCropList(args, fullPageBoxList, bboxList, angleList, odd, ctx);
    let combined = range.map(p => (p % 2 === 0 ? evenList[p] : oddList[p]));
    const combinedDelta = [0, 1, 2, 3].map(i => [dEven[i], dOdd[i]]);
    if (uniformWithEvenOdd) {
      const minB = pyMin(combined.filter((b, p) => pageNumsToCrop.has(p)).map(b => b[1]));
      const maxT = pyMax(combined.filter((b, p) => pageNumsToCrop.has(p)).map(b => b[3]));
      combined = combined.map(b => [b[0], minB, b[2], maxT]);
    }
    return [combined, combinedDelta];
  }

  const rotPct = range.map(p => modBoxForRotation(args.percentRetain4, angleList[p]));
  const rotAbs = range.map(p => modBoxForRotation(args.absoluteOffset4, angleList[p]));

  let deltaList = bboxList.map((b, p) => {
    const f = fullPageBoxList[p];
    const pct = [0, 1, 2, 3].map(m => rotPct[p][m] / 100.0);
    const deltas = [0, 1, 2, 3].map(m => Math.abs(b[m] - f[m]));
    let adj;
    if (!args.percentText) adj = deltas.map((d, m) => d * (1.0 - pct[m]));
    else {
      const ts = [b[2] - b[0], b[3] - b[1], b[2] - b[0], b[3] - b[1]];
      adj = deltas.map((d, m) => d - ts[m] * pct[m]);
    }
    return adj.map((d, m) => d + rotAbs[p][m]);
  });

  if (args.uniformOrderPercent?.length) {
    let pv = args.uniformOrderPercent[0];
    if (pv < 0.0) pv = 0.0;
    if (pv > 100.0) pv = 100.0;
    args.uniformOrderStat4 = Array(4).fill(pyRoundInt(numToCrop * pv / 100.0));
  }

  const deltaPaged = deltaList.map((d, j) => [d, j + 1]);
  const cropPaged = range.filter(j => pageNumsToCrop.has(j)).map(j => deltaPaged[j]);
  const sorted = [0, 1, 2, 3].map(m => cropPaged.map(pl => [pl[0][m], pl[1]]).sort(cmpTuple));
  const [sL, sB, sR, sT] = sorted;

  const unused = [0, 1, 2, 3].map(() => new Map(range.map(k => [k, k]))); // left, right, bottom, top
  const [unL, unR, unB, unT] = unused;
  let ign = null;
  if (args.cropSafe) ign = [0, 1, 2, 3].map(() => new Set(range.filter(p => !pageNumsToCrop.has(p))));

  let deltaPageNums;
  if (args.uniform || args.uniformOrderStat4?.length) {
    let mValues = args.uniformOrderStat4?.length ? [...args.uniformOrderStat4] : [0, 0, 0, 0];
    mValues = mValues.map(m => {
      if (m < 0 || m >= numToCrop) {
        ctx.warn("Bad uniformOrderStat value. Setting to closest value.");
        if (m >= numToCrop) m = numToCrop - 1;
        if (m < 0) m = 0;
      }
      return m;
    });
    if (args.cropSafe) {
      sorted.forEach((s, m) => { for (const d of s.slice(0, mValues[m])) ign[m].add(d[1] - 1); });
    }
    const origDelta = deltaList;
    const common = [pyIdx(sL, mValues[0])[0], pyIdx(sB, mValues[1])[0], pyIdx(sR, mValues[2])[0], pyIdx(sT, mValues[3])[0]];
    deltaList = range.map(() => common);
    deltaPageNums = [pyIdx(sL, mValues[0])[1], pyIdx(sB, mValues[1])[1], pyIdx(sR, mValues[2])[1], pyIdx(sT, mValues[3])[1]];
    if (args.uniform4) {
      deltaList = combineWithMask(args.uniform4, origDelta, deltaList);
      const nonuni = [pyIdx(sL, 0)[1], pyIdx(sB, 0)[1], pyIdx(sR, 0)[1], pyIdx(sT, 0)[1]];
      deltaPageNums = combineWithMask(args.uniform4, [nonuni], [deltaPageNums])[0];
    }
    // Особливість оригіналу: ключ — порядковий номер m, а не номер сторінки.
    for (let m = 0; m < mValues[0]; m++) unL.set(m, pyIdx(sL, mValues[0])[1] - 1);
    for (let m = 0; m < mValues[2]; m++) unR.set(m, pyIdx(sR, mValues[2])[1] - 1);
    for (let m = 0; m < mValues[1]; m++) unB.set(m, pyIdx(sB, mValues[1])[1] - 1);
    for (let m = 0; m < mValues[3]; m++) unT.set(m, pyIdx(sT, mValues[3])[1] - 1);
  } else {
    deltaPageNums = [pyIdx(sL, 0)[1], pyIdx(sB, 0)[1], pyIdx(sR, 0)[1], pyIdx(sT, 0)[1]];
  }

  if (args.keepHorizCenter) deltaList = deltaList.map(d => [pyMin([d[0], d[2]]), d[1], pyMin([d[0], d[2]]), d[3]]);
  if (args.keepVertCenter) deltaList = deltaList.map(d => [d[0], pyMin([d[1], d[3]]), d[2], pyMin([d[1], d[3]])]);

  let finalList = fullPageBoxList.map((f, p) => {
    const d = deltaList[p];
    return [f[0] + d[0], f[1] + d[1], f[2] - d[2], f[3] - d[3]];
  });

  if (args.cropSafe) {
    const [c0, c1, c2, c3] = args.cropSafeMin4;
    let safe = finalList.map((fc, p) => {
      const c = [...fc], b = bboxList[p];
      if (!ign[0].has(p) && c[0] > b[0] - c0) c[0] = b[0] - c0;
      if (!ign[1].has(p) && c[1] > b[1] - c1) c[1] = b[1] - c1;
      if (!ign[2].has(p) && c[2] < b[2] + c2) c[2] = b[2] + c2;
      if (!ign[3].has(p) && c[3] < b[3] + c3) c[3] = b[3] + c3;
      return c;
    });
    if (args.uniform || args.uniformOrderStat4?.length) {
      const sel = (m) => [...pageNumsToCrop].sort((a, b) => a - b).filter(p => !ign[m].has(p)).map(p => safe[p][m]);
      const u = [pyMin(sel(0)), pyMin(sel(1)), pyMax(sel(2)), pyMax(sel(3))];
      const uniList = range.map(() => u);
      safe = args.uniform4 ? combineWithMask(args.uniform4, safe, uniList) : uniList;
    }
    finalList = safe;
  }

  if (typeof args.setPageRatios === "number" && args.setPageRatios !== 0) { // у Python NaN — істина
    const ratio = args.setPageRatios;
    let [lw, bw, rw, tw] = args.pageRatioWeights;
    finalList = finalList.map(([left, bottom, right, top], p) => {
      if (!pageNumsToCrop.has(p)) return [left, bottom, right, top];
      const width = right - left, height = top - bottom;
      const newHeight = width / ratio;
      if (newHeight < height) {
        const newWidth = height * ratio;
        if (!(newWidth >= width)) throw new PyError("AssertionError", "");   // assert new_width >= width
        const diff = newWidth - width;
        const tot = lw + rw; lw /= tot; rw /= tot;
        return [left - diff * lw, bottom, right + diff * rw, top];
      }
      const diff = newHeight - height;
      const tot = bw + tw; bw /= tot; tw /= tot;
      return [left, bottom - diff * bw, right, top + diff * tw];
    });
  }

  if (args.centerText) { args.centerTextHoriz = true; args.centerTextVert = true; }
  if (args.centerTextHoriz || args.centerTextVert) {
    finalList = finalList.map(([left, bottom, right, top], p) => {
      if (!pageNumsToCrop.has(p)) return [left, bottom, right, top];
      let bl, br, bb, bt;
      if (args.centeringStrict) [bl, bb, br, bt] = bboxList[p];
      else {
        bl = bboxList[unL.get(p)][0]; br = bboxList[unR.get(p)][2];
        bb = bboxList[unB.get(p)][1]; bt = bboxList[unT.get(p)][3];
      }
      const hh = ((bl - left) + (right - br)) / 2.0;
      const hv = ((bb - bottom) + (top - bt)) / 2.0;
      const c = [bl - hh, bb - hv, br + hh, bt + hv];
      if (!args.centerTextHoriz) { c[0] = left; c[2] = right; }
      if (!args.centerTextVert) { c[1] = bottom; c[3] = top; }
      return c;
    });
  }
  return [finalList, deltaPageNums];
}

// ---------------------------------------------------------------- bounding boxes
/** Pillow Image.MAX_IMAGE_PIXELS: Image.open відмовляє, якщо пікселів більше вдвічі. */
const PILLOW_MAX_PIXELS = Math.trunc(1024 * 1024 * 1024 / 4 / 3);
/** Растр у сірому, більший за це, MuPDF не створює ("Overly large image"). */
const MUPDF_MAX_PIXMAP = 2 ** 30;
/** Розмір растру за fz_round_rect для меж сторінки (одинична матриця; межі ±2^24). */
function pixmapSize(b) {
  const e = f32(0.001), lim = (v) => Math.min(Math.max(v, -0x1000000), 0x1000000);
  return [lim(Math.ceil(f32(b[2] - e))) - lim(Math.floor(f32(b[0] + e))),
          lim(Math.ceil(f32(b[3] - e))) - lim(Math.floor(f32(b[1] + e)))];
}
/**
 * Оригінал спершу малює всі сторінки (тут MuPDF може відмовити: "Overly large image"), а потім
 * відкриває кожен растр у Pillow, який відкидає надто великі. Порядок помилок той самий, але
 * без виділення сотень мегабайтів під растр, який Pillow однаково не прийме.
 */
function checkImageSizes(mupdf, doc, n) {
  let bomb = null;
  for (let i = 0; i < n; i++) {
    const page = doc.loadPage(i);
    try {
      const [w, h] = pixmapSize(page.getBounds());
      if (w * h > MUPDF_MAX_PIXMAP) renderGray(mupdf, page);       // кине помилку MuPDF
      const pixels = Math.max(1, w) * Math.max(1, h);
      if (bomb === null && pixels > 2 * PILLOW_MAX_PIXELS) bomb = pixels;
    } finally { page.destroy(); }
  }
  if (bomb !== null) throw new PyError("DecompressionBombError",
    `Image size (${bomb} pixels) exceeds limit of ${2 * PILLOW_MAX_PIXELS} pixels, could be decompression bomb DOS attack.`);
}
function renderGray(mupdf, page) {
  const dl = page.toDisplayList(true);              // page.get_displaylist(annots=True)
  let pix;
  try {
    pix = dl.toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceGray, false);
    const w = pix.getWidth(), h = pix.getHeight(), stride = pix.getStride();
    const src = pix.getPixels();
    const data = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) data.set(src.subarray(y * stride, y * stride + w), y * w);
    return { width: w, height: h, data };
  } finally {
    pix?.destroy(); dl.destroy();
  }
}

/** PyMuPDF Document.save -> JM_ensure_identity: без /ID у trailer додає [rnd rnd] (16 випадкових байтів). */
function ensureIdentity(doc) {
  const trailer = doc.getTrailer();
  if (hasKey(trailer, "ID")) return;
  const rnd = [...crypto.getRandomValues(new Uint8Array(16))];
  const id = doc.newArray();
  id.push(doc.newByteString(rnd)); id.push(doc.newByteString(rnd));
  trailer.put("ID", id);
}

/** Копія збереженого документа; буфер MuPDF звільняється одразу. */
function saveCopy(doc) {
  const buf = doc.saveToBuffer("encrypt=none");
  try { return buf.asUint8Array().slice(); } finally { buf.destroy(); }
}

/** calculate_bounding_boxes.calculate_bounding_box_from_image */
function bboxFromImage(im, mediabox) {
  const xMax = im.width, yMax = im.height;
  let b = getbbox(im);
  if (!b) b = [xMax / 2, yMax / 2, xMax / 2, yMax / 2];
  b = [...b];
  b[1] = yMax - b[1];
  b[3] = yMax - b[3];
  const cx = (mediabox[2] - mediabox[0]) / xMax;
  const cy = (mediabox[3] - mediabox[1]) / yMax;
  return [b[0] * cx, b[3] * cy, b[2] * cx, b[1] * cy];
}

// ---------------------------------------------------------------- головна функція
/**
 * Аналог pdfCropMargins.crop([...opts, file]).
 * @param mupdf   модуль mupdf.js
 * @param bytes   Uint8Array з PDF
 * @param argv    масив опцій як у командному рядку (без імені файлу)
 * @param inName  ім'я вхідного файлу (для імені результату)
 * @returns {{exitCode, output: Uint8Array|null, outputName, cropList, bboxList,
 *            deltaPageNums, cropDataText, warnings, error, reason ("password" | null)}}
 */
export function crop(mupdf, bytes, argv, inName = "input.pdf", { onProgress, password, argvHasInput = false } = {}) {
  const res = { exitCode: null, output: null, outputName: null, cropList: null, bboxList: null,
                deltaPageNums: null, cropDataText: null, warnings: [], error: null, reason: null };
  const ctx = { warn: (m) => res.warnings.push(m), doc: null };
  try {
    // argvHasInput: argv уже містить ім'я файлу (командний рядок, як у pdfCropMargins).
    const parsed = parseArgs(argvHasInput ? argv : [inName.startsWith("-") ? "./" + inName : inName, ...argv]);
    if (parsed.exit0) { res.exitCode = 0; return res; }
    const args = parsed.args;
    // Пароль передається окремо від argv: так він не потрапить у текст помилки розбору опцій.
    if (password) args.password = password;
    processArgs(args, ctx);
    res.outputName = outputFileName(args, inName);
    Object.assign(res, processPdf(mupdf, bytes, args, ctx, onProgress));
  } catch (e) {
    if (e instanceof CropExit) { res.exitCode = e.exitCode; res.error = e.exitCode ? e.message : null; res.reason = e.reason ?? null; }
    else if (e instanceof ArgError) { res.exitCode = 2; res.error = e.message; }
    else { res.exitCode = "exception"; res.error = e instanceof PyError ? e.message : `${e?.name ?? "Error"}: ${e?.message ?? e}`; }
    if (ctx.cropDataText != null) res.cropDataText ??= ctx.cropDataText;   // файл -wcdf уже створено
  } finally {
    try { ctx.doc?.destroy(); } catch {}
  }
  return res;
}

function processPdf(mupdf, bytes, args, ctx, onProgress) {
  // MuPdfDocument.open_document
  let doc;
  try { doc = mupdf.Document.openDocument(bytes, "application/pdf").asPDF(); }
  catch (e) { throw new CropExit(1, "The PyMuPDF program could not read the document."); }
  if (!doc) throw new CropExit(1, "Not a PDF");
  ctx.doc = doc; ctx.mupdf = mupdf;
  if (doc.needsPassword()) {
    const code = doc.authenticatePassword(args.password ?? "");
    if (!code) throw Object.assign(new CropExit(1, args.password != null
      ? "The document was not correctly decrypted using the password passed in."
      : "The document is encrypted and the empty password does not work."), { reason: "password" });
  }
  const n = doc.countPages();
  const pages = [...Array(n).keys()].map(i => doc.findPage(i));
  const metadataInfo = getStandardMetadata(doc);

  const originalMediabox = pages.map(p => getBox(p, "mediabox"));
  const originalCropbox = pages.map(p => getBox(p, "cropbox"));
  const originalArtbox = pages.map(p => getBox(p, "artbox"));

  // check_and_set_crop_metadata
  let already;
  const [restoreVal, , restoreHasKey] = getXmlMetadataValue(doc, RESTORE_METADATA_KEY);
  const oldProducer = metadataInfo.producer;
  if (restoreHasKey && restoreVal === "") throw new PyError("IndexError", "string index out of range");
  if (restoreHasKey && restoreVal[0] === "[") already = ">=2.0";
  else if (oldProducer && oldProducer.endsWith(PRODUCER_MODIFIER)) {
    already = "<2.0";
    metadataInfo.producer = oldProducer.split(PRODUCER_MODIFIER).join(PRODUCER_MODIFIER_2);
  } else {
    metadataInfo.producer = metadataInfo.producer + PRODUCER_MODIFIER_2;
    already = false;
  }
  setMetadata(ctx, metadataInfo);

  if (!args.noundosave && (already === "<2.0" || !already)) {
    const saved = already === "<2.0" ? originalArtbox
      : pages.map((p, i) => intersectPdfBoxes(originalMediabox[i], originalCropbox[i]));
    setXmlMetadataItem(ctx, RESTORE_METADATA_KEY, serializeBoxlist(saved));
  }
  if (args.prevCropped) throw new CropExit(already ? 0 : 1);

  let pageNumsToCrop;
  if (args.pages) {
    try { pageNumsToCrop = parsePageRangeSpecifiers(args.pages, n); }
    catch (e) { if (e instanceof PyError) throw new CropExit(1, "The page range cannot be parsed."); throw e; }
  } else pageNumsToCrop = new Set(pages.keys());

  // get_full_page_box_list_assigning_media_and_crop
  const rotationAngle = [], origMediaForApply = [], fullPageBoxList = [];
  pages.forEach((p, i) => {
    const rotation = pageRotation(p);
    rotationAngle[i] = rotation;
    setRotation(p, 0);
    origMediaForApply[i] = getBox(p, "mediabox");
    let full = null;
    for (const s of args.fullPageBox) {
      const which = { m: "mediabox", c: "cropbox", t: "trimbox", a: "artbox", b: "bleedbox" }[s];
      const f = getBox(p, which);
      full = full === null ? f : intersectPdfBoxes(full, f);
    }
    const pre = modBoxForRotation(args.absolutePreCrop4, rotation);
    full = [full[0] + pre[0], full[1] + pre[1], full[2] - pre[2], full[3] - pre[3]];
    setBox(ctx, p, "mediabox", full);
    setBox(ctx, p, "cropbox", full);
    fullPageBoxList.push(full);
  });

  let bboxList = null, cropList = null, deltaPageNums = ["N/A", "N/A", "N/A", "N/A"];
  if (!args.restore) {
    // тимчасовий документ лише для рендеру (як save_document + повторне відкриття)
    const tmp = mupdf.Document.openDocument(saveCopy(doc), "application/pdf");
    try {
      const threshold0 = args.threshold[0];
      const dark = threshold0 < 0, threshold = Math.abs(threshold0);
      bboxList = [];
      checkImageSizes(mupdf, tmp, n);
      for (let i = 0; i < n; i++) {
        const page = tmp.loadPage(i);
        let im;
        try { im = renderGray(mupdf, page); } finally { page.destroy(); }
        for (let k = 0; k < args.numBlurs; k++) im = filter5x5(im, BLUR);
        for (let k = 0; k < args.numSmooths; k++) im = filter5x5(im, SMOOTH_MORE);
        im = thresholdImage(im, threshold, dark);
        bboxList.push(bboxFromImage(im, getBox(pages[i], "mediabox")));
        onProgress?.(i + 1, n);
      }
    } finally { tmp.destroy(); }
    bboxList = bboxList.map((b, i) => {
      const f = fullPageBoxList[i];
      return [b[0] + f[0], b[1] + f[1], b[2] + f[0], b[3] + f[1]];
    });
    [cropList, deltaPageNums] = calculateCropList(args, fullPageBoxList, bboxList, rotationAngle, pageNumsToCrop, ctx);
  }

  let cropDataText = null;
  if (args.restore) {
    if (!already) ctx.warn("Document was not previously cropped by pdfCropMargins; ignoring the restore operation.");
    else {
      // Python відкриває файл -wcdf ще до перевірок: при помилці лишається порожній файл.
      if (args.writeCropDataToFile) cropDataText = ctx.cropDataText = "";
      let savedList = null;
      if (already === ">=2.0") {
        savedList = deserializeBoxlist(getXmlMetadataValue(doc, RESTORE_METADATA_KEY)[0]);
        if (!savedList) { ctx.warn("Could not deserialize the restore data; deleting it."); setXmlMetadataItem(ctx, RESTORE_METADATA_KEY, "null"); }
      } else savedList = originalArtbox;
      if (!savedList || savedList.length !== n) ctx.warn("Restore data page count mismatch; restore ignored.");
      else {
        const lines = [];
        pages.forEach((p, i) => {
          setRotation(p, rotationAngle[i]);
          setBox(ctx, p, "mediabox", savedList[i]);
          setBox(ctx, p, "cropbox", savedList[i]);
          lines.push(`\t${i + 1}\t ${already === "<2.0" ? "Rect(" + savedList[i].map(pyRepr).join(", ") + ")" : pyListRepr(savedList[i])}`);
        });
        setXmlMetadataItem(ctx, RESTORE_METADATA_KEY, "null");
        if (args.writeCropDataToFile) {
          return { exitCode: 0, output: null, cropDataText: lines.map(l => l + "\n").join(""), bboxList, cropList, deltaPageNums };
        }
      }
    }
  } else {
    // apply_crop_list
    const lines = [];
    pages.forEach((p, i) => {
      setRotation(p, rotationAngle[i]);
      setBox(ctx, p, "mediabox", origMediaForApply[i]);
      if (!pageNumsToCrop.has(i)) return;
      const box = cropList[i].map(v => pyRound(v, DECIMAL_PRECISION));
      if (args.writeCropDataToFile) lines.push(`\t${i + 1}\t ${pyListRepr(box)}`);
      if (!args.boxesToSet.length) args.boxesToSet = ["m"];
      if (args.boxesToSet.includes("m")) setBox(ctx, p, "mediabox", box);
      if (args.boxesToSet.includes("c")) setBox(ctx, p, "cropbox", box);
      if (args.boxesToSet.includes("t")) setBox(ctx, p, "trimbox", box);
      if (args.boxesToSet.includes("a")) setBox(ctx, p, "artbox", box);
      if (args.boxesToSet.includes("b")) setBox(ctx, p, "bleedbox", box);
    });
    if (args.writeCropDataToFile)
      return { exitCode: 0, output: null, cropDataText: lines.map(l => l + "\n").join(""), bboxList, cropList, deltaPageNums };
  }

  ensureIdentity(doc);
  const output = saveCopy(doc);
  return { exitCode: null, output, bboxList, cropList, deltaPageNums, cropDataText };
}
