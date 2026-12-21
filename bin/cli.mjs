#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
// Командний рядок для порту: pdf-crop [опції pdfCropMargins] FILE.pdf
// Як і в оригіналі: результат пишеться в поточну теку як FILE_cropped.pdf, або за шляхом -o
// (якщо -o — тека, то в неї під типовим ім'ям); -nc не дає перезаписати наявний файл, а вхідний
// файл не перезаписується ніколи; -wcdf пише дані обрізання у вказаний файл. Код виходу як у pdfCropMargins.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as mupdf from "mupdf";
import { crop, outputFileName } from "../src/pdfcropmargins/core.mjs";
import { parseArgs, ArgError } from "../src/pdfcropmargins/argparse.mjs";

const argv = process.argv.slice(2);
const fail = (code, msg) => { console.error(msg); process.exit(code); };
const expand = (p) => (p === "~" || p.startsWith("~/") ? path.join(os.homedir(), p.slice(1)) : p);

let parsed;
try { parsed = parseArgs(argv); }
catch (e) { if (e instanceof ArgError) fail(2, `pdf-crop: error: ${e.message}`); throw e; }
if (parsed.exit0) fail(0, "usage: pdf-crop [pdfCropMargins options] FILE.pdf\nThe options are those of pdfCropMargins 2.2.1.");
const args = parsed.args;
const input = args.pdf_input_doc?.[0];
if (!input) fail(2, "usage: pdf-crop [pdfCropMargins options] FILE.pdf");
if (args.pdf_input_doc.length > 1) fail(1, "Only one input PDF document is allowed.");

// generate_output_filepath
let outPath;
const defaultName = outputFileName({ ...args, outfile: null }, input);
if (args.outfile?.length) {
  const o = expand(args.outfile[0]);
  outPath = fs.existsSync(o) && fs.statSync(o).isDirectory() ? path.join(o, defaultName) : o;
} else outPath = defaultName;

let inStat;
try { inStat = fs.statSync(input); } catch { fail(1, `Error in pdfCropMargins: cannot open the input file ${input}`); }
const outStat = (() => { try { return fs.lstatSync(outPath); } catch { return null; } })();
if (outStat && args.noclobber)
  fail(1, `Option '--noclobber' is set, refusing to overwrite an existing file with filename:\n    ${outPath}`);
if (outStat) {
  let same = false;
  try { const s = fs.statSync(outPath); same = s.dev === inStat.dev && s.ino === inStat.ino; } catch {}
  if (same) fail(1, "Error in pdfCropMargins: The input file is the same as the output file.");
}

const r = crop(mupdf, new Uint8Array(fs.readFileSync(input)), argv, path.basename(input), { argvHasInput: true });
for (const w of r.warnings) console.error("warning:", w);
if (r.error) console.error(r.error);
if (r.cropDataText != null) {
  if (args.writeCropDataToFile) fs.writeFileSync(expand(args.writeCropDataToFile), r.cropDataText);
  else process.stdout.write(r.cropDataText);
}
if (r.output) { fs.writeFileSync(outPath, r.output); console.error("written:", outPath); }
process.exit(r.exitCode === "exception" ? 1 : (r.exitCode ?? 0));
