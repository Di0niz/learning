"""Приём снимков результатов курсов и запись в Yandex Object Storage.

Запрос: POST, тело — JSON {"token", "course", "auto", "snapshot"} (Content-Type text/plain,
чтобы браузер не делал CORS preflight). Снимок пишется в
  results/<course>/latest.json
  results/<course>/<YYYY>/<время>[-auto].json

Окружение:
  SAVE_TOKEN — секрет, который вводится на устройствах;
  BUCKET     — имя бакета.
Доступ к бакету — через сервисный аккаунт функции (IAM-токен из context), без статических ключей.
"""

import base64
import datetime
import hmac
import json
import os
import re
import urllib.error
import urllib.request

MAX_BODY = 2 * 1024 * 1024
COURSE_RE = re.compile(r"^[a-z0-9-]{1,40}$")
CORS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
}


def reply(status, payload):
    headers = dict(CORS)
    headers["Content-Type"] = "application/json; charset=utf-8"
    return {"statusCode": status, "headers": headers, "body": json.dumps(payload, ensure_ascii=False)}


def put_object(bucket, key, data, iam_token):
    req = urllib.request.Request(
        "https://storage.yandexcloud.net/%s/%s" % (bucket, key),
        data=data,
        method="PUT",
        headers={
            "X-YaCloud-SubjectToken": iam_token,
            "Content-Type": "application/json; charset=utf-8",
        },
    )
    with urllib.request.urlopen(req, timeout=10) as resp:
        resp.read()


def handler(event, context):
    method = (event.get("httpMethod") or "POST").upper()
    if method == "OPTIONS":
        return {"statusCode": 204, "headers": dict(CORS), "body": ""}
    if method != "POST":
        return reply(405, {"error": "Только POST"})

    raw = event.get("body") or ""
    if event.get("isBase64Encoded"):
        raw = base64.b64decode(raw).decode("utf-8")
    if len(raw) > MAX_BODY:
        return reply(413, {"error": "Слишком большой снимок"})

    try:
        req = json.loads(raw)
    except ValueError:
        return reply(400, {"error": "Некорректный JSON"})
    if not isinstance(req, dict):
        return reply(400, {"error": "Некорректный запрос"})

    expected = os.environ.get("SAVE_TOKEN", "")
    if not expected or not hmac.compare_digest(str(req.get("token", "")).encode(), expected.encode()):
        return reply(401, {"error": "Неверный токен"})

    course = str(req.get("course", ""))
    if not COURSE_RE.match(course):
        return reply(400, {"error": "Некорректный курс"})
    snapshot = req.get("snapshot")
    if not isinstance(snapshot, dict):
        return reply(400, {"error": "Нет снимка"})

    now = datetime.datetime.now(datetime.timezone.utc)
    snapshot["receivedAt"] = now.isoformat()
    data = json.dumps(snapshot, ensure_ascii=False, indent=1).encode("utf-8")
    suffix = "-auto" if req.get("auto") else ""
    keys = [
        "results/%s/latest.json" % course,
        "results/%s/%s/%s%s.json" % (course, now.strftime("%Y"), now.strftime("%Y-%m-%dT%H-%M-%SZ"), suffix),
    ]

    iam_token = (getattr(context, "token", None) or {}).get("access_token")
    if not iam_token:
        return reply(500, {"error": "У функции нет сервисного аккаунта"})
    try:
        for key in keys:
            put_object(os.environ["BUCKET"], key, data, iam_token)
    except urllib.error.HTTPError as e:
        print("storage error", e.code, e.read()[:500])
        return reply(502, {"error": "Хранилище ответило %d" % e.code})

    return reply(200, {"ok": True, "key": keys[1]})
