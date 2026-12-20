// SPDX-License-Identifier: AGPL-3.0-or-later
// Налаштування інтерфейсу: схема, перетворення на аргументи pdfCropMargins, перевірка, файл налаштувань.
// Без DOM, тож тестується в Node (tests/web.test.mjs).

/**
 * Схема налаштувань. Значення за замовчуванням дають рівно опції старого контейнера
 * (src/liboptions.py: -s -u -cs -p4 30 3 30 3); усі інші опції за замовчуванням не додаються.
 */
const SIDES4 = ["Left", "Top", "Right", "Bottom"];
const num = (def, min, max, digits = 2) => ({ type: "num", def, min, max, digits });
const int = (def, min, max) => ({ type: "num", def, min, max, digits: 0 });
const bool = (def) => ({ type: "bool", def });
const str = (def, maxLength = 200) => ({ type: "str", def, maxLength });
const oneOf = (def, values) => ({ type: "enum", def, values });

export const SCHEMA = Object.freeze({
  // скільки відсотків наявного поля залишити (-p4: ліве, нижнє, праве, верхнє)
  left: num(30, 0, 100), top: num(3, 0, 100), right: num(30, 0, 100), bottom: num(3, 0, 100),
  percentText: bool(false),                                                   // -pt
  ...Object.fromEntries(SIDES4.map(s => [`offset${s}`, num(0, -1000, 1000)])),   // -a4, pt
  ...Object.fromEntries(SIDES4.map(s => [`preCrop${s}`, num(0, 0, 1000)])),      // -ap4, pt
  samePageSize: bool(true),                                                   // -s
  uniform: bool(true),                                                        // -u
  cropSafe: bool(true),                                                       // -cs
  ignorePages: int(0, 0, 9999),                                               // -m (лише з -u)
  evenOdd: bool(false),                                                       // -e
  keepHorizCenter: bool(false),                                               // -khc
  keepVertCenter: bool(false),                                                // -kvc
  centerText: oneOf("off", ["off", "both", "horizontal", "vertical"]),        // -ct / -ch / -cv
  pages: str(""),                                                             // -g
  pageRatio: str("", 40),                                                     // -spr
  threshold: int(191, -255, 255),                                             // -t
  resolution: int(72, 18, 600),                                               // -x і -y
  blurs: int(0, 0, 10),                                                       // -nb
  smooths: int(0, 0, 10),                                                     // -ns
  mode: oneOf("crop", ["crop", "restore"]),                                   // -r
  saveUndo: bool(true),                                                       // без -A
});

export const DEFAULTS = Object.freeze(Object.fromEntries(Object.entries(SCHEMA).map(([k, v]) => [k, v.def])));

/** Готові набори: змінюють лише вказане, решта — як у DEFAULTS. */
export const PRESETS = Object.freeze({
  default: DEFAULTS,
  tight: Object.freeze({ ...DEFAULTS, left: 0, top: 0, right: 0, bottom: 0 }),
  book: Object.freeze({ ...DEFAULTS, evenOdd: true }),
  ereader: Object.freeze({ ...DEFAULTS, left: 10, right: 10, pageRatio: "3:4" }),
});

/** Який готовий набір збігається з налаштуваннями (або null). */
export function matchPreset(settings) {
  const s = normalizeSettings(settings);
  return Object.keys(PRESETS).find(name => Object.keys(SCHEMA).every(k => PRESETS[name][k] === s[k])) ?? null;
}

/** Приводить значення до допустимих. Рядки з чисел приймаються (так їх дають поля вводу). */
export function normalizeSettings(s = {}) {
  const out = { ...DEFAULTS };
  for (const [k, spec] of Object.entries(SCHEMA)) {
    const v = s?.[k];
    if (v === undefined || v === null) continue;
    if (spec.type === "num") {
      const n = typeof v === "string" && v.trim() === "" ? NaN : Number(v);
      if (!Number.isFinite(n)) continue;
      const f = 10 ** spec.digits;
      out[k] = Math.round(Math.min(spec.max, Math.max(spec.min, n)) * f) / f + 0;   // + 0: без -0
    } else if (spec.type === "bool") {
      if (typeof v === "boolean") out[k] = v;
    } else if (spec.type === "str") {
      if (typeof v === "string") out[k] = v.trim().slice(0, spec.maxLength);
    } else if (spec.values.includes(v)) {
      out[k] = v;
    }
  }
  return out;
}

const PAGES_RE = /^\d+(-\d+)?(,\d+(-\d+)?)*$/;
const RATIO_RE = /^(\d+(\.\d*)?|\.\d+)(:(\d+(\.\d*)?|\.\d+))?$/;
const compact = (v) => v.replace(/\s+/g, "");

/** Помилки в полях, які не перевіряє розбір аргументів: { ключ: повідомлення }. */
export function validateSettings(settings) {
  const s = normalizeSettings(settings), errors = {};
  if (s.pages && !PAGES_RE.test(compact(s.pages))) errors.pages = "Use page numbers and ranges, for example 1-3, 7.";
  if (s.pageRatio) {
    const r = compact(s.pageRatio);
    const [w, h = "1"] = r.split(":");
    if (!RATIO_RE.test(r) || !(Number(w) > 0) || !(Number(h) > 0)) errors.pageRatio = "Use width:height, for example 3:4, or one number such as 0.75.";
  }
  return errors;
}

