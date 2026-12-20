# Порівняння бекендів (дослідження)

Це не частина сайту. Тут перший, спрощений прототип, на якому порівнювалися два способи
рендерити й записувати PDF у браузері (розділ 2 і таблиця вимірів у
[`../static-site-research.md`](../static-site-research.md)):

| Файл | Що робить |
|---|---|
| `cropcore.mjs` | Спрощений порт арифметики pdfCropMargins (`-s -u -cs -p4 -m -t`) |
| `backend_mupdf.mjs` | Рендер, рамки й запис через mupdf.js |
| `backend_pdfjs.mjs` | Рендер через pdf.js, запис через pdf-lib |
| `gen_test_pdfs.py` | Тестові PDF: стаття, мікс розмірів і поворотів, «скан» |
| `reference_pdfcropmargins.py` | Еталон: справжній pdfCropMargins, пише `pdfs/ref.json` |
| `compare.mjs` | Проганяє обидва бекенди й порівнює рамки з еталоном |

```bash
cd docs/backend-comparison
npm install
python3.12 -m venv .venv && .venv/bin/pip install pdfCropMargins==2.2.1
mkdir -p pdfs/in pdfs/out_ref
.venv/bin/python gen_test_pdfs.py pdfs/in && rm pdfs/in/mixed.pdf
.venv/bin/python reference_pdfcropmargins.py pdfs article.pdf mixed2.pdf scan.pdf
npm run compare
```

Робочий сайт і повний порт лежать у корені репозиторію (`src/`), див. кореневий `README.md`.
