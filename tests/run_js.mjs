// SPDX-License-Identifier: AGPL-3.0-or-later
// Порт: те саме, що run_ref.py, але через pdfcropmargins/core.mjs (mupdf.js).
// node run_js.mjs CORPUS_DIR... --out OUT_DIR
import fs from "node:fs";
import path from "node:path";
import * as mupdf from "mupdf";
import { crop } from "../src/pdfcropmargins/core.mjs";

const argv = process.argv.slice(2);
const out = path.resolve(argv[argv.indexOf("--out") + 1]);
const dirs = argv.slice(0, argv.indexOf("--out"));
const only = process.env.CASES?.split(",");
const { cases, file_cases: fileCases = {} } = JSON.parse(fs.readFileSync(new URL("./cases.json", import.meta.url)));
const pdfs = dirs.flatMap(d => fs.readdirSync(d).filter(f => f.endsWith(".pdf")).map(f => path.resolve(d, f))).sort();
const meta = {};
for (const [name, opts] of Object.entries(cases)) {
  if (only && !only.includes(name)) continue;
  const cdir = path.join(out, "js", name); fs.mkdirSync(cdir, { recursive: true });
  for (const pdf of pdfs) {
    const base = path.basename(pdf);
    if (fileCases[base] && !fileCases[base].includes(name)) continue;
    const a = opts.map(o => o.replace("{CD}", path.join(cdir, base + ".cropdata.txt")));
    const r = crop(mupdf, new Uint8Array(fs.readFileSync(pdf)), a, base);
    const rec = { exitCode: r.exitCode, outputName: r.output ? r.outputName : null };
    if (r.error && r.exitCode === "exception") rec.error = r.error.split("\n")[0];
    if (r.cropDataText != null) rec.cropData = r.cropDataText;
    if (r.output) fs.writeFileSync(path.join(cdir, base + ".out.pdf"), r.output);
    meta[`${name}|${base}`] = rec;
  }
  process.stderr.write(name + "\n");
}
fs.writeFileSync(path.join(out, "js", "meta.json"), JSON.stringify(meta, null, 0));
