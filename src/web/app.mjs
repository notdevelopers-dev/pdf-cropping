// SPDX-License-Identifier: AGPL-3.0-or-later
// Інтерфейс: налаштування, черга файлів, перегляд сторінок, ZIP, файл налаштувань, офлайн.
import { SCHEMA, DEFAULTS, PRESETS, matchPreset, normalizeSettings, validateSettings, buildArgs, splitArgs,
         formatArgs, withPassword, fmtBytes, exportSettings, importSettings } from "./options.mjs";
import { parseArgs, ArgError } from "./pdfcropmargins/argparse.mjs";
import { crc32, makeZip } from "./zip.mjs";

const $ = (id) => document.getElementById(id);
const MAX_BYTES = 1024 ** 3;              // WASM має 4 ГБ на вхід, вихід і рендер разом
const RESTART_EVERY = 25;                 // свіжий воркер = звільнена пам'ять WASM
const STORE = "pdf-cropping:v1";
const PREVIEW_BATCH = 12;                 // сторінок за раз у попередньому перегляді
const PREVIEW_SIZE = 420;                 // довша сторона мініатюри, px
const SVG = "http://www.w3.org/2000/svg";

const el = (tag, props = {}, ...children) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
};
const button = (text, onClick, props = {}) => {
  const b = el("button", { type: "button", textContent: text, ...props });
  b.addEventListener("click", onClick);
  return b;
};

// ---------------------------------------------------------------- стан налаштувань
let settings = { ...DEFAULTS };
let customCmd = null;                     // рядок опцій, якщо користувач редагував його вручну
try {
  const saved = JSON.parse(localStorage.getItem(STORE) || "null");
  if (saved) { settings = normalizeSettings(saved.settings); customCmd = typeof saved.customCmd === "string" ? saved.customCmd : null; }
} catch { /* приватний режим або зіпсований запис */ }
const save = () => { try { localStorage.setItem(STORE, JSON.stringify({ settings, customCmd })); } catch {} };

const currentArgv = () => (customCmd !== null ? splitArgs(customCmd) : buildArgs(settings));
const currentKey = () => { try { return formatArgs(currentArgv()); } catch { return null; } };

const controls = [...document.querySelectorAll("[data-key]")];

// Кнопки «?» біля налаштувань: пояснення дотиком і з клавіатури (мишею воно з'являється й при наведенні).
for (const field of document.querySelectorAll("#settings .field")) {
  const tip = field.querySelector(":scope > .tip");
  if (!tip || field.classList.contains("diagram-field") || field.closest(".presets")) continue;
  const q = button("?", () => {
    const open = !field.classList.contains("open");
    closeTips();
    field.classList.toggle("open", open);
    q.setAttribute("aria-expanded", String(open));
  }, { className: "q" });
  q.setAttribute("aria-label", "Explain this setting");
  q.setAttribute("aria-describedby", tip.id);
  q.setAttribute("aria-expanded", "false");
  const label = field.querySelector(":scope > .field-label");
  if (label) { label.append(q); continue; }
  const first = field.querySelector(":scope > label, :scope > .segmented");
  if (field.classList.contains("row")) {
    const lq = el("span", { className: "lq" });
    first.before(lq);
    lq.append(first, q);
  } else {
    field.classList.add("inline");
    first.after(q);
  }
}
function closeTips() {
  for (const f of document.querySelectorAll(".field.open")) {
    f.classList.remove("open");
    f.querySelector(".q")?.setAttribute("aria-expanded", "false");
  }
}
// Escape ховає й пояснення, відкрите фокусом з клавіатури, доки фокус або миша не підуть з поля.
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  closeTips();
  for (const f of document.querySelectorAll("#settings .field:hover, #settings .field:focus-within")) f.classList.add("dismissed");
});
for (const f of document.querySelectorAll("#settings .field")) {
  f.addEventListener("mouseleave", () => f.classList.remove("dismissed"));
  f.addEventListener("focusout", () => f.classList.remove("dismissed"));
}
document.addEventListener("click", (e) => { if (!e.target.closest?.(".field.open")) closeTips(); });
for (const g of document.querySelectorAll(".quad-inputs")) {
  for (const input of g.querySelectorAll("input")) input.setAttribute("aria-describedby", g.getAttribute("aria-describedby"));
}

