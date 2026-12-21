# SPDX-License-Identifier: AGPL-3.0-or-later
"""Порівнює результати run_ref.py і run_js.mjs.
python compare.py OUT_DIR [--render]
Для кожної пари (набір опцій, файл) звіряє: код виходу (або тип виключення), ім'я
вихідного файлу, текст -wcdf, і у вихідних PDF: кількість сторінок, шифрування,
сирі значення /MediaBox /CropBox /TrimBox /ArtBox /BleedBox /Rotate кожної сторінки
(рядки з PDF, тобто до останнього знака), увесь словник /Info, а з --render —
хеш растру кожної сторінки (72 dpi). Нарешті — самі байти файлу, крім випадкових
значень /ID, рядка з версією MuPDF і зсувів у таблиці xref."""
import hashlib, json, os, re, sys, warnings, collections
warnings.filterwarnings("ignore")
import pymupdf
pymupdf.TOOLS.mupdf_display_errors(False)
pymupdf.TOOLS.mupdf_display_warnings(False)
pymupdf.TOOLS.mupdf_display_errors(False)

out = sys.argv[1]; render = "--render" in sys.argv
ref = json.load(open(f"{out}/ref/meta.json")); js = json.load(open(f"{out}/js/meta.json"))
KEYS = ["MediaBox", "CropBox", "TrimBox", "ArtBox", "BleedBox", "Rotate"]

def extract(path):
    d = pymupdf.open(path)
    r = {"pages": d.page_count, "needs_pass": bool(d.needs_pass), "encryption": d.metadata.get("encryption")}
    r["page_keys"] = [{k: d.xref_get_key(p.xref, k) for k in KEYS} for p in d]
    t = d.xref_get_key(-1, "Info")
    if t[0] == "xref":
        x = int(t[1].split()[0])
        r["info"] = {k: d.xref_get_key(x, k) for k in d.xref_get_keys(x)}
    else:
        r["info"] = t
    if render:
        r["raster"] = [raster_md5(p) for p in d]
    return r

# Байти файлу без того, що в MuPDF випадкове або залежить від версії: /ID (другий елемент
# генерується щоразу, а за відсутності /ID у вхідному файлі випадковий і перший; записується
# як <hex> або (рядок)), рядок "% Written by MuPDF x.y.z"
# і зсуви в таблиці xref (довжина /ID у формі рядка різна).
PDF_STR = rb"(?:<[0-9A-Fa-f\s]*>|\((?:\\[\s\S]|[^\\)])*\))"
def norm_bytes(path):
    b = open(path, "rb").read()
    b = re.sub(rb"/ID\s*\[\s*" + PDF_STR + rb"\s*" + PDF_STR + rb"\s*\]", rb"/ID[<><>]", b)
    b = re.sub(rb"% Written by MuPDF [0-9.]+", b"% Written by MuPDF", b)
    b = re.sub(rb"\n\d{10} \d{5} ([nf])", rb"\n0000000000 00000 \1", b)
    return re.sub(rb"startxref\s+\d+", b"startxref 0", b)

def raster_md5(page):
    try:
        return hashlib.md5(page.get_pixmap(dpi=72).samples).hexdigest()
    except Exception as e:                  # напр. NaN/величезні бокси: сторінку не намалювати
        return f"render-error:{type(e).__name__}"

def norm_exit(rec):
    c = rec.get("exitCode")
    if c == "exception":
        e = rec.get("error", "")
        kind, _, msg = e.partition(": ")
        # Помилки самого MuPDF: у PyMuPDF це FzError* ("code=N: текст"), у mupdf.js — Error("текст").
        # Тип різниться лише обгорткою, тому порівнюємо текст повідомлення.
        if kind.startswith("FzError") or kind == "Error":
            return "exception:mupdf:" + re.sub(r"^code=\d+: ", "", msg)
        return "exception:" + kind
    return c

# Набори, де еталона не існує (див. пояснення в cases.json) — звітуємо окремо.
KNOWN = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "cases.json"))).get("known_divergent", {})
stats = collections.Counter(); fails = []; known = []
for key in sorted(ref):
    case, name = key.split("|")
    a, b = ref[key], js.get(key)
    if b is None:
        fails.append((key, "немає результату JS")); continue
    diffs = []
    if norm_exit(a) != norm_exit(b): diffs.append(f"exit {norm_exit(a)!r} != {norm_exit(b)!r}")
    if a.get("outputName") != b.get("outputName"): diffs.append(f"name {a.get('outputName')!r} != {b.get('outputName')!r}")
    if a.get("cropData") != b.get("cropData"): diffs.append(f"cropData {a.get('cropData')!r:.120} != {b.get('cropData')!r:.120}")
    pa, pb = f"{out}/ref/{case}/{name}.out.pdf", f"{out}/js/{case}/{name}.out.pdf"
    if os.path.exists(pa) and os.path.exists(pb) and a.get("outputName"):
        ea, eb = extract(pa), extract(pb)
        for k in ea:
            if ea[k] != eb[k]:
                if k == "page_keys":
                    for i, (x, y) in enumerate(zip(ea[k], eb[k])):
                        if x != y:
                            dd = {kk: (x[kk], y[kk]) for kk in KEYS if x[kk] != y[kk]}
                            diffs.append(f"page {i+1}: {dd}"); break
                elif k == "info":
                    dd = {kk: (ea[k].get(kk), eb[k].get(kk)) for kk in set(ea[k]) | set(eb[k]) if ea[k].get(kk) != eb[k].get(kk)} if isinstance(ea[k], dict) and isinstance(eb[k], dict) else (ea[k], eb[k])
                    diffs.append(f"info: {dd}")
                else:
                    diffs.append(f"{k}: {str(ea[k])[:100]} != {str(eb[k])[:100]}")
        if not diffs and norm_bytes(pa) != norm_bytes(pb): diffs.append("bytes differ")
        stats["pdf_compared"] += 1
    elif os.path.exists(pa) != os.path.exists(pb) and (a.get("outputName") or b.get("outputName")):
        diffs.append(f"output exists ref={os.path.exists(pa)} js={os.path.exists(pb)}")
    stats["total"] += 1
    if diffs and case in KNOWN:
        stats["known_divergent"] += 1; known.append((key, "; ".join(diffs)))
    elif diffs: fails.append((key, "; ".join(diffs)))
    else: stats["identical"] += 1

print(json.dumps(dict(stats), ensure_ascii=False))
by_case = collections.Counter(k.split("|")[0] for k, _ in fails)
print("розбіжності за наборами:", dict(by_case))
for k, msg in fails[:60]:
    print(" ✗", k, "—", msg[:400])
for k, msg in known:
    print(" ~ (відома)", k, "—", msg[:200])
json.dump({"stats": dict(stats), "fails": fails, "known": known}, open(f"{out}/compare.json", "w"), ensure_ascii=False, indent=1)
sys.exit(1 if fails else 0)
