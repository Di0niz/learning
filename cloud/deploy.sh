#!/usr/bin/env bash
# Разворачивает приём результатов в Yandex Cloud:
#   приватный бакет, сервисный аккаунт с правом загрузки, публичная Cloud Function.
# Повторный запуск безопасен: существующие ресурсы переиспользуются, выпускается новая версия функции.
#
#   [YC_PROFILE=learning] cloud/deploy.sh <bucket-name> [folder-id]
#
# Токен для устройств хранится в cloud/.token (в git не попадает).
set -euo pipefail

yc() { command yc ${YC_PROFILE:+--profile "$YC_PROFILE"} "$@"; }

BUCKET="${1:?Укажите имя бакета: cloud/deploy.sh <bucket-name> [folder-id]}"
FOLDER_ID="${2:-$(yc config get folder-id)}"
SA_NAME="learning-results-writer"
FN_NAME="learning-results"
HERE="$(cd "$(dirname "$0")" && pwd)"
TOKEN_FILE="$HERE/.token"
JS="$HERE/../_shared/cloud-save.js"

F=(--folder-id "$FOLDER_ID")

if ! yc storage bucket get "$BUCKET" >/dev/null 2>&1; then
  yc storage bucket create --name "$BUCKET" "${F[@]}" --default-storage-class standard
fi

SA_ID="$(yc iam service-account get "$SA_NAME" "${F[@]}" --format json 2>/dev/null | python3 -c 'import sys,json;print(json.load(sys.stdin)["id"])' 2>/dev/null || true)"
if [ -z "$SA_ID" ]; then
  SA_ID="$(yc iam service-account create --name "$SA_NAME" "${F[@]}" --format json | python3 -c 'import sys,json;print(json.load(sys.stdin)["id"])')"
fi
# Только загрузка объектов: читать и удалять результаты функция не может.
yc resource-manager folder add-access-binding "$FOLDER_ID" \
  --role storage.uploader --subject "serviceAccount:$SA_ID" >/dev/null 2>&1 || true

if [ ! -s "$TOKEN_FILE" ]; then
  python3 -c 'import secrets;print(secrets.token_urlsafe(24))' > "$TOKEN_FILE"
  chmod 600 "$TOKEN_FILE"
fi

if ! yc serverless function get "$FN_NAME" "${F[@]}" >/dev/null 2>&1; then
  yc serverless function create --name "$FN_NAME" "${F[@]}" >/dev/null
fi
yc serverless function version create \
  --function-name "$FN_NAME" "${F[@]}" \
  --runtime python312 \
  --entrypoint index.handler \
  --memory 128m \
  --execution-timeout 15s \
  --service-account-id "$SA_ID" \
  --source-path "$HERE/function" \
  --environment "BUCKET=$BUCKET,SAVE_TOKEN=$(cat "$TOKEN_FILE")" >/dev/null
yc serverless function allow-unauthenticated-invoke "$FN_NAME" "${F[@]}" >/dev/null

FN_ID="$(yc serverless function get "$FN_NAME" "${F[@]}" --format json | python3 -c 'import sys,json;print(json.load(sys.stdin)["id"])')"
URL="https://functions.yandexcloud.net/$FN_ID"
sed -i.bak -E "s|^  var ENDPOINT = \".*\";|  var ENDPOINT = \"$URL\";|" "$JS" && rm -f "$JS.bak"
echo "$BUCKET" > "$HERE/.bucket"

echo "Функция: $URL (записана в _shared/cloud-save.js)"
echo "Токен для устройств: $(cat "$TOKEN_FILE")"