// ---------------------------------------------------------------- схема сторінки
const PAGE = { w: 210, h: 297 }, TEXT = { x0: 44, y0: 52, x1: 166, y1: 245 };
(function drawTextLines() {
  const g = $("text-lines");
  const ends = new Set([3, 9, 14, 19]);                // короткі рядки = кінці абзаців
  for (let i = 0, y = 70; y <= TEXT.y1 - 3; i++, y += 8.5) {
    const r = document.createElementNS(SVG, "rect");
    r.setAttribute("x", TEXT.x0); r.setAttribute("y", y.toFixed(1)); r.setAttribute("height", "3.2");
    r.setAttribute("width", ends.has(i) ? 58 + (i * 13) % 40 : TEXT.x1 - TEXT.x0);
    g.append(r);
  }
})();

function drawCut() {
  const s = settings;
  const x0 = TEXT.x0 * (s.left / 100), x1 = PAGE.w - (PAGE.w - TEXT.x1) * (s.right / 100);
  const y0 = TEXT.y0 * (s.top / 100), y1 = PAGE.h - (PAGE.h - TEXT.y1) * (s.bottom / 100);
  for (const id of ["cut", "cut-under"]) {
    const r = $(id);
    r.setAttribute("x", x0); r.setAttribute("y", y0); r.setAttribute("width", x1 - x0); r.setAttribute("height", y1 - y0);
  }
  $("trimmed").setAttribute("d", `M0 0H${PAGE.w}V${PAGE.h}H0Z M${x0} ${y0}V${y1}H${x1}V${y0}Z`);
  const g = 3, L = 9, m = [];                          // друкарські мітки обрізу
  for (const [x, dx] of [[x0, -1], [x1, 1]]) for (const [y, dy] of [[y0, -1], [y1, 1]]) {
    m.push(`M${x + dx * g} ${y}h${dx * L}`, `M${x} ${y + dy * g}v${dy * L}`);
  }
  $("marks").setAttribute("d", m.join(""));
}

// ---------------------------------------------------------------- налаштування <-> поля
function readControl(c) {
  const spec = SCHEMA[c.dataset.key];
  if (c.type === "checkbox") return c.checked;
  if (c.type === "radio") return spec.type === "bool" ? c.value === "true" : c.value;
  return c.value;
}

function showSettings() {
  for (const c of controls) {
    const v = settings[c.dataset.key];
    if (c.type === "checkbox") c.checked = v;
    else if (c.type === "radio") c.checked = String(v) === c.value;
    else c.value = v;
  }
  refresh();
}

/** Усе, що залежить від налаштувань, крім значень у полях. */
function refresh() {
  drawCut();
  const custom = customCmd !== null, restore = settings.mode === "restore";
  for (const c of controls) {
    const k = c.dataset.key;
    c.disabled = custom || (restore && k !== "mode") || (k === "ignorePages" && !settings.uniform);
  }
  $("settings").classList.toggle("custom", custom);
  $("settings").classList.toggle("restore", restore);
  const preset = custom ? null : matchPreset(settings);
  for (const b of document.querySelectorAll("[data-preset]")) {
    b.setAttribute("aria-pressed", String(b.dataset.preset === preset));
    b.disabled = custom;
  }
  if (!custom) $("cmd").value = formatArgs(buildArgs(settings));
  $("cmd-reset").hidden = !custom;
  if (custom) $("advanced").open = true;
  validate();
  refreshFiles();
}

