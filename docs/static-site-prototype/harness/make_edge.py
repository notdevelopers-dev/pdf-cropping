# SPDX-License-Identifier: AGPL-3.0-or-later
"""Додатковий корпус для крайніх випадків (гілки, яких не торкається make_corpus.py).
Запуск: python make_edge.py CORPUS_DIR OUT_DIR  (CORPUS_DIR — результат make_corpus.py)
"""
import os, sys
import pymupdf

src, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
KEY = "pdfCropMarginsRestoreData"

# 1. Пошкоджені дані відновлення в /Info (deserialize падає -> поведінка як без даних).
d = pymupdf.open(f"{src}/precropped.pdf")
info = d.xref_get_key(-1, "Info")[1].split()[0]
d.xref_set_key(int(info), KEY, "(not a python list [[)")
d.save(f"{out}/bad_restore.pdf")

# 1б. Схоже на список (починається з "["), але число не розбирається -> гілка «delete key».
d = pymupdf.open(f"{src}/precropped.pdf")
info = d.xref_get_key(-1, "Info")[1].split()[0]
d.xref_set_key(int(info), KEY, "([[1.0, 2.0, abc, 4.0]])")
d.save(f"{out}/bad_restore_list.pdf")

# 2. Дані відновлення є, але сторінок менше, ніж записано (-r: невідповідність кількості).
d = pymupdf.open(f"{src}/precropped.pdf")
d.delete_page(0)
d.save(f"{out}/restore_mismatch.pdf")

# 3. Дуже малі й вироджені MediaBox (нульова площа, 2x2 pt) поруч зі звичайною сторінкою.
d = pymupdf.open()
p = d.new_page(width=595, height=842); p.insert_text((100, 100), "normal", fontsize=12)
d.new_page(width=200, height=200)
p = d.new_page(width=200, height=200); p.draw_rect(pymupdf.Rect(0.5, 0.5, 1.5, 1.5), fill=(0, 0, 0))
d.save(f"{out}/_tmp.pdf")
d = pymupdf.open(f"{out}/_tmp.pdf")
d.xref_set_key(d[1].xref, "MediaBox", "[10 10 10 10]")
d.xref_set_key(d[2].xref, "MediaBox", "[0 0 2 2]")
d.save(f"{out}/tiny.pdf")
os.remove(f"{out}/_tmp.pdf")

# 4. Обрізаний посередині файл (MuPDF лагодить xref) і зовсім не PDF.
b = open(f"{src}/article.pdf", "rb").read()
open(f"{out}/truncated.pdf", "wb").write(b[: len(b) * 2 // 3])
open(f"{out}/notpdf.pdf", "wb").write(b"This is plain text, not a PDF.\n" * 10)

print("edge:", sorted(os.listdir(out)))
