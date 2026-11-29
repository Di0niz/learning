#!/usr/bin/env bash
# Скачивает снимки результатов из бакета в results/ (в git не попадает).
#
#   cloud/fetch-results.sh [course]   # без аргумента — все курсы
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
BUCKET="$(cat "$HERE/.bucket")"
DEST="$HERE/../results"
PREFIX="results/${1:+$1/}"

mkdir -p "$DEST"
yc storage s3 cp --recursive "s3://$BUCKET/$PREFIX" "$DEST/${1:+$1/}"
echo "Снимки в $DEST"