/** Перевіряє поля й рядок опцій тим самим розбором, що й порт; повертає null або причину. */
function validate() {
  const errors = customCmd === null ? validateSettings(settings) : {};
  for (const [key, id, err] of [["pages", "o-pages", "err-pages"], ["pageRatio", "o-ratio", "err-ratio"]]) {
    $(id).setAttribute("aria-invalid", String(!!errors[key]));
    $(err).textContent = errors[key] ?? "";
  }
  let msg = "", problem = null;
  try {
    const p = parseArgs(["file.pdf", ...currentArgv()]);
    if (p.exit0) { problem = "options"; msg = "Help and version options do nothing here. See the pdfCropMargins documentation."; }
    else if (customCmd !== null) msg = "Using these options instead of the controls above.";
  } catch (e) {
    problem = "options";
    msg = e instanceof ArgError ? `These options are not valid: ${e.message.replace(/^.*?error: /s, "")}` : e.message;
  }
  if (!problem && Object.keys(errors).length) problem = "settings";
  $("cmd-status").textContent = msg;
  $("cmd-status").classList.toggle("error", problem === "options");
  $("cmd").setAttribute("aria-invalid", String(problem === "options"));
  return problem;
}

for (const c of controls) {
  const key = c.dataset.key, text = c.type === "number" || c.type === "text";
  c.addEventListener(text ? "input" : "change", () => {
    if (c.type === "number" && c.value === "") return;        // не заважати стерти й ввести нове
    settings = normalizeSettings({ ...settings, [key]: readControl(c) });
    refresh(); save();
  });
  if (c.type === "number") c.addEventListener("change", () => { c.value = settings[key]; });
}

$("cmd").addEventListener("input", () => {
  const v = $("cmd").value;
  customCmd = v.trim() === formatArgs(buildArgs(settings)) ? null : v;
  refresh(); save();
});
$("cmd-reset").addEventListener("click", () => { customCmd = null; showSettings(); save(); $("cmd").focus(); });

for (const b of document.querySelectorAll("[data-preset]")) {
  b.addEventListener("click", () => { settings = { ...PRESETS[b.dataset.preset] }; customCmd = null; showSettings(); save(); });
}

function settingsMessage(text, error = false) {
  $("settings-status").textContent = text;
  $("settings-status").classList.toggle("error", error);
}
$("defaults").addEventListener("click", () => {
  settings = { ...DEFAULTS }; customCmd = null; showSettings(); save();
  settingsMessage("Default settings restored.");
});
$("settings-export").addEventListener("click", () => {
  saveBlob(new Blob([exportSettings(settings, customCmd)], { type: "application/json" }), "pdf-cropping-settings.json");
  settingsMessage("Settings saved to pdf-cropping-settings.json.");
});
$("settings-import").addEventListener("click", () => $("settings-file").click());
$("settings-file").addEventListener("change", async (e) => {
  const f = e.target.files[0]; e.target.value = "";
  if (!f) return;
  try {
    if (f.size > 65536) throw new Error("This file doesn't contain settings saved from this page.");
    ({ settings, customCmd } = importSettings(await f.text()));
    showSettings(); save();
    settingsMessage(`Settings loaded from ${f.name}.`);
  } catch (err) {
    settingsMessage(`${err.message} Your settings were not changed.`, true);
  }
});

/** Віддає файл на завантаження без постійного посилання. */
function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = el("a", { href: url, download: filename });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// ---------------------------------------------------------------- воркер
class Cropper {
  #worker = null; #ready = null; #jobs = 0; #next = 1; #pending = new Map();
  #start() {
    const w = new Worker("worker.mjs", { type: "module" });
    this.#jobs = 0;
    this.#ready = new Promise((resolve, reject) => {
      w.onmessage = ({ data }) => {
        if (data.ready) return resolve();
        const job = this.#pending.get(data.id);
        if (!job) return;
        if (data.progress) return job.onProgress?.(data.progress);
        this.#pending.delete(data.id); job.resolve(data);
      };
      w.onerror = (e) => {
        e.preventDefault?.();
        reject(new Error(e.message || "The cropping engine failed to start."));
        this.#fail(e.message || "The cropping engine stopped unexpectedly.");
      };
    });
    this.#worker = w;
  }
  #fail(message) {
    for (const job of this.#pending.values()) job.resolve({ done: true, exitCode: "exception", error: message, warnings: [] });
    this.#pending.clear();
    this.#worker?.terminate(); this.#worker = null;
  }
  /** Надсилає завдання воркеру; transfer — буфери, які передаються без копіювання. */
  async run(message, transfer, onProgress) {
    if (!this.#worker || (this.#jobs >= RESTART_EVERY && !this.#pending.size)) { this.#worker?.terminate(); this.#start(); }
    await this.#ready;
    this.#jobs++;
    const id = this.#next++;
    return new Promise((resolve) => {
      this.#pending.set(id, { resolve, onProgress });
      this.#worker.postMessage({ ...message, id }, transfer);
    });
  }
}
const cropper = new Cropper();

