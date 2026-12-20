# pdf-cropping

A website that crops the white margins of PDF files, entirely in the browser.

Files never leave your computer: there is no server-side code. The page loads
[MuPDF](https://mupdf.com) compiled to WebAssembly and a JavaScript port of
[pdfCropMargins](https://github.com/abarker/pdfCropMargins) 2.2.1, and crops the file locally.
With the same options it produces the same output, byte for byte, as the original Python tool
(see [Accuracy](#accuracy)).

The default settings match the original container: `-s -u -cs -p4 30 3 30 3`, that is, keep 30% of the
left and right margins and 3% of the top and bottom ones, crop all pages to the same box and make
them the same size. The settings panel changes these values; *Command-line options* accepts any
other pdfCropMargins option except the ones that need Ghostscript or pdftoppm.

## Using it

Open the published site, drop PDF files on it, download the results. Password-protected
PDFs ask for the password; it is used for that file only and never stored.

## Development

Requirements: Node.js 20 or later.

```sh
npm ci
npm run build    # builds the static site into dist/
npm run serve    # serves dist/ at http://127.0.0.1:8765 (PORT=... to change)
```

`dist/` is a plain static site and can be hosted anywhere that serves `.wasm` files.
The site's own code is in `src/web/`, the cropping code in `src/pdfcropmargins/`.

### Command line

The same port works in Node.js:

```sh
node bin/cli.mjs input.pdf -p 10 -u -s      # writes input_cropped.pdf
```

The exit code and the output file name follow pdfCropMargins.

## Tests

The tests compare the port with the original pdfCropMargins, so they need Python 3.12
(the version in the original container) with the pinned packages:

```sh
python3.12 -m venv .venv && . .venv/bin/activate
pip install -r tests/requirements.txt
npx playwright install chromium    # once, for the browser test
npm test
```

| Script | What it checks |
|---|---|
| `test:web` | settings and command-line parsing of the website |
| `test:corpus` | builds the test PDFs into `tests/work/` |
| `test:unit` | argument parsing, rounding and image filters against Python, value by value |
| `test:e2e` | 85 option sets × the test PDFs: output files, crop data, warnings and exit codes |
| `test:restore` | restoring files cropped by the other implementation, both ways |
| `test:browser` | the built site in Chromium: same bytes as Node, passwords, errors, no network requests |

`test:e2e` also takes your own files: put them in `tests/work/corpus/` after `test:corpus`.

## Deployment

`.github/workflows/ci.yml` runs all tests on every push and pull request, and on a push to
`main` publishes `dist/` to GitHub Pages. In the repository's Settings → Pages,
set Source to **GitHub Actions** once.

## Accuracy

Against pdfCropMargins 2.2.1 on Python 3.12.13 (the version in the original image):
1870 of 1870 end-to-end cases are identical, 30,915 of 30,915 unit values,
and 114 of 114 cross-restore checks. Details and the research behind the port are in
[docs/static-site-research.md](docs/static-site-research.md) (Ukrainian).

## License

Copyright (C) 2026 Oleh

This program is free software: you can redistribute it and/or modify it under the terms
of the GNU Affero General Public License as published by the Free Software Foundation,
either version 3 of the License, or (at your option) any later version. See `LICENSE`.

Files derived from [pdfCropMargins](https://github.com/abarker/pdfCropMargins) remain under
GPL-3.0-or-later (see their headers and `THIRD_PARTY_NOTICES.md`).
Versions of this repository published before this change were released under the MIT License.
