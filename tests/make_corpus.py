# SPDX-License-Identifier: AGPL-3.0-or-later
"""Генерує тестовий корпус PDF для порівняння порту з pdfCropMargins.

Кожен файл покриває окрему гілку коду оригіналу (див. коментарі).
Запуск: python make_corpus.py OUT_DIR
"""
import io, random, sys
import pymupdf
from pdfCropMargins import crop

out = sys.argv[1]
import os; os.makedirs(out, exist_ok=True)
random.seed(1)
LOREM = "Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor. " * 5


def text_page(doc, w=595, h=842, rect=None, fs=10, extra=None):
    p = doc.new_page(width=w, height=h)
    r = rect or pymupdf.Rect(90, 120, w - 100, h - 150)
    p.insert_textbox(r, LOREM * 2, fontsize=fs)
    if extra:
        extra(p)
    return p


# 1. Стаття: різні поля на парних/непарних, номер сторінки, позначка на полі першої (-m, -e).
d = pymupdf.open()
for i in range(9):
    x0 = 80 if i % 2 else 110
    p = text_page(d, rect=pymupdf.Rect(x0, 110 + 3 * i, x0 + 390 - 2 * i, 690 + i))
    p.insert_text((290, 790), str(i + 1), fontsize=9)
    if i == 0:
        p.insert_text((22, 420), "arXiv:2612.00001v1", fontsize=9, rotate=90)
d.save(f"{out}/article.pdf")

# 2. Мікс розмірів, поворотів, ненульового origin, порожня сторінка (-s, -ms, повороти у -p4/-a4/-ap4).
d = pymupdf.open()
for w, h, rot in [(595, 842, 0), (612, 792, 90), (842, 595, 0), (595, 842, 180), (500, 700, 270)]:
    p = text_page(d, w, h, pymupdf.Rect(100, 150, w - 140, h - 220), 11)
    p.draw_rect(pymupdf.Rect(100, 150, w - 140, h - 220), color=(0.5, 0.5, 0.5))
    p.set_rotation(rot)
d.new_page(width=595, height=842)  # порожня
text_page(d, rect=pymupdf.Rect(150, 200, 450, 600))
d.save(f"{out}/_tmp.pdf")
d = pymupdf.open(f"{out}/_tmp.pdf")
d.xref_set_key(d[6].xref, "MediaBox", "[50 50 645.5 892.25]")
d.save(f"{out}/mixed.pdf")

# 3. Бокси: асиметричний CropBox, CropBox за межами MediaBox, Trim/Art/Bleed, MediaBox
#    і Rotate успадковані від /Pages, дивний Rotate (-90, 450), перевернутий масив.
d = pymupdf.open()
for i in range(6):
    text_page(d, 612, 792, pymupdf.Rect(70 + 10 * i, 80, 520, 700 - 20 * i))
d.save(f"{out}/_tmp.pdf")
d = pymupdf.open(f"{out}/_tmp.pdf")
pages_xref = d.pdf_catalog() and int(d.xref_get_key(d.pdf_catalog(), "Pages")[1].split()[0])
d.xref_set_key(pages_xref, "MediaBox", "[0 0 612 792]")
d.xref_set_key(pages_xref, "Rotate", "90")
x = [pg.xref for pg in d]
d.xref_set_key(x[0], "MediaBox", "null")                       # успадковує MediaBox і Rotate
d.xref_set_key(x[0], "CropBox", "[20 30 590 700]")             # асиметричний
d.xref_set_key(x[1], "CropBox", "[-10 -10 700 900]")           # за межами MediaBox
d.xref_set_key(x[1], "Rotate", "-90")
d.xref_set_key(x[2], "TrimBox", "[30 40 580 760]")
d.xref_set_key(x[2], "ArtBox", "[40 50 570 750]")
d.xref_set_key(x[2], "BleedBox", "[10 10 600 780]")
d.xref_set_key(x[2], "Rotate", "450")
d.xref_set_key(x[3], "MediaBox", "[612 792 0 0]")              # перевернутий
d.xref_set_key(x[4], "MediaBox", "[0.1 0.2 611.3 791.7]")      # дробові
d.xref_set_key(x[4], "CropBox", "[5.55 6.66 600.123456 780.987654]")
d.xref_set_key(x[5], "Rotate", "0")
d.save(f"{out}/boxes.pdf")

