#!/usr/bin/env bash
# Скачивает снимки результатов из бакета в results/ (в git не попадает).
# Снимки с датой не меняются и повторно не скачиваются; latest.json обновляется всегда.
#
#   [YC_PROFILE=learning] cloud/fetch-results.sh [course]   # без аргумента — все курсы
set -euo pipefail

yc() { command yc ${YC_PROFILE:+--profile "$YC_PROFILE"} "$@"; }

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
BUCKET="$(cat "$HERE/.bucket")"
PREFIX="results/${1:+$1/}"

# `yc storage s3 cp --recursive` в yc 1.41 молча ничего не скачивает, поэтому по одному объекту.
yc storage s3api list-objects --bucket "$BUCKET" --prefix "$PREFIX" --format json \
  | python3 -c 'import sys,json;[print(o["key"]) for o in json.load(sys.stdin).get("contents") or []]' \
  | while read -r key; do
      dest="$ROOT/$key"
      if [ -f "$dest" ] && [ "$(basename "$key")" != latest.json ]; then continue; fi
      mkdir -p "$(dirname "$dest")"
      yc storage s3 cp "s3://$BUCKET/$key" "$dest" >/dev/null
      echo "$key"
    done
echo "Снимки в $ROOT/$PREFIX"