// ---------------------------------------------------------------- файли
const rows = [];                          // усі рядки списку в порядку додавання
const queue = [];
let busy = false;
let notice = "";                          // повідомлення про відкинуті файли

function addFiles(files) {
  const pdfs = [...files].filter(f => f.type === "application/pdf" || /\.pdf$/i.test(f.name) || f.type === "");
  for (const file of pdfs) { const row = makeRow(file); rows.push(row); queue.push(row); }
  notice = files.length && !pdfs.length ? "Only PDF files can be cropped." : "";
  refreshFiles();
  pump();
}

function makeRow(file) {
  const row = { file, state: "waiting", key: null, pages: null, result: null, urls: new Set(), preview: null, download: null };
  row.name = el("span", { className: "name", textContent: file.name });
  row.meta = el("span", { className: "meta", textContent: fmtBytes(file.size) });
  row.status = el("span", { className: "status", textContent: "Waiting" });
  row.action = el("span", { className: "action" });
  row.li = el("li", {}, el("span", { className: "file" }, row.name, row.meta, row.status), row.action);
  $("results").append(row.li);
  setActions(row);
  return row;
}

/** Кнопки рядка залежно від стану. */
function setActions(row, retry = false) {
  const list = [];
  if (row.state === "done") {
    if (row.preview) list.push(row.preview.toggle);
    if (row.download) list.push(row.download);
    list.push(button("Crop again", () => requeue([row])));
  } else if (row.state === "failed" && retry) {
    list.push(button("Try again", () => requeue([row]), { className: "retry" }));
  }
  if (row.state !== "working") {
    const b = button("Remove", () => removeRow(row), { className: "remove" });
    b.setAttribute("aria-label", `Remove ${row.file.name} from the list`);
    list.push(b);
  }
  row.action.replaceChildren(...list);
}

function requeue(list) {
  for (const row of list) {
    if (row.state === "waiting" || row.state === "working") continue;
    reset(row);
    row.state = "waiting"; row.li.className = ""; row.status.textContent = "Waiting";
    setActions(row);
    queue.push(row);
  }
  refreshFiles();
  pump();
}

/** Забирає результат і перегляд рядка (перед повторним обрізанням або видаленням). */
function reset(row) {
  for (const u of row.urls) URL.revokeObjectURL(u);
  row.urls.clear();
  row.preview?.box.remove();
  row.preview = null; row.result = null; row.download = null;
  row.meta.textContent = fmtBytes(row.file.size);
}

function removeRow(row) {
  if (row.state === "working") return;
  reset(row);
  const qi = queue.indexOf(row); if (qi >= 0) queue.splice(qi, 1);
  rows.splice(rows.indexOf(row), 1);
  row.li.remove();
  refreshFiles();
}

async function pump() {
  if (busy) return;
  busy = true;
  while (queue.length) await process(queue.shift());
  busy = false;
  refreshFiles();
}

