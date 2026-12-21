// SPDX-License-Identifier: AGPL-3.0-or-later
// Перевіряє pyutil/pillow/argparse порту проти еталону з unit_ref.py.
import fs from "node:fs";
import { pyRound, pyRoundInt, pyRepr, pyFloat, pyInt, pySorted } from "../src/pdfcropmargins/pyutil.mjs";
import { filter5x5, BLUR, SMOOTH_MORE, thresholdImage, getbbox } from "../src/pdfcropmargins/pillow.mjs";
import { parseArgs } from "../src/pdfcropmargins/argparse.mjs";
const ref = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
let ok = 0, bad = [];
const check = (name, cond, info) => { if (cond) ok++; else bad.push(`${name}: ${info}`); };
for (const [v, e] of ref.round8) check("round8", Object.is(pyRound(v, 8), e) || pyRound(v, 8) === e, `${v} -> ${pyRound(v, 8)} != ${e}`);
for (const [v, e] of ref.roundint) check("round", pyRoundInt(v) === e, `${v} -> ${pyRoundInt(v)} != ${e}`);
for (const [v, e] of ref.repr) check("repr", pyRepr(v) === e, `${v} -> ${pyRepr(v)} != ${e}`);
const tryf = (f, s) => { try { return ["ok", pyRepr(f(s)) ]; } catch (e) { return ["err", e.pyType]; } };
for (const [s, e] of ref.float) { const r = tryf(pyFloat, s); check("float", r[0] === e[0] && (r[0] === "err" ? r[1] === e[1] : r[1] === e[1]), `${JSON.stringify(s)} -> ${r} != ${e}`); }
for (const [s, e] of ref.int) { const r = tryf(pyInt, s); const ee = e[0] === "ok" ? ["ok", pyRepr(Number(e[1]))] : e; check("int", r[0] === ee[0] && (r[0] === "err" || r[1] === ee[1]), `${JSON.stringify(s)} -> ${r} != ${e}`); }
for (const [lst, asc, desc] of ref.sorted) {
  const v = lst.map(pyFloat);
  const a = pySorted(v).map(pyRepr), d = pySorted(v, true).map(pyRepr);
  check("sorted", JSON.stringify(a) === JSON.stringify(asc), `${lst} -> ${a} != ${asc}`);
  check("sorted reverse", JSON.stringify(d) === JSON.stringify(desc), `${lst} -> ${d} != ${desc}`);
}
for (const im of ref.pillow) {
  const img = { width: im.w, height: im.h, data: Uint8Array.from(im.data) };
  const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  check("BLUR", eq(filter5x5(img, BLUR).data, im.blur), `${im.w}x${im.h}`);
  check("SMOOTH_MORE", eq(filter5x5(img, SMOOTH_MORE).data, im.smooth), `${im.w}x${im.h}`);
  check("chain", eq(filter5x5(filter5x5(filter5x5(img, BLUR), BLUR), SMOOTH_MORE).data, im.blur2smooth), `${im.w}x${im.h}`);
  for (const thr of [191, 100, 0, 255, -128]) {
    const b = getbbox(thresholdImage(img, Math.abs(thr), thr < 0));
    check("bbox", JSON.stringify(b) === JSON.stringify(im[`bbox${thr}`]), `${im.w}x${im.h} thr ${thr}: ${b} != ${im[`bbox${thr}`]}`);
  }
}
const normv = (v) => (typeof v === "number" ? (Number.isNaN(v) ? "nan" : v === Infinity ? "inf" : v === -Infinity ? "-inf" : v) : Array.isArray(v) ? v.map(normv) : v);
for (const [argv, kind, exp] of ref.argparse) {
  let r;
  try { const p = parseArgs(argv); r = p.exit0 ? ["exit", 0] : ["ok", p.args]; } catch (e) { r = ["exit", e.exitCode]; }
  if (kind === "exit") { check("argparse", r[0] === "exit" && r[1] === exp, `${JSON.stringify(argv)} -> ${JSON.stringify(r).slice(0, 120)} != exit ${exp}`); continue; }
  if (r[0] !== "ok") { check("argparse", false, `${JSON.stringify(argv)} -> ${JSON.stringify(r)} != ok`); continue; }
  const diffs = Object.keys(exp).filter(k => JSON.stringify(normv(r[1][k] ?? null)) !== JSON.stringify(exp[k]));
  check("argparse", !diffs.length, `${JSON.stringify(argv)}: ${diffs.map(k => `${k}=${JSON.stringify(r[1][k])} vs ${JSON.stringify(exp[k])}`).join(", ")}`);
}
console.log(`ok ${ok}, розбіжностей ${bad.length}`);
for (const b of bad.slice(0, 40)) console.log(" ✗", b);
process.exit(bad.length ? 1 : 0);
