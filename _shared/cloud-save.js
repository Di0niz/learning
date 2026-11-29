/*
 * Сохранение результатов курса: снимок localStorage → Yandex Object Storage.
 *
 * Подключение (последним скриптом на странице):
 *   <script src="../_shared/cloud-save.js" data-course="telegram" data-key="tgcourse:v1"></script>
 *
 * Снимок уходит POST-запросом с Content-Type text/plain (без CORS preflight)
 * в Cloud Function из cloud/function. Функция проверяет токен и кладёт JSON в бакет:
 *   results/<course>/latest.json и results/<course>/<время>.json
 * Токен вводится один раз на каждом устройстве и хранится в localStorage.
 */
(function () {
  "use strict";

  // Адрес функции после деплоя (cloud/deploy.sh печатает его в конце).
  var ENDPOINT = "https://functions.yandexcloud.net/d4edqujnf7spgbb07nht";

  var me = document.currentScript;
  var COURSE = me && me.getAttribute("data-course");
  var KEY = me && me.getAttribute("data-key");
  if (!COURSE || !KEY) return;

  var TOKEN_KEY = "cloudsave:token";
  var META_KEY = "cloudsave:" + COURSE;
  var AUTO_MIN_INTERVAL = 10 * 60 * 1000;

  function readJSON(k) {
    try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; }
  }
  function writeJSON(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {}
  }
  function token() { return localStorage.getItem(TOKEN_KEY) || ""; }
  function meta() { return readJSON(META_KEY) || {}; }
  function stamp(d) { return d.toISOString().replace(/[:.]/g, "-"); }
  function fmtTime(iso) {
    if (!iso) return "ещё не сохранялось";
    var d = new Date(iso);
    return d.toLocaleDateString("ru-RU") + " " + d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
  }

  function snapshot() {
    var raw = localStorage.getItem(KEY) || "null";
    var data;
    try { data = JSON.parse(raw); } catch (e) { data = raw; }
    return {
      format: "learning-snapshot/1",
      course: COURSE,
      storageKey: KEY,
      page: location.pathname.split("/").slice(-2).join("/"),
      savedAt: new Date().toISOString(),
      device: navigator.userAgent,
      data: data
    };
  }

  // Простой хеш, чтобы автосохранение не отправляло неизменённые данные.
  function hash(s) {
    var h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return String(h);
  }

  function body(snap, auto) {
    return JSON.stringify({ token: token(), course: COURSE, auto: !!auto, snapshot: snap });
  }

  function remember(raw) {
    var m = meta();
    m.lastAt = new Date().toISOString();
    m.lastHash = hash(raw);
    writeJSON(META_KEY, m);
  }

  function upload() {
    var snap = snapshot();
    return fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: body(snap, false)
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.status === 401) { localStorage.removeItem(TOKEN_KEY); throw new Error("Неверный токен"); }
        if (!r.ok) throw new Error(j.error || ("Ошибка " + r.status));
        remember(localStorage.getItem(KEY) || "");
        return j;
      });
    });
  }

  // При уходе со страницы (на телефоне — переключение приложения) тихо
  // отправляем снимок, если данные изменились и прошло достаточно времени.
  function autoUpload() {
    if (!ENDPOINT || !token() || !navigator.sendBeacon) return;
    var raw = localStorage.getItem(KEY) || "";
    var m = meta();
    if (!raw || m.lastHash === hash(raw)) return;
    if (m.lastAt && Date.now() - new Date(m.lastAt).getTime() < AUTO_MIN_INTERVAL) return;
    var blob = new Blob([body(snapshot(), true)], { type: "text/plain;charset=utf-8" });
    if (navigator.sendBeacon(ENDPOINT, blob)) remember(raw);
  }
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") autoUpload();
  });

  function downloadFile() {
    var snap = snapshot();
    var name = COURSE + "-" + stamp(new Date()) + ".json";
    var text = JSON.stringify(snap, null, 2);
    var file;
    try { file = new File([text], name, { type: "application/json" }); } catch (e) {}
    // На телефоне — системное меню «Поделиться» (сохранить в Файлы, отправить в мессенджер).
    var touch = window.matchMedia && matchMedia("(pointer: coarse)").matches;
    if (touch && file && navigator.canShare && navigator.canShare({ files: [file] })) {
      return navigator.share({ files: [file], title: name }).catch(function () {});
    }
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    return Promise.resolve();
  }

  /* --- интерфейс --- */
  var css =
    ".cs-fab{position:fixed;right:16px;bottom:16px;z-index:40;font:600 14px/1 system-ui,-apple-system,sans-serif;" +
    "padding:12px 16px;border-radius:999px;border:1px solid var(--line,#ccc);cursor:pointer;" +
    "background:var(--surface,var(--paper,#fff));color:var(--ink,#111);box-shadow:0 4px 16px rgba(0,0,0,.15)}" +
    ".cs-fab:focus-visible,.cs-panel button:focus-visible{outline:2px solid var(--accent,var(--ok,#06c));outline-offset:2px}" +
    ".cs-panel{position:fixed;right:16px;bottom:68px;z-index:41;width:min(320px,calc(100vw - 32px));padding:16px;border-radius:14px;" +
    "border:1px solid var(--line,#ccc);background:var(--surface,var(--paper,#fff));color:var(--ink,#111);" +
    "box-shadow:0 8px 28px rgba(0,0,0,.2);font:14px/1.45 system-ui,-apple-system,sans-serif}" +
    ".cs-panel[hidden],.cs-panel [hidden]{display:none!important}.cs-panel b{display:block;margin-bottom:4px}" +
    ".cs-panel p{margin:0 0 12px;color:var(--muted,#666)}" +
    ".cs-panel button{display:block;width:100%;margin-top:8px;padding:12px;border-radius:10px;font:600 14px system-ui,-apple-system,sans-serif;" +
    "cursor:pointer;border:1px solid var(--line,#ccc);background:transparent;color:inherit}" +
    ".cs-panel .cs-main{background:var(--accent,var(--ok,#06c));border-color:transparent;color:#fff}" +
    ".cs-panel .cs-link{border:0;padding:6px;font-weight:400;color:var(--muted,#666);text-decoration:underline}" +
    ".cs-panel .cs-msg{min-height:1.4em;margin:10px 0 0}" +
    "@media print{.cs-fab,.cs-panel{display:none}}";
  var st = document.createElement("style");
  st.textContent = css;
  document.head.appendChild(st);

  var fab = document.createElement("button");
  fab.type = "button";
  fab.className = "cs-fab";
  fab.textContent = "Результаты";
  fab.setAttribute("aria-expanded", "false");
  fab.setAttribute("aria-controls", "cs-panel");

  var panel = document.createElement("div");
  panel.className = "cs-panel";
  panel.id = "cs-panel";
  panel.hidden = true;
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Сохранение результатов");
  panel.innerHTML =
    "<b>Сохранить результаты</b>" +
    "<p>Ответы, отметки и журналы этого курса. По снимку можно разобрать прогресс и получить обратную связь.</p>" +
    "<button type=\"button\" class=\"cs-main\" data-cs=\"cloud\">Сохранить в облако</button>" +
    "<button type=\"button\" data-cs=\"file\">Скачать файлом</button>" +
    "<button type=\"button\" class=\"cs-link\" data-cs=\"forget\" hidden>Забыть токен на этом устройстве</button>" +
    "<p class=\"cs-msg\" role=\"status\" aria-live=\"polite\"></p>";

  var msg = panel.querySelector(".cs-msg");
  var cloudBtn = panel.querySelector("[data-cs=cloud]");
  var forgetBtn = panel.querySelector("[data-cs=forget]");

  function refresh() {
    cloudBtn.hidden = !ENDPOINT;
    forgetBtn.hidden = !ENDPOINT || !token();
    msg.textContent = ENDPOINT ? "Последнее сохранение в облако: " + fmtTime(meta().lastAt) : "";
  }
  function toggle(open) {
    panel.hidden = !open;
    fab.setAttribute("aria-expanded", String(open));
    if (open) refresh();
  }

  fab.addEventListener("click", function () { toggle(panel.hidden); });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && !panel.hidden) { toggle(false); fab.focus(); }
  });
  document.addEventListener("click", function (e) {
    if (!panel.hidden && !panel.contains(e.target) && e.target !== fab) toggle(false);
  });

  panel.addEventListener("click", function (e) {
    var b = e.target.closest("[data-cs]");
    if (!b) return;
    var act = b.getAttribute("data-cs");
    if (act === "file") { downloadFile(); return; }
    if (act === "forget") { localStorage.removeItem(TOKEN_KEY); refresh(); msg.textContent = "Токен удалён с этого устройства."; return; }
    if (act === "cloud") {
      if (!token()) {
        var t = (window.prompt("Токен для сохранения (вводится один раз на устройстве):") || "").trim();
        if (!t) return;
        localStorage.setItem(TOKEN_KEY, t);
      }
      cloudBtn.disabled = true;
      msg.textContent = "Сохраняю…";
      upload().then(function () {
        refresh();
        msg.textContent = "Сохранено: " + fmtTime(meta().lastAt);
      }, function (err) {
        refresh();
        msg.textContent = (err && err.message === "Неверный токен")
          ? "Неверный токен. Нажмите ещё раз и введите заново."
          : "Не удалось сохранить (" + ((err && err.message) || "нет сети") + "). Можно скачать файлом.";
      }).then(function () { cloudBtn.disabled = false; });
    }
  });

  document.body.appendChild(panel);
  document.body.appendChild(fab);
})();
