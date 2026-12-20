#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
// Командний рядок для порту: pdf-crop FILE.pdf [опції pdfCropMargins]
// Результат пишеться в поточну теку під тим самим ім'ям, що й в оригіналі (FILE_cropped.pdf
// або -o NAME). Дані -wcdf виводяться у stdout. Код виходу як у pdfCropMargins.
import fs from "node:fs";
import * as mupdf from "mupdf";
import { crop } from "../src/pdfcropmargins/core.mjs";

const [file, ...argv] = process.argv.slice(2);
if (!file) { console.error("usage: pdf-crop FILE.pdf [pdfCropMargins options]"); process.exit(2); }
const r = crop(mupdf, new Uint8Array(fs.readFileSync(file)), argv, file.split(/[\\/]/).pop());
for (const w of r.warnings) console.error("warning:", w);
if (r.error) console.error(r.error);
if (r.cropDataText != null) process.stdout.write(r.cropDataText);
if (r.output) { fs.writeFileSync(r.outputName, r.output); console.error("written:", r.outputName); }
process.exit(r.exitCode === "exception" ? 1 : (r.exitCode ?? 0));
