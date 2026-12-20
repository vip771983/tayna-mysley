/* Тайна мыслей — тонкая обёртка над бэкендом.
   base_url: dev — http://127.0.0.1:8790; переопределяется через ?api=… или window.VEDA_API_BASE
   (для Android WebView — конфиг приложения).

   В WebView запросы идут через НАТИВНЫЙ мост VedaBridge.apiFetch (Java HttpURLConnection):
   он обходит CORS и ограничения WebView для file:// (иначе — «failed to fetch»).
   В браузере (dev) — обычный fetch. */
(function (global) {
  "use strict";

  const DEFAULT_BASE = "http://127.0.0.1:8790";

  function resolveBase() {
    if (global.VEDA_API_BASE) return global.VEDA_API_BASE.replace(/\/+$/, "");
    // Android WebView: адрес берём из Java-моста (надёжнее ?api= для file://)
    try {
      if (global.VedaBridge && global.VedaBridge.getApiBase) {
        const b = global.VedaBridge.getApiBase();
        if (b) return String(b).replace(/\/+$/, "");
      }
    } catch (e) { /* ignore */ }
    try {
      const q = new URLSearchParams(global.location.search);
      const api = q.get("api");
      if (api) return api.replace(/\/+$/, "");
    } catch (e) { /* ignore */ }
    // ПЛАН Б: SPA грузится по http/https (same-origin) → API на том же origin.
    // Если SPA лежит в подпапке вида <origin>/diary/app/index.html — API в <origin>/diary.
    try {
      if (global.location && global.location.origin &&
          (global.location.protocol === "https:" || global.location.protocol === "http:")) {
        const p = global.location.pathname || "";
        const m = p.match(/^(\/[^/]+)\/app\//);
        if (m) return (global.location.origin + m[1]).replace(/\/+$/, "");
        return global.location.origin.replace(/\/+$/, "");
      }
    } catch (e) { /* ignore */ }
    return DEFAULT_BASE;
  }

  // ---- нативный мост (WebView): колбэки VedaBridge.apiFetch ----
  let __cbSeq = 0;
  const __pending = {}; // id -> {resolve, reject, timer}

  global.__vedaFetchCb = function (id, resultJson) {
    const entry = __pending[id];
    if (!entry) return;
    delete __pending[id];
    clearTimeout(entry.timer);
    let res = null;
    // Мост отдаёт JSON-строку; если вдруг пришёл объект (старая Java-сторона) — используем как есть
    try {
      res = resultJson ? (typeof resultJson === "string" ? JSON.parse(resultJson) : resultJson) : null;
    } catch (e) { res = null; }
    const status = res && typeof res.status === "number" ? res.status : 0;
    const body = res && typeof res.body === "string" ? res.body : "";
    if (status >= 200 && status < 300) {
      entry.resolve(body);
    } else {
      // ДИАГНОСТИКА: если ответ моста не похож на {status, body} — показываем сырьё,
      // чтобы на экране было видно, что именно вернул Java (а не глухое «HTTP 0»)
      let raw = "";
      try { raw = resultJson == null ? "<null>" : String(resultJson).slice(0, 300); } catch (e) { raw = "<unreadable>"; }
      const err = new Error(body || (status === 0 && raw ? "bad bridge response: " + raw : "HTTP " + status));
      err.status = status;
      err.rawBody = body;
      err.rawResult = raw;
      entry.reject(err);
    }
  };

  function nativeRequest(method, url, body, headers) {
    return new Promise(function (resolve, reject) {
      const id = "cb" + (++__cbSeq);
      __pending[id] = {
        resolve: resolve,
        reject: reject,
        timer: setTimeout(function () {
          if (!__pending[id]) return;
          delete __pending[id];
          reject(new Error("timeout: " + url));
        }, 30000),
      };
      try {
        let h = "";
        try { h = headers ? JSON.stringify(headers) : ""; } catch (e) { h = ""; }
        if (!global.VedaBridge || typeof global.VedaBridge.apiFetch !== "function") {
          throw new Error("VedaBridge.apiFetch отсутствует — мост не зарегистрирован");
        }
        global.VedaBridge.apiFetch(method, url, body || "", h, id);
      } catch (e) {
        delete __pending[id];
        clearTimeout(__pending[id] && __pending[id].timer);
        reject(e);
      }
    });
  }

  const API = {
    baseUrl: resolveBase(),

    // Есть ли нативный мост (Android WebView)
    get native() {
      return !!(global.VedaBridge && typeof global.VedaBridge.apiFetch === "function");
    },

    async request(path, opts) {
      opts = opts || {};
      const method = (opts.method || "GET").toUpperCase();
      const url = this.baseUrl + path;
      const body = opts.body ? (typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body)) : "";
      const headers = Object.assign({ "Content-Type": "application/json" }, (opts.headers) || {});

      let status, text;
      if (this.native) {
        // Нативный путь: Java делает HTTP, отдаёт {status, body: text}
        try {
          text = await nativeRequest(method, url, body, headers);
          status = 200;
        } catch (e) {
          const err = e;
          // err.status задан в __vedaFetchCb (для HTTP-ошибок), иначе 0
          if (err.status >= 400) {
            const detail = parseDetail(err.rawBody || "");
            const finalErr = new Error(detail);
            finalErr.status = err.status;
            throw finalErr;
          }
          throw new Error("Сеть недоступна: " + (err.message || err));
        }
      } else {
        const res = await fetch(url, {
          method: method,
          headers: headers,
          body: body ? body : undefined,
        });
        status = res.status;
        text = await res.text();
        if (!res.ok) {
          const detail = parseDetail(text);
          const err = new Error(detail);
          err.status = status;
          throw err;
        }
      }

      // Парсим JSON, если возможно
      try {
        return text ? JSON.parse(text) : null;
      } catch (e) {
        return text;
      }
    },

    // GET /api/auth/mode — всегда 200: {noauth: bool} (временный режим без
    // авторизации DIARY_AUTH_DISABLED=1). SPA спрашивает его вместо /me без токена.
    mode() {
      return this.request("/api/auth/mode");
    },

    // GET /api/auth/me — проверка токена, профиль. Без токена (временно, режим
    // DIARY_AUTH_DISABLED=1) — заголовок не шлём: сервер отвечает без авторизации.
    me(token) {
      const headers = token ? { Authorization: "Bearer " + token } : {};
      return this.request("/api/auth/me", { headers });
    },

    // POST /api/auth/telegram/start — начать вход «по кнопке» через бота «Тайна мыслей»
    telegramStart() {
      return this.request("/api/auth/telegram/start", { method: "POST" });
    },

    // GET /api/auth/telegram/status?state=… — поллинг: {status: pending|ready, token?}
    telegramStatus(state) {
      return this.request("/api/auth/telegram/status?state=" + encodeURIComponent(state), {
        method: "GET",
      });
    },

    // GET /api/auth/{provider}/start — URL OAuth (yandex). В мок-режиме — mock://…
    oauthStart(provider) {
      return this.request("/api/auth/" + encodeURIComponent(provider) + "/start", {
        method: "GET",
      });
    },

    // POST /api/ai/chat — ✨ ИИ-собеседник: {messages, mood?, draft?, mode?, template?} → {reply, final}
    // mode: "entry" (текст записи) | "topic" (короткий заголовок темы дня)
    // template: {name, text} — выбранный шаблон записи (для entry) или null
    aiChat(token, messages, mood, draft, mode, template) {
      const headers = token ? { Authorization: "Bearer " + token } : {};
      return this.request("/api/ai/chat", {
        method: "POST",
        headers,
        body: {
          messages: messages,
          mood: mood || null,
          draft: draft || null,
          mode: mode || "entry",
          template: template || null,
        },
      });
    },

    // POST /api/ai/action — v0.90 (п.5): одноразовое действие ИИ-помощника (кнопка меню).
    // {action, text?, context?, period?, target?} → {reply, kind, action, tags?}
    // kind: generative (никогда не вставляется молча) | transform (превью до/после).
    aiAction(token, payload) {
      const headers = token ? { Authorization: "Bearer " + token } : {};
      return this.request("/api/ai/action", { method: "POST", headers, body: payload || {} });
    },

    // GET /api/ai/quota — v0.90 (доп. ТЗ): лимит ИИ-сообщений Free → {enabled, limit, used}.
    // Лимит берётся отсюда, поэтому меняется без пересборки APK.
    aiQuota(token) {
      const headers = token ? { Authorization: "Bearer " + token } : {};
      return this.request("/api/ai/quota", { method: "GET", headers });
    },

    // ---- v0.90 (ТЗ 08.10): PRO по промокоду — активация и заказы ----
    // POST /api/pro/redeem {code, device_id} → {kind, plan, pro_until, days, forever, repeat?}
    proRedeem(token, code, deviceId) {
      const headers = token ? { Authorization: "Bearer " + token } : {};
      return this.request("/api/pro/redeem", {
        method: "POST", headers,
        body: { code: code, device_id: deviceId || null },
      });
    },

    // POST /api/pro/order {kind} — заказ для бота (диплинк) → {order_id, kind, status, price}
    proOrderCreate(token, kind) {
      const headers = token ? { Authorization: "Bearer " + token } : {};
      return this.request("/api/pro/order", { method: "POST", headers, body: { kind: kind } });
    },

    // GET /api/pro/order/{id} — статус заказа (pending → paid) для авто-активации PRO
    proOrderStatus(orderId) {
      return this.request("/api/pro/order/" + encodeURIComponent(orderId || ""), { method: "GET" });
    },

    // GET /api/app/config — v0.90: публичная конфигурация (бот для диплинка, донат, контакты,
    // лимит ИИ). Значения можно менять на сервере БЕЗ пересборки APK.
    appConfig(token) {
      const headers = token ? { Authorization: "Bearer " + token } : {};
      return this.request("/api/app/config", { method: "GET", headers });
    },

    // POST /api/support/report — v0.92 (п.4 ТЗ): обращение из «Центра помощи».
    // {kind:"report"|"message", subject?, message?, fields?{did,expected,happened,steps},
    //  log?, device?, version?, platform?, contact?} → {ok, id, delivered:{email,telegram}, support_email}
    supportReport(payload) {
      return this.request("/api/support/report", { method: "POST", body: payload || {} });
    },
  };

  function parseDetail(text) {
    try {
      const j = JSON.parse(text);
      if (j && j.detail) return typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail);
      if (j && j.message) return j.message;
    } catch (e) { /* ignore */ }
    return text || ("HTTP " + 0);
  }

  global.VEDA_API = API;
})(window);
