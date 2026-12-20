// SPDX-License-Identifier: AGPL-3.0-or-later
// Мінімальний аналог argparse (Python 3.12+) для специфікації pdfCropMargins:
// allow_abbrev=False, тобто довгі опції лише повністю; --opt=value; короткі
// з приліпленим значенням (-p5) і групування прапорців (-su); від'ємні числа як значення.

import { ARGSPEC } from "./argspec.mjs";
import { pyFloat, pyInt, PyError } from "./pyutil.mjs";

export class ArgError extends Error {
  constructor(msg) { super(msg); this.exitCode = 2; }
}

const byOpt = new Map();
for (const a of ARGSPEC) for (const o of a.opts || []) byOpt.set(o, a);
const NEG_NUM = /^-\d+$|^-\d*\.\d+$/;

/** ArgumentParser._parse_optional: true -> 'O', false -> 'A' (Python 3.12/3.13). */
function isOptionLike(tok) {
  if (!tok) return false;
  if (!tok.startsWith("-")) return false;
  if (byOpt.has(tok)) return true;
  if (tok.length === 1) return false;
  const eq = tok.indexOf("=");
  if (eq >= 0 && byOpt.has(tok.slice(0, eq))) return true;
  if (tok[1] !== "-" && byOpt.has(tok.slice(0, 2))) return true;   // _get_option_tuples
  if (NEG_NUM.test(tok)) return false;          // жодна опція не схожа на від'ємне число
  if (tok.includes(" ")) return false;
  return true;                                  // невідома опція -> extras -> помилка
}

function convert(a, v) {
  try {
    if (a.type === "float") v = pyFloat(v);
    else if (a.type === "int") v = pyInt(v);
  } catch (e) {
    if (e instanceof PyError) throw new ArgError(`argument ${a.opts.join("/")}: invalid ${a.type} value: '${v}'`);
    throw e;
  }
  if (a.choices && !a.choices.includes(v))
    throw new ArgError(`argument ${a.opts.join("/")}: invalid choice: '${v}'`);
  return v;
}

const clone = (v) => (Array.isArray(v) ? [...v] : v);

/** Повертає { args } або кидає ArgError (exit 2) / { exit0: true } для -h/--version. */
export function parseArgs(argv) {
  const args = {};
  for (const a of ARGSPEC) if (a.kind !== "exit0") args[a.dest] = a.opts.length ? clone(a.default) : undefined;
  const positional = [];
  let positionalChunks = 0, lastWasPositional = false;
  let i = 0;
  const takeValues = (a, optStr, explicit) => {
    const n = a.nargs === null ? 1 : a.nargs;
    if (explicit !== undefined) {
      if (n !== 1) throw new ArgError(`argument ${optStr}: expected ${n} arguments`);
      return [explicit];
    }
    // _get_nargs_pattern для опцій: nargs=None -> '([A])', ціле N -> '([AO]{N})',
    // тобто фіксована кількість забирає й токени, схожі на опції (але не '--').
    const vals = [];
    if (a.nargs === null) { if (i < argv.length && argv[i] !== "--" && !isOptionLike(argv[i])) vals.push(argv[i++]); }
    else while (vals.length < n && i < argv.length && argv[i] !== "--") vals.push(argv[i++]);
    if (vals.length < n)
      throw new ArgError(`argument ${a.opts.join("/")}: expected ${n === 1 ? "one argument" : n + " arguments"}`);
    return vals;
  };
  const apply = (a, optStr, explicit) => {
    if (a.kind === "exit0") return { exit0: true };
    if (a.kind === "_StoreTrueAction") {
      if (explicit !== undefined) {
        // групування: -su = -s -u; залишок — наступний короткий прапорець
        args[a.dest] = true;
        const next = "-" + explicit[0], rest = explicit.slice(1);
        const b = byOpt.get(next);
        if (!b) throw new ArgError(`argument ${optStr}: ignored explicit argument '${explicit}'`);
        return apply(b, next, rest === "" ? undefined : rest);
      }
      args[a.dest] = true; return null;
    }
    const raw = takeValues(a, optStr, explicit);
    const vals = raw.map(v => convert(a, v));
    if (a.kind === "_AppendAction") args[a.dest].push(a.nargs === null ? vals[0] : vals);
    else args[a.dest] = a.nargs === null ? vals[0] : vals;
    return null;
  };
  while (i < argv.length) {
    const tok = argv[i];
    if (tok === "--") {
      i++;
      if (i < argv.length && !lastWasPositional) positionalChunks++;   // "A O - A": друга група -> помилка
      while (i < argv.length) positional.push(argv[i++]);
      break;
    }
    if (!isOptionLike(tok)) {
      if (!lastWasPositional) positionalChunks++;
      lastWasPositional = true; positional.push(tok); i++; continue;
    }
    lastWasPositional = false;
    i++;
    let r;
    if (byOpt.has(tok)) r = apply(byOpt.get(tok), tok, undefined);
    else if (tok.includes("=") && byOpt.has(tok.split("=")[0])) {
      const k = tok.slice(0, tok.indexOf("=")), v = tok.slice(tok.indexOf("=") + 1);
      r = apply(byOpt.get(k), k, v);
    } else if (!tok.startsWith("--") && byOpt.has(tok.slice(0, 2))) {
      r = apply(byOpt.get(tok.slice(0, 2)), tok.slice(0, 2), tok.slice(2));
    } else throw new ArgError(`unrecognized arguments: ${tok}`);
    if (r && r.exit0) return { exit0: true };
  }
  if (!positional.length) throw new ArgError("the following arguments are required: pdf_input_doc");
  if (positionalChunks > 1) throw new ArgError("unrecognized arguments");
  args.pdf_input_doc = positional;
  return { args };
}
