// SPDX-License-Identifier: AGPL-3.0-or-later
// Python-сумісні дрібниці, без яких «та сама точність» неможлива:
// round(x, n) з банківським округленням, repr(float), float()/int() з рядка,
// індексація списку з IndexError, min/max з ValueError на порожньому.

export class PyError extends Error {
  constructor(type, msg) { super(`${type}: ${msg}`); this.pyType = type; }
}

export const f32 = Math.fround;

/** Точний десятковий запис скінченного double (до 100 знаків після коми). */
function exactFixed(x, digits) {
  return x.toFixed(digits); // ES: n / 10^f - x якомога ближче до нуля, тобто точне округлення
}

/** Python round(x, nd) для float: коректне округлення з половинками до парного. */
export function pyRound(x, nd) {
  if (!Number.isFinite(x)) return x;
  if (Math.abs(x) >= 1e21) return x;
  const exact = exactFixed(x, 100);            // точна десяткова форма (double має скінченний розклад)
  const neg = exact.startsWith("-");
  const body = neg ? exact.slice(1) : exact;
  const [ip, fp] = body.split(".");
  const keep = fp.slice(0, nd), rest = fp.slice(nd);
  let roundUp;
  if (/^0*$/.test(rest)) roundUp = false;
  else if (rest[0] > "5") roundUp = true;
  else if (rest[0] < "5") roundUp = false;
  else if (/^5(0*)$/.test(rest)) {             // рівно половина: до парного
    const last = nd > 0 ? keep[nd - 1] : ip[ip.length - 1];
    roundUp = Number(last) % 2 === 1;
  } else roundUp = true;
  let digits = (ip + keep).replace(/^0+(?=\d)/, "");
  if (roundUp) {
    let arr = digits.split("").map(Number), i = arr.length - 1;
    while (i >= 0) { if (arr[i] === 9) { arr[i] = 0; i--; } else { arr[i]++; break; } }
    if (i < 0) arr.unshift(1);
    digits = arr.join("");
  }
  let s = digits;
  if (nd > 0) { const d = digits.padStart(nd + 1, "0"); s = d.slice(0, -nd) + "." + d.slice(-nd); }
  const v = Number(s);
  return neg ? -v : v;
}

/** Python round(x) -> int (половинки до парного). */
export function pyRoundInt(x) {
  if (Number.isNaN(x)) throw new PyError("ValueError", "cannot convert float NaN to integer");
  if (!Number.isFinite(x)) throw new PyError("OverflowError", "cannot convert float infinity to integer");
  const r = Math.round(x);
  if (Math.abs(x - Math.trunc(x)) === 0.5) return 2 * Math.round(x / 2);
  return r;
}

/** Python repr(float). */
export function pyRepr(x) {
  if (typeof x !== "number") return String(x);
  if (Number.isNaN(x)) return "nan";
  if (x === Infinity) return "inf";
  if (x === -Infinity) return "-inf";
  if (x === 0) return Object.is(x, -0) ? "-0.0" : "0.0";
  const [mant, expS] = x.toExponential().split("e"); // найкоротший запис, що відтворює число
  const exp = Number(expS);
  const neg = mant.startsWith("-");
  const digits = mant.replace("-", "").replace(".", "");
  const sign = neg ? "-" : "";
  if (exp < -4 || exp >= 16) {
    const m = digits.length > 1 ? digits[0] + "." + digits.slice(1) : digits;
    return `${sign}${m}e${exp < 0 ? "-" : "+"}${String(Math.abs(exp)).padStart(2, "0")}`;
  }
  let s;
  if (exp >= 0) {
    if (digits.length <= exp + 1) s = digits + "0".repeat(exp + 1 - digits.length) + ".0";
    else s = digits.slice(0, exp + 1) + "." + digits.slice(exp + 1);
  } else s = "0." + "0".repeat(-exp - 1) + digits;
  return sign + s;
}

/** Python str(list_of_floats). */
export const pyListRepr = (lst) => "[" + lst.map(pyRepr).join(", ") + "]";

const FLOAT_RE = /^[+-]?((\d(_?\d)*)?\.?\d(_?\d)*|\d(_?\d)*\.)([eE][+-]?\d(_?\d)*)?$/;
/** Unicode-цифри (\p{Nd}) -> ASCII, як це робить Python у float()/int(). */
function asciiDigits(s) {
  return s.replace(/\p{Nd}/gu, (ch) => {
    const cp = ch.codePointAt(0); let k = 0;
    while (/\p{Nd}/u.test(String.fromCodePoint(cp - k - 1))) k++;   // позиція в блоці з 10 цифр
    return String(k % 10);
  });
}
/** Пробіли, які відкидають float()/int(): ASCII " \t\n\r\v\f" (без \x1c-\x1f) і пробіли
 *  Unicode поза ASCII (str.isspace). На відміну від JS trim(), U+FEFF сюди не входить. */
const PY_WS = "[ \\t\\n\\r\\v\\f\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]";
const PY_STRIP = new RegExp(`^${PY_WS}+|${PY_WS}+$`, "g");
const pyNumStrip = (s) => String(s).replace(PY_STRIP, "");
/** Python float(str). */
export function pyFloat(s) {
  const t = asciiDigits(pyNumStrip(s));
  const low = t.toLowerCase();
  if (/^[+-]?(inf|infinity)$/.test(low)) return low.startsWith("-") ? -Infinity : Infinity;
  if (/^[+-]?nan$/.test(low)) return NaN;
  if (!FLOAT_RE.test(t)) throw new PyError("ValueError", `could not convert string to float: '${s}'`);
  return Number(t.replace(/_/g, ""));
}
/** Python int(str). */
export function pyInt(s) {
  const t = asciiDigits(pyNumStrip(s));
  if (!/^[+-]?\d(_?\d)*$/.test(t)) throw new PyError("ValueError", `invalid literal for int() with base 10: '${s}'`);
  return Number(t.replace(/_/g, "")) + 0;   // у int немає -0
}

/** list[i] з Python-семантикою (від'ємні індекси, IndexError). */
export function pyIdx(arr, i) {
  const j = i < 0 ? arr.length + i : i;
  if (j < 0 || j >= arr.length) throw new PyError("IndexError", "list index out of range");
  return arr[j];
}
export function pyMin(vals) {
  if (!vals.length) throw new PyError("ValueError", "min() iterable argument is empty");
  return vals.reduce((a, b) => (b < a ? b : a));
}
export function pyMax(vals) {
  if (!vals.length) throw new PyError("ValueError", "max() iterable argument is empty");
  return vals.reduce((a, b) => (b > a ? b : a));
}
/** Python sorted(values, reverse=reverse) для чисел. reverse=True у CPython — це розворот,
 *  стабільне сортування через "<" і ще один розворот; з NaN це не те саме, що порівняння (b, a). */
export function pySorted(values, reverse = false) {
  const lt = (a, b) => (a < b ? -1 : b < a ? 1 : 0);
  if (!reverse) return [...values].sort(lt);
  return [...values].reverse().sort(lt).reverse();
}
/** Python-порівняння кортежів (float, int): перший елемент, що не ==, вирішує через <.
 *  З NaN обидва a<b і b<a хибні, тож sort вважає їх рівними (як list.sort у CPython). */
const tupleLt = (a, b) => (a[0] !== b[0] ? a[0] < b[0] : a[1] < b[1]);
export const cmpTuple = (a, b) => (tupleLt(a, b) ? -1 : tupleLt(b, a) ? 1 : 0);
