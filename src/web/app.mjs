// SPDX-License-Identifier: AGPL-3.0-or-later
// Інтерфейс: налаштування, діаграма сторінки, черга файлів і робота з воркером.
import { DEFAULTS, normalizeSettings, buildArgs, splitArgs, formatArgs, withPassword, fmtBytes } from "./options.mjs";
import { parseArgs, ArgError } from "./pdfcropmargins/argparse.mjs";

const $ = (id) => document.getElementById(id);
const MAX_BYTES = 1024 ** 3;              // WASM має 4 ГБ на вхід, вихід і рендер разом
const RESTART_EVERY = 25;                 // свіжий воркер = звільнена пам'ять WASM
const STORE = "pdf-cropping:v1";

// ---------------------------------------------------------------- стан
let settings = { ...DEFAULTS };
let customCmd = null;                     // рядок опцій, якщо користувач редагував його вручну
try {
  const saved = JSON.parse(localStorage.getItem(STORE) || "null");
  if (saved) { settings = normalizeSettings(saved.settings); customCmd = typeof saved.customCmd === "string" ? saved.customCmd : null; }
} catch { /* приватний режим або зіпсований запис */ }
const save = () => { try { localStorage.setItem(STORE, JSON.stringify({ settings, customCmd })); } catch {} };

const currentArgv = () => (customCmd !== null ? splitArgs(customCmd) : buildArgs(settings));

// ---------------------------------------------------------------- діаграма
const PAGE = { w: 210, h: 297 }, TEXT = { x0: 44, y0: 52, x1: 166, y1: 245 };
(function drawTextLines() {
  const g = $("text-lines"), ns = "http://www.w3.org/2000/svg";
  const ends = new Set([3, 9, 14, 19]);                // короткі рядки = кінці абзаців
  for (let i = 0, y = 70; y <= TEXT.y1 - 3; i++, y += 8.5) {
    const r = document.createElementNS(ns, "rect");
    r.setAttribute("x", TEXT.x0); r.setAttribute("y", y.toFixed(1)); r.setAttribute("height", "3.2");
    r.setAttribute("width", ends.has(i) ? 58 + (i * 13) % 40 : TEXT.x1 - TEXT.x0);
    g.append(r);
  }
})();

function drawCut() {
  const s = settings;
  const x0 = TEXT.x0 * (s.left / 100), x1 = PAGE.w - (PAGE.w - TEXT.x1) * (s.right / 100);
  const y0 = TEXT.y0 * (s.top / 100), y1 = PAGE.h - (PAGE.h - TEXT.y1) * (s.bottom / 100);
  const cut = $("cut");
  cut.setAttribute("x", x0); cut.setAttribute("y", y0);
  cut.setAttribute("width", x1 - x0); cut.setAttribute("height", y1 - y0);
  $("trimmed").setAttribute("d", `M0 0H${PAGE.w}V${PAGE.h}H0Z M${x0} ${y0}V${y1}H${x1}V${y0}Z`);
  // друкарські мітки обрізу: короткі лінії назовні від кутів
  const g = 3, L = 9, m = [];
  for (const [x, dx] of [[x0, -1], [x1, 1]]) for (const [y, dy] of [[y0, -1], [y1, 1]]) {
    m.push(`M${x + dx * g} ${y}h${dx * L}`, `M${x} ${y + dy * g}v${dy * L}`);
  }
  $("marks").setAttribute("d", m.join(""));
}

// ---------------------------------------------------------------- налаштування
const SIDES = { left: "m-left", top: "m-top", right: "m-right", bottom: "m-bottom" };
const FLAGS = { uniform: "o-uniform", samePageSize: "o-same", cropSafe: "o-safe" };

function showSettings() {
  for (const [k, id] of Object.entries(SIDES)) $(id).value = settings[k];
  for (const [k, id] of Object.entries(FLAGS)) $(id).checked = settings[k];
  drawCut();
}

function showCmd() {
  const custom = customCmd !== null;
  $("cmd").value = custom ? customCmd : formatArgs(buildArgs(settings));
  $("cmd-reset").hidden = !custom;
  document.querySelector(".diagram").classList.toggle("custom", custom);
  for (const id of [...Object.values(SIDES), ...Object.values(FLAGS)]) $(id).disabled = custom;
  if (custom) $("advanced").open = true;
  validateCmd();
}

