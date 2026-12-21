# SPDX-License-Identifier: AGPL-3.0-or-later
"""Еталонні значення з Python/Pillow/argparse для модульних тестів порту -> JSON у stdout."""
import json, random, struct, sys, warnings
warnings.filterwarnings("ignore")
from PIL import Image, ImageFilter
from pdfCropMargins.manpage_data import cmd_parser

random.seed(7)
out = {}

# round(x, 8), round(x) і repr(float)
vals = [0.0, -0.0, 1.0, -2.5, 2.5, 3.5, 0.5, 1.5, 1e-5, 1.5e-5, 123456789012345678.0, 1e16, 9999999999999998.0,
        0.1 + 0.2, 101.8499984741211, 0.001953125, 1.000000005, 2.000000015, -0.000000005, 5e-9, 1e300, 2**-60]
vals += [k / 512 + n for k in range(0, 512, 7) for n in (0, 3, -17, 841)]          # точні половинки
vals += [struct.unpack("f", struct.pack("f", random.uniform(-900, 900)))[0] for _ in range(4000)]  # float32
vals += [random.uniform(-1000, 1000) for _ in range(4000)]
vals += [random.uniform(-1, 1) * 10 ** random.randint(-12, 20) for _ in range(2000)]
out["round8"] = [[v, round(v, 8)] for v in vals]
out["roundint"] = [[v, round(v)] for v in vals if abs(v) < 1e15]
out["repr"] = [[v, repr(v)] for v in vals]

# float()/int() з рядків
fs = ["1", " 2.5 ", "-3e2", "1_000.5", "1__0", "inf", "-Infinity", "nan", "+.5", "5.", ".", "abc", "1e", "0x10",
      "١٢", "1_", "_1", "1e1_0", "  -0  ", "", "+", "1.5e-3", "007"]
# пробіли, які Python відкидає (або ні) довкола числа: не те саме, що trim() у JS
fs += [c + "1" + c for c in "\x0b\x0c\x1c\x1d\x1e\x1f\x85\xa0\u1680\u2000\u200a\u200b\u2028\u202f\u205f\u3000\ufeff\u180e"]
fs += ["1\xa02", "\xa0-1.5\u3000", "\ufeff1.5"]
def tryf(f, s):
    try: return ["ok", repr(f(s))]
    except Exception as e: return ["err", type(e).__name__]
out["float"] = [[s, tryf(float, s)] for s in fs]
out["int"] = [[s, tryf(int, s)] for s in fs]

# sorted() і sorted(reverse=True) зі стабільністю й NaN (значення як repr)
pool = [float("nan"), 0.0, -0.0, 1.5, -2.0, float("inf"), float("-inf"), 3.0, 3.0]
out["sorted"] = []
for _ in range(400):
    lst = [random.choice(pool + [round(random.uniform(-5, 5), 1)]) for _ in range(random.randint(0, 12))]
    out["sorted"].append([[repr(v) for v in lst], [repr(v) for v in sorted(lst)], [repr(v) for v in sorted(lst, reverse=True)]])

# Pillow: BLUR / SMOOTH_MORE / point / getbbox на випадкових L-зображеннях
imgs = []
for (w, h) in [(1, 1), (4, 7), (5, 5), (6, 9), (37, 23), (64, 80)]:
    for kind in range(3):
        data = bytes(random.choice([0, 255, random.randrange(256)]) if kind == 2 else
                     (random.randrange(256) if kind == 0 else random.randrange(200, 256)) for _ in range(w * h))
        im = Image.frombytes("L", (w, h), data)
        rec = {"w": w, "h": h, "data": list(data)}
        rec["blur"] = list(im.filter(ImageFilter.BLUR).tobytes())
        rec["smooth"] = list(im.filter(ImageFilter.SMOOTH_MORE).tobytes())
        rec["blur2smooth"] = list(im.filter(ImageFilter.BLUR).filter(ImageFilter.BLUR).filter(ImageFilter.SMOOTH_MORE).tobytes())
        for thr in (191, 100, 0, 255, -128):
            t = abs(thr)
            pim = im.point(lambda p: 255 if p < t else 0) if thr >= 0 else im.point(lambda p: 255 if p >= t else 0)
            rec[f"bbox{thr}"] = pim.getbbox()
        imgs.append(rec)
