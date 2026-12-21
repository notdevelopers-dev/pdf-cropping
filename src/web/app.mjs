// SPDX-License-Identifier: AGPL-3.0-or-later
// Інтерфейс: налаштування, черга файлів, перегляд сторінок, ZIP, файл налаштувань, офлайн.
import { SCHEMA, DEFAULTS, PRESETS, PAGE_ONLY, matchPreset, normalizeSettings, validateSettings, buildArgs, splitArgs,
         formatArgs, fmtBytes, exportSettings, importSettings } from "./options.mjs";
import { parseArgs, ArgError } from "./pdfcropmargins/argparse.mjs";
import { crc32, makeZip } from "./zip.mjs";

const $ = (id) => document.getElementById(id);
const MAX_BYTES = 1024 ** 3;              // WASM має 4 ГБ на вхід, вихід і рендер разом
const RESTART_EVERY = 25;                 // свіжий воркер = звільнена пам'ять WASM
const STORE = "pdf-cropping:v1";
const PREVIEW_BATCH = 12;                 // сторінок за раз у попередньому перегляді
const PREVIEW_SIZE = 420;                 // довша сторона мініатюри, px
const SVG = "http://www.w3.org/2000/svg";
const STALL_MS = 60_000;                  // без поступу стільки часу — підказати, що можна скасувати
const APP_VERSION = document.querySelector('meta[name="app-version"]')?.content ?? "dev";