async function process(row) {
  const { file, li, status } = row;
  row.state = "working"; li.className = "working";
  setActions(row);
  refreshFiles();
  if (file.size > MAX_BYTES) return fail(row, "Files larger than 1 GB can't be cropped in a browser.");
  const problem = validate();
  if (problem === "options") return fail(row, "Not cropped: fix the command-line options in the settings, then try again.", true);
  if (problem === "settings") return fail(row, "Not cropped: fix the settings marked in red, then try again.", true);

  const password = $("password").value;
  const argv = currentArgv();
  row.key = formatArgs(argv);
  const bar = el("progress");
  status.textContent = "Reading the file…";
  li.append(bar);
  let r;
  try {
    const bytes = await file.arrayBuffer();
    status.textContent = "Cropping…";
    r = await cropper.run({ bytes, argv: withPassword(argv, password), name: file.name }, [bytes], ({ page, pages }) => {
      bar.max = pages; bar.value = page; row.pages = pages;
      status.textContent = `Finding the content on page ${page} of ${pages}…`;
    });
  } catch (e) {
    r = { exitCode: "exception", error: e.message, warnings: [] };
  }
  bar.remove();

  if (r.output) {
    const blob = new Blob([r.output], { type: "application/pdf" });
    addPreview(row, blob, password);
    done(row, `Cropped in ${(r.ms / 1000).toFixed(1)} s.` + notes(r), blob, r.outputName, "Download", r.crc);
    row.meta.textContent = `${row.pages ? `${row.pages} ${row.pages === 1 ? "page" : "pages"}, ` : ""}${fmtBytes(file.size)} → ${fmtBytes(blob.size)}`;
  } else if (r.cropDataText != null) {
    const bytes = new TextEncoder().encode(r.cropDataText);
    done(row, "Crop data written." + notes(r), new Blob([bytes], { type: "text/plain" }),
         file.name.replace(/\.pdf$/i, "") + "_cropdata.txt", "Download data", crc32(bytes));
  } else if (r.reason === "password") {
    fail(row, password
      ? "The password is not correct for this file. Check it above and try again."
      : "This PDF is protected. Enter its password above, then try again.", true);
  } else if (r.exitCode === 0) {
    row.state = "done"; li.className = "";
    status.textContent = "Finished; these options don't produce a file." + notes(r);
    setActions(row);
  } else if (r.exitCode === 2) {
    fail(row, `Not cropped: ${String(r.error).replace(/^.*?error: /s, "")}`, true);
  } else if (r.exitCode === "exception" && /^(ZeroDivision|Index|Value|Assertion|Overflow|Type|Key)Error\b/.test(r.error ?? "")) {
    // винятки самого алгоритму pdfCropMargins: залежать від налаштувань, а не від файлу
    const why = /^IndexError/.test(r.error) && argv.includes("-e")
      ? "odd and even pages can't be cropped separately in a document with one page."
      : "pdfCropMargins stops with an error on this file with these settings.";
    fail(row, `Not cropped: ${why} Change the settings and try again. (Details: ${firstLine(r.error)})`, true);
  } else if (r.exitCode === "exception" || /could not read the document|Not a PDF/.test(r.error ?? "")) {
    const detail = r.exitCode === "exception" && r.error ? ` (Details: ${firstLine(r.error)})` : "";
    fail(row, `This file could not be read. It may be damaged or not a PDF.${detail}`);
  } else {
    fail(row, `Not cropped: ${firstLine(r.error)}`, true);   // помилки в значеннях опцій
  }
  refreshFiles();
}

const firstLine = (s) => (s ? String(s).split("\n")[0] : "");
const notes = (r) => (r.warnings?.length ? ` Note: ${r.warnings[0]}` : "");

function done(row, text, blob, filename, label, crc) {
  row.state = "done"; row.li.className = "done";
  row.status.textContent = text;
  const url = URL.createObjectURL(blob); row.urls.add(url);
  row.download = el("a", { href: url, download: filename, className: "download", textContent: label });
  row.download.setAttribute("aria-label", `${label} ${filename}`);
  row.result = { name: filename, data: blob, size: blob.size, crc };
  setActions(row);
}

function fail(row, text, retry = false) {
  row.state = "failed"; row.li.className = "failed";
  row.status.textContent = text;
  setActions(row, retry);
  refreshFiles();
}

