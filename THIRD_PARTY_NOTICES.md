# Third-party notices

This project is licensed under the **GNU Affero General Public License v3.0 or later**
(see `LICENSE`), except where a file's `SPDX-License-Identifier` header says otherwise.
Files derived from pdfCropMargins (`src/pdfcropmargins/argspec.mjs`, parts of
`src/pdfcropmargins/core.mjs`, and `docs/backend-comparison/cropcore.mjs` and
`backend_pdfjs.mjs`) stay under GPL-3.0-or-later, as the GPL requires; section 13 of
GPLv3 allows combining them with AGPL-licensed code. This is a technical summary, not legal advice.

## Shipped with the website

| Component | Version | License | How it is used | Source |
|---|---|---|---|---|
| MuPDF / mupdf.js, © Artifex Software, Inc. | 1.28.6 | AGPL-3.0-or-later | PDF parsing, rendering and writing (WebAssembly), copied to `vendor/mupdf/` at build time with its `LICENSE` | https://github.com/ArtifexSoftware/mupdf.js, https://mupdf.com/releases |
| Archivo typeface, © 2020 The Archivo Project Authors | Google Fonts v25 (variable, Latin subset) | SIL Open Font License 1.1 | Interface font, `fonts/archivo-latin-var.woff2`; license in `fonts/OFL.txt` | https://github.com/Omnibus-Type/Archivo |

## Ported or re-implemented (no third-party files are copied)

| Component | Version | License | What was ported | Source |
|---|---|---|---|---|
| pdfCropMargins, © 2014 Allen Barker | 2.2.1 | GPL-3.0-or-later | Cropping algorithm and all options that affect the result, line by line (`src/pdfcropmargins/`); `argspec.mjs` is generated from its argument parser | https://github.com/abarker/pdfCropMargins |
| PyMuPDF, © Artifex Software, Inc. | 2.3 | AGPL-3.0-or-later | Behaviour of `JM_mediabox`, `JM_cropbox`, `_set_pagebox`, `set_metadata`, `Rect.intersect` in `core.mjs` | https://github.com/pymupdf/PyMuPDF |
| Pillow, © 2010 Jeffrey 'Alex' Clark and contributors; PIL © 1997-2011 Secret Labs AB, © 1995-2011 Fredrik Lundh and contributors | 13.0.0 | MIT-CMU | `ImageFilter.BLUR` / `SMOOTH_MORE` (Filter5x5), `point`, `getbbox` in `pillow.mjs` (license text below) | https://github.com/python-pillow/Pillow |
| CPython (`argparse`, `round`, `float`, `repr`, `list.sort`) | 3.12 | PSF-2.0 | Behaviour re-implemented in `argparse.mjs` and `pyutil.mjs`, no code copied | https://github.com/python/cpython |

## Development only (not shipped)

Playwright 1.63.0 (Apache-2.0) for the browser test; the original pdfCropMargins,
PyMuPDF and Pillow (installed from PyPI by `tests/requirements.txt`) as the reference in tests;
pdf.js (`pdfjs-dist` 6.5.438, Apache-2.0), pdf-lib 1.17.1 (MIT) and @napi-rs/canvas 1.2.1 (MIT)
in `docs/backend-comparison/`.

## Source code

The website is served unminified: every script it runs is its own source. The full source,
including the build and test scripts, is at https://github.com/notdevelopers-dev/pdf-cropping.

## Pillow license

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