// Trusted Types (див. CSP): скриптами можуть бути лише ці два файли сайту.
const policy = globalThis.trustedTypes?.createPolicy("app", {
  createScriptURL: (url) => { if (url === "worker.mjs" || url === "sw.js") return url; throw new TypeError(`Blocked script URL ${url}`); },
});
const scriptURL = (url) => (policy ? policy.createScriptURL(url) : url);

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
    placeTip(field);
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
/** Підказка під полем, а якщо внизу панелі для неї немає місця — над ним. */
function placeTip(field) {
  const tip = field.querySelector(":scope > .tip");
  if (!tip) return;
  const box = $("settings").getBoundingClientRect(), f = field.getBoundingClientRect();
  const bottom = Math.min(box.bottom, window.innerHeight), top = Math.max(box.top, 0);
  field.classList.toggle("tip-up", f.bottom + tip.offsetHeight + 4 > bottom && f.top - tip.offsetHeight - 4 >= top);
}
for (const f of document.querySelectorAll("#settings .field")) {
  for (const t of ["mouseenter", "focusin"]) f.addEventListener(t, () => placeTip(f));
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
    if (PAGE_ONLY.includes(k)) continue;                     // не опція: діє і з власними опціями, і при відновленні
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
  for (const row of rows) nameResult(row);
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
  b.addEventListener("click", () => {
    const keep = Object.fromEntries(PAGE_ONLY.map(k => [k, settings[k]]));   // набір не чіпає налаштувань сторінки
    settings = { ...PRESETS[b.dataset.preset], ...keep }; customCmd = null; showSettings(); save();
  });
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
  saveBlob(new Blob([exportSettings(settings, customCmd)], { type: "application/json" }), "pdf-cropping-settings.json", "settings");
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

/** Віддає файл на завантаження. Посилання живе до наступного файлу того ж роду: таймер міг би
 *  забрати його, поки браузер (напр. Safari) ще питає, куди зберегти. */
const savedUrls = new Map();
function saveBlob(blob, filename, kind) {
  if (savedUrls.has(kind)) URL.revokeObjectURL(savedUrls.get(kind));
  const url = URL.createObjectURL(blob);
  savedUrls.set(kind, url);
  const a = el("a", { href: url, download: filename });
  document.body.append(a); a.click(); a.remove();
}

// ---------------------------------------------------------------- воркер
/**
 * Воркер з рушієм обрізання. Відповідь завдання — те, що надіслав воркер, або одна з
 * позначок exitCode: "engine" (воркер не запустився чи впав), "cancelled" (скасовано),
 * "outdated" (сайт оновили в іншій вкладці, а нового воркера ця сторінка вже не запускає).
 */
class Cropper {
  #worker = null; #ready = null; #jobs = 0; #next = 1; #pending = new Map(); #recycle = false;
  /** Сайт оновлено в іншій вкладці: модулі старої версії вже не в кеші, тож новий воркер
   *  завантажив би код нової версії до сторінки старої. Поточний воркер працює далі. */
  outdated = false;
  #start() {
    const w = new Worker(scriptURL("worker.mjs"), { type: "module" });
    this.#jobs = 0; this.#recycle = false;
    this.#ready = new Promise((resolve, reject) => {
      w.onmessage = ({ data }) => {
        if (data.ready) return resolve();
        const job = this.#pending.get(data.id);
        if (!job) return;
        if (data.progress) return job.onProgress?.(data.progress);
        this.#pending.delete(data.id); job.resolve(data);
        // після винятку пам'ять WASM може бути в поганому стані: наступне завдання — у свіжому воркері
        if (data.exitCode === "exception") this.#recycle = true;
      };
      const broken = (e) => { e.preventDefault?.(); reject(new Error("engine")); this.#stop(w, "engine"); };
      w.onerror = broken;
      w.onmessageerror = broken;
    });
    this.#ready.catch(() => {});
    this.#worker = w;
  }
  /** Зупиняє воркер; завдання, що ще чекали на нього, отримують позначку exitCode. */
  #stop(w, exitCode) {
    if (w !== this.#worker) return;
    const jobs = [...this.#pending.values()];
    this.#pending.clear();
    w.terminate(); this.#worker = null;
    for (const job of jobs) job.resolve({ done: true, exitCode, warnings: [] });
  }
  /**
   * Надсилає завдання воркеру; transfer — буфери, які передаються без копіювання.
   * signal скасовує завдання: воркер зупиняється (інакше WASM не перервати).
   */
  run(message, transfer, { onProgress, signal } = {}) {
    if (signal?.aborted) return Promise.resolve({ done: true, exitCode: "cancelled" });
    const restart = !this.#worker || ((this.#jobs >= RESTART_EVERY || this.#recycle) && !this.#pending.size);
    if (restart && this.outdated && !this.#worker) return Promise.resolve({ done: true, exitCode: "outdated" });
    if (restart && !this.outdated) { this.#worker?.terminate(); this.#worker = null; this.#start(); }
    // Завдання реєструється одразу, ще до готовності воркера: так інший виклик run не
    // перезапустить воркер під ним, а повідомлення піде саме тому воркеру, що його чекає.
    const w = this.#worker, id = this.#next++;
    this.#jobs++;
    return new Promise((resolve) => {
      const job = { onProgress, resolve: (data) => { signal?.removeEventListener("abort", cancel); resolve(data); } };
      const cancel = () => {
        if (this.#pending.get(id) !== job) return;
        this.#pending.delete(id);
        job.resolve({ done: true, exitCode: "cancelled" });
        this.#stop(w, "engine");                     // інші завдання цього воркера (перегляд) теж зупинено
      };
      signal?.addEventListener("abort", cancel, { once: true });
      this.#pending.set(id, job);
      this.#ready.then(() => { if (this.#pending.get(id) === job) w.postMessage({ ...message, id }, transfer); }, () => {});
    });
  }
}
const cropper = new Cropper();

// ---------------------------------------------------------------- файли
const rows = [];                          // усі рядки списку в порядку додавання
const queue = [];
let busy = false;
let notice = "";                          // повідомлення про відкинуті файли

/** Додає файли до черги. skipped — скільки перетягнутих елементів уже відкинуто (теки). */
function addFiles(files, skipped = 0) {
  const all = [...files];
  const pdfs = all.filter(f => f.type === "application/pdf" || /\.pdf$/i.test(f.name) || f.type === "");
  for (const file of pdfs) { const row = makeRow(file); rows.push(row); queue.push(row); }
  const total = all.length + skipped, left = total - pdfs.length;
  notice = !left ? "" : !pdfs.length ? "Only PDF files can be cropped."
    : `${left} of ${total} items ${left === 1 ? "was" : "were"} skipped: only PDF files can be cropped.`;
  if (notice) announce(notice);
  refreshFiles();
  pump();
}

function makeRow(file) {
  const row = { file, state: "waiting", key: null, pages: null, result: null, urls: new Set(), preview: null, download: null };
  row.name = el("span", { className: "name", textContent: file.name });
  row.meta = el("span", { className: "meta", textContent: fmtBytes(file.size) });
  row.status = el("span", { className: "status", textContent: "Waiting" });
  row.action = el("span", { className: "action" });
  row.li = el("li", { tabIndex: -1 }, el("span", { className: "file" }, row.name, row.meta, row.status), row.action);
  $("results").append(row.li);
  setActions(row);
  return row;
}

/** Кнопка з видимим текстом і доступною назвою, що містить ім'я файлу (у довгому списку
 *  «Crop again» без імені не відрізнити). */
const rowButton = (row, text, label, onClick, props) => {
  const b = button(text, onClick, props);
  b.setAttribute("aria-label", label);
  return b;
};

/** Кнопки рядка залежно від стану. Якщо фокус був на кнопці рядка, він лишається в рядку. */
function setActions(row, retry = false) {
  const name = row.file.name, list = [];
  if (row.state === "done") {
    if (row.preview) list.push(row.preview.toggle);
    if (row.download) list.push(row.download);
    list.push(rowButton(row, "Crop again", `Crop again: ${name}`, () => requeue([row])));
  } else if (row.state === "failed" && retry) {
    list.push(rowButton(row, "Try again", `Try again: ${name}`, () => requeue([row]), { className: "retry" }));
  }
  if (row.state === "working") {
    list.push(rowButton(row, "Cancel", `Cancel ${name}`, () => row.abort?.abort(), { className: "remove" }));
  } else {
    list.push(rowButton(row, "Remove", `Remove ${name} from the list`, () => removeRow(row), { className: "remove" }));
  }
  const refocus = row.action.contains(document.activeElement);
  row.action.replaceChildren(...list);
  if (refocus) (list[0] ?? row.li).focus();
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
  row.preview = null; row.result = null; row.download = null; row.cropName = null;
  row.meta.textContent = fmtBytes(row.file.size);
}

function removeRow(row) {
  if (row.state === "working") return;
  const i = rows.indexOf(row);
  // фокус — на ту саму дію в сусідньому рядку (або на «Add PDFs», якщо список спорожнів)
  const next = row.li.contains(document.activeElement) ? (rows[i + 1] ?? rows[i - 1]) : undefined;
  reset(row);
  const qi = queue.indexOf(row); if (qi >= 0) queue.splice(qi, 1);
  rows.splice(i, 1);
  row.li.remove();
  if (next) (next.action.querySelector(".remove") ?? next.li).focus();
  else if (next === undefined && !rows.length && document.activeElement === document.body) $("add").focus();
  refreshFiles();
}

async function pump() {
  if (busy) return;
  busy = true;
  while (queue.length) await process(queue.shift());
  busy = false;
  refreshFiles();
  if (rows.length) announce(`All files finished. ${summaryText()}`);
  if (updateWhenDone) applyUpdate?.();
}

async function process(row) {
  const { file, li, status } = row;
  row.state = "working"; li.className = "working";
  row.abort = new AbortController();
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
  bar.setAttribute("aria-label", `Cropping ${file.name}`);
  status.textContent = "Reading the file…";
  li.append(bar);
  let r, lastProgress = Date.now(), page = 0;
  const stall = setInterval(() => {
    if (Date.now() - lastProgress > STALL_MS)
      status.textContent = `Still working${page ? ` on page ${page + 1}` : ""}… This file is taking a long time; you can cancel it.`;
  }, 5000);
  try {
    const bytes = await file.arrayBuffer();
    status.textContent = "Cropping…";
    r = await cropper.run({ bytes, argv, name: file.name, password }, [bytes], {
      signal: row.abort.signal,
      onProgress: ({ page: p, pages }) => {
        bar.max = pages; bar.value = p; row.pages = pages; page = p; lastProgress = Date.now();
        status.textContent = `Finding the content on page ${p} of ${pages}…`;
      },
    });
  } catch (e) {
    r = { exitCode: "exception", error: e.message, warnings: [] };
  }
  clearInterval(stall);
  bar.remove();
  row.abort = null;

  if (r.output) {
    const blob = new Blob([r.output], { type: "application/pdf" });
    addPreview(row, blob, password);
    // -o "" у власних опціях дає порожнє ім'я: тоді — звичайне ім'я результату
    row.cropName = r.outputName || file.name.replace(/(\.pdf)?$/i, "_cropped.pdf");
    row.namedByOption = outfileGiven(argv);
    done(row, `Cropped in ${(r.ms / 1000).toFixed(1)} s.` + notes(r), blob, pdfName(row), "Download", r.crc);
    row.meta.textContent = `${row.pages ? `${row.pages} ${row.pages === 1 ? "page" : "pages"}, ` : ""}${fmtBytes(file.size)} → ${fmtBytes(blob.size)}`;
  } else if (r.cropDataText != null) {
    const bytes = new TextEncoder().encode(r.cropDataText);
    done(row, "Crop data written." + notes(r), new Blob([bytes], { type: "text/plain" }),
         file.name.replace(/\.pdf$/i, "") + "_cropdata.txt", "Download data", crc32(bytes));
  } else if (r.exitCode === "cancelled") {
    fail(row, "Cancelled.", true);
  } else if (r.exitCode === "outdated") {
    fail(row, "Not cropped: this page was updated in another tab. Reload the page to crop more files.");
  } else if (r.exitCode === "engine") {
    fail(row, "The cropping engine stopped unexpectedly. Try again; if it happens again, reload the page.", true);
  } else if (r.exitCode === "exception" && MEMORY_ERROR.test(r.error ?? "")) {
    fail(row, "Not cropped: the browser ran out of memory for this file. Close other tabs and try again, or try a smaller file.", true);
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

const MEMORY_ERROR = /malloc|out of memory|allocation failed|Cannot enlarge memory|memory access out of bounds|Overly large image/i;
const firstLine = (s) => (s ? String(s).split("\n")[0] : "");
const notes = (r) => (r.warnings?.length ? ` Note: ${r.warnings[0]}` : "");

/** Чи задано ім'я результату опцією -o (тоді воно головніше за «Keep the original file name»). */
function outfileGiven(argv) {
  try { return parseArgs(["file.pdf", ...argv]).args.outfile?.length > 0; } catch { return false; }
}
/** Ім'я обрізаного PDF: як дав pdfCropMargins або, якщо так вибрано, як в оригіналу. */
function pdfName(row) {
  if (!settings.keepName || row.namedByOption) return row.cropName;
  return /\.pdf$/i.test(row.file.name) ? row.file.name : `${row.file.name}.pdf`;
}
/** Перейменовує готовий результат, коли змінюється «Keep the original file name». */
function nameResult(row) {
  if (!row.cropName || !row.result || !row.download) return;
  const name = pdfName(row);
  if (name === row.result.name) return;
  row.result.name = name;
  row.download.download = name;
  row.download.setAttribute("aria-label", `Download ${name}`);
}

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
  announce(`${row.file.name}: ${text}`);
  refreshFiles();
}

/** Коротке повідомлення для програм читання з екрана (список файлів сам по собі не озвучується). */
let announcing = [];
function announce(text) {
  // повідомлення одного кадру (напр. «скасовано» і підсумок черги) озвучуються разом, а не перекривають одне одне
  if (!announcing.length) {
    $("announce").textContent = "";
    requestAnimationFrame(() => { $("announce").textContent = announcing.join(" "); announcing = []; });
  }
  announcing.push(text);
}

/** Панель інструментів, підсумок і позначки «обрізано з іншими налаштуваннями». */
function refreshFiles() {
  const key = currentKey();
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
  if (!stale) $("zip-confirm").hidden = true;
  if (!rows.length) { $("summary").textContent = notice; return; }
  let text = summaryText();
  if (stale) text += ` The settings changed after ${stale === 1 ? "1 file was" : `${stale} files were`} cropped. Crop all again to apply them.`;
  if (notice) text += ` ${notice}`;
  $("summary").textContent = text;
}
function summaryText() {
  const count = (s) => rows.filter(r => r.state === s).length;
  const parts = [];
  if (count("done")) parts.push(`${count("done")} cropped`);
  if (count("failed")) parts.push(`${count("failed")} not cropped`);
  if (count("waiting") + count("working")) parts.push(`${count("waiting") + count("working")} in progress`);
  return `${rows.length} ${rows.length === 1 ? "file" : "files"}: ${parts.join(", ")}.`;
}

$("add").addEventListener("click", () => $("file").click());
$("recrop").addEventListener("click", () => requeue(rows));
$("file").addEventListener("change", (e) => { addFiles(e.target.files); e.target.value = ""; });
$("clear").addEventListener("click", () => {
  for (const row of [...rows]) if (row.state !== "working") removeRow(row);
  notice = ""; $("zip-status").textContent = "";
  refreshFiles();
  if ($("clear").disabled) $("add").focus();             // кнопка стала недоступною: фокус не губимо
});
function downloadZip() {
  $("zip-confirm").hidden = true;
  try {
    saveBlob(makeZip(rows.filter(r => r.result).map(r => r.result)), "cropped-pdfs.zip", "zip");
    $("zip-status").textContent = "";
  } catch {
    $("zip-status").textContent = "These files are too large to put in one ZIP (4 GB at most). Download them one by one.";
  }
}
$("zip").addEventListener("click", () => {
  // у ZIP потрапили б результати зі старими налаштуваннями: спершу спитати
  const stale = rows.filter(r => r.result && r.li.classList.contains("stale")).length;
  if (!stale) return downloadZip();
  $("zip-confirm-text").textContent = `${stale === 1 ? "1 file was" : `${stale} files were`} cropped with older settings.`;
  $("zip-confirm").hidden = false;
  $("zip-anyway").focus();
});
$("zip-anyway").addEventListener("click", () => { downloadZip(); $("zip").focus(); });
$("zip-recrop").addEventListener("click", () => { $("zip-confirm").hidden = true; requeue(rows); $("recrop").focus(); });

// перетягування: на все вікно (щоб браузер не відкрив PDF замість сторінки)
const drop = $("drop");
for (const t of ["dragenter", "dragover"]) window.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); });
for (const t of ["dragleave", "drop"]) window.addEventListener(t, (e) => {
  e.preventDefault();
  if (t === "drop" || e.relatedTarget === null) drop.classList.remove("over");
});
window.addEventListener("drop", (e) => {
  const dt = e.dataTransfer;
  if (!dt?.files?.length) return;
  // теки теж приходять як «файли» без типу: відкидаємо їх одразу, а не як пошкоджені PDF
  const items = [...(dt.items ?? [])].filter(it => it.kind === "file");
  if (!items.length || !items[0].webkitGetAsEntry) return addFiles(dt.files);
  const files = [];
  let folders = 0;
  for (const it of items) {
    if (it.webkitGetAsEntry()?.isDirectory) folders++;
    else { const f = it.getAsFile(); if (f) files.push(f); }
  }
  addFiles(files, folders);
});

// ---------------------------------------------------------------- перегляд сторінок
let previews = 0;

function addPreview(row, output, password) {
  const box = el("div", { className: "preview", id: `preview-${++previews}`, hidden: true });
  let loaded = false;
  const toggle = rowButton(row, "Show pages", `Show pages of ${row.file.name}`, () => {
    const open = box.hidden;
    box.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    toggle.textContent = open ? "Hide pages" : "Show pages";
    toggle.setAttribute("aria-label", `${open ? "Hide" : "Show"} pages of ${row.file.name}`);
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

async function loadPages(row, output, password, box, thumbs, from, focusFirst = false) {
  const wait = el("p", { className: "hint", textContent: "Drawing pages…" });
  box.append(wait);
  let r;
  try {
    const [input, out] = await Promise.all([row.file.arrayBuffer(), output.arrayBuffer()]);
    r = await cropper.run({ preview: true, input, output: out, password, from, count: PREVIEW_BATCH, size: PREVIEW_SIZE },
                          [input, out]);
  } catch {
    r = { error: "read" };                              // файл на диску змінився або зник
  }
  wait.remove();
  if (!box.isConnected) return;                         // рядок видалено або обрізано наново
  if (!r.pages) {
    // воркер зупинено (скасування іншого файлу, збій) — можна спробувати ще; інакше сторінок не показати
    const again = r.exitCode === "engine" || r.exitCode === "cancelled";
    const msg = el("p", { className: "hint error", textContent: again ? "Drawing the pages stopped." : "These pages can't be shown here." });
    box.append(msg);
    if (again) {
      const retry = button("Try again", () => { msg.remove(); retry.remove(); loadPages(row, output, password, box, thumbs, from, true); },
                           { className: "more" });
      box.append(retry);
      if (focusFirst) retry.focus();
    }
    return;
  }
  const figs = r.pages.map(p => thumbnail(row, p));
  thumbs.append(...figs);
  if (focusFirst && figs[0]) figs[0].focus();           // «Show more» зникла: фокус на першу нову сторінку
  const next = from + r.pages.length;
  if (next < r.total) {
    const more = button(`Show more pages (${next} of ${r.total} shown)`, () => {
      more.remove(); loadPages(row, output, password, box, thumbs, next, true);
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
  return el("figure", { tabIndex: -1 }, svg,
    el("figcaption", {}, el("span", { textContent: `Page ${index + 1}` }), el("span", { className: "size", textContent: size })));
}

// ---------------------------------------------------------------- старт
showSettings();

// ---------------------------------------------------------------- офлайн (service worker)
// Новий воркер чекає, поки користувач сам перезавантажить сторінку: інакше сторінка старої
// версії могла б підвантажити модулі нової посеред роботи. Якщо оновлення застосували в іншій
// вкладці, ця вкладка дізнається про це з controllerchange і теж пропонує перезавантаження.
let applyUpdate = null, updateWhenDone = false, reloading = false;
function offerUpdate(text, apply) {
  applyUpdate = apply;
  $("update-text").textContent = text;
  $("update").hidden = false;
  $("update-reload").onclick = () => {
    if (busy || queue.length) {
      updateWhenDone = true;
      $("update-text").textContent = "The page will reload when the files have finished.";
      return;
    }
    apply();
  };
}
const reload = () => { reloading = true; location.reload(); };
/** Версія service worker'а (через MessageChannel); null, якщо він не відповів. */
const swVersion = (sw) => new Promise((resolve) => {
  if (!sw) return resolve(null);
  const ch = new MessageChannel();
  ch.port1.onmessage = ({ data }) => resolve(data?.version ?? null);
  sw.postMessage("version?", [ch.port2]);
  setTimeout(() => resolve(null), 3000);
});
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register(scriptURL("sw.js")).then((reg) => {
    const waiting = (sw) => offerUpdate("A new version of this page is ready.", () => {
      reloading = true;
      navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), { once: true });
      sw.postMessage("skip-waiting");
    });
    if (reg.waiting && navigator.serviceWorker.controller) waiting(reg.waiting);
    reg.addEventListener("updatefound", () => {
      const sw = reg.installing;
      sw?.addEventListener("statechange", () => {
        if (sw.state === "installed" && navigator.serviceWorker.controller) waiting(sw);
      });
    });
  }).catch(() => { /* без офлайну сторінка однаково працює */ });
  navigator.serviceWorker.addEventListener("controllerchange", async () => {
    if (reloading) return;
    const version = await swVersion(navigator.serviceWorker.controller);
    if (!version || version === APP_VERSION || APP_VERSION === "dev") return;   // перше встановлення тієї ж версії
    cropper.outdated = true;
    offerUpdate("This page was updated in another tab. Reload to use the new version.", reload);
  });
  navigator.serviceWorker.ready.then(() => { $("offline").hidden = false; });
}

// для автоматичних тестів
window.__pdfCropping = { get busy() { return busy || queue.length > 0; }, version: APP_VERSION };
