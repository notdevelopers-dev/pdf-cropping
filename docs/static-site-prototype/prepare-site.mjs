// SPDX-License-Identifier: AGPL-3.0-or-later
// Збирає site/: mupdf.js у site/vendor, порт у site/pdfcropmargins, ліцензії поруч.
// module worker не бачить import map, тому core.mjs отримує mupdf параметром, а worker
// імпортує його за відносним шляхом.
import fs from "node:fs";
fs.rmSync("site/vendor", { recursive: true, force: true });
fs.cpSync("node_modules/mupdf/dist", "site/vendor/mupdf", { recursive: true });
fs.copyFileSync("node_modules/mupdf/LICENSE", "site/vendor/mupdf/LICENSE");
fs.rmSync("site/pdfcropmargins", { recursive: true, force: true });
fs.cpSync("pdfcropmargins", "site/pdfcropmargins", { recursive: true });
fs.copyFileSync("../../LICENSE", "site/LICENSE");                // кореневий LICENSE (AGPL-3.0)
fs.copyFileSync("THIRD_PARTY_NOTICES.md", "site/THIRD_PARTY_NOTICES.md");
console.log("site/ готовий: python3 -m http.server -d site 8765");
