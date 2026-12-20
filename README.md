# pdf-cropping

A website that crops the white margins of PDF files, entirely in the browser.

Files never leave your computer: there is no server-side code. The page loads
[MuPDF](https://mupdf.com) compiled to WebAssembly and a JavaScript port of
[pdfCropMargins](https://github.com/abarker/pdfCropMargins) 2.2.1, and crops the file locally.
With the same options it produces the same output, byte for byte, as the original Python tool
(see [Accuracy](#accuracy)).

The default settings match the original container: `-s -u -cs -p4 30 3 30 3`, that is, keep 30% of the
left and right margins and 3% of the top and bottom ones, crop all pages to the same box and make
them the same size. The settings panel covers the other options that change the result, and
*Command line* accepts any pdfCropMargins option except the ones that need Ghostscript or pdftoppm.

## Using it

Open [the site](https://pdf.notdevelopers.dev/) and drop PDF files on it, or use **Add PDFs**.
Each file is cropped as soon as it is added.

- **Settings** (left panel) are the pdfCropMargins options with plain names: the share of each margin
  to keep, extra trimming and edges to ignore in points, cropping all pages alike, odd and even pages
  separately, centering, which pages to crop, a fixed page shape, how white is detected (threshold,
  resolution, smoothing for scans), undoing an earlier crop, and keeping undo information.
  Every setting explains itself on hover or with its **?** button. **Presets** set common combinations.
  *Command line* shows the matching pdfCropMargins options and accepts any other option, except
  the ones that need Ghostscript or pdftoppm.
- Settings are remembered in the browser; **Save to file** and **Load from file** move them
  between browsers or share them, and **Restore defaults** goes back to the original options.
- Each file in the list has **Show pages** (every page of the original with the part that is cut off
  shaded and the new edge dashed, with the page size before and after), **Download**, **Crop again**
  and **Remove**. When the settings change, older results are marked, and **Crop all again** applies the
  new settings to every file. **Download all as ZIP** saves every result at once.
- Password-protected PDFs use the password field above the list; it is used for that file only and never stored.
- After the first visit the page also works offline, and browsers that support it offer to install
  it as an app. When a new version is published, the page offers to reload once the open tab is idle.

## Development

Requirements: Node.js 20 or later.

```sh
npm ci
npm run build    # builds the static site into dist/
npm run serve    # serves dist/ at http://127.0.0.1:8765 (PORT=... to change)
```

`dist/` is a plain static site and can be hosted anywhere that serves `.wasm` files.
The site's own code is in `src/web/`, the cropping code in `src/pdfcropmargins/`.
The build also writes the offline file list and a content hash into `dist/sw.js`, so every
change to the site becomes a new offline version. After changing `src/web/icon.svg`, run
`npm run icons` to regenerate the PNG icons.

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
| `test:web` | every setting and the option it produces, presets, settings files, command-line parsing and the ZIP writer (checked with Python's `zipfile`) |
| `test:corpus` | builds the test PDFs into `tests/work/` |
| `test:unit` | argument parsing, rounding and image filters against Python, value by value |
| `test:e2e` | 93 option sets × the test PDFs, including the presets and setting combinations of the website (`tests/ui_cases.mjs`): output files, crop data, warnings and exit codes |
| `test:restore` | restoring files cropped by the other implementation, both ways |
| `test:browser` | the built site in Chromium: same bytes as Node, passwords, errors, presets, explanations, extra settings, cropping again, page previews, ZIP, settings files, offline use and updates, no network requests |

`test:e2e` also takes your own files: put them in `tests/work/corpus/` after `test:corpus`.

## Deployment

`.github/workflows/ci.yml` runs all tests on every push and pull request, and on a push to
`main` publishes `dist/` to GitHub Pages. In the repository's Settings → Pages,
set Source to **GitHub Actions** once.

## Accuracy

Against pdfCropMargins 2.2.1 on Python 3.12.13 (the version in the original image):
all end-to-end cases are identical (1860 on the test PDFs, plus the cases on real documents), 30,915 of 30,915 unit values,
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