/** Панель інструментів, підсумок і позначки «обрізано з іншими налаштуваннями». */
function refreshFiles() {
  const key = currentKey();
  const count = (s) => rows.filter(r => r.state === s).length;
  const results = rows.filter(r => r.result);
  let stale = 0;
  for (const r of rows) {
    const old = r.state === "done" && r.key !== null && r.key !== key;
    r.li.classList.toggle("stale", old);
    if (old) stale++;
  }
  $("work").classList.toggle("has-files", rows.length > 0);
  $("clear").disabled = !rows.some(r => r.state !== "working");
  $("recrop").disabled = !rows.some(r => r.state === "done" || r.state === "failed");
  $("recrop").classList.toggle("primary", stale > 0);
  $("zip").disabled = results.length < 2;
  $("zip-label").textContent = results.length >= 2 ? `Download all as ZIP (${results.length} files)` : "Download all as ZIP";
  if (!rows.length) { $("summary").textContent = notice; return; }
  const parts = [];
  if (count("done")) parts.push(`${count("done")} cropped`);
  if (count("failed")) parts.push(`${count("failed")} not cropped`);
  if (count("waiting") + count("working")) parts.push(`${count("waiting") + count("working")} in progress`);
  let text = `${rows.length} ${rows.length === 1 ? "file" : "files"}: ${parts.join(", ")}.`;
  if (stale) text += ` The settings changed after ${stale === 1 ? "1 file was" : `${stale} files were`} cropped. Crop all again to apply them.`;
  if (notice) text += ` ${notice}`;
  $("summary").textContent = text;
}

$("add").addEventListener("click", () => $("file").click());
$("recrop").addEventListener("click", () => requeue(rows));
$("file").addEventListener("change", (e) => { addFiles(e.target.files); e.target.value = ""; });
$("clear").addEventListener("click", () => {
  for (const row of [...rows]) if (row.state !== "working") removeRow(row);
  notice = ""; $("zip-status").textContent = "";
  refreshFiles();
});
$("zip").addEventListener("click", () => {
  try {
    saveBlob(makeZip(rows.filter(r => r.result).map(r => r.result)), "cropped-pdfs.zip");
    $("zip-status").textContent = "";
  } catch {
    $("zip-status").textContent = "These files are too large to put in one ZIP (4 GB at most). Download them one by one.";
  }
});

// перетягування: на все вікно (щоб браузер не відкрив PDF замість сторінки)
const drop = $("drop");
for (const t of ["dragenter", "dragover"]) window.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); });
for (const t of ["dragleave", "drop"]) window.addEventListener(t, (e) => {
  e.preventDefault();
  if (t === "drop" || e.relatedTarget === null) drop.classList.remove("over");
});
window.addEventListener("drop", (e) => { if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files); });

// ---------------------------------------------------------------- перегляд сторінок
let previews = 0;

function addPreview(row, output, password) {
  const box = el("div", { className: "preview", id: `preview-${++previews}`, hidden: true });
  let loaded = false;
  const toggle = button("Show pages", () => {
    const open = box.hidden;
    box.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    toggle.textContent = open ? "Hide pages" : "Show pages";
    if (open && !loaded) {
      loaded = true;
      box.append(el("p", { className: "hint", textContent: "The shaded part of each page is cut off. The dashed line is the new edge." }));
      const thumbs = el("div", { className: "thumbs" });
      box.append(thumbs);
      loadPages(row, output, password, box, thumbs, 0);
    }
  });
  toggle.setAttribute("aria-expanded", "false");
  toggle.setAttribute("aria-controls", box.id);
  row.li.append(box);
  row.preview = { box, toggle };
}

