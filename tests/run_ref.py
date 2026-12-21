# SPDX-License-Identifier: AGPL-3.0-or-later
"""Еталон: проганяє справжній pdfCropMargins по корпусу × наборах опцій.
python run_ref.py CORPUS_DIR... --out OUT_DIR
Результат: OUT_DIR/ref/<case>/<вихідний файл> і OUT_DIR/ref/meta.json"""
import json, os, sys, glob, traceback, warnings
warnings.filterwarnings("ignore")
from pdfCropMargins import crop

here = os.path.dirname(os.path.abspath(__file__))
argv = sys.argv[1:]
out = os.path.abspath(argv[argv.index("--out") + 1]); dirs = argv[:argv.index("--out")]
only = os.environ.get("CASES")
cfg = json.load(open(os.path.join(here, "cases.json")))
cases, file_cases = cfg["cases"], cfg.get("file_cases", {})
pdfs = sorted(p for d in dirs for p in glob.glob(os.path.join(os.path.abspath(d), "*.pdf"), include_hidden=True))
meta = {}
for case, opts in cases.items():
    if only and case not in only.split(","): continue
    cdir = os.path.join(out, "ref", case); os.makedirs(cdir, exist_ok=True)
    for pdf in pdfs:
        name = os.path.basename(pdf)
        if name in file_cases and case not in file_cases[name]: continue
        cd = os.path.join(cdir, name + ".cropdata.txt")
        a = [pdf] + [o.replace("{CD}", cd) for o in opts]
        os.chdir(cdir)                      # вихід за замовчуванням пишеться в поточну теку
        before = set(os.listdir(cdir))
        rec = {}
        try:
            path, code, so, se = crop(a, quiet=True)
            rec["exitCode"] = code
        except BaseException as e:          # неочікуване виключення з оригіналу
            rec["exitCode"] = "exception"; rec["error"] = f"{type(e).__name__}: {e}"
        new = sorted(set(os.listdir(cdir)) - before - {name + ".cropdata.txt"})
        new = [f for f in new if f.endswith((".pdf", ".PDF"))]
        rec["outputName"] = new[0] if new else None
        if os.path.exists(cd):
            rec["cropData"] = open(cd).read(); os.remove(cd)
        if new:                              # уніфіковане місце для порівняння
            os.replace(os.path.join(cdir, new[0]), os.path.join(cdir, name + ".out.pdf"))
        meta[f"{case}|{name}"] = rec
    print(case, file=sys.stderr)
json.dump(meta, open(os.path.join(out, "ref", "meta.json"), "w"), ensure_ascii=False, indent=0)
