// SPDX-License-Identifier: AGPL-3.0-or-later
// node cross_restore.mjs E2E_DIR OUT_DIR — див. cross_restore.py
// Відновлення порту (JS) для виходів, обрізаних оригіналом (Python), і порівняння з відновленням оригіналом.
import fs from "node:fs"; import path from "node:path";
import * as mupdf from "mupdf";
import { crop } from "../src/pdfcropmargins/core.mjs";
const [, , e2e, out] = process.argv;
for (const c of ["u", "liboptions", "b_all", "p4_a", "noundo", "f_t_a"]) {  // те саме, що CASES у cross_restore.py
  const dir = `${e2e}/ref/${c}`;
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith(".out.pdf"))) {
    const r = crop(mupdf, new Uint8Array(fs.readFileSync(`${dir}/${f}`)), ["-r"], f);
    if (r.output) fs.writeFileSync(`${out}/${c}.jsrestore.${f}`, r.output);
    else console.log("no output", c, f, r.exitCode, r.error);
  }
}
