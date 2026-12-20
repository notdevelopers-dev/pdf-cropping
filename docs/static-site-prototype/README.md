# Обрізання полів PDF у браузері: прототип

Повний порт [pdfCropMargins](https://github.com/abarker/pdfCropMargins) 2.2.1 на JavaScript
поверх [mupdf.js](https://github.com/ArtifexSoftware/mupdf.js) (MuPDF у WebAssembly).
Результат побітово збігається з оригінальним Python-інструментом із гілки `temp`.
Звіт з порівнянням варіантів і результатами перевірки: [`../static-site-research.md`](../static-site-research.md).

Ліцензія — **AGPL-3.0-or-later** (кореневий `LICENSE`), як і для всього репозиторію;
сторонні компоненти й файли під GPL-3.0 — у `THIRD_PARTY_NOTICES.md`.

## Сайт

```bash
npm install
npm run prepare-site     # копіює mupdf.js і порт у site/
npm run serve            # http://localhost:8765
```

У полі «Опції» — ті самі аргументи, що й для `pdfcropmargins` у командному рядку
(за замовчуванням — `src/liboptions.py`). Файли обробляються у Web Worker і нікуди
не надсилаються. Для публікації достатньо викласти вміст `site/` на будь-який
статичний хостинг; `.wasm` бажано віддавати стисненим (`mupdf-wasm.wasm.br` уже є).

## Командний рядок (Node)

```bash
node cli.mjs file.pdf -v -s -u -cs -p4 30 3 30 3
```

Пише `file_cropped.pdf` у поточну теку, як і оригінал.

## Перевірка проти оригіналу

Потрібен Python 3.12 (як у `Dockerfile`) з тими самими версіями бібліотек:

```bash
python3.12 -m venv .venv && .venv/bin/pip install pdfCropMargins==2.2.1 pymupdf==2.3 pillow==13.0.0
export PATH="$PWD/.venv/bin:$PATH"
npm run corpus     # генерує тестові PDF у work/corpus і work/edge
npm test           # модульні тести + 85 наборів опцій × усі PDF, оригінал проти порту
```

Свої PDF можна додати так: `python -I harness/run_ref.py work/corpus МОЯ_ТЕКА --out work/e2e`,
те саме для `node harness/run_js.mjs`, далі `python -I harness/compare.py work/e2e --render`.
Перехресне відновлення (`-r`): див. заголовок `harness/cross_restore.py`.

| Файл | Призначення |
|---|---|
| `pdfcropmargins/core.mjs` | Алгоритм pdfCropMargins і поведінка PyMuPDF |
| `pdfcropmargins/argparse.mjs`, `argspec.mjs` | Розбір опцій як в argparse (специфікацію знято `dump_argspec.py`) |
| `pdfcropmargins/pillow.mjs`, `pyutil.mjs` | Фільтри Pillow; `round`, `repr`, `float`, `int` як у Python |
| `harness/` | Корпус, `cases.json`, прогін оригіналу (`run_ref.py`) і порту (`run_js.mjs`), `compare.py`, модульні тести |
| `cropcore.mjs`, `backend_*.mjs`, `compare.mjs` | Перший прототип: порівняння mupdf.js і pdf.js + pdf-lib |