/** Налаштування -> argv. Порядок -p4, -a4, -ap4 у pdfCropMargins: ліве, нижнє, праве, верхнє. */
export function buildArgs(settings) {
  const s = normalizeSettings(settings);
  if (s.mode === "restore") return ["-r"];
  const lbrt = (prefix) => [s[`${prefix}Left`], s[`${prefix}Bottom`], s[`${prefix}Right`], s[`${prefix}Top`]];
  const argv = [];
  if (s.samePageSize) argv.push("-s");
  if (s.uniform) argv.push("-u");
  if (s.cropSafe) argv.push("-cs");
  argv.push("-p4", ...[s.left, s.bottom, s.right, s.top].map(String));
  if (s.percentText) argv.push("-pt");
  if (lbrt("offset").some(v => v !== 0)) argv.push("-a4", ...lbrt("offset").map(String));
  if (lbrt("preCrop").some(v => v !== 0)) argv.push("-ap4", ...lbrt("preCrop").map(String));
  if (s.evenOdd) argv.push("-e");
  if (s.uniform && s.ignorePages > 0) argv.push("-m", String(s.ignorePages));
  if (s.keepHorizCenter) argv.push("-khc");
  if (s.keepVertCenter) argv.push("-kvc");
  if (s.centerText !== "off") argv.push({ both: "-ct", horizontal: "-ch", vertical: "-cv" }[s.centerText]);
  if (s.pages) argv.push("-g", compact(s.pages));
  if (s.pageRatio) argv.push("-spr", compact(s.pageRatio));
  if (s.threshold !== SCHEMA.threshold.def) argv.push("-t", String(s.threshold));
  if (s.resolution !== SCHEMA.resolution.def) argv.push("-x", String(s.resolution), "-y", String(s.resolution));
  if (s.blurs) argv.push("-nb", String(s.blurs));
  if (s.smooths) argv.push("-ns", String(s.smooths));
  if (!s.saveUndo) argv.push("-A");
  return argv;
}

/** Розбиття рядка опцій як у shell: лапки '…' і "…", без підстановок. */
export function splitArgs(str) {
  const out = []; let cur = null, q = null;
  for (const ch of str) {
    if (q) { if (ch === q) q = null; else cur += ch; continue; }
    if (ch === "'" || ch === '"') { q = ch; cur ??= ""; continue; }
    if (/\s/.test(ch)) { if (cur !== null) out.push(cur); cur = null; continue; }
    cur = (cur ?? "") + ch;
  }
  if (q) throw new Error("A quote in the options is not closed.");
  if (cur !== null) out.push(cur);
  return out;
}

/** argv -> рядок, який splitArgs розбере назад так само. */
export function formatArgs(argv) {
  return argv.map(a => (a === "" || /[\s'"]/.test(a) ? `'${a.replace(/'/g, `'"'"'`)}'` : a)).join(" ");
}

/** Додає пароль окремо від видимого рядка опцій (щоб він не потрапляв у поле й localStorage). */
export function withPassword(argv, password) {
  return password ? [...argv, `--password=${password}`] : argv;   // "=": пароль може починатися з "-"
}

// ---------------------------------------------------------------- файл налаштувань
export const SETTINGS_FORMAT = "pdf-cropping-settings";

/** Налаштування -> текст файлу .json (те саме, що зберігається в браузері, плюс позначка формату). */
export function exportSettings(settings, customCmd) {
  return JSON.stringify({
    format: SETTINGS_FORMAT, version: 1,
    settings: normalizeSettings(settings),
    commandLine: typeof customCmd === "string" ? customCmd : null,
  }, null, 2) + "\n";
}

/**
 * Текст файлу -> { settings, customCmd }. Кидає Error з повідомленням для користувача.
 * Відсутні ключі беруть значення за замовчуванням (так читаються й файли старіших версій сторінки),
 * невідомі ігноруються, а відомі з неправильним типом — помилка.
 */
export function importSettings(text) {
  const notOurs = () => new Error("This file doesn't contain settings saved from this page.");
  let data;
  try { data = JSON.parse(text); } catch { throw notOurs(); }
  if (!data || typeof data !== "object" || data.format !== SETTINGS_FORMAT) throw notOurs();
  if (data.version !== 1) throw new Error("These settings were saved by a newer version of this page.");
  const s = data.settings;
  if (!s || typeof s !== "object" || Array.isArray(s)) throw notOurs();
  for (const [k, spec] of Object.entries(SCHEMA)) {
    if (!(k in s)) continue;
    const v = s[k];
    if (spec.type === "num" && !(typeof v === "number" && Number.isFinite(v)))
      throw new Error(SIDES.includes(k) ? `The ${k} margin in this file is not a number.` : `The setting "${k}" in this file is not a number.`);
    if (spec.type === "bool" && typeof v !== "boolean") throw new Error(`The setting "${k}" in this file must be true or false.`);
    if (spec.type === "str" && typeof v !== "string") throw new Error(`The setting "${k}" in this file must be text.`);
    if (spec.type === "enum" && !spec.values.includes(v))
      throw new Error(`The setting "${k}" in this file must be one of: ${spec.values.join(", ")}.`);
  }
  const cmd = data.commandLine ?? null;
  if (cmd !== null && typeof cmd !== "string") throw new Error("The command-line options in this file must be text.");
  return { settings: normalizeSettings(s), customCmd: cmd };
}
const SIDES = ["left", "top", "right", "bottom"];

const fmtBytes = (n) => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`;
export { fmtBytes };
