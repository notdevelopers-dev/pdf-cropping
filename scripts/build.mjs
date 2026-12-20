// SPDX-License-Identifier: AGPL-3.0-or-later
// Збирає статичний сайт у dist/: сторінка, порт, mupdf.js, шрифт, ліцензії.
// Бандлер не потрібен: усе — нативні ES-модулі. module worker не бачить import map,
// тому worker.mjs імпортує mupdf.js за відносним шляхом vendor/mupdf/mupdf.js.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const root = path.resolve(import.meta.dirname, "..");
const out = path.join(root, process.argv[2] ?? "dist");
const r = (...p) => path.join(root, ...p);

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
fs.cpSync(r("src/web"), out, { recursive: true });
fs.cpSync(r("src/pdfcropmargins"), path.join(out, "pdfcropmargins"), { recursive: true });

const mupdfDist = r("node_modules/mupdf/dist");
const vendor = path.join(out, "vendor/mupdf");
fs.mkdirSync(vendor, { recursive: true });
for (const f of ["mupdf.js", "mupdf-wasm.js", "mupdf-wasm.wasm"]) fs.copyFileSync(path.join(mupdfDist, f), path.join(vendor, f));
fs.copyFileSync(r("node_modules/mupdf/LICENSE"), path.join(vendor, "LICENSE"));

fs.copyFileSync(r("LICENSE"), path.join(out, "LICENSE"));
fs.copyFileSync(r("THIRD_PARTY_NOTICES.md"), path.join(out, "THIRD_PARTY_NOTICES.md"));
fs.writeFileSync(path.join(out, ".nojekyll"), "");

// service worker: список усіх файлів сайту і версія = хеш їхнього вмісту
const files = fs.readdirSync(out, { withFileTypes: true, recursive: true })
  .filter(e => e.isFile())
  .map(e => path.relative(out, path.join(e.parentPath, e.name)).split(path.sep).join("/"))
  .filter(f => f !== "sw.js" && f !== ".nojekyll")
  .sort();
const hash = crypto.createHash("sha256");
for (const f of files) hash.update(f).update("\0").update(fs.readFileSync(path.join(out, f)));
const version = hash.digest("hex").slice(0, 16);
const precache = ["./", ...files.filter(f => f !== "index.html")];
const swPath = path.join(out, "sw.js");
fs.writeFileSync(swPath, fs.readFileSync(swPath, "utf8")
  .replace('"__VERSION__"', JSON.stringify(version))
  .replace("__FILES__", JSON.stringify(precache, null, 2)));

const size = files.reduce((n, f) => n + fs.statSync(path.join(out, f)).size, 0);
console.log(`built ${path.relative(root, out)}/ (${(size / 1048576).toFixed(1)} MB, ${files.length} files, version ${version})`);
