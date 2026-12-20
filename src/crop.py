#!/usr/bin/env python3
import subprocess, sys
from pathlib import Path
from liboptions import OPTS

IN   = Path("/data/in")
OUT  = Path("/data/out")
#OPTS = ["-v", "-s", "-u", "-ap", "8", "-p", "5", "-x", "72", "-y", "72"]

def main():
    pdfs = sorted(p for p in IN.rglob("*.pdf") if p.is_file())
    if not pdfs:
        print("У /data/in не знайдено жодного PDF", file=sys.stderr)
        return 1

    failed = []
    for i, src in enumerate(pdfs, 1):
        rel = src.relative_to(IN)
        dst_dir = OUT / rel.parent
        dst_dir.mkdir(parents=True, exist_ok=True)
        dst = dst_dir / src.name

        print(f"\n=== [{i}/{len(pdfs)}] {rel} ===", flush=True)
        r = subprocess.run(["pdfcropmargins", *OPTS, "-o", str(dst), str(src)])
        if r.returncode != 0:
            failed.append(rel)

    if failed:
        print(f"\nНе вдалося обробити {len(failed)}:", file=sys.stderr)
        for f in failed:
            print("   ", f, file=sys.stderr)
    else:
        print(f"\nГотово: {len(pdfs)}")
    return 1 if failed else 0

sys.exit(main())