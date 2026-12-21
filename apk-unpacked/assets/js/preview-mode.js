/* Browser-only QA mode. Enabled only with ?preview=1; never affects APK/WebView. */
(function (global) {
  "use strict";
  let enabled = false;
  try { enabled = new URLSearchParams(global.location.search).get("preview") === "1"; } catch (_) {}
  if (!enabled) return;

  global.__VEDA_PREVIEW__ = true;
  const api = global.VEDA_API;
  const localUser = {
    id: "browser-preview",
    name: "Тестовый пользователь",
    username: "preview",
    plan: "free",
    is_pro: false,
    pro: false
  };

  // Authentication/configuration are local mocks. No requests are sent to production.
  api.mode = async function () { return { noauth: true, preview: true }; };
  api.me = async function () { return Object.assign({}, localUser); };
  api.appConfig = async function () { return {}; };
  api.aiQuota = async function () { return { enabled: false }; };
  api.aiChat = async function (_token, messages, mood, draft, mode) {
    const last = messages && messages.length ? messages[messages.length - 1].content : "";
    return {
      reply: mode === "topic"
        ? "Небольшие шаги к важным переменам"
        : (last && /перепиши|улучши/i.test(last)
          ? (draft || "Сегодня я остановился и записал свои мысли.")
          : "Это локальный ответ-заглушка браузерного режима. Серверный ИИ здесь не вызывается."),
      final: false
    };
  };
  api.aiAction = async function (_token, payload) {
    return { reply: "Локальный тестовый результат для действия: " + (payload && payload.action || "ИИ"), kind: "generative" };
  };
  api.supportReport = async function () {
    return { ok: true, id: "LOCAL-PREVIEW", delivered: { email: false, telegram: false }, preview: true };
  };
  api.telegramStart = async function () { throw new Error("В браузерном предпросмотре авторизация Telegram отключена."); };
  api.telegramStatus = async function () { throw new Error("В браузерном предпросмотре авторизация Telegram отключена."); };
  api.oauthStart = async function () { return { url: "mock://browser-preview" }; };
  api.proRedeem = async function () { throw new Error("Покупки и промокоды отключены в предпросмотре."); };
  api.proOrderCreate = async function () { throw new Error("Платежи отключены в предпросмотре."); };
  api.proOrderStatus = async function () { return { status: "preview-only" }; };

  // First browser launch should enter the app directly in Russian, without onboarding.
  if (global.VDB && global.VDB.Settings) {
    const originalGet = global.VDB.Settings.get.bind(global.VDB.Settings);
    global.VDB.Settings.get = async function (key) {
      const value = await originalGet(key);
      return key === "lang" && !value ? "ru" : value;
    };
  }

  function addToolbar() {
    if (document.getElementById("veda-preview-toolbar")) return;
    const bar = document.createElement("aside");
    bar.id = "veda-preview-toolbar";
    bar.innerHTML =
      '<span><b>ПРЕДПРОСМОТР</b> · браузерный режим, данные хранятся только в этом браузере</span>' +
      '<button type="button" id="veda-preview-sample">Добавить примеры</button>' +
      '<button type="button" id="veda-preview-clear">Очистить записи</button>';
    bar.style.cssText = "position:fixed;z-index:2147483000;left:0;right:0;top:0;min-height:34px;padding:5px 8px;display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap;background:#14243b;color:#fff;font:12px/1.3 system-ui,sans-serif;box-shadow:0 2px 8px #0004;pointer-events:none";
    bar.querySelectorAll("button").forEach(function (button) {
      button.style.cssText = "border:1px solid #8da7c8;border-radius:6px;padding:4px 8px;background:#263f60;color:#fff;font:inherit;cursor:pointer;pointer-events:auto";
    });
    document.body.appendChild(bar);
    document.body.style.paddingTop = "42px";

    document.getElementById("veda-preview-clear").addEventListener("click", async function () {
      if (!global.confirm("Удалить все тестовые записи из этого браузера?")) return;
      await global.VDB.Entries.clear();
      global.location.reload();
    });
    document.getElementById("veda-preview-sample").addEventListener("click", async function () {
      const today = new Date();
      const date = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0");
      const existing = await global.VDB.Entries.all();
      if (!existing.length) {
        await global.VDB.Entries.save({ date: date, topic: "Мой первый день", text: "Это демонстрационная запись. Измените её или создайте свою, чтобы проверить редактор и ленту.", mood: "good" });
        await global.VDB.Entries.save({ date: date, topic: "Идеи на будущее", text: "Проверка поиска, календаря, тегов и просмотра записи.", mood: "calm" });
      }
      global.location.reload();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", addToolbar, { once: true });
  } else {
    addToolbar();
  }
})(window);
