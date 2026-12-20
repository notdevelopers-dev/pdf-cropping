# SPDX-License-Identifier: AGPL-3.0-or-later
import sys, time, json, pymupdf
from pdfCropMargins import crop
OPTS = ["-v", "-s", "-u", "-cs", "-p4", "30", "3", "30", "3", "-x", "72", "-y", "72"]
res = {}
for name in sys.argv[2:]:
    src = f"{sys.argv[1]}/in/{name}"; dst = f"{sys.argv[1]}/out_ref/{name}"
    t = time.monotonic(); _, code, out, err = crop([*OPTS, "-o", dst, src], quiet=True); dt = time.monotonic()-t
    d = pymupdf.open(dst)
    boxes = [[round(v,1) for v in pymupdf.Rect(d.xref_get_key(p.xref,"MediaBox")[1].strip("[]").split()) ] for p in d]
    res[name] = {"code": code, "sec": round(dt,2), "boxes": boxes}
    print(name, code, f"{dt:.2f}s", boxes, file=sys.stderr)
json.dump(res, open(f"{sys.argv[1]}/ref.json","w"))