async function loadPages(row, output, password, box, thumbs, from) {
  const wait = el("p", { className: "hint", textContent: "Drawing pages…" });
  box.append(wait);
  const [input, out] = await Promise.all([row.file.arrayBuffer(), output.arrayBuffer()]);
  const r = await cropper.run({ preview: true, input, output: out, password, from, count: PREVIEW_BATCH, size: PREVIEW_SIZE },
                              [input, out]);
  wait.remove();
  if (!box.isConnected) return;                       // рядок видалено або обрізано наново
  if (r.error) { box.append(el("p", { className: "hint error", textContent: "These pages can't be shown here." })); return; }
  for (const p of r.pages) thumbs.append(thumbnail(row, p));
  const next = from + r.pages.length;
  if (next < r.total) {
    const more = button(`Show more pages (${next} of ${r.total} shown)`, () => {
      more.remove(); loadPages(row, output, password, box, thumbs, next);
    }, { className: "more" });
    box.append(more);
  }
}

function thumbnail(row, { index, png, image: [ix, iy, iw, ih], cut, scale }) {
  const url = URL.createObjectURL(new Blob([png], { type: "image/png" })); row.urls.add(url);
  const svgEl = (name, attrs) => {
    const e = document.createElementNS(SVG, name);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  };
  const [cx0, cy0, cx1, cy1] = cut;
  // видно і рамку, що виходить за межі сторінки (від'ємні поля, форма сторінки)
  const vx0 = Math.min(ix, cx0), vy0 = Math.min(iy, cy0), vx1 = Math.max(ix + iw, cx1), vy1 = Math.max(iy + ih, cy1);
  const pad = 4;
  const svg = svgEl("svg", { viewBox: `${vx0 - pad} ${vy0 - pad} ${vx1 - vx0 + 2 * pad} ${vy1 - vy0 + 2 * pad}`, "aria-hidden": "true" });
  const hx0 = Math.max(ix, cx0), hy0 = Math.max(iy, cy0), hx1 = Math.min(ix + iw, cx1), hy1 = Math.min(iy + ih, cy1);
  const hole = hx1 > hx0 && hy1 > hy0 ? `M${hx0} ${hy0}V${hy1}H${hx1}V${hy0}Z` : "";
  svg.append(
    svgEl("image", { href: url, x: ix, y: iy, width: iw, height: ih }),
    svgEl("path", { class: "shade", "fill-rule": "evenodd", d: `M${ix} ${iy}H${ix + iw}V${iy + ih}H${ix}Z${hole}` }),
    svgEl("rect", { class: "edge-under", x: cx0, y: cy0, width: cx1 - cx0, height: cy1 - cy0 }),
    svgEl("rect", { class: "edge", x: cx0, y: cy0, width: cx1 - cx0, height: cy1 - cy0 }),
  );
  const pt = (v) => Math.round(v / scale);
  const size = `${pt(cx1 - cx0)} × ${pt(cy1 - cy0)} pt, was ${pt(iw)} × ${pt(ih)}`;
  return el("figure", {}, svg,
    el("figcaption", {}, el("span", { textContent: `Page ${index + 1}` }), el("span", { className: "size", textContent: size })));
}

// ---------------------------------------------------------------- старт
showSettings();

// ---------------------------------------------------------------- офлайн (service worker)
// Новий воркер чекає, поки користувач сам перезавантажить сторінку: інакше сторінка старої
// версії могла б підвантажити модулі нової посеред роботи.
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").then((reg) => {
    const offerUpdate = (sw) => {
      $("update").hidden = false;
      $("update-reload").onclick = () => {
        if (busy || queue.length) { $("update-text").textContent = "Reload when the files have finished."; return; }
        navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), { once: true });
        sw.postMessage("skip-waiting");
      };
    };
    if (reg.waiting && navigator.serviceWorker.controller) offerUpdate(reg.waiting);
    reg.addEventListener("updatefound", () => {
      const sw = reg.installing;
      sw?.addEventListener("statechange", () => {
        if (sw.state === "installed" && navigator.serviceWorker.controller) offerUpdate(sw);
      });
    });
  }).catch(() => { /* без офлайну сторінка однаково працює */ });
  navigator.serviceWorker.ready.then(() => { $("offline").hidden = false; });
}

// для автоматичних тестів
window.__pdfCropping = { get busy() { return busy || queue.length > 0; } };
