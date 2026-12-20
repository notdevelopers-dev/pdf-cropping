// SPDX-License-Identifier: AGPL-3.0-or-later
// Ті самі опції, що й у src/liboptions.py, але редаговані в полі «Опції».
const $ = (id) => document.getElementById(id);
const log = (s) => { $("log").textContent += s + "\n"; };
window.results = [];

/** Розбиття рядка опцій як у shell (лапки '…' і "…", без підстановок). */
export function splitArgs(s) {
  const out = []; let cur = null, q = null;
  for (const ch of s) {
    if (q) { if (ch === q) q = null; else cur += ch; continue; }
    if (ch === "'" || ch === '"') { q = ch; cur ??= ""; continue; }
    if (/\s/.test(ch)) { if (cur !== null) out.push(cur); cur = null; continue; }
    cur = (cur ?? "") + ch;
  }
  if (q) throw new Error("незакрита лапка в опціях");
  if (cur !== null) out.push(cur);
  return out;
}

function runOne(file, bytes, argv) {
  return new Promise((resolve) => {
    const w = new Worker("worker.mjs", { type: "module" });   // новий воркер = чиста пам'ять WASM
    w.onmessage = ({ data }) => {
      if (data.ready) { w.postMessage({ bytes, argv, name: file.name }, [bytes]); return; }
      if (data.progress) { $("status").textContent = `${file.name}: сторінка ${data.progress[0]}/${data.progress[1]}`; return; }
      w.terminate(); resolve(data);
    };
    w.onerror = (e) => { w.terminate(); resolve({ done: true, exitCode: "exception", error: e.message }); };
  });
}

function download(name, data, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name; a.textContent = name;
  $("out").append(a, document.createElement("br"));
  if ($("auto").checked) a.click();
}

$("f").onchange = async (ev) => {
  let argv;
  try { argv = splitArgs($("opts").value); } catch (e) { log("Опції: " + e.message); return; }
  window.done = false;
  for (const file of ev.target.files) {
    const r = await runOne(file, await file.arrayBuffer(), argv);
    for (const w of r.warnings ?? []) log(`${file.name}: попередження: ${w}`);
    const ms = r.ms != null ? ` ${r.ms.toFixed(0)} мс` : "";
    if (r.output) {
      log(`${file.name}: готово${ms} → ${r.outputName}`);
      download(r.outputName, r.output, "application/pdf");
    } else if (r.cropDataText != null) {
      log(`${file.name}: записано дані обрізання${ms}`);
      download(file.name.replace(/\.pdf$/i, "") + ".cropdata.txt", r.cropDataText, "text/plain");
    } else {
      log(`${file.name}: без результату (код ${r.exitCode})${r.error ? ": " + r.error.split("\n")[0] : ""}`);
    }
    window.results.push({ name: file.name, ms: r.ms, exitCode: r.exitCode, outputName: r.outputName,
                          firstBox: r.firstBox, size: r.output?.byteLength ?? null });
  }
  $("status").textContent = "";
  window.done = true;
};
