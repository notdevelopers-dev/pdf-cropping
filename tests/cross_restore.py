# SPDX-License-Identifier: AGPL-3.0-or-later
"""Сумісність відновлення (-r) між оригіналом і портом.
1) python cross_restore.py E2E_DIR OUT_DIR   — оригінал відновлює виходи і JS, і Python; порівнюємо.
2) node cross_restore.mjs E2E_DIR OUT_DIR    — порт відновлює виходи Python.
3) python cross_restore.py --check-js OUT_DIR — порівнюємо (2) з відновленням оригіналом.
E2E_DIR — тека, куди писали run_ref.py і run_js.mjs."""
import sys, os, glob, json, hashlib, warnings
warnings.filterwarnings("ignore")
import pymupdf
pymupdf.TOOLS.mupdf_display_errors(False); pymupdf.TOOLS.mupdf_display_warnings(False)

CASES = ["u", "liboptions", "b_all", "p4_a", "noundo", "f_t_a"]

def render(p):
    # сторінка на мільярди пунктів (з пошкоджених даних відновлення) не рендериться — порівнюємо помилку
    try: return hashlib.md5(p.get_pixmap(dpi=36).samples).hexdigest()
    except Exception as e: return f"{type(e).__name__}: {e}"

def sig(path):
    d = pymupdf.open(path)
    return [(d.xref_get_key(p.xref, "MediaBox"), d.xref_get_key(p.xref, "CropBox"), d.xref_get_key(p.xref, "Rotate"),
             render(p)) for p in d]

if sys.argv[1] == "--check-js":
    d = sys.argv[2]; ok = bad = 0
    for f in sorted(glob.glob(f"{d}/*.jsrestore.*")):
        g = f.replace(".jsrestore.", ".ref.")
        if os.path.exists(g) and sig(f) == sig(g): ok += 1
        else: bad += 1; print("DIFF", os.path.basename(f))
    print(json.dumps({"js_restores_python_output": {"same": ok, "diff": bad}}))
    sys.exit(1 if bad or not ok else 0)

from pdfCropMargins import crop
e2e, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
res = {}
for case in CASES:
    for side in ["ref", "js"]:
        for f in sorted(glob.glob(f"{e2e}/{side}/{case}/*.out.pdf", include_hidden=True)):
            o = f"{out}/{case}.{side}.{os.path.basename(f)}"
            try:
                crop([f, "-r", "-o", o], quiet=True); res[(case, side, os.path.basename(f))] = sig(o)
            except BaseException as e:
                # не repr: у винятків SWIG там адреса об'єкта, різна щоразу
                res[(case, side, os.path.basename(f))] = f"{type(e).__name__}: {e}"
ok = bad = 0
for (case, side, n), v in res.items():
    if side != "js": continue
    if res.get((case, "ref", n)) == v: ok += 1
    else: bad += 1; print("DIFF", case, n)
print(json.dumps({"python_restores_js_output": {"same": ok, "diff": bad}}))
sys.exit(1 if bad or not ok else 0)