/** Перевіряє рядок опцій тим самим розбором, що й порт; повертає true, якщо можна обрізати. */
function validateCmd() {
  const st = $("cmd-status"), input = $("cmd");
  let msg = "", ok = true;
  try {
    const p = parseArgs(["file.pdf", ...currentArgv()]);
    if (p.exit0) { ok = false; msg = "Help and version options do nothing here. See the pdfCropMargins documentation."; }
    else if (customCmd !== null) msg = "Using these options instead of the settings above.";
  } catch (e) {
    ok = false;
    msg = e instanceof ArgError ? `These options are not valid: ${e.message.replace(/^.*?error: /s, "")}` : e.message;
  }
  st.textContent = msg;
  st.classList.toggle("error", !ok);
  input.setAttribute("aria-invalid", String(!ok));
  return ok;
}

for (const [k, id] of Object.entries(SIDES)) {
  $(id).addEventListener("input", () => {
    if ($(id).value === "") return;                  // не заважати стерти й ввести нове
    settings = normalizeSettings({ ...settings, [k]: $(id).value });
    drawCut(); showCmd(); save();
  });
  $(id).addEventListener("change", () => { $(id).value = settings[k]; });
}
for (const [k, id] of Object.entries(FLAGS)) {
  $(id).addEventListener("change", () => { settings = { ...settings, [k]: $(id).checked }; showCmd(); save(); });
}
$("cmd").addEventListener("input", () => {
  const v = $("cmd").value;
  customCmd = v.trim() === formatArgs(buildArgs(settings)) ? null : v;
  $("cmd-reset").hidden = customCmd === null;
  document.querySelector(".diagram").classList.toggle("custom", customCmd !== null);
  for (const id of [...Object.values(SIDES), ...Object.values(FLAGS)]) $(id).disabled = customCmd !== null;
  validateCmd(); save();
});
$("cmd-reset").addEventListener("click", () => { customCmd = null; showCmd(); save(); $("cmd").focus(); });
$("defaults").addEventListener("click", () => { settings = { ...DEFAULTS }; customCmd = null; showSettings(); showCmd(); save(); });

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
  async run(bytes, argv, name, onProgress) {
    if (!this.#worker || this.#jobs >= RESTART_EVERY) { this.#worker?.terminate(); this.#start(); }
    await this.#ready;
    this.#jobs++;
    const id = this.#next++;
    return new Promise((resolve) => {
      this.#pending.set(id, { resolve, onProgress });
      this.#worker.postMessage({ id, bytes, argv, name }, [bytes]);
    });
  }
}
const cropper = new Cropper();

// ---------------------------------------------------------------- черга файлів
const queue = [];
const urls = new Set();
let busy = false;

function addFiles(files) {
  const pdfs = [...files].filter(f => f.type === "application/pdf" || /\.pdf$/i.test(f.name) || f.type === "");
  for (const file of pdfs) queue.push(makeRow(file));
  if (files.length && !pdfs.length) announce("Only PDF files can be cropped.");
  $("clear").hidden = !$("results").children.length;
  pump();
}

function makeRow(file) {
  const li = document.createElement("li");
  const name = Object.assign(document.createElement("span"), { className: "name", textContent: file.name });
  const status = Object.assign(document.createElement("span"), { className: "status", textContent: `Waiting, ${fmtBytes(file.size)}` });
  const action = Object.assign(document.createElement("span"), { className: "action" });
  li.append(name, action, status);
  $("results").append(li);
  return { file, li, status, action };
}

function announce(text) {
  const li = document.createElement("li"); li.className = "failed";
  li.append(Object.assign(document.createElement("span"), { className: "status", textContent: text }));
  $("results").append(li);
}

async function pump() {
  if (busy) return;
  busy = true;
  while (queue.length) await process(queue.shift());
  busy = false;
}

