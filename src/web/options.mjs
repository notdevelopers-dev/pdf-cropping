// SPDX-License-Identifier: AGPL-3.0-or-later
// Перетворення простих налаштувань інтерфейсу на аргументи pdfCropMargins і назад.
// Без DOM, тож тестується в Node (tests/web.test.mjs).

/** Значення за замовчуванням = опції старого контейнера (src/liboptions.py: -s -u -cs -p4 30 3 30 3). */
export const DEFAULTS = Object.freeze({
  left: 30, top: 3, right: 30, bottom: 3,   // скільки відсотків наявного поля залишити
  samePageSize: true,                         // -s
  uniform: true,                              // -u
  cropSafe: true,                             // -cs
});

const SIDES = ["left", "top", "right", "bottom"];

/** Приводить значення до допустимих: відсотки 0–100 (до двох знаків), прапорці — boolean. */
export function normalizeSettings(s = {}) {
  const out = { ...DEFAULTS };
  for (const k of SIDES) {
    const v = Number(s[k]);
    if (Number.isFinite(v)) out[k] = Math.round(Math.min(100, Math.max(0, v)) * 100) / 100;
  }
  for (const k of ["samePageSize", "uniform", "cropSafe"]) if (typeof s[k] === "boolean") out[k] = s[k];
  return out;
}

/** Налаштування -> argv. Порядок -p4 у pdfCropMargins: ліве, нижнє, праве, верхнє. */
export function buildArgs(settings) {
  const s = normalizeSettings(settings);
  const argv = [];
  if (s.samePageSize) argv.push("-s");
  if (s.uniform) argv.push("-u");
  if (s.cropSafe) argv.push("-cs");
  argv.push("-p4", ...[s.left, s.bottom, s.right, s.top].map(String));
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

const fmtBytes = (n) => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`;
export { fmtBytes };