out["pillow"] = imgs

# argparse: розбір різних командних рядків
argvs = [["f.pdf"], [], ["f.pdf", "-p", "5"], ["f.pdf", "-p5"], ["f.pdf", "-p=5"], ["f.pdf", "--percentRetain=7"],
         ["f.pdf", "-su"], ["f.pdf", "-sup", "3"], ["f.pdf", "-p4", "1", "2", "3"], ["f.pdf", "-p4", "1", "2", "3", "-u"],
         ["f.pdf", "-p4=1"], ["f.pdf", "-a", "-5"], ["f.pdf", "-a", "-.5"], ["f.pdf", "-a", "-x"], ["f.pdf", "-b", "m", "-b", "z"],
         ["f.pdf", "-b", "m", "-bc"], ["f.pdf", "g.pdf"], ["f.pdf", "-u", "g.pdf"], ["-u", "f.pdf"], ["f.pdf", "--", "-u"],
         ["f.pdf", "-m", "2.5"], ["f.pdf", "-m", "1_0"], ["f.pdf", "-t", "-5"], ["f.pdf", "-g", "1-3"], ["f.pdf", "-g"],
         ["f.pdf", "-spr", "4:3"], ["f.pdf", "-prw", "1", "2", "3", "4", "-sc", "x y"], ["f.pdf", "--perc", "5"],
         ["f.pdf", "-pppp", "1", "2", "3", "4"], ["f.pdf", "-csm4", "1", "2", "3", "-4"], ["f.pdf", "-c", "m"],
         ["f.pdf", "-c", "zz"], ["f.pdf", "-uv"], ["f.pdf", "-vx"], ["f.pdf", "-x150"], ["f.pdf", "-p", "nan"],
         ["f.pdf", "-p", "inf"], ["f.pdf", "-p", "-inf"], ["f.pdf", "-o", "out.pdf", "-pf"], ["f.pdf", "-h"],
         ["f.pdf", "-p", "-x"], ["f.pdf", "-p4", "1", "2", "3", "-u"], ["f.pdf", "-g", "-inf"], ["f.pdf", "-p", "--"],
         ["f.pdf", "-p="], ["f.pdf", "-u="], ["f.pdf", "-u-s"], ["f.pdf", "-uz"], ["f.pdf", "-p4", "-u", "-s", "-e", "-r"],
         ["f.pdf", "-g", "-5"], ["f.pdf", "-sc", "-x"], ["f.pdf", "-pw", "-pf"], ["f.pdf", "-a", "--x"],
         ["f.pdf", "-ssp", "1", "--", "2"], ["f.pdf", "--uniform", "--", "g.pdf"], ["", "-u"], ["f.pdf", "-"],
         ["f.pdf", "-m", "١"], ["f.pdf", "-b", "m", "-b=c", "-bt"], ["f.pdf", "-csm4", "1", "2", "3", "4", "-csm4", "5", "6", "7", "8"]]
res = []
for a in argvs:
    import io, contextlib
    try:
        with contextlib.redirect_stderr(io.StringIO()), contextlib.redirect_stdout(io.StringIO()):
            ns = cmd_parser.parse_args(a)
        d = {k: v for k, v in vars(ns).items()}
        def conv(v):
            if isinstance(v, float) and v != v: return "nan"
            if isinstance(v, float) and v in (float("inf"), float("-inf")): return "inf" if v > 0 else "-inf"
            if isinstance(v, list): return [conv(x) for x in v]
            return v
        res.append([a, "ok", {k: conv(v) for k, v in d.items()}])
    except SystemExit as e:
        res.append([a, "exit", e.code])
out["argparse"] = res
json.dump(out, sys.stdout, allow_nan=True)