# 4. «Скан»: шум, сірий фон, темний край (-t, -nb, -ns).
d = pymupdf.open()
from PIL import Image, ImageDraw
for i in range(3):
    im = Image.new("L", (620, 877), 225)
    px = im.load()
    for _ in range(9000):
        px[random.randrange(620), random.randrange(877)] = random.randrange(120, 225)
    dr = ImageDraw.Draw(im)
    for y in range(150, 700, 15):
        dr.rectangle([100 + i * 5, y, 500 + random.randrange(-30, 30), y + 6], fill=40)
    dr.rectangle([0, 0, 18, 877], fill=110)
    b = io.BytesIO(); im.save(b, "PNG")
    p = d.new_page(width=595, height=842)
    p.insert_image(p.rect, stream=b.getvalue())
d.save(f"{out}/scan.pdf")

# 5. Темний фон зі світлим текстом (від'ємний -t).
d = pymupdf.open()
for i in range(2):
    p = d.new_page(width=595, height=842)
    p.draw_rect(p.rect, color=None, fill=(0.05, 0.05, 0.1))
    p.insert_textbox(pymupdf.Rect(120, 160, 470, 640), LOREM, fontsize=11, color=(1, 1, 1))
d.save(f"{out}/dark.pdf")

# 6. Одна сторінка (крайні випадки -e, -m, -mp).
d = pymupdf.open(); text_page(d); d.save(f"{out}/single.pdf")

# 7. Анотації в полях (посилання, квадрат, нотатка) — рендеряться разом зі сторінкою.
d = pymupdf.open()
for i in range(3):
    p = text_page(d)
    p.insert_link({"kind": pymupdf.LINK_URI, "from": pymupdf.Rect(90, 120, 200, 140), "uri": "https://example.org"})
    if i != 1:
        a = p.add_rect_annot(pymupdf.Rect(20, 20 + 40 * i, 60, 60 + 40 * i)); a.update()
d.save(f"{out}/annots.pdf")

# 8. Шифрування: лише owner-пароль і з user-паролем "secret".
d = pymupdf.open(f"{out}/article.pdf")
d.save(f"{out}/enc_owner.pdf", encryption=pymupdf.PDF_ENCRYPT_AES_256, owner_pw="own", user_pw="",
       permissions=pymupdf.PDF_PERM_PRINT)
d.save(f"{out}/enc_user.pdf", encryption=pymupdf.PDF_ENCRYPT_RC4_128, owner_pw="own", user_pw="secret")

# 9. Метадані: Unicode у Producer/Title, /Info як прямий словник, без /Info.
d = pymupdf.open(f"{out}/mixed.pdf")
d.set_metadata({"producer": "Тест – Producer ✓", "title": "Заголовок (з дужками) \\ і т.д.", "author": ""})
d.save(f"{out}/meta_unicode.pdf")
d = pymupdf.open(f"{out}/single.pdf")
d.xref_set_key(-1, "Info", "<</Producer(Direct dict)/Title(inline)>>")
d.save(f"{out}/meta_direct.pdf")
d = pymupdf.open(f"{out}/single.pdf")
d.xref_set_key(-1, "Info", "null")
d.save(f"{out}/meta_none.pdf")

# 10. Вже обрізані: оригіналом >=2.0 (для -r, -pc) і «старим» <2.0 (Producer + ArtBox).
crop(["-p", "20", "-u", "-o", f"{out}/precropped.pdf", f"{out}/mixed.pdf"], quiet=True)
d = pymupdf.open(f"{out}/boxes.pdf")
for pg in d:
    mb = pg.mediabox
    d.xref_set_key(pg.xref, "ArtBox", f"[{mb.x0} {mb.y0} {mb.x1} {mb.y1}]")
    d.xref_set_key(pg.xref, "MediaBox", f"[{mb.x0 + 30} {mb.y0 + 40} {mb.x1 - 50} {mb.y1 - 20}]")
d.set_metadata({"producer": "OldTool (Cropped by pdfCropMargins.)"})
d.save(f"{out}/precropped_old.pdf")

import os; os.remove(f"{out}/_tmp.pdf")
print("corpus:", sorted(os.listdir(out)))
