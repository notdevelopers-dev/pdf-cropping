// SPDX-License-Identifier: AGPL-3.0-or-later
import fs from "node:fs";
import { createCanvas } from "@napi-rs/canvas";
import { cropMupdf } from "./backend_mupdf.mjs";
import { cropPdfjs } from "./backend_pdfjs.mjs";
const OPTS = { samePageSize: true, uniform: true, cropSafe: true, percentRetain4: [30, 3, 30, 3] };
const dir = process.argv[2], ref = JSON.parse(fs.readFileSync(`${dir}/ref.json`));
fs.mkdirSync(`${dir}/out_mupdf`, { recursive: true }); fs.mkdirSync(`${dir}/out_pdfjs`, { recursive: true });
const r1 = v => Math.round(v * 10) / 10;
for (const name of Object.keys(ref)) {
  const bytes = new Uint8Array(fs.readFileSync(`${dir}/in/${name}`));
  for (const [tag, fn] of [["mupdf", b => cropMupdf(b, OPTS)], ["pdfjs", b => cropPdfjs(b, OPTS, createCanvas)]]) {
    const t = performance.now();
    const { out, crops } = await fn(bytes);
    const dt = (performance.now() - t) / 1000;
    fs.writeFileSync(`${dir}/out_${tag}/${name}`, out);
    let maxdiff = 0;
    crops.forEach((c, i) => c.forEach((v, k) => maxdiff = Math.max(maxdiff, Math.abs(v - ref[name].boxes[i][k]))));
    console.log(`${name.padEnd(12)} ${tag.padEnd(6)} ${dt.toFixed(2)}s  box0=${JSON.stringify(crops[0].map(r1))}  ref=${JSON.stringify(ref[name].boxes[0])}  maxΔ=${maxdiff.toFixed(2)}pt`);
  }
}
