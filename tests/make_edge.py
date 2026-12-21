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

# 5. Ворожі й дивні значення, записані прямо в байти PDF (PyMuPDF таких не створює).
def build(objs, trailer_extra="", info="3 0 R"):
    b = b"%PDF-1.7\n%\xe2\xe3\xcf\xd3\n"; offs = []
    for i, o in enumerate(objs, 1):
        offs.append(len(b)); b += f"{i} 0 obj\n".encode() + o.encode("latin-1") + b"\nendobj\n"
    x = len(b)
    b += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode() + b"".join(f"{o:010d} 00000 n \n".encode() for o in offs)
    return b + f"trailer\n<</Size {len(objs) + 1}/Root 1 0 R/Info {info}{trailer_extra}>>\nstartxref\n{x}\n%%EOF\n".encode()
CONTENT = "0 g 100 100 200 300 re f BT /F1 12 Tf 150 700 Td (Hello) Tj ET"
def raw(name, page_extra="", mb="[0 0 595 842]", info_dict="<</Producer(P)/Title(T)>>", extra=(), info="3 0 R"):
    objs = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[4 0 R]/Count 1>>", info_dict,
            f"<</Type/Page/Parent 2 0 R/MediaBox{mb}/Contents 5 0 R/Resources<</Font<</F1 6 0 R>>>>{page_extra}>>",
            f"<</Length {len(CONTENT)}>>stream\n{CONTENT}\nendstream", "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>", *extra]
    open(f"{out}/{name}.pdf", "wb").write(build(objs, info=info))
# /Rotate: дійсні округлюються, великі цілі зводяться до int32, величезні — INT_MIN (pdf_to_int)
for n, r in [("896", "89.6"), ("neg896", "-89.6"), ("1795", "179.5"), ("2695", "269.5"), ("bigint", "4294967386"),
             ("i64", "1000000000000000000"), ("i64max", "9223372036854775807"), ("huge", "100000000000000000000000000000000.0"),
             ("1e10", "10000000000.0"), ("name", "/Ninety")]:
    raw(f"rot_{n}", f"/Rotate {r}")
# дані відновлення: порожні, не 4 числа, BOM, nan/inf, величезні, посилання, не рядок
R = "pdfCropMarginsRestoreData"
for n, v in [("empty", "()"), ("three", "([[1.0, 2.0, 300.0]])"), ("five", "([[1.0, 2.0, 300.0, 300.0, 5.0]])"),
             ("two", "([[1.0, 2.0]])"), ("bom", "([[\\357\\273\\2770.0, 0.0, 300.0, 300.0]])"),
             ("nbsp", "([[\\302\\2400.0, 0.0, 300.0, 300.0\\302\\205]])"), ("nan", "([[nan, 0.0, inf, 300.0]])"),
             ("huge", "([[0.0, 0.0, 1e20, 1e20]])"), ("name", "/Name"), ("array", "[[0 0 100 100]]"), ("ref", "7 0 R")]:
    raw(f"restore_{n}", info_dict=f"<</Producer(P)/Title(T)/{R} {v}>>", extra=["([[10.0, 20.0, 300.0, 400.0]])"])
raw("producer_ref", info_dict="<</Producer 7 0 R/Title(T)>>", extra=["(Tool \\(Cropped by pdfCropMargins.\\))"])
raw("info_bigreal", info_dict="<</Producer(P)/Foo 100000000000000000000.5/Bar 7.0>>")
# /Info: посилання поза таблицею, на сторінку, на null, на ціле
raw("info_dangling", info="99 0 R"); raw("info_page", info="4 0 R")
raw("info_null", info="7 0 R", extra=["null"]); raw("info_int", info="7 0 R", extra=["5"])
# дуже великі сторінки: ліміт Pillow, ліміт MuPDF і межа координат 2^24 (лише набір default, див. cases.json)
raw("big_pillow", mb="[0 0 14400 14400]"); raw("big_mupdf", mb="[0 0 40000 40000]"); raw("big_wide", mb="[0 0 2000000000 1]")
# імена файлів, які os.path.splitext ділить не так, як «до останньої крапки»
import shutil
shutil.copy(f"{out}/rot_896.pdf", f"{out}/..pdf"); shutil.copy(f"{out}/rot_896.pdf", f"{out}/.hidden.pdf")

print("edge:", sorted(os.listdir(out)))
