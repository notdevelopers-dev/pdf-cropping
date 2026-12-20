#!/usr/bin/env bash
set -euo pipefail

PROJECT="$HOME/pdfcrop"
IN="/mnt/shared/pdfs/in"

# Запам'ятати, які PDF лежать зараз
mapfile -d '' files < <(find "${IN:?}" -type f -iname '*.pdf' -print0)

if (( ${#files[@]} == 0 )); then
    echo "У $IN немає PDF, нічого робити"
    exit 0
fi

echo "Знайдено ${#files[@]} PDF."
cd "$PROJECT"

if docker compose run --rm cropper; then
    rm -f -- "${files[@]}"
    # прибрати теки, що лишилися порожніми (саму in не чіпаємо)
    find "$IN" -mindepth 1 -type d -empty -delete
    echo "Готово, оброблене прибрано з $IN"
else
    echo "Обробка завершилась помилкою — $IN не очищено" >&2
    exit 1
fi