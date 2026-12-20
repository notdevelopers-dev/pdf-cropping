# SPDX-License-Identifier: AGPL-3.0-or-later
import pymupdf, random, sys
out = sys.argv[1]
random.seed(1)
lorem = "Lorem ipsum dolor sit amet, consectetur adipiscing elit. " * 6
# 1. article: 12 pages A4, text block varying, page numbers in footer
d = pymupdf.open()
for i in range(12):
    p = d.new_page(width=595, height=842)
    x0 = 90 + (10 if i % 2 else -10)
    p.insert_textbox(pymupdf.Rect(x0, 120, x0+400, 700), lorem*3, fontsize=10)
    p.insert_text((290, 780), str(i+1), fontsize=9)
    if i == 0:
        p.insert_text((20, 400), "arXiv:2612.00001", fontsize=9, rotate=90)
d.save(f"{out}/article.pdf")
# 2. mixed: A4 + Letter + landscape + rotated + nonzero origin + blank
d = pymupdf.open()
for (w, h, rot) in [(595,842,0),(612,792,0),(842,595,0),(595,842,90)]:
    p = d.new_page(width=w, height=h)
    p.insert_textbox(pymupdf.Rect(100, 150, w-120, h-200), lorem, fontsize=11)
    p.draw_rect(pymupdf.Rect(100,150,w-120,h-200), color=(0.6,0.6,0.6))
    p.set_rotation(rot)
p = d.new_page(width=595, height=842)  # blank
p = d.new_page(width=595, height=842)
p.insert_textbox(pymupdf.Rect(150, 200, 450, 600), lorem, fontsize=11)
d.save(f"{out}/mixed.pdf")
# set nonzero-origin mediabox on last page via raw xref
d = pymupdf.open(f"{out}/mixed.pdf")
d.xref_set_key(d[5].xref, "MediaBox", "[50 50 645 892]")
d.save(f"{out}/mixed2.pdf"); 
# 3. scan-like: page = grey noisy raster image
import io
from PIL import Image, ImageDraw
d = pymupdf.open()
for i in range(4):
    im = Image.new("L", (1240, 1754), 235)
    px = im.load()
    for _ in range(4000):
        px[random.randrange(1240), random.randrange(1754)] = random.randrange(150, 235)
    dr = ImageDraw.Draw(im)
    for y in range(300, 1400, 30):
        dr.rectangle([200, y, 1000 + random.randrange(-50, 50), y+12], fill=40)
    dr.rectangle([0,0,40,1754], fill=90)   # dark scanner edge
    b = io.BytesIO(); im.save(b, "PNG")
    p = d.new_page(width=595, height=842)
    p.insert_image(p.rect, stream=b.getvalue())
d.save(f"{out}/scan.pdf")
