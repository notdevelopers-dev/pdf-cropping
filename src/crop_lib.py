#!/usr/bin/env python3
"""Пакетне обрізання полів PDF із відтворенням структури тек."""
import sys, time
from pathlib import Path
from liboptions import OPTS
from pdfCropMargins import crop

IN   = Path("/data/in")
OUT  = Path("/data/out")

#OPTS = ["-v", "-s", "-u", "-e", "-m", "2", "-ap", "8", "-p", "3", "-x", "72", "-y", "72"]
#OPTS = ["-v", "-s", "-u", "-ap", "8", "-p", "5", "-x", "72", "-y", "72"]

STOP_ON_ERROR = True    # False — пройти всі файли, показати список збоїв у кінці
SHOW_OUTPUT   = False   # True — друкувати вивід pdfCropMargins наживо


def crop_one(src: Path, dst: Path):
    """Повертає (ok, текст_виводу)."""
    argv = [*OPTS, "-o", str(dst), str(src)]
    try:
        if SHOW_OUTPUT:
            _, code, out, err = crop(argv)
        else:
            _, code, out, err = crop(argv, quiet=True)
        return code in (None, 0), (out or "") + (err or "")
    except KeyboardInterrupt:
        raise
    except SystemExit as e:
        return False, f"pdfCropMargins викликав sys.exit({e.code})"
    except BaseException as e:
        return False, f"{type(e).__name__}: {e}"


def main():
    pdfs = sorted(p for p in IN.rglob("*.pdf") if p.is_file())
    if not pdfs:
        print(f"У {IN} не знайдено жодного PDF", file=sys.stderr)
        return 1

    failed = []
    t_all = time.monotonic()

    for i, src in enumerate(pdfs, 1):
        rel = src.relative_to(IN)
        dst_dir = OUT / rel.parent
        dst_dir.mkdir(parents=True, exist_ok=True)

        t0 = time.monotonic()
        ok, text = crop_one(src, dst_dir / src.name)
        dt = time.monotonic() - t0

        print(f"[{i}/{len(pdfs)}] {'ok  ' if ok else 'ЗБІЙ'} {dt:5.1f} с  {rel}",
              flush=True)

        if not ok:
            failed.append(rel)
            if text:
                print(text.rstrip(), file=sys.stderr, flush=True)
            if STOP_ON_ERROR:
                print(f"\nЗупиняюсь на {rel}", file=sys.stderr)
                return 1

    total = time.monotonic() - t_all
    print(f"\nОброблено {len(pdfs) - len(failed)}/{len(pdfs)} за {total:.1f} с")
    if failed:
        print(f"Збої ({len(failed)}):", file=sys.stderr)
        for f in failed:
            print("   ", f, file=sys.stderr)
    return 1 if failed else 0


sys.exit(main())