async function process(row) {
  const { file, li, status, action } = row;
  li.className = ""; action.replaceChildren();
  if (file.size > MAX_BYTES) return fail(row, "Files larger than 1 GB can't be cropped in a browser.");
  if (!validateCmd()) return fail(row, "Not cropped: fix the command-line options above, then try again.", true);

  const password = $("password").value;
  const argv = withPassword(currentArgv(), password);
  const bar = document.createElement("progress");
  status.textContent = "Reading the file…";
  li.append(bar);
  let r;
  try {
    const bytes = await file.arrayBuffer();
    status.textContent = "Cropping…";
    r = await cropper.run(bytes, argv, file.name, ({ page, pages }) => {
      bar.max = pages; bar.value = page;
      status.textContent = `Finding the content on page ${page} of ${pages}…`;
    });
  } catch (e) {
    r = { exitCode: "exception", error: e.message, warnings: [] };
  }
  bar.remove();

  if (r.output) {
    li.className = "done";
    status.textContent = `Cropped in ${(r.ms / 1000).toFixed(1)} s, ${fmtBytes(r.output.byteLength)}.` + notes(r);
    action.append(downloadLink(new Blob([r.output], { type: "application/pdf" }), r.outputName, "Download"));
  } else if (r.cropDataText != null) {
    li.className = "done";
    status.textContent = "Crop data written." + notes(r);
    action.append(downloadLink(new Blob([r.cropDataText], { type: "text/plain" }),
                               file.name.replace(/\.pdf$/i, "") + "_cropdata.txt", "Download data"));
  } else if (r.reason === "password") {
    fail(row, password
      ? "The password is not correct for this file. Check it above and try again."
      : "This PDF is protected. Enter its password above, then try again.", true);
  } else if (r.exitCode === 0) {
    status.textContent = "Finished; these options don't produce a file." + notes(r);
  } else if (r.exitCode === 2) {
    fail(row, `Not cropped: ${String(r.error).replace(/^.*?error: /s, "")}`, true);
  } else if (r.exitCode === "exception" || /could not read the document|Not a PDF/.test(r.error ?? "")) {
    const detail = r.exitCode === "exception" && r.error ? ` (Details: ${firstLine(r.error)})` : "";
    fail(row, `This file could not be read. It may be damaged or not a PDF.${detail}`);
  } else {
    fail(row, `Not cropped: ${firstLine(r.error)}`, true);   // помилки в значеннях опцій
  }
}

const firstLine = (s) => (s ? String(s).split("\n")[0] : "");
const notes = (r) => (r.warnings?.length ? ` Note: ${r.warnings[0]}` : "");

function fail(row, text, retry = false) {
  row.li.className = "failed";
  row.status.textContent = text;
  if (retry) {
    const b = Object.assign(document.createElement("button"), { type: "button", className: "link", textContent: "Try again" });
    b.addEventListener("click", () => { queue.push(row); row.status.textContent = "Waiting"; row.li.className = ""; b.remove(); pump(); });
    row.action.replaceChildren(b);
  }
}

function downloadLink(blob, filename, label) {
  const url = URL.createObjectURL(blob); urls.add(url);
  const a = Object.assign(document.createElement("a"), { href: url, download: filename, className: "download", textContent: label });
  a.setAttribute("aria-label", `${label} ${filename}`);
  return a;
}

$("file").addEventListener("change", (e) => { addFiles(e.target.files); e.target.value = ""; });
$("clear").addEventListener("click", () => {
  for (const u of urls) URL.revokeObjectURL(u);
  urls.clear(); queue.length = 0;
  for (const li of [...$("results").children]) if (!li.querySelector("progress")) li.remove();
  $("clear").hidden = !$("results").children.length;
});

// перетягування: на зону і на все вікно (щоб браузер не відкрив PDF замість сторінки)
const drop = $("drop");
for (const t of ["dragenter", "dragover"]) window.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); });
for (const t of ["dragleave", "drop"]) window.addEventListener(t, (e) => {
  e.preventDefault();
  if (t === "drop" || e.relatedTarget === null) drop.classList.remove("over");
});
window.addEventListener("drop", (e) => { if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files); });

showSettings();
showCmd();
// для автоматичних тестів
window.__pdfCropping = { get busy() { return busy || queue.length > 0; } };
