# Сторонні компоненти

Увесь репозиторій поширюється за **AGPL-3.0-or-later** (кореневий `LICENSE`), якщо в заголовку
файлу (`SPDX-License-Identifier`) не вказано інше. Файли, похідні від pdfCropMargins
(`pdfcropmargins/argspec.mjs`, частково `pdfcropmargins/core.mjs`, `cropcore.mjs`,
`backend_pdfjs.mjs`), лишаються під GPL-3.0-or-later, як вимагає GPL; розділ 13 GPLv3 дозволяє
поєднувати їх з AGPL-кодом. Це технічне оформлення, а не юридична консультація.

| Компонент | Версія | Ліцензія | Як використано | Вихідний код |
|---|---|---|---|---|
| pdfCropMargins, © 2014 Allen Barker | 2.2.1 | GPL-3.0-or-later | Алгоритм і опції портовано на JS (`pdfcropmargins/*.mjs`); `argspec.mjs` згенеровано з його argparse | https://github.com/abarker/pdfCropMargins |
| MuPDF / mupdf.js, © Artifex Software | 1.28.6 | AGPL-3.0-or-later | Рендеринг і запис PDF (WASM), лежить у `site/vendor/mupdf` | https://github.com/ArtifexSoftware/mupdf.js, https://mupdf.com/releases |
| PyMuPDF, © Artifex Software | 2.3 | AGPL-3.0-or-later | Поведінку `JM_mediabox`, `JM_cropbox`, `_set_pagebox`, `set_metadata`, `Rect.intersect` відтворено в `core.mjs` | https://github.com/pymupdf/PyMuPDF |
| Pillow, © 2010 Jeffrey 'Alex' Clark and contributors; PIL © 1997-2011 Secret Labs AB, © 1995-2011 Fredrik Lundh and contributors | 13.0.0 | MIT-CMU | Відтворено `ImageFilter.BLUR` / `SMOOTH_MORE` (Filter5x5), `point`, `getbbox` у `pillow.mjs` | https://github.com/python-pillow/Pillow |
| CPython (`argparse`, `round`, `float`, `repr`) | 3.12 | PSF-2.0 | Відтворено поведінку в `argparse.mjs` і `pyutil.mjs` (без копіювання коду) | https://github.com/python/cpython |

Лише для дослідницьких порівнянь (`compare.mjs`, `backend_pdfjs.mjs`), **не** входять до сайту:
pdf.js (`pdfjs-dist` 6.5.438, Apache-2.0), pdf-lib 1.17.1 (MIT), @napi-rs/canvas 1.2.1 (MIT).

GPLv3 (розділ 13) дозволяє поєднувати GPL-код з AGPLv3-кодом; поєднаний твір
поширюється за умовами AGPLv3. Тому сайт, що вантажить mupdf.js, має пропонувати
відвідувачам свій вихідний код. Тут це виконано так: файли сайту не мініфікуються,
у підвалі сторінки є посилання на `LICENSE`, цей файл і на код, а mupdf.js підтягується
з npm-пакета разом із його `LICENSE`.

Повний текст ліцензії Pillow (з `pillow-13.0.0.dist-info/licenses/LICENSE`):

```text
The Python Imaging Library (PIL) is

    Copyright © 1997-2011 by Secret Labs AB
    Copyright © 1995-2011 by Fredrik Lundh and contributors

Pillow is the friendly PIL fork. It is

    Copyright © 2010 by Jeffrey 'Alex' Clark and contributors

Like PIL, Pillow is licensed under the open source MIT-CMU License:

By obtaining, using, and/or copying this software and/or its associated
documentation, you agree that you have read, understood, and will comply
with the following terms and conditions:

Permission to use, copy, modify and distribute this software and its
documentation for any purpose and without fee is hereby granted,
provided that the above copyright notice appears in all copies, and that
both that copyright notice and this permission notice appear in supporting
documentation, and that the name of Secret Labs AB or the author not be
used in advertising or publicity pertaining to distribution of the software
without specific, written prior permission.

SECRET LABS AB AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS
SOFTWARE, INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS.
IN NO EVENT SHALL SECRET LABS AB OR THE AUTHOR BE LIABLE FOR ANY SPECIAL,
INDIRECT OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM
LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE
OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR
PERFORMANCE OF THIS SOFTWARE.
```
