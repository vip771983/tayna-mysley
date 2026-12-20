/* errorlog.js — v0.92 (ТЗ п.4): КОЛЬЦЕВОЙ БУФЕР JS-ОШИБОК для «Центра помощи».
 *
 * Зачем: «Отправить отчёт» и «Написать нам» (чекбокс «приложить лог») должны приложить
 * автоматический лог — версия приложения, устройство/ОС и последние N JS-ошибок.
 * В APK страница открывается по file://, поэтому данные живут в JS-глобале
 * (как quotes-data.js → window.__VEDA_QUOTES__, help-content.js → window.__VEDA_HELP__).
 *
 * Файл подключается ДО app.js и ничего не требует от него: только window/location/navigator.
 * Ничего никуда не отправляет сам — только собирает (безопасно и предсказуемо для тестов).
 *
 * API: window.__VEDA_ERRLOG__
 *   push(rec)                 — добавить запись {kind, message, source, line, stack, at}
 *   list()                    — массив (копия) от старых к новым, максимум LIMIT
 *   count()                   — сколько записей сейчас в буфере
 *   clear()                   — очистить буфер
 *   device()                  — {ua, platform, os, screen, lang, mode: "apk"|"web", href}
 *   text(opts)                — готовый текст лога: шапка (версия/устройство) + ошибки
 *   version(v)                — сообщить версию приложения (её зовёт app.js)
 */
(function (global) {
  "use strict";

  var LIMIT = 20;                  // глубина кольцевого буфера (ТЗ: «последние N JS-ошибок»)
  var MAX_LEN = 600;               // обрезка одного сообщения/стека
  var buf = [];
  var appVersion = "";

  function cut(s, n) {
    s = (s == null) ? "" : String(s);
    return s.length > (n || MAX_LEN) ? s.slice(0, (n || MAX_LEN)) + "…" : s;
  }

  function isoNow() {
    try { return new Date().toISOString(); } catch (e) { return ""; }
  }

  function push(rec) {
    try {
      var r = rec || {};
      buf.push({
        kind: cut(r.kind || "error", 24),
        message: cut(r.message, MAX_LEN),
        source: cut(r.source, 200),
        line: (r.line == null ? null : r.line),
        col: (r.col == null ? null : r.col),
        stack: cut(r.stack, MAX_LEN),
        at: r.at || isoNow(),
        n: Number(r.n) > 1 ? Number(r.n) : undefined,   // сколько раз подряд повторилось
      });
      while (buf.length > LIMIT) buf.shift();
    } catch (e) { /* лог не должен ломать приложение */ }
    return buf.length;
  }

  function list() { return buf.slice(); }
  function count() { return buf.length; }
  function clear() { buf = []; return 0; }
  function version(v) { if (v) appVersion = String(v); return appVersion; }

  function device() {
    var ua = (typeof navigator !== "undefined" && navigator.userAgent) ? navigator.userAgent : "";
    var isApk = (typeof location !== "undefined" && location.protocol === "file:");
    // ОС человека (Android 13 / iOS 17 …) — чтобы поддержке не разбирать весь UA
    var m = ua.match(/Android\s+([\d.]+)/) || ua.match(/\(iPhone; CPU iPhone OS ([\d_]+)/);
    var os = m ? (ua.indexOf("Android") >= 0 ? "Android " + m[1] : "iOS " + String(m[1]).replace(/_/g, ".")) : "";
    var scr = "";
    try { scr = (global.screen ? global.screen.width + "×" + global.screen.height : ""); } catch (e) { scr = ""; }
    return {
      ua: cut(ua, 220),
      os: os,
      platform: (typeof navigator !== "undefined" && (navigator.platform || "")) || "",
      screen: scr,
      lang: (typeof navigator !== "undefined" && (navigator.language || "")) || "",
      mode: isApk ? "apk" : "web",
      href: (typeof location !== "undefined" && location.href) ? cut(location.href, 200) : "",
    };
  }

  /** Готовый текст лога: шапка (версия/устройство/ОС) + последние ошибки. */
  function text(opts) {
    opts = opts || {};
    var d = device();
    var head = [
      "Приложение: Тайна мыслей — дневник" + (appVersion || opts.version ? " " + (appVersion || opts.version) : ""),
      "Режим: " + (d.mode === "apk" ? "APK (Android)" : "веб"),
      "Устройство/ОС: " + (d.os || "неизвестно") + (d.platform ? " · " + d.platform : ""),
      "Экран: " + (d.screen || "—") + " · язык: " + (d.lang || "—"),
    ];
    if (opts.device) head.push("Устройство (строка): " + cut(opts.device, 200));
    var rows = list();
    var body;
    if (!rows.length) {
      body = ["JS-ошибок в этой сессии не зафиксировано."];
    } else {
      body = rows.map(function (r, i) {
        var s = (i + 1) + ") [" + r.at + "] " + r.kind + ": " + r.message;
        if (r.source) s += " (" + r.source + (r.line ? ":" + r.line : "") + (r.col ? ":" + r.col : "") + ")";
        if (r.stack && r.stack !== r.message) s += "\n   " + r.stack.replace(/\n/g, "\n   ");
        return s;
      });
    }
    return head.join("\n") + "\n\nПоследние JS-ошибки (" + rows.length + " из " + LIMIT + "):\n" + body.join("\n");
  }

  // ---------------- перехватчики (best-effort, ничего не мешают приложению) ----------------
  function dedupe(rec) {
    var last = buf[buf.length - 1];
    if (last && last.message === cut(rec.message, MAX_LEN) && last.kind === (rec.kind || "error")) {
      last.n = (last.n || 1) + 1;
      last.at = isoNow();
      return true;
    }
    return false;
  }

  function report(kind, message, extra) {
    var rec = { kind: kind, message: message };
    if (extra) for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k)) rec[k] = extra[k];
    if (dedupe(rec)) return buf.length;
    return push(rec);
  }

  try {
    global.addEventListener("error", function (ev) {
      try {
        if (ev && ev.target && ev.target !== global && ev.target.tagName) {
          // ошибка загрузки ресурса (img/script) — тоже полезна поддержке, но без стека
          report("resource", (ev.target.tagName || "resource") + " не загрузился: " + (ev.target.src || ev.target.href || ""));
          return;
        }
        report("error", (ev && ev.message) || "неизвестная ошибка", {
          source: (ev && (ev.filename || "")) || "", line: ev && ev.lineno, col: ev && ev.colno,
          stack: (ev && ev.error && ev.error.stack) || "",
        });
      } catch (e) { /* ignore */ }
    }, true);

    global.addEventListener("unhandledrejection", function (ev) {
      try {
        var r = ev && ev.reason;
        report("promise", (r && (r.message || r)) || "unhandled rejection", {
          stack: (r && r.stack) || "",
        });
      } catch (e) { /* ignore */ }
    });
  } catch (e) { /* среда без addEventListener — лог просто пустой */ }

  global.__VEDA_ERRLOG__ = {
    LIMIT: LIMIT,
    push: push, list: list, count: count, clear: clear, text: text, device: device,
    version: version, report: report,
  };
})(window);
