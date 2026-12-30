/* Тайна мыслей (Tayna Mysley) — логика SPA: вход, лента, календарь, настроение, streak,
   аккаунт (меню, тема), редактор с медиа-блоками (текст/фото/голос) — IndexedDB. */
(function () {
  "use strict";

  const { Entries, Settings, Token, LockBox, CryptoBox } = window.VDB;
  const API = window.VEDA_API;
  // v0.86 (Этап B): чистое ядро тегов/поиска/сортировки — js/tags.js (грузится ДО app.js).
  // Наружу даёт: normalizeTag/tagKey/entryHashtags/allTags/hotTags/addTag/removeTag/
  // renameTag/filterEntries/sortEntries/countPinned (все функции чистые).
  const TAG = window.MindLogTags;

  const $ = (id) => document.getElementById(id);
  const editor = $("entry-editor");
  const screens = {
    auth: $("screen-auth"),
    lang: $("screen-lang"),
    main: $("screen-main"),
    calendar: $("screen-calendar"),
    account: $("screen-account"),
    stats: $("screen-stats"),
    achieve: $("screen-achieve"),
    templates: $("screen-templates"),
    editor: $("screen-editor"),
    detail: $("screen-detail"),   // v0.55: просмотр записи (их activity_detail)
    profile: $("screen-profile"), // v0.57 (П1–П5): «Мой профайл», открывается тапом по блоку пользователя
    tags: $("screen-tags"),       // v0.86 (Этап B, п.4): «Теги» (их TagSettingActivity)
    tag: $("screen-tag"),         // v0.86 (Этап B, п.4): тег — записи/переименование/удаление
    quote: $("screen-quote"),         // v0.89: «Цитата дня» + избранное
    question: $("screen-question"),   // v0.92: «Вопрос дня» + избранное
    onthisday: $("screen-onthisday"), // v0.89: «В этот день» (записи этого дня в прошлые годы)
  };

  let currentUser = null;
  let editingId = null;      // id записи в редакторе (null — новая)
  let entryDate = null;      // "YYYY-MM-DD" — дата, за которую пишется запись
  let selectedMood = null;

  const cal = { year: 0, month: 0 };
  let calEntriesByDay = {};
  let calSelectedKey = null;

  // ---- v0.86 (Этап B) состояние новых экранов ----
  const FEED = { sort: "date", query: "" };   // п.3/п.5: сортировка и поиск ленты
  let customTags = [];        // свои теги без записей (Settings "custom_tags")
  let tagCurrent = null;      // открытый тег на #screen-tag
  let tagDetailOpen = false;  // #screen-tag показан поверх #screen-tags
  let tagsQuery = "";         // поиск на #screen-tags
  let entryTags = [];         // теги текущей записи в редакторе
  const REM_DEFAULT = {
    on: false, time: "21:00", days: [1, 2, 3, 4, 5, 6, 7],
    sound: "system", soundUri: "", soundName: "Системный", pin: false,
  };
  let REM = Object.assign({}, REM_DEFAULT);   // п.1–2: настройки напоминаний

  // Собственный локальный каталог вопросов: один вопрос на дату, без сетевых запросов.
  const DAILY_QUESTIONS = [
    { id: "day-01", category: "day", text: "Какой момент сегодняшнего дня хочется сохранить в памяти?" },
    { id: "day-02", category: "day", text: "Что сегодня оказалось важнее, чем ты ожидал?" },
    { id: "day-03", category: "day", text: "Что сегодня получилось лучше, чем вчера?" },
    { id: "day-04", category: "day", text: "Какое небольшое событие изменило настроение сегодня?" },
    { id: "day-05", category: "day", text: "Что сегодня забрало больше всего сил и почему?" },
    { id: "day-06", category: "day", text: "Как бы ты описал сегодняшний день одним предложением?" },
    { id: "gratitude-01", category: "gratitude", text: "За что ты сегодня особенно благодарен?" },
    { id: "gratitude-02", category: "gratitude", text: "Кто помог тебе в последнее время, даже небольшим поступком?" },
    { id: "gratitude-03", category: "gratitude", text: "Какая привычная вещь делает твою жизнь лучше?" },
    { id: "gratitude-04", category: "gratitude", text: "Какую возможность ты сейчас ценишь больше всего?" },
    { id: "gratitude-05", category: "gratitude", text: "Что хорошего произошло благодаря другому человеку?" },
    { id: "gratitude-06", category: "gratitude", text: "Что в себе ты можешь сегодня поблагодарить?" },
    { id: "goals-01", category: "goals", text: "Какой один шаг приблизит тебя к важной цели?" },
    { id: "goals-02", category: "goals", text: "Чему ты хочешь научиться в ближайший месяц?" },
    { id: "goals-03", category: "goals", text: "На что стоит перестать тратить время ради своих целей?" },
    { id: "goals-04", category: "goals", text: "Как будет выглядеть твой обычный день, когда цель будет достигнута?" },
    { id: "goals-05", category: "goals", text: "Какую задачу ты откладываешь и с чего можно начать?" },
    { id: "goals-06", category: "goals", text: "Какой результат за последнюю неделю заслуживает признания?" },
    { id: "emotions-01", category: "emotions", text: "Какое чувство чаще всего сопровождало тебя сегодня?" },
    { id: "emotions-02", category: "emotions", text: "Что помогает тебе восстановить внутреннее равновесие?" },
    { id: "emotions-03", category: "emotions", text: "Какую эмоцию ты обычно скрываешь от окружающих?" },
    { id: "emotions-04", category: "emotions", text: "Что сейчас вызывает у тебя беспокойство?" },
    { id: "emotions-05", category: "emotions", text: "В какой ситуации ты чувствуешь себя наиболее спокойно?" },
    { id: "emotions-06", category: "emotions", text: "Что тебе хотелось бы разрешить себе чувствовать без оценки?" },
    { id: "relationships-01", category: "relationships", text: "С кем тебе давно хочется поговорить по-настоящему?" },
    { id: "relationships-02", category: "relationships", text: "Какой поступок близкого человека ты особенно ценишь?" },
    { id: "relationships-03", category: "relationships", text: "Как ты обычно показываешь людям, что они тебе важны?" },
    { id: "relationships-04", category: "relationships", text: "Какие границы помогают тебе сохранять хорошие отношения?" },
    { id: "relationships-05", category: "relationships", text: "За что тебе хотелось бы поблагодарить близкого человека?" },
    { id: "relationships-06", category: "relationships", text: "Какой совместный момент ты хотел бы повторить?" },
    { id: "memories-01", category: "memories", text: "Какое воспоминание до сих пор вызывает у тебя улыбку?" },
    { id: "memories-02", category: "memories", text: "Какой совет из прошлого оказался полезнее всего?" },
    { id: "memories-03", category: "memories", text: "Какое место связано у тебя с ощущением дома?" },
    { id: "memories-04", category: "memories", text: "Какое своё прежнее решение ты сегодня понимаешь лучше?" },
    { id: "memories-05", category: "memories", text: "Какой день из прошлого ты хотел бы пережить ещё раз?" },
    { id: "memories-06", category: "memories", text: "Что из детства ты хотел бы сохранить во взрослой жизни?" },
  ];
  const QUESTION_CATEGORIES = {
    day: "День", gratitude: "Благодарность", goals: "Цели",
    emotions: "Эмоции", relationships: "Отношения", memories: "Воспоминания",
  };
  // Эмодзи-паки (витрина «Стиль настроения»). Значение в записи: «moodN»/«<pack>-N».
  // Обычные (free, базовые; 10-й — ord-10) + Природа (free); остальные — Pro.
  const PACKS = [
    { id: "ordinary", name: "Обычные", desc: "Базовые эмоции на каждый день", free: true,
      prefix: "ord", stub: false, stubEmoji: "",
      values: ["mood1", "mood2", "mood3", "mood4", "mood5", "mood6", "mood7", "mood8", "mood9", "ord-10"] },
    { id: "nature", name: "Природа", desc: "Спокойствие и уют", free: true,
      stub: false, stubEmoji: "", values: ["nature-1","nature-2","nature-3","nature-4","nature-5","nature-6","nature-7","nature-8","nature-9","nature-10"] },
    { id: "classic", name: "Классика", desc: "Жёлтая классика для души", free: false,
      stub: false, stubEmoji: "", values: ["classic-2","classic-3","classic-4","classic-5","classic-6","classic-7","classic-8","classic-9","classic-10","classic-11","classic-12","classic-13"] },
    { id: "animals", name: "Животные", desc: "Милашные зверята с большими глазами", free: false,
      stub: false, stubEmoji: "", values: ["animals-1","animals-2","animals-3","animals-4","animals-5","animals-6","animals-7","animals-8","animals-9","animals-10"] },
    { id: "food", name: "Вкусняшки", desc: "Гастрономическое счастье", free: false,
      stub: false, stubEmoji: "", values: ["food-1","food-2","food-3","food-4","food-5","food-6","food-7","food-8","food-9","food-10"] },
    { id: "space", name: "Космос", desc: "Для мечтателей", free: false,
      stub: false, stubEmoji: "", values: ["space-1","space-2","space-3","space-4","space-5","space-6","space-7","space-8","space-9","space-10"] },
    { id: "travel", name: "Путешествия", desc: "Новые места и приключения", free: false,
      stub: false, stubEmoji: "", values: ["travel-1","travel-2","travel-3","travel-4","travel-5","travel-6","travel-7","travel-8","travel-9","travel-10"] },
    { id: "hearts", name: "Сердца", desc: "Любовь и тепло", free: false,
      stub: false, stubEmoji: "", values: ["hearts-1","hearts-2","hearts-3","hearts-4","hearts-5","hearts-6","hearts-7","hearts-8","hearts-9","hearts-10"] },
    { id: "drive", name: "Драйв", desc: "Энергия и победы", free: false,
      stub: false, stubEmoji: "", values: ["drive-1","drive-2","drive-3","drive-4","drive-5","drive-6","drive-7","drive-8","drive-9","drive-10"] },
  ];
  function packById(id) {
    return PACKS.find((p) => p.id === id) || null;
  }
  // v0.83: эмодзи-смайлы настроения — data-URI (js/moods-inline.js): в APK смайлы
  // больше не зависят от file://-путей, которые у части WebView отдавали «заглушки».
  // Ключ — значение настроения / имя файла без .png («mood1», «ord-10», «nature-3»).
  // Путь к файлу остаётся fallback'ом (совместимость без moods-inline.js).
  function inlineMood(value) {
    const m = window.__VEDA_MOODS__;
    if (!m || value == null) return "";
    return m[String(value)] || "";
  }

  // путь к картинке значения: moodN → assets/moods/, nature-N/animals-N → assets/packs/
  function valueFile(value) {
    const inl = inlineMood(value);
    if (inl) return inl;
    if (value && /^mood\d+$/.test(value)) {
      return assetUrl("assets/moods/" + esc(value) + ".png");
    }
    if (value && typeof value === "string") {
      const dash = value.indexOf("-");
      if (dash > 0) {
        // значение пака вида «<packId>-N»: assets/packs/<packId>/<value>.png
        const pid = value.slice(0, dash);
        let p = packById(pid);
        if (!p) p = PACKS.find((x) => x.prefix === pid) || null; // ord-10 → пак ordinary
        const num = value.slice(dash + 1);
        if (p && !p.stub && /^\d+$/.test(num)) {
          return assetUrl("assets/packs/" + p.id + "/" + esc(value) + ".png");
        }
      }
    }
    return null;
  }
  const PRO_BADGE = "🔒";  const APP_VERSION = "0.15";
// Эмодзи настроения → файлы-миниатюры Noto Emoji (assets/moods/).
const EMOJI_FILES = {
  "\u{1f60a}": "emoji_u1f60a.png",
  "\u{1f610}": "emoji_u1f610.png",
  "\u{1f614}": "emoji_u1f614.png",
  "\u{1f621}": "emoji_u1f621.png",
  "\u{1f929}": "emoji_u1f929.png",
  "\u{1f622}": "emoji_u1f622.png",
  "\u{1f436}": "emoji_u1f436.png",
  "\u{1f63a}": "emoji_u1f63a.png",
  "\u{1f430}": "emoji_u1f430.png",
  "\u{1f98a}": "emoji_u1f98a.png",
  "\u{1f43c}": "emoji_u1f43c.png",
  "\u{1f338}": "emoji_u1f338.png",
  "\u{1f308}": "emoji_u1f308.png",
  "\u{1f31e}": "emoji_u1f31e.png",
  "\u{1f342}": "emoji_u1f342.png",
  "\u{1f30a}": "emoji_u1f30a.png",
  "\u{1f355}": "emoji_u1f355.png",
  "\u{1f369}": "emoji_u1f369.png",
  "\u{1f353}": "emoji_u1f353.png",
  "\u{2615}": "emoji_u2615.png",
  "\u{1f370}": "emoji_u1f370.png",
  "\u{26bd}": "emoji_u26bd.png",
  "\u{1f3ae}": "emoji_u1f3ae.png",
  "\u{1f3a8}": "emoji_u1f3a8.png",
  "\u{1f3b5}": "emoji_u1f3b5.png",
  "\u{1f3c3}": "emoji_u1f3c3.png",
  "\u{2708}\u{fe0f}": "emoji_u2708.png",
  "\u{1f3d6}\u{fe0f}": "emoji_u1f3d6.png",
  "\u{1f5fa}\u{fe0f}": "emoji_u1f5fa.png",
  "\u{1f30d}": "emoji_u1f30d.png",
  "\u{1f697}": "emoji_u1f697.png",
  "\u{2764}\u{fe0f}": "emoji_u2764.png",
  "\u{1f49b}": "emoji_u1f49b.png",
  "\u{1f499}": "emoji_u1f499.png",
  "\u{1f49c}": "emoji_u1f49c.png",
  "\u{2b1b}": "",
  "\u{1f5a4}": "emoji_u1f5a4.png",
  "\u{2728}": "emoji_u2728.png",
  "\u{2b50}": "emoji_u2b50.png",
  "\u{1f319}": "emoji_u1f319.png",
  "\u{1f680}": "emoji_u1f680.png",
  "\u{1f320}": "emoji_u1f320.png"
};

// v0.50 (фикс): список «позитивных» эмодзи-настроений. Использовался в
// computeAchStats (старые записи с эмодзи), но НЕ был определён →
// ReferenceError: MOOD_POSITIVE is not defined → падала статистика и весь экран
// «Моё» (достижения) у дневника, где есть запись с эмодзи-настроением.
const MOOD_POSITIVE = [
  "\u{1f60a}", "\u{1f929}", "\u{2728}", "\u{2b50}", "\u{1f31e}", "\u{1f308}",
  "\u{2764}", "\u{1f499}", "\u{1f49b}", "\u{1f49c}", "\u{1f63a}", "\u{1f680}",
  "\u{1f320}", "\u{1f338}", "\u{1f342}", "\u{1f3a8}", "\u{1f3b5}"
];

// Отображение настроения картинкой-миниатюрой Noto (assets/moods/emoji_u*.png).
// В записи хранится сам эмодзи-код; неизвестные эмодзи — текстовым глифом (fallback).
function emojiFile(emoji) {
  return EMOJI_FILES[emoji] || null;
}

// значение настроения → <img>: moodN и паки (nature-N/animals-N) → картинка
// пака; Noto-эмодзи (старые записи) → миниатюра; неизвестное → текстовый глиф
function moodValueImg(value, cls) {
  const f = valueFile(value);
  if (f) {
    return '<img class="' + (cls || "emoji-img") + '" src="' + f + '" alt="Настроение">';
  }
  return emojiImgHtml(value, cls);
}

function emojiImgHtml(emoji, cls) {
  const f = emojiFile(emoji);
  if (f) {
    // v0.83: сначала встроенный data-URI (в APK не зависит от file://), затем файл
    const inl = inlineMood(f.replace(/\.png$/, ""));
    const src = inl || assetUrl("assets/moods/" + f);
    return '<img class="' + (cls || "emoji-img") + '" src="' + src + '" alt="' + esc(emoji) + '"' +
      " onerror=\"this.replaceWith(Object.assign(document.createElement('span'),{className:'emoji-fallback',textContent:this.alt}))\">";
  }
  return '<span class="emoji-fallback">' + esc(emoji) + "</span>";
}

  // ---------------------------------------------------------------- i18n (каркас; полный перевод поэтапно)
  const LANGS = { ru: "русский", en: "English", es: "Español", zh: "中文", de: "Deutsch" };
  // словарь основных подписей (лента/редактор/меню); остальное — поэтапно
  const I18N = {
    ru: { today: "Сегодня", newEntry: "Новая запись", save: "Сохранить", back: "Назад",
          profile: "Профиль", stats: "Статистика", achieve: "Достижения", theme: "Тема",
          themeDark: "тёмная", themeLight: "светлая", themeRose: "Утренняя роза", themeCoral: "Коралловый закат", settings: "Настройки", about: "О приложении" },
    en: { today: "Today", newEntry: "New entry", save: "Save", back: "Back",
          profile: "Profile", stats: "Stats", achieve: "Awards", theme: "Theme",
          themeDark: "dark", themeLight: "light", themeRose: "Morning Rose", themeCoral: "Coral Sunset", settings: "Settings", about: "About" },
    es: { today: "Hoy", newEntry: "Nueva nota", save: "Guardar", back: "Atrás",
          profile: "Perfil", stats: "Estadísticas", achieve: "Logros", theme: "Tema",
          themeDark: "oscuro", themeLight: "claro", themeRose: "Rosa de la mañana", themeCoral: "Atardecer de coral", settings: "Ajustes", about: "Acerca de" },
    zh: { today: "今天", newEntry: "新记录", save: "保存", back: "返回",
          profile: "个人", stats: "统计", achieve: "成就", theme: "主题",
          themeDark: "深色", themeLight: "浅色", themeRose: "晨间玫瑰", themeCoral: "珊瑚日落", settings: "设置", about: "关于" },
    de: { today: "Heute", newEntry: "Neuer Eintrag", save: "Speichern", back: "Zurück",
          profile: "Profil", stats: "Statistik", achieve: "Erfolge", theme: "Design",
          themeDark: "dunkel", themeLight: "hell", themeRose: "Morgenrose", themeCoral: "Korallen-Sonnenuntergang", settings: "Einstellungen", about: "Über" },
  };
  let currentLang = "ru";
  function t(key) {
    const d = I18N[currentLang] || I18N.ru;
    return d[key] !== undefined ? d[key] : (I18N.ru[key] !== undefined ? I18N.ru[key] : key);
  }
  async function initLang() {
    const saved = await Settings.get("lang");
    if (saved && LANGS[saved]) currentLang = saved;
  }
  function applyLangUi() {
    const title = $("editor-title");
    if (title && !editingId) title.textContent = t("newEntry");
    const miV = $("mi-theme-value");
    if (miV) miV.textContent = themeLabel(currentTheme());
    const sv = $("set-lang-val");
    if (sv) sv.textContent = LANGS[currentLang] || "русский";
  }

  // ---------------------------------------------------------------- utils
  // v0.25: единый механизм СЛАЙД-навигации между экранами.
  // База (auth/lang/main) показывается без анимации; поверх неё может быть
  // один «верхний» экран (account/calendar/editor) и под-экран (stats/achieve/
  // templates) над account. Открытие: выезд справа (translateX 100%→0),
  // закрытие: уезд вправо. Android-back = history.back → popstate.
  // v0.57: + profile; v0.86: + tags; v0.89: + quote / onthisday (тоже поверх «Моё»)
  const NAV_SUB = ["stats", "achieve", "templates", "profile", "tags", "quote", "question", "onthisday"];

  // ===============================================================================
  // v0.92 (СТРУКТУРА СОГЛАСОВАНА АЛЕКСЕЕМ, 09.10): ЕДИНОЕ ДЕРЕВО МЕНЮ
  //
  // Бургер = 3 группы:
  //   📔 Дневник   — Лента · Календарь · В этот день · Теги · Статистика
  //   🎨 Оформление — Темы · Магазин стикеров · Шаблоны · Цитата дня · Достижения
  //   ✨ Прочее    — ИИ-помощник · Пожертвовать · Поделиться приложением · Центр помощи · Настройки
  // Группы «🔒 Данные» (Замок · Бэкап · Экспорт/импорт) и пункта «PRO» в бургере НЕТ —
  // их дом теперь НАСТРОЙКИ (разделы «Безопасность»/«Данные»/«PRO»). Быстрый статус FREE/PRO
  // с остатком лимита ИИ остался строкой в «Моё» (tap → экран PRO).
  // ===============================================================================
  const NAV_ITEMS = [
    // ---- 📔 Дневник
    { id: "feed", ico: "📔", label: "Лента", mask: "list_alt.png", icon: "icon-records-moe.png",
      target: "main", home: "burger", domId: "dr-feed", shortcuts: ["tab"] },
    { id: "calendar", ico: "📅", label: "Календарь", mask: "calendar_month.png", icon: "icon-calendar.png",
      target: "calendar", home: "burger", domId: "dr-calendar", shortcuts: ["tab"] },
    { id: "onthisday", ico: "🕮", label: "В этот день", mask: "description.png", icon: "icon-quote.png",
      target: "onthisday", home: "burger", domId: "dr-onthisday", shortcuts: ["calendar-header"] },
    { id: "tags", ico: "#", label: "Теги", mask: "push_pin.png", icon: "icon-tags.png",
      target: "tags", home: "burger", domId: "dr-tags", shortcuts: ["editor", "account-tile"], domMi: "mi-tags" },
    { id: "stats", ico: "📊", label: "Статистика", mask: "bar_chart.png", icon: "icon-stats.png",
      target: "stats", home: "burger", domId: "dr-stats", shortcuts: ["account-block"] },
    // ---- 🎨 Оформление
    { id: "themes", ico: "🎨", label: "Темы", mask: "palette.png", icon: "icon-theme.png",
      action: "themes", home: "burger", shortcuts: ["editor"], domId: "dr-theme" },
    { id: "stickers", ico: "⭐", label: "Магазин стикеров", mask: "sticker.png", icon: "icon-tpl-moe.png",
      action: "stickers", home: "burger", shortcuts: ["editor-panel"], domId: "dr-stickers" },
    { id: "templates", ico: "📋", label: "Шаблоны", mask: "article.png", icon: "icon-templates.png",
      target: "templates", home: "burger", domId: "dr-templates", shortcuts: ["editor", "account-tile"], domMi: "mi-templates" },
    { id: "quote", ico: "❝", label: "Цитата дня", mask: "format_quote.png", icon: "icon-quote.png",
      target: "quote", home: "burger", domId: "dr-quote", shortcuts: ["feed-card"] },
    { id: "achieve", ico: "🏆", label: "Достижения", mask: "emoji_events.png", icon: "icon-achievements.png",
      target: "achieve", home: "burger", domId: "dr-achieve", shortcuts: ["account-block"] },
    // ---- ✨ Прочее
    { id: "ai", ico: "✨", label: "ИИ-помощник", mask: "auto_awesome.png", icon: "icon-ai.png",
      action: "ai", home: "burger", domId: "dr-ai", shortcuts: ["tab", "editor"] },
    { id: "donate", ico: "💛", label: "Пожертвовать", mask: "emoji_emotions.png", icon: "icon-crown.png",
      action: "donate", home: "burger", domId: "dr-donate" },
    { id: "share", ico: "📤", label: "Поделиться приложением", mask: "share.png", icon: "icon-share.png",
      action: "share", home: "burger", domId: "dr-share" },
    { id: "help", ico: "❓", label: "Центр помощи", mask: "help.png", icon: "icon-help.png",
      action: "help", home: "burger", domId: "dr-help" },
    { id: "settings", ico: "⚙️", label: "Настройки", mask: "settings.png", icon: "icon-settings.png",
      action: "settings", home: "burger", domId: "dr-settings" },
    // ---- дом: НАСТРОЙКИ (v0.92: в бургере этих пунктов нет)
    { id: "lock", ico: "🔒", label: "Замок и приватность", mask: "lock.png", icon: "icon-lock.png",
      action: "lock", home: "settings", shortcuts: ["settings-section"] },
    { id: "backup", ico: "💾", label: "Резервная копия", mask: "save.png", icon: "icon-floppy.png",
      action: "backup", home: "settings", shortcuts: ["settings-section"] },
    { id: "transfer", ico: "📤", label: "Экспорт и импорт", mask: "save.png", icon: "icon-floppy.png",
      action: "backup", home: "settings", shortcuts: ["settings-section"], sameAs: "backup" },
    { id: "about", ico: "ℹ️", label: "О приложении", mask: "help.png", icon: "icon-help.png",
      action: "about", home: "settings", shortcuts: ["settings-section"] },
    // ---- PRO: дом — НАСТРОЙКИ (раздел «PRO»), шорткат — строка статуса в «Моё» (ТЗ п.5)
    { id: "pro", ico: "💎", label: "PRO", mask: "workspace_premium.png", icon: "icon-crown.png",
      action: "pro", home: "settings", shortcuts: ["account-status", "settings-section"] },
  ];

  // группы бургера (порядок как в согласованной структуре): Дневник → Оформление → Прочее
  const NAV_GROUPS = [
    { id: "diary", ico: "📔", title: "Дневник", items: ["feed", "calendar", "onthisday", "tags", "stats"] },
    { id: "look", ico: "🎨", title: "Оформление", items: ["themes", "stickers", "templates", "quote", "achieve"] },
    { id: "other", ico: "✨", title: "Прочее", items: ["ai", "donate", "share", "help", "settings"] },
  ];
  // плитки «Моё» — шорткаты (дом этих пунктов — бургер; из «Моё» ведут в тот же экран)
  const ACCOUNT_TILES = ["tags", "templates"];
  // v0.92 (ТЗ п.2): тарифы в дереве меню НЕ выводятся — они живут на экране PRO
  // (PRO_PLANS в content-engine.js) и в разделе «PRO» настроек.

  // v0.91 (ТЗ 19:48, п.1): НИЖНЯЯ НАВИГАЦИЯ — 5 элементов. Таблица — единственное место правки:
  // порядок/состав табов меняется здесь (и кнопкой в разметке #bottom-bar).
  const NAV_TABS = [
    { id: "feed", btn: "btn-nav-feed", screens: ["main", "detail"] },
    { id: "calendar", btn: "btn-nav-cal", screens: ["calendar"] },
    { id: "ai", btn: "btn-nav-ai", screens: [] },
    { id: "account", btn: "btn-nav-profile",
      screens: ["account", "stats", "achieve", "templates", "profile", "tags", "tag", "quote", "onthisday"] },
  ];

  /** Активный таб по состоянию навигации (navTop1/navTop2) — подсветка в #bottom-bar. */
  function currentTabId() {
    const aiOv = document.getElementById("ai-tools-overlay");
    if (aiOv && !aiOv.classList.contains("hidden")) return "ai";
    const name = navTop2 || navTop1 || "";
    if (!name) return "feed";
    if (name === "editor") return "";
    const t = NAV_TABS.find((x) => x.screens.indexOf(name) >= 0);
    return t ? t.id : "";
  }

  /** Видимость панели (скрыта в редакторе записи и в замке) + подсветка активного таба. */
  function syncBottomNav() {
    const bar = $("bottom-bar");
    if (!bar) return;
    const lockOv = $("lock-overlay");
    const ed = $("screen-editor");
    const lockOpen = !!(lockOv && !lockOv.classList.contains("hidden"));
    const editorOpen = !!(ed && !ed.classList.contains("hidden"));
    document.body.classList.toggle("nav-hidden", lockOpen || editorOpen);
    const active = (lockOpen || editorOpen) ? "" : currentTabId();
    bar.querySelectorAll(".nav-btn").forEach((b) => {
      b.classList.toggle("active", !!active && b.dataset.tab === active);
    });
  }
  window.syncBottomNav = syncBottomNav;

  function navItem(id) { return NAV_ITEMS.find((x) => x.id === id); }

  /** Заголовок группы: у бургера класс .drawer-group-label, у «Моё» — .menu-group-label. */
  function navGroupLabel(group, pref) {
    const d = document.createElement("div");
    d.className = pref === "dr" ? "drawer-group-label" : "menu-group-label";
    d.dataset.navGroupLabel = group.id;
    d.textContent = group.ico + " " + group.title;
    return d;
  }

  /** DOM-узел пункта меню: одна разметка для бургера («dr») и «Моё» («mi»). */
  function navItemNode(item, pref) {
    const b = document.createElement("button");
    b.className = pref === "dr" ? "drawer-item" : "menu-item";
    const domId = pref === "dr" ? (item.domId || ("dr-" + item.id)) : (item.domMi || ("mi-" + item.id));
    if (domId) b.id = domId;
    b.dataset.navId = item.id;
    b.title = item.label;
    const imgCls = pref === "dr" ? "media-ico drawer-ico-img" : "media-ico mi-ico-img";
    const boxCls = pref === "dr" ? "dr-ico" : "mi-ico";
    b.innerHTML = '<span class="' + boxCls + '"><span class="ico-mask" data-ico-mask data-mask="assets/ui/masks/' +
      (item.mask || "article.png") + '"><img class="' + imgCls + '" data-asset="assets/ui/' + (item.icon || "icon-help.png") +
      '" alt="' + (item.ico || "•") + '" onerror="this.replaceWith(document.createTextNode(this.alt))"></span></span>' +
      item.label +
      (pref === "mi" ? '<span class="mi-arrow">›</span>' : "");
    b.addEventListener("click", () => runNavItem(item));
    return b;
  }

  /** Единый обработчик пункта дерева: экран (target) или действие (action). */
  function runNavItem(item) {
    closeDrawerUi();
    if (item.target) {
      if (item.target === "main") { navCloseToBase(() => { renderFeed(); renderStreak(); }); return; }
      const T = { calendar: openCalendar, stats: openStats, achieve: openAchieve, templates: openTemplates,
                  tags: openTagsScreen, quote: openQuoteScreen, onthisday: openOnThisDay };
      if (T[item.target]) { T[item.target](); return; }
      return;
    }
    const act = item.action;
    const C = window.MindLogContent;
    if (act === "themes") { if (C && C.openThemes) C.openThemes(); return; }
    if (act === "stickers") { if (C && C.openStickers) C.openStickers(); return; }
    if (act === "pro") { openProWithPlan("annual"); return; }
    if (act === "ai") { openAiTools(); return; }
    if (act === "lock") { openLockManager(); return; }
    if (act === "backup") { openBackup(); return; }
    if (act === "settings") { openSettings(); return; }
    if (act === "share") { shareApp(); return; }
    if (act === "help") { openHelpCenter(); return; }
    if (act === "donate") { openDonate(); return; }
    if (act === "about") { openAbout(); return; }
  }

  /** Экран PRO с выбранным тарифом (из блока «💎 PRO» в бургере). */
  function openProWithPlan(plan) {
    const C = window.MindLogContent;
    if (!C || !C.openPro) { toast("PRO недоступно"); return; }
    C.openPro();
    setTimeout(() => {
      try {
        const t = document.querySelector('#pro-overlay .pro-plan[data-plan="' + plan + '"]');
        if (t) t.click();
      } catch (e) { /* ignore */ }
    }, 260);
  }
  function openAbout() { const ov = $("about-overlay"); if (ov) ov.classList.remove("hidden"); }
  function openSettings() { openSettingsFull().catch(() => { renderSettings(); renderReminders(); $("settings-overlay").classList.remove("hidden"); }); }
  function openDonate() {
    const cfg = (window.VedaAppConfig || {});
    if (cfg.donate_url) {
      const br = window.VedaBridge;
      if (br && typeof br.openUrl === "function") br.openUrl(cfg.donate_url);
      else window.open(cfg.donate_url, "_blank");
      return;
    }
    toast("Ссылка на поддержку появится в следующем обновлении");
  }

  /** Бургер: 4 группы (Оформление · 💎 PRO · Данные · Приложение). Профиля/статуса в бургере нет. */
  function renderBurgerMenu() {
    const dr = $("drawer");
    if (!dr) return;
    let box = dr.querySelector("#drawer-menu");
    if (!box) {
      box = document.createElement("div");
      box.id = "drawer-menu";
      dr.appendChild(box);
    }
    box.replaceChildren();
    NAV_GROUPS.forEach((group) => {
      box.appendChild(navGroupLabel(group, "dr"));
      const list = document.createElement("div");
      list.className = "drawer-list";
      list.dataset.navGroup = group.id;
      (group.items || []).forEach((id) => { const it = navItem(id); if (it) list.appendChild(navItemNode(it, "dr")); });
      box.appendChild(list);
    });
    applyIcoMasksTo(box);   // v0.91: маски для динамически созданного бургера
  }

  /** v0.92: группа «PRO» из бургера убрана (решение Алексея 09.10) — пункт PRO живёт
   *  в разделе «PRO» НАСТРОЕК и строкой статуса в «Моё». Функция оставлена пустой
   *  заготовкой: если PRO вернётся в бургер, дерево меню — единственное место правки. */
  function proBlockNode() { return document.createDocumentFragment(); }

  /** «Моё»: плитки из дерева (дом этих пунктов — «Моё»). */
  function renderAccountTiles() {
    const host = $("account-tiles");
    if (!host) return;
    host.replaceChildren();
    ACCOUNT_TILES.forEach((id) => {
      const it = navItem(id);
      if (!it) return;
      const tile = document.createElement("button");
      tile.className = "acc-tile";
      const domId = it.domMi || ("mi-" + it.id);
      tile.id = domId;
      tile.dataset.navId = it.id;
      tile.innerHTML = '<span class="ico-mask" data-ico-mask data-mask="assets/ui/masks/' + (it.mask || "article.png") +
        '"><img class="media-ico acc-tile-ico" data-asset="assets/ui/' + (it.icon || "icon-help.png") + '" alt="' + (it.ico || "•") +
        '" onerror="this.replaceWith(document.createTextNode(this.alt))"></span><span class="acc-tile-t">' + it.label + "</span>";
      tile.addEventListener("click", () => runNavItem(it));
      host.appendChild(tile);
    });
    applyIcoMasksTo(host);   // v0.91: маски для динамически созданных плиток (правило проекта)
  }

  /** Строка статуса «Моё»: FREE · осталось N сообщений ИИ сегодня / PRO активен до … (тап → PRO). */
  async function renderAccountStatus() {
    const el = $("acc-status");
    if (!el) return;
    let text = "FREE";
    if (proIsProUi()) {
      let until = null;
      try { const st = window.MindLogContent.proState(); until = st.forever || !st.until ? "" : st.until; } catch (e) { until = null; }
      text = until === "" ? "PRO активен · бессрочно" : (until ? "PRO активен до " + until : "PRO активен");
    } else {
      try {
        const q = await aiQuota();
        if (q && q.left >= 0) text = "FREE · осталось " + q.left + " " +
          proPlural(q.left, "сообщение", "сообщения", "сообщений") + " ИИ сегодня";
      } catch (e) { /* нет данных — просто FREE */ }
    }
    el.textContent = text;
    el.dataset.pro = proIsProUi() ? "1" : "0";
  }
  function proPlural(n, one, few, many) {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  }
  function proIsProUi() {
    try { return !!(window.MindLogContent && window.MindLogContent.isPro && window.MindLogContent.isPro()); } catch (e) { return false; }
  }

  /** Недельная сетка статистики (пн–вс) на «Моё» — сколько записей по дням текущей недели. */
  async function renderWeekGrid() {
    const host = $("week-grid");
    if (!host) return;
    const days = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
    const all = await Entries.all();
    const now = new Date();
    const dow = (now.getDay() + 6) % 7;                  // 0 = понедельник
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dow);
    const counts = days.map(() => 0);
    all.forEach((e) => {
      const k = entryDayKey(e);
      if (!k) return;
      const [y, m, d] = k.split("-").map(Number);
      const dt = new Date(y, m - 1, d);
      const diff = Math.round((dt - monday) / 86400000);
      if (diff >= 0 && diff < 7) counts[diff]++;
    });
    const todayIdx = dow;
    host.replaceChildren();
    days.forEach((label, i) => {
      const col = document.createElement("div");
      col.className = "week-col" + (counts[i] ? " has" : "") + (i === todayIdx ? " today" : "");
      col.dataset.day = label;
      col.innerHTML = '<span class="week-n">' + (counts[i] || "") + '</span><span class="week-d">' + label + "</span>";
      host.appendChild(col);
    });
  }
  /** Применить маски к динамически созданным узлам (правило проекта: свежим узлам — инлайн-маска). */
  function applyIcoMasksTo(root) {
    if (!root) return;
    try {
      const nodes = [root].concat([...root.querySelectorAll("[data-ico-mask]")]);
      nodes.forEach((box) => {
        if (!box || !box.getAttribute || !box.hasAttribute("data-ico-mask")) return;
        const img = box.querySelector("img[data-asset]");
        const u = box.getAttribute("data-mask") || (img ? img.getAttribute("data-asset") : "");
        if (!u) return;
        let abs = assetUrl(u);
        try { abs = new URL(abs, location.href).href; } catch (e) { /* как есть */ }
        box.classList.add("ico-mask");
        box.style.setProperty("--mask", 'url("' + abs + '")');
      });
    } catch (e) { /* ignore */ }
  }
  window.applyIcoMasksTo = applyIcoMasksTo;

  window.renderBurgerMenu = renderBurgerMenu;
  window.renderAccountTiles = renderAccountTiles;
  window.renderAccountStatus = renderAccountStatus;
  window.navItems = () => NAV_ITEMS.map((x) => ({ id: x.id, label: x.label, home: x.home, shortcuts: x.shortcuts || [], action: x.action || null, target: x.target || null }));
  let navTop1 = null;   // account | calendar | editor (поверх базы)
  let navTop2 = null;   // stats|achieve|templates (поверх account)
  let navAnim = null;   // { el, t }
  let navSuppressPop = false;

  function navHasTop() { return !!navTop1; }

  function navResetAnim() {
    if (navAnim) { clearTimeout(navAnim.t); navAnim = null; }
  }

  function navHide(name) {
    const el = screens[name];
    if (!el) return;
    el.classList.add("hidden");
    el.classList.remove("nav-top", "nav-in", "nav-out", "nav-sub");
  }

  // мгновенно схлопнуть все верхние экраны (до базы)
  function navCloseLayersInstant() {
    if (tagDetailOpen) { navHide("tag"); tagDetailOpen = false; }   // v0.86: слой тега
    if (navTop2) { navHide(navTop2); navTop2 = null; }
    if (navTop1) { navHide(navTop1); navTop1 = null; }
  }

  // мгновенный показ базы (auth/lang/main): всё скрыто, кроме неё
  function navResetBase(base) {
    navResetAnim();
    navCloseLayersInstant();
    Object.keys(screens).forEach((k) => screens[k].classList.add("hidden"));
    if (screens[base]) screens[base].classList.remove("hidden");
  }

  // экран «плоско» под верхним (без fixed-слоя)
  function navShowFlat(name) {
    const el = screens[name];
    if (!el) return;
    el.classList.remove("hidden");
    el.classList.remove("nav-top", "nav-in", "nav-out", "nav-sub");
  }

  // вход: экран выезжает справа
  function slideIn(name) {
    navResetAnim();
    const el = screens[name];
    el.classList.remove("nav-top", "nav-in", "nav-out", "nav-sub", "hidden");
    el.classList.add("nav-top");
    // v0.68: под-экраны (stats/achieve/templates/profile) — отдельный слой
    // с БОЛЬШИМ z-index, чтобы порядок наложения был однозначным
    if (NAV_SUB.indexOf(name) >= 0) el.classList.add("nav-sub");
    void el.offsetWidth; // reflow — стартовая позиция translateX(100%)
    el.classList.add("nav-in");
  }

  // выход: экран уезжает вправо, затем скрывается
  function slideOut(name, done) {
    navResetAnim();
    const el = screens[name];
    el.classList.remove("nav-in");
    void el.offsetWidth;
    el.classList.add("nav-out");
    navAnim = { el, t: setTimeout(() => {
      el.classList.add("hidden");
      el.classList.remove("nav-top", "nav-in", "nav-out", "nav-sub");
      navAnim = null;
      if (done) done();
    }, 300) };
  }

  function navPushHistory() {
    try { history.pushState({ __nav: true }, ""); } catch (e) { /* ignore */ }
  }

  // открыть экран поверх текущего (слайд справа)
  function navOpen(name) {
    setTimeout(() => { try { syncBottomNav(); } catch (e) { /* ignore */ } }, 0);
    if (NAV_SUB.indexOf(name) >= 0) {
      // под-экран (stats/achieve/templates/profile): поверх «Моё»
      if (navTop1 === "account" && navTop2 === name) return;
      navResetAnim();
      // v0.73 ФИКС (баг «два окна на одной странице»): «Моё» ВСЕГДА остаётся
      // отдельным СЛОЕМ (.nav-top, fixed). В 0.71 оно делалось плоским (в потоке) —
      // после возврата из под-экрана оказывалось видимым ПОД лентой (два экрана сразу).
      if (navTop1 !== "account") {
        navCloseLayersInstant();
        navTop1 = "account";
        slideIn("account");
      }
      if (navTop2) navHide(navTop2);
      navTop2 = name;
      slideIn(name);
      navPushHistory();
      return;
    }
    // account / calendar / editor — поверх базы
    if (navTop1 === name && !navTop2) return;
    navResetAnim();
    navCloseLayersInstant();
    navTop1 = name;
    slideIn(name);
    navPushHistory();
  }

  // закрыть верхний экран (анимация уезда вправо)
  function navCloseTop(after) {
    setTimeout(() => { try { syncBottomNav(); } catch (e) { /* ignore */ } }, 320);
    // v0.86: #screen-tag — слой поверх #screen-tags (тег → список тегов)
    if (tagDetailOpen) { closeTagScreen(); if (after) after(); return; }
    if (navTop2) {
      const n = navTop2; navTop2 = null;
      slideOut(n, after);
      return;
    }
    if (navTop1) {
      const n = navTop1; navTop1 = null;
      slideOut(n, after);
      return;
    }
    if (after) after();
  }

  // «назад» из под-экрана (stats/achieve/templates/profile) → «Моё»
  function navPopSub(after) {
    if (navTop2) { navCloseTop(after); return; }
    if (navTop1 !== "account") {
      navCloseLayersInstant();
      navTop1 = "account";
      slideIn("account");   // v0.73: «Моё» — слоем, а не в потоке
    }
    if (after) after();
  }

  // «назад» до базы (main) с анимацией всех слоёв
  function navCloseToBase(after) {
    setTimeout(() => { try { syncBottomNav(); } catch (e) { /* ignore */ } }, 320);
    if (tagDetailOpen) {
      tagDetailOpen = false;
      slideOut("tag", () => navCloseToBase(after));   // v0.86: сначала слой тега
      return;
    }
    if (navTop2) {
      const n = navTop2; navTop2 = null;
      slideOut(n, () => navCloseToBase(after));
      return;
    }
    if (navTop1) {
      const n = navTop1; navTop1 = null;
      slideOut(n, after);
      return;
    }
    if (after) after();
  }

  // кнопка «←»/закрытие: анимация + синхронизация истории (Android-back)
  function navBackBtn(after) {
    if (!navHasTop()) { if (after) after(); return; }
    navCloseTop(after);
    if (history.state && history.state.__nav) {
      navSuppressPop = true;
      try { history.back(); } catch (e) { /* ignore */ }
    }
  }

  // системная кнопка Android «назад» / история: закрыть верхний экран
  function navOnPop() {
    if (navSuppressPop) { navSuppressPop = false; return; }
    const ov = $("drawer-overlay");
    if (ov && !ov.classList.contains("hidden")) { closeDrawer(); return; }
    navCloseTop(null);
  }
  window.addEventListener("popstate", navOnPop);

  function toast(msg, ms) {
    const t = $("toast");
    t.textContent = msg;
    t.classList.remove("hidden");
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.add("hidden"), ms || 2600);
  }

  function authError(msg) {
    const el = $("auth-error");
    if (!msg) { el.classList.add("hidden"); return; }
    el.textContent = msg;
    el.classList.remove("hidden");
  }

  function mainError(msg) {
    const el = $("main-error");
    if (!msg) { el.classList.add("hidden"); return; }
    el.textContent = msg;
    el.classList.remove("hidden");
  }

  function fmtDate(ts) {
    try {
      return new Date(ts).toLocaleString("ru-RU", {
        day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
      });
    } catch (e) { return ""; }
  }

  function fmtDayLong(ts) {
    try {
      return new Date(ts).toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
    } catch (e) { return ""; }
  }

  function dateKey(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + dd;
  }

  function capitalize(s) {
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  // Путь к статике: в APK index.html лежит в корне file:///android_asset/ РЯДОМ
  // с папками moods/ и achievements/, а в браузере/на сервере (план Б) — рядом
  // с assets/. Для file:// префикс "assets/" убираем, иначе оставляем.
  function assetUrl(p) {
    try {
      if (typeof location !== "undefined" && location.protocol === "file:" && p.indexOf("assets/") === 0) {
        return p.slice("assets/".length);
      }
    } catch (e) { /* ignore */ }
    return p;
  }

  // v0.86 (Этап B): форма иконки-маски для ДИНАМИЧЕСКИ создаваемых элементов
  // (карточки ленты, круги свайп-действий). applyIcoMasks() проходит по DOM один раз
  // в start(), поэтому свежим узлам mask-image ставим инлайном (правило проекта:
  // пути к картинкам — только через assetUrl, иначе в APK файл резолвится бито).
  function maskAttrs(maskPath) {
    let abs = assetUrl(maskPath);
    try { abs = new URL(abs, location.href).href; } catch (e) { /* оставляем как есть */ }
    const u = String(abs).replace(/'/g, "%27").replace(/"/g, "%22");
    // ВАЖНО (фикс v0.86): строка обязана закрывать кавычку style-атрибута, иначе
    // следующая разметка «затягивается» внутрь style и элементы пропадают
    // (свайп-зона теряла круг удаления .dz-del).
    return ' style="-webkit-mask-image:url(\'' + u + '\');mask-image:url(\'' + u + '\')"';
  }

  // v0.50: фОН/арт по темам — таблица (новая тема = 1 строка + 2 картинки).
  // feed — фон ленты (вертикальный, на весь экран), drawer — фон верхa меню.
  // v0.55: скин («Темы») — ЕДИНЫЙ слой темы. Пока он применён, фоны ленты и меню берутся
  // из скина, а не из картинок app-темы (THEME_ART). Признак — атрибут на <html>,
  // который ставит content-engine.applySkin (и инлайн-бутстрап в <head> при запуске).
  function skinApplied() { return document.documentElement.hasAttribute("data-content-skin"); }

  // применили/сбросили скин — перерисовываем фоны (скин применяется асинхронно, после catalog)
  window.addEventListener("mindlog-skin-change", (ev) => {
    applyFeedHero();
    applyDrawerHero();
    const detail = ev && ev.detail ? ev.detail : {};
    if (detail.userInitiated && detail.changed) {
      incFact("facts_theme").catch(() => { /* theme application must not be blocked by achievement stats */ });
    }
  });
  window.addEventListener("mindlog-content-ready", () => { applyFeedHero(); applyDrawerHero(); });

  const THEME_ART = {
    dark: { feed: "assets/ui/header-bg.jpg", drawer: "assets/ui/drawer-bg.png" },
    light: { feed: "assets/ui/header-bg.jpg", drawer: "assets/ui/drawer-bg.png" },
    rose: { feed: "assets/theme/rose-feed.jpg", drawer: "assets/theme/rose-header.jpg" },
    coral: { feed: "assets/theme/coral-header.jpg", drawer: "assets/theme/coral-drawer.jpg" },
  };
  function themeArt(key, kind) {
    const a = THEME_ART[key] || THEME_ART.dark;
    return a[kind];
  }

  // v0.50: ОДИН ВЕРТИКАЛЬНЫЙ ФОН НА ВЕСЬ ЭКРАН ЛЕНТЫ (фидбек Алексея, было только в coral).
  // Картинка темы вешается на #screen-main (фон-слой позади контента), сверху —
  // градиент-фейд в цвет фона (var(--bg)); в тёмной теме ещё слой затемнения.
  // Размеры слоёв: фейд/затемнение 100%×BAND, фото auto×BAND (по высоте, без растяжения),
  // BAND = 58vh; ниже полосы виден background-color: var(--bg). #feed-hero больше
  // не несёт картинку (и не толкает ленту вниз). Путь — через assetUrl (APK file://).
  function applyFeedHero() {
    const main = $("screen-main");
    const hero = $("feed-hero");
    if (hero) hero.style.backgroundImage = ""; // v0.50: фон переехал на #screen-main
    if (!main) return;
    // v0.55: при активном скине фон ленты — из СКИНА (палитра + обложка в #feed-hero,
    // правила css/content.css). Картинка app-темы (THEME_ART) снимается, иначе «Моё» и лента
    // оставались бы со старой темой (фикс Алексея 26.09 07:17).
    if (skinApplied()) {
      main.style.backgroundImage = "";
      main.style.backgroundSize = "";
      main.style.backgroundPosition = "";
      main.style.backgroundRepeat = "";
      return;
    }
    const light = document.body.classList.contains("light");
    const img = 'url("' + assetUrl(themeArt(currentTheme(), "feed")) + '")';
    const band = "58vh";
    const fade = "linear-gradient(to bottom, rgba(0,0,0,0) 0%, rgba(0,0,0,0) 52%, var(--bg) 100%)";
    const layers = light
      ? [fade, img]
      : [fade, "linear-gradient(rgba(23, 18, 31, 0.55), rgba(23, 18, 31, 0.72))", img];
    main.style.backgroundImage = layers.join(", ");
    main.style.backgroundSize = layers
      .map((_, i) => (i === layers.length - 1 ? "auto " + band : "100% " + band)).join(", ");
    main.style.backgroundPosition = layers.map(() => "center top").join(", ");
    main.style.backgroundRepeat = "no-repeat";
  }

  // фон-картинка зоны логотипа в боковом меню (.drawer-hero). Картинка с встроенным
  // логотипом (drawer-bg.png), низ её прозрачный (фейд) — подложка var(--bg-soft)
  // из CSS просвечивает, оверлеи не нужны. Путь через assetUrl (см. applyFeedHero).
  // v0.47/0.49: в темах rose/coral фон меню — assets/theme/{rose,coral}-header.jpg
  // (сцена справа, слева чисто под логотип); иначе — drawer-bg.png со встроенным
  // логотипом. Путь через assetUrl (см. applyFeedHero).
  /** v0.91 (правка Алексея 20:33): шапка бургера — арт книги + название.
   *  Арт: слои (silhouette-маска + glow) шириной ≤50% шапки, вписаны ЦЕЛИКОМ, слева по центру.
   *  Текст: справа с отступом 16px; если слоган не влезает — скрываем его (локаль/узкий экран).
   *  Цвет текста — авто-контраст по яркости подложки (порог 0.55). */
  const HERO_ART = { sil: "assets/ui/book-silhouette-1x.png", glow: "assets/ui/book-glow-1x.png" };
  const HERO_LOCALE = {
    ru: { name: "Тайна мыслей", sub: "дневник мыслей" },
    en: { name: "Myslei", sub: "thoughts journal" },
  };

  /** Выбор цвета текста шапки: правило 0.55 + гарантия контраста ≥ 4.5:1. */
  function contrastLocal(a, b) {
    const l = (c) => { const x = luminance(c); return x; };
    const l1 = l(a), l2 = l(b);
    const hi = Math.max(l1, l2), lo = Math.min(l1, l2);
    return (hi + 0.05) / (lo + 0.05);
  }
  function bestHeroInk(lum, a, b) {
    const pick = lum < 0.55 ? "#ffffff" : "#3a2c40";
    const alt = pick === "#ffffff" ? "#3a2c40" : "#ffffff";
    const wa = hexToRgbLocal(a), wb = hexToRgbLocal(b), wp = hexToRgbLocal(pick);
    if (!wa || !wb || !wp) return pick;
    const worst = Math.min(contrastLocal(wp, wa), contrastLocal(wp, wb));
    return worst >= 4.5 ? pick : alt;
  }

  function hexToRgbLocal(h) {
    const s = String(h || "").trim().replace("#", "");
    if (s.length !== 6) return null;
    return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
  }
  function luminance(rgb) {
    if (!rgb) return 0.5;
    const f = (c) => { const x = c / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
  }
  function mixHexLocal(a, b, k) {
    const ca = hexToRgbLocal(a), cb = hexToRgbLocal(b);
    if (!ca || !cb) return a || b;
    return "#" + ca.map((v, i) => Math.round(v + (cb[i] - v) * k).toString(16).padStart(2, "0")).join("");
  }

  function applyDrawerHero() {
    const hero = $("drawer-hero");
    if (!hero) return;
    // v0.91: подложка — ВСЕГДА градиент темы/скина; арт-картинки больше не отключаются скином
    // (ТЗ 20:03: «при активном скине БОЛЬШЕ НЕ снимать картинку — меняются только цвета»)
    const cs = getComputedStyle(document.body);
    const heroA = (cs.getPropertyValue("--hero-a") || "").trim() || (cs.getPropertyValue("--accent-1") || "").trim() || "#5b94e1";
    const heroB = (cs.getPropertyValue("--hero-b") || "").trim() || (cs.getPropertyValue("--accent-2") || "").trim() || "#725be7";
    hero.style.backgroundImage = "linear-gradient(150deg, " + heroA + ", " + heroB + ")";
    // силуэт: цвет = --primary, смешанный с фоном темы (~45%)
    const primary = (cs.getPropertyValue("--primary") || "").trim() || heroA;
    const bgc = (cs.getPropertyValue("--bg") || "").trim() || "#17121f";
    const silColor = mixHexLocal(primary, bgc, 0.45);
    const sil = $("hero-sil"), glow = $("hero-glow");
    if (sil) {
      const u = assetUrl(HERO_ART.sil);
      sil.style.webkitMaskImage = "url(\"" + u + "\")";
      sil.style.maskImage = "url(\"" + u + "\")";
      sil.style.backgroundColor = silColor;
    }
    if (glow) {
      const g = assetUrl(HERO_ART.glow);
      glow.style.backgroundImage = "url(\"" + g + "\")";
    }
    // авто-контраст текста: база — правило ТЗ (яркость подложки < 0.55 → белый, иначе #3a2c40),
    // но если оно даёт контраст < 4.5:1 (бывает на светлых палитрах скинов) — берём альтернативу
    const lum = (luminance(hexToRgbLocal(heroA)) + luminance(hexToRgbLocal(heroB))) / 2;
    const ink = bestHeroInk(lum, heroA, heroB);
    document.documentElement.style.setProperty("--hero-ink", ink);
    applyDrawerTitle();
  }

  /** Название в шапке: локаль + скрытие слогана, если он не влезает в текстовую зону. */
  function applyDrawerTitle() {
    const box = $("drawer-title"), name = $("drawer-title-name"), sub = $("drawer-title-sub");
    if (!box || !name || !sub) return;
    const loc = HERO_LOCALE[currentLang] || HERO_LOCALE.ru;   // currentLang — переменная (не функция)
    name.textContent = loc.name;
    sub.textContent = loc.sub;
    sub.classList.remove("hidden");
    // ширина текстовой зоны = 100% − (арт ≤50%) − отступы (8 арт + 16 справа + 6 зазор)
    const zone = Math.max(80, Math.round($("drawer").clientWidth * 0.5) - 30);
    const fits = () => { const w = Math.max(name.scrollWidth, sub.scrollWidth); return w <= zone; };
    box.style.maxWidth = zone + "px";
    if (!fits()) { sub.classList.add("hidden"); }          // слоган шире — оставляем только «Тайна мыслей»
    if (!fits()) { name.style.fontSize = "17px"; }          // последний шаг: чуть меньше кегль
  }
  window.applyDrawerHero = applyDrawerHero;
  window.applyDrawerTitle = applyDrawerTitle;

  // v0.50/v0.51: иконки-«маски» — ОДИН универсальный механизм для всех тем (и будущих).
  // Маркер data-ico-mask на обёртке иконки; форма — PNG:
  //   • data-mask="assets/ui/masks/<глиф>.png" — иконка-ТРАФАРЕТ из Material Symbols
  //     (одноцветная, с прозрачными внутренними вырезами) — приоритетный источник;
  //   • иначе data-asset вложенного <img> (старый цветной арт — только как fallback).
  // mask-image ставим ИНЛАЙНО и АБСОЛЮТНЫМ url (assetUrl + new URL): в APK file://
  // относительный url() из CSS резолвился бы бито (assets/assets/…), а url() внутри
  // CSS-переменной — от style.css (/css/assets/…). Цвет — только var(--ico)/
  // --ico-active темы (CSS .ico-mask) → новой теме дописывать ничего не нужно.
  // Вызывается ОДИН раз в start(): форма от темы не зависит.
  function applyIcoMasks() {
    document.querySelectorAll("[data-ico-mask]").forEach((box) => {
      const img = box.querySelector("img[data-asset]");
      const u = box.getAttribute("data-mask") || (img ? img.getAttribute("data-asset") : "");
      if (!u) {
        box.classList.remove("ico-mask");
        box.style.removeProperty("--mask");
        return;
      }
      let abs = assetUrl(u);
      try { abs = new URL(abs, location.href).href; } catch (e) { /* оставляем как есть */ }
      box.classList.add("ico-mask");
      box.style.setProperty("--mask", 'url("' + abs + '")');
    });
  }

  // ---------------------------------------------------------------- вход
  async function setToken(token) {
    await Token.set(token);
    await enterApp();
  }

  async function enterApp() {
    let token = await Token.get();
    if (!token && window.VedaBridge && typeof window.VedaBridge.getToken === "function") {
      try {
        const t = window.VedaBridge.getToken();
        if (t) { await Token.set(t); token = t; }
      } catch (e) { /* ignore */ }
    }

    // Сначала проверяем режим сервера. Если включён гостевой вход,
    // старый/просроченный сохранённый токен не должен блокировать запуск.
    try {
      const m = await API.mode();
      if (m && m.noauth === true) {
        const u = await API.me("");
        if (u && u.id) {
          currentUser = u;
          const saved = await Settings.get("lang");
          if (saved && LANGS[saved]) currentLang = saved;
          applyLangUi();
          if (!saved) { navResetBase("lang"); return; }
          showHome();
          return;
        }
      }
    } catch (e) { /* при недоступности режима пробуем обычный токен */ }

    if (!token) {
      navResetBase("auth");
      return;
    }
    try {
      currentUser = await API.me(token);
      const saved = await Settings.get("lang");
      if (saved && LANGS[saved]) currentLang = saved;
      applyLangUi();
      if (!saved) {
        // первый запуск: отдельный экран выбора языка (не поверх редактора)
        navResetBase("lang");
        return;
      }
      showHome();
    } catch (e) {
      await Token.clear();
      navResetBase("auth");
      authError("Токен недействителен: " + (e.message || e));
    }
  }

  async function showHome() {
    navResetBase("main");
    renderHeader();
    // v0.52 (ТЗ 4.6): замок показываем ДО ленты — ключ шифрования нужен,
    // чтобы расшифровать записи в память. Без пина идём как раньше.
    await lockGate();
    renderFeed();
    renderStreak();
    // v0.86 (п.2): запуск из уведомления — открыть редактор или конкретную запись
    handleLaunchAction().catch(() => { /* нет действия — обычный запуск */ });
  }

  async function chooseLang(code) {
    currentLang = LANGS[code] ? code : "ru";
    await Settings.set("lang", currentLang);
    applyLangUi();
    toast(LANGS[currentLang] || currentLang);
    showHome();
  }

  async function logout() {
    await Token.clear();
    currentUser = null;
    navResetBase("auth");
    toast("Вы вышли");
  }

  // ---------------------------------------------------------------- OAuth (Яндекс)
  async function oauthStart(provider) {
    authError(null);
    try {
      const res = await API.oauthStart(provider);
      const url = res.url || "";
      if (url.startsWith("mock://")) {
        authError("Бэкенд в тестовом режиме (OAuth-mock): вход через «" + provider.toUpperCase() + "» недоступен.");
        return;
      }
      if (window.VedaBridge && window.VedaBridge.openUrl) {
        window.location.href = url;
      } else {
        window.open(url, "_blank", "noopener");
      }
    } catch (e) {
      authError("Не удалось начать вход: " + (e.message || e));
    }
  }

  // ---------------------------------------------------------------- шапка ленты
  function setAvatar(initialEl) {
    const name = currentUser && currentUser.name ? String(currentUser.name).trim() : "";
    initialEl.textContent = name ? name.charAt(0).toUpperCase() : "";
    initialEl.classList.toggle("hidden", !name);
  }

  function renderHeader() {
    const now = new Date();
    let label;
    try {
      label = now.toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
    } catch (e) { label = ""; }
    $("header-date").textContent = "Сегодня · " + label;
  }

  // ---------------------------------------------------------------- streak
  function computeStreak(entries) {
    const days = new Set();
    entries.forEach((e) => {
      const k = entryDayKey(e);
      if (k) days.add(k);
    });
    let streak = 0;
    const d = new Date();
    if (!days.has(dateKey(d))) d.setDate(d.getDate() - 1);
    while (days.has(dateKey(d))) {
      streak++;
      d.setDate(d.getDate() - 1);
    }
    return streak;
  }

  async function renderStreak() {
    // v0.33: старая плашка «🔥 N дней» удалена (дублировала баннер испытания) —
    // серия живёт в баннере на ленте и карточке в «Моё» (renderChallenge)
    const entries = await Entries.all();
    const n = computeStreak(entries);
    renderChallenge(entries, n);
  }

  // ближайшая цель серии дней (по достижениям): 7 / 30 / 100
  function nextStreakGoal(n) {
    const goals = [
      { goal: 7, name: "Неделя осознанности" },
      { goal: 30, name: "Месяц привычки" },
      { goal: 100, name: "Ветеран мыслей" },
    ];
    for (const g of goals) if (n < g.goal) return g;
    return null;
  }

  function plural(n, forms) {
    const n10 = n % 10, n100 = n % 100;
    if (n10 === 1 && n100 !== 11) return forms[0];
    if (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 >= 20)) return forms[1];
    return forms[2];
  }

  // ---------------------------------------------------------------- испытание «Серия дней» (v0.21)
  // Живёт от данных серии (streak) в IndexedDB. Баннер на ленте (можно ✕ скрыть
  // до конца серии), карточка в «Моё» (постоянная), модалка по тапу, модалка
  // «Испытание пройдено» при достижении цели 7/30/100.

  // старт текущей серии (первый день непрерывной цепочки) — ключ для ✕-флага:
  // пока серия та же — баннер не показываем, при старте новой — показываем снова
  function streakRunStartKey(entries, n) {
    const days = new Set();
    entries.forEach((e) => {
      const k = e && e.date ? e.date : (e && e.created_at ? dateKey(new Date(e.created_at)) : null);
      if (k) days.add(k);
    });
    const d = new Date();
    if (!days.has(dateKey(d))) d.setDate(d.getDate() - 1); // серия может висеть на «вчера»
    d.setDate(d.getDate() - (n - 1));
    return dateKey(d);
  }

  // точки-прогресс: для цели 7 — 7 точек (день = точка), для 30/100 — 10 точек
  // этапов (шаг 3/10 дней), чтобы влезало в баннер и было честно по дням
  function challDotsHtml(goal, n) {
    const step = goal <= 7 ? 1 : goal <= 30 ? 3 : 10;
    const total = Math.ceil(goal / step);
    // текущий рубеж: сегмент, в котором лежит следующий незакрытый день
    const cur = n % step === 0 ? Math.floor(n / step) + 1 : Math.ceil(n / step);
    let html = "";
    for (let i = 1; i <= total; i++) {
      let cls = "future";
      if (i < cur) cls = "done";
      else if (i === cur) cls = n >= goal ? "done" : "next";
      html += '<i class="cdot ' + cls + '"></i>';
    }
    return html;
  }

  // цель серии, к которой сейчас идём; null → все цели (7/30/100) пройдены
  function challGoal(n) {
    return n >= 1 ? nextStreakGoal(n) : null;
  }

  function challFillTexts(g, n) {
    const left = g.goal - n;
    return {
      kicker: "Серия дней · " + g.name,
      sub: left > 0
        ? "До цели — " + left + " " + plural(left, ["день", "дня", "дней"])
        : "Продолжайте писать записи",
      dots: challDotsHtml(g.goal, n),
    };
  }

  // рендер баннера (лента) + карточки («Моё») от текущей серии
  async function renderChallenge(entries, n) {
    if (!entries) entries = await Entries.all();
    if (n === undefined) n = computeStreak(entries);
    const g = challGoal(n);
    const banner = $("chall-banner");
    const card = $("chall-card");
    const show = !!(g && n >= 1);
    banner.classList.toggle("hidden", !show);
    card.classList.toggle("hidden", !show);
    if (!show) return;
    const t = challFillTexts(g, n);
    // баннер: скрыт ✕ только до конца ЭТОЙ серии
    let hiddenFor = null;
    try { hiddenFor = await Settings.get("chall_banner_hidden"); } catch (e) { /* ignore */ }
    const runStart = streakRunStartKey(entries, n);
    const dismissed = hiddenFor === runStart;
    banner.classList.toggle("hidden", dismissed);
    if (!dismissed && hiddenFor) {
      try { await Settings.del("chall_banner_hidden"); } catch (e) { /* ignore */ }
    }
    $("chall-banner-kicker").textContent = t.kicker;
    $("chall-banner-day").textContent = "День " + n;
    $("chall-banner-of").textContent = "из " + g.goal;
    $("chall-banner-sub").textContent = t.sub;
    $("chall-banner-dots").innerHTML = t.dots;
    // карточка в «Моё» — постоянная (без ✕)
    $("chall-card-title").textContent = g.goal + "-дневное испытание";   // v0.57 (М4): их формулировка
    $("chall-card-day").textContent = "День " + n;
    $("chall-card-of").textContent = "из " + g.goal;
    const sub = $("chall-card-sub");
    if (sub) {
      const left = g.goal - n;
      sub.textContent = left > 0
        ? "Продолжайте писать " + left + " " + plural(left, ["день", "дня", "дней"]) + " из " + g.goal
        : "Испытание пройдено — так держать!";
    }
    $("chall-card-dots").innerHTML = challDotsHtml(g.goal, n);
  }

  async function openChallModal() {
    const entries = await Entries.all();
    const n = computeStreak(entries);
    const g = challGoal(n);
    if (!g) return;
    const left = g.goal - n;
    $("chall-modal-kicker").textContent = "Серия дней";
    $("chall-modal-title").textContent = g.name;
    $("chall-modal-day").textContent = "День " + n + " из " + g.goal;
    $("chall-modal-text").textContent = left > 0
      ? "Продолжайте писать записи ещё " + left + " " + plural(left, ["день", "дня", "дней"]) + ", чтобы открыть подарок."
      : "Продолжайте писать записи — подарок уже близко!";
    $("chall-modal-dots").innerHTML = challDotsHtml(g.goal, n);
    $("chall-overlay").classList.remove("hidden");
  }

  function closeChallModal() {
    $("chall-overlay").classList.add("hidden");
  }

  // m — достигнутая веха (7/30/100), n — streak после сохранения
  async function openChallWin(m, n) {
    const g = nextStreakGoal(m - 1);
    if (!g) return;
    $("chall-win-name").textContent = g.name;
    $("chall-win-text").textContent = "Серия " + n + " " + plural(n, ["день", "дня", "дней"]) + " подряд — подарок открыт!";
    const ach = ACHIEVEMENTS.find((a) => a.goal === m && a.val && a.val({ streak: n, days: n }) >= m);
    $("chall-win-ach").textContent = ach ? "🏆 Получено достижение: «" + ach.name + "»" : "";
    $("chall-win-overlay").classList.remove("hidden");
  }

  function closeChallWin() {
    $("chall-win-overlay").classList.add("hidden");
  }

  // ---------------------------------------------------------------- аудио-пузырь (глобальный плеер)
  const audio = new Audio();
  let activeBubble = null;

  function waveBars() {
    let s = "";
    for (let i = 0; i < 30; i++) {
      // v0.38: компактная волна — палочки 3..14px (было 5..22), влезают в капсулу
      const h = 3 + ((i * 7 + i * i) % 12);
      s += '<i style="height:' + h + 'px"></i>';
    }
    return s;
  }

  // v0.84 (п.1): превью-пузырь в редакторе не редактируется посимвольно (contenteditable=false)
  function voiceBubbleHtml(src, deletable) {
    const del = deletable ? '<button class="vb-del" title="Удалить" aria-label="Удалить">✕</button>' : "";
    return '<div class="voice-bubble" contenteditable="false" data-src="' + esc(src) + '">' +
      '<button class="vb-play">▶</button>' +
      '<span class="vb-wave">' + waveBars() + "</span>" +
      '<span class="vb-dur">0:00</span>' + del + "</div>";
  }

  function fmtDur(sec) {
    if (!isFinite(sec) || sec < 0) return "0:00";
    return Math.floor(sec / 60) + ":" + String(Math.floor(sec % 60)).padStart(2, "0");
  }

  function setBubblePlaying(el, on) {
    el.classList.toggle("playing", on);
    const pb = el.querySelector(".vb-play");
    if (pb) pb.textContent = on ? "❚❚" : "▶";
    const bars = el.querySelectorAll(".vb-wave i");
    bars.forEach((b, i) => b.classList.toggle("on", on && i < 5));
  }

  function updateBubbleProgress(el, p) {
    const bars = el.querySelectorAll(".vb-wave i");
    bars.forEach((b, i) => b.classList.toggle("on", i / bars.length <= p));
  }

  function toggleBubble(el) {
    const src = el.dataset.src;
    if (!src) return;
    if (activeBubble === el && !audio.paused) {
      audio.pause();
      setBubblePlaying(el, false);
      return;
    }
    if (activeBubble && activeBubble !== el) setBubblePlaying(activeBubble, false);
    audio.src = src;
    audio.play().catch(() => toast("Не удалось воспроизвести"));
    activeBubble = el;
    setBubblePlaying(el, true);
    el.querySelector(".vb-dur").textContent = "0:00";
    audio.onloadedmetadata = () => {
      if (el.querySelector(".vb-dur")) el.querySelector(".vb-dur").textContent = fmtDur(audio.duration);
    };
    audio.ontimeupdate = () => {
      if (audio.duration) updateBubbleProgress(el, audio.currentTime / audio.duration);
    };
    audio.onended = () => { setBubblePlaying(el, false); activeBubble = null; };
    audio.onerror = () => { setBubblePlaying(el, false); activeBubble = null; toast("Не удалось воспроизвести"); };
  }

  function bindVoiceBubble(el) {
    el.addEventListener("click", (ev) => {
      if (ev.target.classList.contains("vb-del")) {
        ev.stopPropagation();
        if (activeBubble === el) { audio.pause(); activeBubble = null; }
        el.remove();
        return;
      }
      ev.stopPropagation();
      toggleBubble(el);
    });
    // длительность показываем сразу: грузим метаданные фоново
    try {
      const probe = new Audio(el.dataset.src);
      probe.preload = "metadata";
      probe.onloadedmetadata = () => {
        const d = el.querySelector(".vb-dur");
        if (d && d.textContent === "0:00") d.textContent = fmtDur(probe.duration);
        probe.src = "";
      };
    } catch (e) { /* ignore */ }
  }

  // ---------------------------------------------------------------- карточка записи
  function entryBlocks(e) {
    if (e && Array.isArray(e.blocks) && e.blocks.length) return e.blocks;
    // конвертация старых записей (text + photos[] + voice)
    const blocks = [];
    if (e && e.text) blocks.push({ type: "text", text: e.text });
    if (e && Array.isArray(e.photos)) e.photos.forEach((p) => blocks.push({ type: "photo", src: p }));
    if (e && e.voice) blocks.push({ type: "voice", src: e.voice });
    return blocks;
  }

  // v0.50 (фикс П3): значение настроения → <img> для карточки/шапки/строки.
  // ОБРАБАТЫВАЕТ ВСЕ ФОРМАТЫ: moodN (assets/moods), значения паков
  // (nature-5/ord-10/… → assets/packs/<id>/<value>), Noto-эмодзи (emoji_u*.png).
  // Раньше moodCardHtml понимал только moodN и эмодзи → значения паков
  // («nature-5»/«ord-10») выводились ТЕКСТОМ: смайлы «пропадали», текст вылезал
  // из кружка 51px (scrollWidth 100px) и ломал карточку ленты.
  // Неизвестное значение / битая картинка → компактный текст (entry-mood-text).
  function moodImgHtml(value, cls) {
    const f = valueFile(value) || (emojiFile(value) ? (inlineMood(String(emojiFile(value)).replace(/\.png$/, "")) || assetUrl("assets/moods/" + emojiFile(value))) : "");
    if (f) {
      return '<img class="' + cls + '" src="' + f + '" alt="Настроение"' +
        " onerror=\"this.replaceWith(Object.assign(document.createElement('span')," +
        "{className:'" + cls + " entry-mood-text',textContent:'\ud83d\ude42'}))\">";
    }
    return '<span class="' + cls + ' entry-mood-text">' + esc(value) + "</span>";
  }

  // смайл настроения для карточки: moodN/пак (картинка), эмодзи — Noto, иначе текст
  function moodInlineHtml(e) {
    if (!e || !e.mood) return "";
    return moodImgHtml(e.mood, "entry-mood-inline");
  }

  // v0.38: большой смайл настроения в карточке ленты — справа, вертикально по
  // центру, ×3 (была миниатюра 17px в конце строки-превью). Есть только если у
  // записи задан mood (moodN — картинка, эмодзи — файл или текст).
  function moodCardHtml(e) {
    if (!e || !e.mood) return "";
    return moodImgHtml(e.mood, "entry-mood-big");
  }

  // смайл настроения в конце строки-превью (v0.23): миниатюра moodN / emoji
  // ⚠️ v0.38: больше НЕ используется в карточках (смайл переехал вправо и увеличен
  // ×3, см. moodCardHtml) — функция оставлена на случай других мест-превью.

  function moodHeadHtml(e) {
    if (!e || !e.mood) return "";
    return moodImgHtml(e.mood, "entry-mood-img entry-head-mood");
  }

  // смайл настроения в конце строки-превью (v0.23): миниатюра moodN / emoji
  function moodTailHtml(e) {
    const m = e && e.mood ? e.mood : "mood1";
    return moodImgHtml(m, "entry-mood-img mood-tail");
  }

  // v0.46: feedMode = компактная карточка ленты одного размера (118px):
  // приоритет контента — голос(первый пузырь) > текст (clamp 2) > миниатюра фото;
  // кнопка «Удалить» убрана (удаление — свайпом вбок, см. makeSwipeWrap).
  // Календарь (plain) — как было: текст + все пузыри + кнопка удаления.
  function makeEntryCard(e, onClick, onDelete, feedMode) {
    const card = document.createElement("div");
    card.className = "entry-card" + (e && e.pinned === true ? " pinned" : "");
    const topic = e && e.topic ? String(e.topic).trim() : "";
    const pc = countPhotos(e);
    let html = "";
    // v0.38: тело карточки отдельно от большого смайла настроения (справа)
    html += '<div class="entry-body">';
    // шапка: тема
    if (topic) {
      html += '<div class="entry-head"><span class="entry-topic">' + esc(topic) + "</span></div>";
    }
    const blocks = entryBlocks(e);
    const text = blocks.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
    const voices = blocks.filter((b) => b.type === "voice");
    const photos = blocks.filter((b) => b.type === "photo" || b.type === "drawing");
    const stickers = blocks.filter((b) => b.type === "sticker");
    const sc = stickers.length;
    const dc = blocks.filter((b) => b.type === "drawing").length;
    const compactVoice = feedMode && voices.length > 0; // в ленте пузырь заменяет текст
    if (text && !compactVoice) {
      // текст-превью (мелкий смайл из конца строки убран в v0.38 — см. moodCardHtml)
      html += '<div class="entry-text">' + esc(text) + "</div>";
    } else if (!voices.length && (photos.length || stickers.length)) {
      // только медиа — миниатюра первого (фото/рисунок/стикер)
      const f = photos[0] || stickers[0];
      const alt = f.type === "drawing" ? "Рисунок" : (f.type === "sticker" ? "Стикер" : "Фото");
      const cls = f.type === "sticker" ? "entry-thumb entry-thumb-sticker" : "entry-thumb";
      html += '<img class="' + cls + '" src="' + esc(f.src) + '" alt="' + alt + '">';
    }
    // голосовые — TG-пузыри (видно и воспроизводимо прямо в карточке); в ленте — первый
    voices.slice(0, feedMode ? 1 : voices.length).forEach((b) => {
      html += voiceBubbleHtml(b.src, false);
    });
    // низ: счётчики медиа слева (дата — в метке дня); удаление — свайпом в ленте
    html += '<div class="entry-meta"><span class="entry-media">' +
      (feedMode && voices.length > 1 ? '<span class="med" title="Голосовые">🎙 ' + voices.length + "</span>" : "") +
      (dc ? '<span class="med" title="Рисунки">✏️ ' + dc + "</span>" : "") +
      (sc ? '<span class="med" title="Стикеры">🧩 ' + sc + "</span>" : "") +
      (pc ? '<span class="med" title="Фото">📷 ' + pc + "</span>" : "") +
      "</span>" +
      (feedMode ? "" : '<button class="entry-del" data-id="' + e.id + '">Удалить</button>') +
      "</div>";
    // v0.86 (п.4): чипы тегов записи (метка видна в карточке)
    const cardTags = Array.isArray(e && e.tags) ? e.tags.filter((x) => x && String(x).trim()) : [];
    if (cardTags.length) {
      html += '<div class="entry-tags">' + cardTags.map((x) =>
        '<span class="entry-tag">#' + esc(String(x)) + "</span>").join("") + "</div>";
    }
    html += "</div>";
    // большой смайл настроения — справа по вертикальному центру карточки
    html += moodCardHtml(e);
    // v0.86 (п.3): закреплённая запись — значок-«канцелярская кнопка» в углу карточки
    if (e && e.pinned === true) {
      html += '<span class="entry-pin-badge" title="Закреплено"><span class="dz-mask"' +
        maskAttrs("assets/ui/masks/push_pin.png") + "></span></span>";
    }
    card.innerHTML = html;
    // биндинг пузырей (клик → ▶/❚❚, прогресс-волна, длительность)
    card.querySelectorAll(".voice-bubble").forEach(bindVoiceBubble);
    card.addEventListener("click", (ev) => {
      if (ev.target.classList.contains("entry-del")) {
        ev.stopPropagation();
        removeEntry(e.id).then(onDelete);
        return;
      }
      if (ev.target.closest(".voice-bubble")) {
        ev.stopPropagation(); // воспроизведение, карточку не открываем
        return;
      }
      onClick(e.id);
    });
    return card;
  }

  function countVoice(e) {
    let n = 0;
    if (e && e.voice) n++;
    if (e && Array.isArray(e.blocks)) n += e.blocks.filter((b) => b.type === "voice").length;
    return n;
  }

  async function removeEntry(id) {
    if (!confirm("Удалить запись?")) return;
    await Entries.remove(id);
    toast("Удалено");
  }

  // ---------------------------------------------------------------- лента
  // v0.22: лента-«полка» по референсу: заголовок года + метки дней («3 сент.»),
  // под каждой меткой — карточки записей этого дня (дата в карточке не дублируется)
  function formatDayLabel(k) {
    if (!k) return "";
    const d = new Date(k + "T12:00:00");
    try {
      return d.toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
    } catch (e) { return k; }
  }

  /** v0.91 (ТЗ 19:48, п.6): блок «В этот день» в ленте — только если есть записи этого дня
   *  в прошлые годы. Полный экран — тап по блоку (или кнопка в шапке Календаря). */
  async function renderFeedOtd() {
    const el = $("feed-otd");
    if (!el) return;
    let list = [];
    try { list = await onThisDayEntries(); } catch (e) { list = []; }
    if (!list.length) { el.classList.add("hidden"); return; }
    const years = [...new Set(list.map((e) => (entryDayKey(e) || "").slice(0, 4)))].filter(Boolean);
    el.classList.remove("hidden");
    el.innerHTML = '<span class="feed-otd-ico">🕮</span><span class="feed-otd-main"><b>В этот день</b>' +
      '<span>' + list.length + " " + proPlural(list.length, "запись", "записи", "записей") +
      (years.length ? " · " + years.join(", ") : "") + '</span></span><span class="mi-arrow">›</span>';
  }

  async function renderFeed() {
    const list = $("feed-list");
    const empty = $("feed-empty");
    // v0.57 (М5): лента показывает записи АКТИВНОГО дневника (у старых записей diary нет → 'main')
    const activeDiary = await activeDiaryId();
    const all = (await Entries.all()).filter((e) => entryDiary(e) === activeDiary);
    // v0.86: порядок = поиск (п.5) → сортировка + закреплённые сверху (п.3)
    const entries = orderFeed(feedSearch(all, FEED.query), FEED.sort);
    list.innerHTML = "";
    applyQuoteCard();   // v0.89 п.4: карточка «Цитата дня» — та же цитата дня, что на #screen-quote
    applyQuestionCard(); // v0.92: локальный «Вопрос дня» и состояние избранного
    renderFeedOtd();    // v0.91 (п.6): блок «В этот день», если есть записи этого дня в прошлые годы
    // пустое состояние: при активном поиске текст другой (нет совпадений)
    if (empty) {
      empty.innerHTML = FEED.query
        ? '<div class="empty-ico">🔍</div><p>Ничего не найдено.<br>Попробуйте другое слово или тег.</p>'
        : '<div class="empty-ico">📖</div><p>Пока пусто.<br>Нажмите «+», чтобы записать первую мысль.</p>';
    }
    empty.classList.toggle("hidden", entries.length > 0);
    list.classList.toggle("hidden", entries.length === 0);
    if (!entries.length) return;
    let lastYear = null;
    let curGroup = null;
    const onDelete = () => { renderFeed(); renderStreak(); };
    entries.forEach((e) => {
      const k = entryDayKey(e) || dateKey(new Date());
      const year = k.slice(0, 4);
      if (year !== lastYear) {
        const yl = document.createElement("div");
        yl.className = "year-label";
        yl.textContent = year;
        list.appendChild(yl);
        lastYear = year;
      }
      if (!curGroup || curGroup.key !== k) {
        curGroup = { key: k, wrap: document.createElement("div") };
        curGroup.wrap.className = "day-group";
        const dl = document.createElement("div");
        dl.className = "day-label";
        // v0.55 (фикс 26.09 07:26): номер дня 28sp + месяц 12sp — внутри КАРТОЧКИ слева
        // (как у них), а не отдельной строкой над карточками: иначе между картинкой
        // и первой записью остаётся лишняя строка (~40px) и зазор не влезает в 16–24px.
        const _dlTxt = formatDayLabel(k);
        const _dlM = /^(\d+)\s*(.*)$/.exec(_dlTxt) || [null, _dlTxt, ""];
        const _dn = document.createElement("b");
        _dn.className = "day-num";
        _dn.textContent = String(_dlM[1]).padStart(2, "0");   // v0.58 (Л2): ведущий ноль, как у них («05 сент.»)
        const _dm = document.createElement("span");
        _dm.className = "day-month";
        _dm.textContent = _dlM[2];
        dl.append(_dn, _dm);
        curGroup.dl = dl;                     // вставится в ПЕРВУЮ карточку группы (ниже)
        const cards = document.createElement("div");
        cards.className = "day-cards";
        curGroup.wrap.appendChild(cards);
        curGroup.cards = cards;
        list.appendChild(curGroup.wrap);
      }
      const _card = makeEntryCard(e, (id) => openDetail(id), onDelete, true);
      if (curGroup.dl) { _card.insertBefore(curGroup.dl, _card.firstChild); curGroup.dl = null; }
      curGroup.cards.appendChild(makeSwipeWrap(
        _card, e.id, onDelete, e));   // v0.55: сначала просмотр; v0.86: + круг «закрепить»
    });
  }

  // ---------------------------------------------------------------- v0.46: свайп карточки → действия
  // Карточка ленты оборачивается в .entry-swipe: свайп влево открывает зону действий
  // .entry-del-zone. v0.86 (Этап B, п.3): в зоне ДВА круга 56dp (как у них,
  // gap-map §3: «свайп-действия — круги 56dp») — «закрепить/открепить» (ic_swipe_stick_top)
  // и «удалить» (ic_swipe_delete). Клик по фону зоны по-прежнему удаляет (совместимость).
  const SWIPE_OPEN = 148; // 12 + 56 + 12 + 56 + 12 = два круга 56dp (§ переменная --swipe-open)
  let currentOpenSwipe = null;

  function closeSwipe(wrap) {
    if (wrap) wrap.classList.remove("open");
    if (currentOpenSwipe === wrap) currentOpenSwipe = null;
  }

  function makeSwipeWrap(card, id, onDelete, entry) {
    const wrap = document.createElement("div");
    wrap.className = "entry-swipe";
    const zone = document.createElement("div");
    zone.className = "entry-del-zone";
    zone.setAttribute("role", "group");
    const pinned = !!(entry && entry.pinned === true);
    const pinT = pinned ? "Открепить" : "Закрепить";
    zone.innerHTML =
      '<button class="dz-circle dz-pin" type="button" title="' + pinT + '" aria-label="' + pinT + '">' +
        '<span class="dz-mask"' + maskAttrs("assets/ui/masks/push_pin.png") + "></span></button>" +
      '<button class="dz-circle dz-del" type="button" title="Удалить" aria-label="Удалить">' +
        '<span class="dz-mask"' + maskAttrs("assets/ui/masks/delete.png") + "></span></button>" +
      '<span class="dz-lbl">Удалить</span>';
    zone.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (ev.target.closest && ev.target.closest(".dz-pin")) {
        closeSwipe(wrap);
        togglePin(id, onDelete);   // п.3: закрепить — запись уезжает наверх ленты
        return;
      }
      removeEntry(id).then(onDelete); // confirm внутри removeEntry
    });
    wrap.appendChild(zone);
    wrap.appendChild(card);
    bindSwipe(wrap, card);
    return wrap;
  }

  function bindSwipe(wrap, card) {
    let startX = 0;
    let startY = 0;
    let dragging = false;
    let active = false;

    wrap.addEventListener("pointerdown", (ev) => {
      if (ev.button !== undefined && ev.button !== 0 && ev.pointerType === "mouse") return;
      // пузырю и зоне удаления не мешаем (у них свои клики)
      if (ev.target.closest(".voice-bubble") || ev.target.closest(".entry-del-zone")) return;
      startX = ev.clientX;
      startY = ev.clientY;
      dragging = false;
      active = true;
    });

    wrap.addEventListener("pointermove", (ev) => {
      if (!active) return;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!dragging && Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(dy) * 1.15) {
        dragging = true;
        wrap.classList.add("dragging");
        try { wrap.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
      }
      if (dragging) {
        ev.preventDefault();
        const base = wrap.classList.contains("open") ? -SWIPE_OPEN : 0;
        const t = Math.max(-SWIPE_OPEN, Math.min(0, base + dx));
        card.style.transform = "translateX(" + t + "px)";
      }
    });

    const onEnd = (ev) => {
      if (!active) return;
      active = false;
      if (!dragging) {
        // тап без сдвига: открытая карточка закрывается, запись не открывается
        if (wrap.classList.contains("open")) {
          closeSwipe(wrap);
          suppressSwipeClick(wrap);
        }
        return;
      }
      dragging = false;
      wrap.classList.remove("dragging");
      const wasOpen = wrap.classList.contains("open");
      const dx = ev.clientX - startX;
      const base = wasOpen ? -SWIPE_OPEN : 0;
      const t = base + dx;
      suppressSwipeClick(wrap); // жест завершён — клик не должен открыть запись
      if (t < -SWIPE_OPEN / 2) {
        if (currentOpenSwipe && currentOpenSwipe !== wrap) closeSwipe(currentOpenSwipe);
        wrap.classList.add("open");
        currentOpenSwipe = wrap;
      } else {
        closeSwipe(wrap);
      }
      card.style.transform = ""; // позицию держит CSS (.open)
    };
    wrap.addEventListener("pointerup", onEnd);
    wrap.addEventListener("pointercancel", onEnd);

    // клик после свайпа/по открытой карточке — только закрывает (capture, до card)
    wrap.addEventListener("click", (ev) => {
      if (wrap._suppressClick) {
        wrap._suppressClick = false;
        ev.stopPropagation();
        ev.preventDefault();
        return;
      }
      if (wrap.classList.contains("open") && !ev.target.closest(".entry-del-zone")) {
        closeSwipe(wrap);
        ev.stopPropagation();
        ev.preventDefault();
      }
    }, true);
  }

  function suppressSwipeClick(wrap) {
    wrap._suppressClick = true;
    setTimeout(() => { wrap._suppressClick = false; }, 450);
  }

  // тап вне открытой карточки закрывает свайп
  document.addEventListener("pointerdown", (ev) => {
    if (currentOpenSwipe && !currentOpenSwipe.contains(ev.target)) closeSwipe(currentOpenSwipe);
  }, true);

  // ---------------------------------------------------------------- календарь
  function initCal() {
    const now = new Date();
    cal.year = now.getFullYear();
    cal.month = now.getMonth();
  }

  async function openCalendar() {
    initCal();
    calEntriesByDay = {};
    const entries = await Entries.all();
    entries.forEach((e) => {
      const k = e && e.date ? e.date : (e && e.created_at ? dateKey(new Date(e.created_at)) : null);
      if (!k) return;
      (calEntriesByDay[k] = calEntriesByDay[k] || []).push(e);
    });
    navOpen("calendar");
    renderCalendar();
  }

  function renderCalendar() {
    const title = capitalize(new Date(cal.year, cal.month).toLocaleDateString("ru-RU", { month: "long", year: "numeric" }));
    $("cal-title").textContent = title;
    $("cal-label").textContent = title;
    $("cal-day-title").classList.add("hidden");
    $("cal-day-list").innerHTML = "";

    const grid = $("cal-grid");
    grid.innerHTML = "";
    const DOW = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
    DOW.forEach((d) => {
      const el = document.createElement("div");
      el.className = "cal-dow";
      el.textContent = d;
      grid.appendChild(el);
    });

    const first = new Date(cal.year, cal.month, 1);
    const offset = (first.getDay() + 6) % 7;
    const daysInMonth = new Date(cal.year, cal.month + 1, 0).getDate();
    const todayKey = dateKey(new Date());
    if (calSelectedKey && !Object.prototype.hasOwnProperty.call(calEntriesByDay, calSelectedKey)) {
      // не сбрасываем: selected может быть и без записей (смотрится в render)
    }
    const prevDays = new Date(cal.year, cal.month, 0).getDate();
    for (let i = offset - 1; i >= 0; i--) {
      const d = new Date(cal.year, cal.month - 1, prevDays - i);
      grid.appendChild(calDayEl(prevDays - i, d, true, todayKey));
    }
    for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
      const d = new Date(cal.year, cal.month, dayNum);
      grid.appendChild(calDayEl(dayNum, d, false, todayKey));
    }
    const total = offset + daysInMonth;
    const pad = (7 - (total % 7)) % 7;
    for (let i = 1; i <= pad; i++) {
      const d = new Date(cal.year, cal.month + 1, i);
      grid.appendChild(calDayEl(i, d, true, todayKey));
    }
  }

  function calDayEl(dayNum, date, isOther, todayKey) {
    const el = document.createElement("div");
    el.className = "cal-day";
    if (isOther) el.classList.add("other");
    const k = dateKey(date);
    if (k === todayKey) el.classList.add("today");
    if (k === calSelectedKey) el.classList.add("selected");
    if ((calEntriesByDay[k] || []).length > 0) el.classList.add("has-entries");
    el.textContent = String(dayNum);
    el.addEventListener("click", () => {
      if (isOther) {
        cal.month += k < dateKey(new Date(cal.year, cal.month, 1)) ? -1 : 1;
        if (cal.month < 0) { cal.month = 11; cal.year--; }
        if (cal.month > 11) { cal.month = 0; cal.year++; }
        renderCalendar();
        return;
      }
      calSelectedKey = k;
      renderCalendar();
      showDayEntries(k);
    });
    return el;
  }

  function showDayEntries(k) {
    const title = $("cal-day-title");
    const list = $("cal-day-list");
    const entries = calEntriesByDay[k] || [];
    const d = new Date(k + "T12:00:00");
    const dayLabel = capitalize(fmtDayLong(d));
    title.classList.remove("hidden");
    title.textContent = dayLabel;
    list.innerHTML = "";
    // ВСЕГДА кнопка «написать за эту дату»
    const btn = document.createElement("button");
    btn.className = "btn btn-primary-violet";
    btn.id = "btn-cal-write";
    btn.textContent = "➕ Написать запись за " + dayLabel;
    btn.addEventListener("click", () => openEditor(null, k));
    list.appendChild(btn);
    if (entries.length === 0) {
      const empty = document.createElement("div");
      empty.className = "cal-day-empty";
      empty.textContent = "Записей в этот день нет";
      list.appendChild(empty);
      return;
    }
    entries.forEach((e) => list.appendChild(makeEntryCard(e, (id) => openEditor(id), () => openCalendar())));
  }

  function calPrev() {
    cal.month--;
    if (cal.month < 0) { cal.month = 11; cal.year--; }
    renderCalendar();
  }

  function calNext() {
    cal.month++;
    if (cal.month > 11) { cal.month = 0; cal.year++; }
    renderCalendar();
  }

  // ---------------------------------------------------------------- статистика настроения
  function entryDayKey(e) {
    if (!e) return null;
    const raw = typeof e.date === "string" ? e.date.trim() : "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      const parts = raw.split("-").map(Number);
      const parsed = new Date(parts[0], parts[1] - 1, parts[2]);
      if (parsed.getFullYear() === parts[0] &&
          parsed.getMonth() === parts[1] - 1 &&
          parsed.getDate() === parts[2]) return raw;
    }
    if (!e.created_at) return null;
    const created = new Date(e.created_at);
    return Number.isFinite(created.getTime()) ? dateKey(created) : null;
  }

  async function openStats() {
    await renderStats(7);
    navOpen("stats");
  }

  // Статистика использует дату самой записи (e.date), а created_at — только fallback
  // для старых записей без date. Периоды считаются календарными днями, включая сегодня.
  function statsEntryDayKey(e) {
    if (!e) return null;
    if (typeof e.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(e.date)) return e.date;
    const stamp = Number(e.created_at);
    return Number.isFinite(stamp) && stamp > 0 ? dateKey(new Date(stamp)) : null;
  }

  let statsCalendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  let statsSelectedDay = null;
  let statsSelectedMood = null;

  function renderStatsCalendar(entries) {
    const grid = $("stats-calendar-grid"), title = $("stats-calendar-title"), dayPanel = $("stats-day-entries");
    if (!grid || !title || !dayPanel) return;
    const year = statsCalendarMonth.getFullYear(), month = statsCalendarMonth.getMonth();
    title.textContent = new Intl.DateTimeFormat("ru-RU", { month: "long", year: "numeric" }).format(statsCalendarMonth);
    const byDay = {}, today = dateKey(new Date());
    entries.forEach((entry) => {
      const key = statsEntryDayKey(entry);
      if (!key || key > today || key.slice(0, 7) !== year + "-" + String(month + 1).padStart(2, "0")) return;
      byDay[key] = (byDay[key] || 0) + 1;
    });
    grid.innerHTML = "";
    const first = new Date(year, month, 1), offset = (first.getDay() + 6) % 7;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    for (let i = 0; i < offset; i++) {
      const blank = document.createElement("span"); blank.className = "stats-calendar-blank";
      blank.setAttribute("aria-hidden", "true"); grid.appendChild(blank);
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const key = year + "-" + String(month + 1).padStart(2, "0") + "-" + String(day).padStart(2, "0");
      const count = byDay[key] || 0, button = document.createElement("button");
      button.type = "button";
      button.className = "stats-calendar-day" + (count ? " has-entries level-" + Math.min(4, count) : "") + (key === today ? " today" : "") + (key === statsSelectedDay ? " selected" : "");
      button.textContent = String(day); button.dataset.date = key; button.dataset.count = String(count);
      button.setAttribute("aria-label", key + ": " + count + " " + plural(count, ["запись", "записи", "записей"]));
      button.disabled = key > today;
      button.addEventListener("click", () => { statsSelectedDay = key; renderStatsCalendar(entries); });
      grid.appendChild(button);
    }
    const monthKey = year + "-" + String(month + 1).padStart(2, "0");
    const selected = statsSelectedDay && statsSelectedDay.slice(0, 7) === monthKey ? statsSelectedDay : null;
    dayPanel.innerHTML = "";
    if (!selected) {
      dayPanel.innerHTML = '<div class="stats-day-empty">Выберите день, чтобы посмотреть записи.</div>';
      return;
    }
    const matches = entries.filter((entry) => statsEntryDayKey(entry) === selected)
      .sort((a, b) => Number(b.created_at || 0) - Number(a.created_at || 0));
    const heading = document.createElement("div");
    heading.className = "stats-day-heading";
    heading.textContent = formatDayLabel(selected) + " · " + matches.length + " " + plural(matches.length, ["запись", "записи", "записей"]);
    dayPanel.appendChild(heading);
    if (!matches.length) {
      const empty = document.createElement("div"); empty.className = "stats-day-empty";
      empty.textContent = "В этот день записей нет."; dayPanel.appendChild(empty); return;
    }
    matches.forEach((entry) => {
      const button = document.createElement("button"); button.type = "button";
      button.className = "stats-day-entry";
      button.textContent = entry.topic || (entry.text || "").trim().slice(0, 72) || "Запись без заголовка";
      button.addEventListener("click", () => openDetail(entry.id));
      dayPanel.appendChild(button);
    });
  }

  function renderStatsTrends(entries, cutoffKey, today, selected) {
    const timeline = $("stats-mood-timeline"), frequent = $("stats-frequent-moods");
    if (!timeline || !frequent) return;
    const days = selected === "all" ? 30 : Number(selected);
    const note = $("stats-trends-note");
    if (note) note.textContent = selected === "all"
      ? "Лента показывает последние 30 дней; частые настроения рассчитаны за всё время."
      : "Лента и частые настроения за последние " + days + " " + plural(days, ["день", "дня", "дней"]) + ".";
    const start = new Date();
    start.setHours(12, 0, 0, 0);
    start.setDate(start.getDate() - (days - 1));
    const startKey = dateKey(start);
    const byDay = {};
    const totals = {};
    entries.forEach((entry) => {
      const key = statsEntryDayKey(entry), mood = entry && typeof entry.mood === "string" ? entry.mood : "";
      if (!key || key > today || (cutoffKey && key < cutoffKey)) return;
      if (mood) totals[mood] = (totals[mood] || 0) + 1;
      if (key < startKey) return;
      if (!byDay[key]) byDay[key] = {};
      if (mood) byDay[key][mood] = (byDay[key][mood] || 0) + 1;
    });
    timeline.innerHTML = "";
    timeline.dataset.days = String(days);
    for (let offset = days - 1; offset >= 0; offset--) {
      const d = new Date();
      d.setHours(12, 0, 0, 0);
      d.setDate(d.getDate() - offset);
      const key = dateKey(d), moodCounts = byDay[key] || {};
      const ranked = Object.keys(moodCounts).sort((a, b) => moodCounts[b] - moodCounts[a] || a.localeCompare(b));
      const dominant = ranked[0] || "";
      const count = Object.values(moodCounts).reduce((sum, n) => sum + n, 0);
      const button = document.createElement("button");
      button.type = "button";
      button.className = "stats-timeline-day" + (count ? " has-mood" : " no-mood");
      button.dataset.date = key;
      if (dominant) button.dataset.dominantMood = dominant;
      button.title = key + " · " + count + " " + plural(count, ["запись с настроением", "записи с настроением", "записей с настроением"]) + (dominant ? " · чаще: " + dominant : "");
      const icon = document.createElement("span");
      icon.className = "stats-timeline-icon";
      icon.innerHTML = dominant ? moodValueImg(dominant, "stats-timeline-img") : '<span class="stats-timeline-empty">—</span>';
      const label = document.createElement("span");
      label.className = "stats-timeline-label";
      label.textContent = String(d.getDate());
      const amount = document.createElement("span");
      amount.className = "stats-timeline-count";
      amount.textContent = count ? String(count) : "";
      button.appendChild(icon); button.appendChild(label); button.appendChild(amount);
      button.setAttribute("aria-label", key + (dominant ? ", преобладающее настроение " + dominant : ", без настроения") + ", записей с настроением: " + count);
      button.addEventListener("click", () => {
        statsCalendarMonth = new Date(d.getFullYear(), d.getMonth(), 1);
        statsSelectedDay = key;
        renderStatsCalendar(entries);
        $("stats-calendar-card").scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
      timeline.appendChild(button);
    }
    frequent.innerHTML = "";
    const rankedMoods = Object.keys(totals).sort((a, b) => totals[b] - totals[a] || a.localeCompare(b)).slice(0, 5);
    if (!rankedMoods.length) {
      frequent.innerHTML = '<div class="stats-day-empty">За выбранный период записей с настроением нет.</div>';
      return;
    }
    rankedMoods.forEach((mood) => {
      const item = document.createElement("div");
      item.className = "stats-frequent-item";
      item.dataset.mood = mood;
      const icon = document.createElement("span");
      icon.className = "stats-frequent-icon";
      icon.innerHTML = moodValueImg(mood, "stats-mood-emoji");
      const name = document.createElement("span");
      name.className = "stats-frequent-name";
      name.textContent = /^mood\d+$/.test(mood) ? "Настроение " + mood.slice(4) : mood;
      const count = document.createElement("b");
      count.className = "stats-frequent-count";
      count.textContent = String(totals[mood]);
      item.appendChild(icon); item.appendChild(name); item.appendChild(count);
      frequent.appendChild(item);
    });
  }

  function renderStatsMoodEntries(entries, cutoffKey, today) {
    const panel = $("stats-mood-entries");
    if (!panel) return;
    if (!statsSelectedMood) { panel.hidden = true; panel.innerHTML = ""; return; }
    const matches = entries.filter((entry) => {
      const key = statsEntryDayKey(entry), mood = entry && typeof entry.mood === "string" ? entry.mood : "";
      if (!key || key > today || (cutoffKey && key < cutoffKey) || !mood) return false;
      if (statsSelectedMood === "other") return !/^mood[1-9]$/.test(mood);
      return mood === statsSelectedMood;
    }).sort((a, b) => Number(b.created_at || 0) - Number(a.created_at || 0));
    panel.hidden = false;
    panel.innerHTML = "";
    const head = document.createElement("div");
    head.className = "stats-mood-head";
    const title = document.createElement("div");
    title.className = "stats-day-heading";
    title.textContent = "Записи с этим настроением · " + matches.length;
    const clear = document.createElement("button");
    clear.type = "button"; clear.id = "stats-mood-clear"; clear.className = "stats-mood-clear"; clear.textContent = "Сбросить";
    clear.addEventListener("click", () => { statsSelectedMood = null; panel.hidden = true; panel.innerHTML = ""; document.querySelectorAll("#stats-chart .stats-col").forEach((col) => col.classList.remove("selected")); });
    head.appendChild(title); head.appendChild(clear); panel.appendChild(head);
    if (!matches.length) {
      const empty = document.createElement("div"); empty.className = "stats-day-empty";
      empty.textContent = "В выбранном периоде таких записей нет."; panel.appendChild(empty); return;
    }
    matches.forEach((entry) => {
      const button = document.createElement("button");
      button.type = "button"; button.className = "stats-day-entry";
      button.textContent = (entry.topic || (entry.text || "").trim().slice(0, 72) || "Запись без заголовка") + " · " + formatDayLabel(statsEntryDayKey(entry));
      button.addEventListener("click", () => openDetail(entry.id));
      panel.appendChild(button);
    });
  }

  async function renderStats(period) {
    const selected = String(period);
    document.querySelectorAll("#stats-seg .seg-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.days === selected);
    });
    const entries = await Entries.all();
    renderStatsCalendar(entries);
    const today = dateKey(new Date());
    let cutoffKey = null;
    if (selected !== "all") {
      const days = Number(selected);
      if (!Number.isInteger(days) || days < 1) return;
      const start = new Date();
      start.setHours(12, 0, 0, 0);
      start.setDate(start.getDate() - (days - 1));
      cutoffKey = dateKey(start);
    }
    const counts = {};        // mood1..mood9 → count
    const otherCounts = {};   // emoji moods → count
    const daySet = new Set();
    let total = 0;
    for (let i = 1; i <= 9; i++) counts["mood" + i] = 0;
    entries.forEach((e) => {
      const k = statsEntryDayKey(e);
      if (!k || k > today || (cutoffKey && k < cutoffKey)) return;
      total++;
      daySet.add(k);
      const m = e.mood;
      if (!m || typeof m !== "string") return;
      if (/^mood\d+$/.test(m) && counts[m] !== undefined) counts[m]++;
      else otherCounts[m] = (otherCounts[m] || 0) + 1;
    });

    let top = null, topN = 0;
    for (let i = 1; i <= 9; i++) { if (counts["mood" + i] > topN) { topN = counts["mood" + i]; top = "mood" + i; } }
    Object.keys(otherCounts).forEach((m) => { if (otherCounts[m] > topN) { topN = otherCounts[m]; top = m; } });
    const othersTotal = Object.values(otherCounts).reduce((s, n) => s + n, 0);
    const max = Math.max(1, ...Object.values(counts), othersTotal);

    const sum = $("stats-summary");
    sum.innerHTML =
      "Записей: <b>" + total + "</b> · Активных дней: <b>" + daySet.size + "</b> · Самый частый: " +
      (top ? moodValueImg(top, "top-mood") : "—");

    renderStatsTrends(entries, cutoffKey, today, selected);
    const chart = $("stats-chart");
    chart.innerHTML = "";
    for (let i = 1; i <= 9; i++) {
      const m = "mood" + i;
      const n = counts[m];
      const col = document.createElement("button");
      col.type = "button";
      col.className = "stats-col" + (statsSelectedMood === m ? " selected" : "");
      col.dataset.mood = m;
      col.disabled = n === 0;
      col.setAttribute("aria-label", "Настроение " + i + ": " + n + " записей");
      const h = n > 0 ? Math.max(6, Math.round((n / max) * 100)) : 3;
      col.innerHTML =
        '<div class="stats-bar' + (n === 0 ? " zero" : "") + '" style="height:' + h + '%"></div>' +
        '<div class="stats-count">' + n + "</div>" +
        '<img class="stats-mood-img" src="' + assetUrl("assets/moods/" + m + ".png") + '" alt="mood' + i + '">';
      col.addEventListener("click", () => {
        statsSelectedMood = m;
        chart.querySelectorAll(".stats-col").forEach((item) => item.classList.toggle("selected", item === col));
        renderStatsMoodEntries(entries, cutoffKey, today);
      });
      chart.appendChild(col);
    }
    if (othersTotal > 0) {
      // столбец «прочие»: сумма эмодзи из групп «Стиля настроения»
      const topOther = Object.keys(otherCounts).sort((a, b) => otherCounts[b] - otherCounts[a])[0];
      const col = document.createElement("button");
      col.type = "button";
      col.className = "stats-col stats-other" + (statsSelectedMood === "other" ? " selected" : "");
      col.dataset.mood = "other";
      col.setAttribute("aria-label", "Другие настроения: " + othersTotal + " записей");
      const h = Math.max(6, Math.round((othersTotal / max) * 100));
      col.innerHTML =
        '<div class="stats-bar" style="height:' + h + '%"></div>' +
        '<div class="stats-count">' + othersTotal + "</div>" +
        moodValueImg(topOther || "…", "stats-mood-emoji");
      col.title = "Эмодзи из групп настроения";
      col.addEventListener("click", () => {
        statsSelectedMood = "other";
        chart.querySelectorAll(".stats-col").forEach((item) => item.classList.toggle("selected", item === col));
        renderStatsMoodEntries(entries, cutoffKey, today);
      });
      chart.appendChild(col);
    }
    renderStatsMoodEntries(entries, cutoffKey, today);
  }

  // ---------------------------------------------------------------- достижения
  const ACHIEVEMENTS = [
    { id: 1, icon: "🌱", img: "assets/achievements/ach1.jpg", name: "Первый шаг", desc: "Показывает, что ты регулярно возвращаешься к мыслям — это главная привычка", how: "Сделай первую запись: открой дневник и напиши пару строк о дне.", done: "Ты сделал(а) первую запись 🎉", btn: "Написать запись", val: (s) => s.total, goal: 1, check: (s) => s.total >= 1 },
    { id: 2, icon: "🔥", img: "assets/achievements/ach2.jpg", name: "Неделя осознанности", desc: "Показывает, что ты регулярно возвращаешься к мыслям — это главная привычка", how: "Пиши в дневник 7 дней подряд — серия не должна прерываться.", done: "Серия из 7 дней подряд — сила привычки!", btn: "Написать запись", val: (s) => s.streak, goal: 7, check: (s) => s.streak >= 7 },
    { id: 3, icon: "💪", img: "assets/achievements/ach3.jpg", name: "Месяц привычки", desc: "Показывает, что ты регулярно возвращаешься к мыслям — это главная привычка", how: "Веди дневник 30 дней (суммарно за всё время).", done: "30 дней с записями позади 💪", btn: "Написать запись", val: (s) => s.days, goal: 30, check: (s) => s.days >= 30 },
    { id: 4, icon: "👑", img: "assets/achievements/ach4.jpg", name: "Ветеран мыслей", desc: "Показывает, что ты регулярно возвращаешься к мыслям — это главная привычка", how: "Собери 100 дней с записями.", done: "100 дней с записями — настоящий ветеран 👑", btn: "Написать запись", val: (s) => s.days, goal: 100, check: (s) => s.days >= 100 },
    { id: 5, icon: "🎭", img: "assets/achievements/ach5.jpg", name: "Палитра эмоций", desc: "Открывает более точную статистику настроения", how: "Отмечай настроение в записях — нужно 5 разных эмоций.", done: "5 разных настроений отмечено 🎭", btn: "Выбрать настроение", val: (s) => s.moods, goal: 5, check: (s) => s.moods >= 5 },
    { id: 6, icon: "😊", img: "assets/achievements/ach6.jpg", name: "Лучезарный", desc: "Подсвечивает позитивные отметки настроения в статистике", how: "Фиксируй позитивное настроение (смайлы 5–9) 7 раз.", done: "7 позитивных отметок настроения зафиксировано ✨", btn: "Написать запись", val: (s) => s.positive, goal: 7, check: (s) => s.positive >= 7 },
    { id: 7, icon: "🌙", img: "assets/achievements/ach7.jpg", name: "Ночная сова", desc: "Показывает твой режим — ночные мысли тоже важны", how: "Сделай 5 записей ночью (00:00–05:00).", done: "5 ночных записей — ты настоящая сова 🌙", btn: "Написать запись", val: (s) => s.night, goal: 5, check: (s) => s.night >= 5 },
    { id: 8, icon: "🔒", img: "assets/achievements/ach8.jpg", name: "Хранитель тайн", desc: "Твои записи под защитой", how: "Включи блокировку дневника: пин из 4–6 цифр шифрует записи на устройстве (меню → Блокировка).", done: "Блокировка включена — мысли под замком 🔒", btn: "Включить блокировку", val: (s) => (s.facts.lock ? 1 : 0), goal: 1, check: (s) => !!s.facts.lock },
    { id: 9, icon: "💾", img: "assets/achievements/ach9.jpg", name: "Защитник данных", desc: "Твои воспоминания в безопасности", how: "Сделай резервную копию записей: экспорт в файл JSON (меню → Резервная копия).", done: "Резервная копия сделана 💾", btn: "Сделать резервную копию", val: (s) => s.facts.export, goal: 1, check: (s) => s.facts.export >= 1 },
    { id: 10, icon: "🤝", img: "assets/achievements/ach10.jpg", name: "Щедрый дающий", desc: "Помогает другим найти «Тайна мыслей»", how: "Расскажи о «Тайна мыслей» друзьям — 3 раза.", done: "«Тайна мыслей» рекомендована друзьям 3 раза 🤝", btn: "Поделиться приложением", val: (s) => s.facts.share, goal: 3, check: (s) => s.facts.share >= 3 },
    { id: 11, icon: "🎨", img: "assets/achievements/ach11.jpg", name: "Эстет", desc: "Оформление под твоё настроение", how: "Переключи тему оформления 2 раза (меню → Тема).", done: "Тема переключалась 2 раза 🎨", btn: "Сменить тему", val: (s) => s.facts.theme, goal: 2, check: (s) => s.facts.theme >= 2 },
    { id: 12, icon: "🧭", img: "assets/achievements/ach12.jpg", name: "Исследователь", desc: "Больше форматов для рефлексии", how: "Открой Шаблоны записей 3 раза.", done: "Шаблоны изучены 🧭", btn: "Открыть шаблоны", val: (s) => s.facts.templates, goal: 3, check: (s) => s.facts.templates >= 3 },
    { id: 13, icon: "✨", img: "assets/achievements/ach13.jpg", name: "Друг ИИ", desc: "ИИ лучше понимает твой стиль", how: "Спроси ✨ ИИ-помощника 3 раза.", done: "ИИ помог тебе 3 раза ✨", btn: "Спросить ИИ", val: (s) => s.facts.ai, goal: 3, check: (s) => s.facts.ai >= 3 },
    { id: 14, icon: "🎤", img: "assets/achievements/ach14.jpg", name: "Голос души", desc: "Твои мысли в твоём голосе", how: "Запиши 10 голосовых заметок вместо текста.", done: "10 голосовых записей 🎤", btn: "Записать голосовое", val: (s) => s.voice, goal: 10, check: (s) => s.voice >= 10 },
    { id: 15, icon: "📷", img: "assets/achievements/ach15.jpg", name: "Моменталист", desc: "Мгновения, которые ты сохранил(а)", how: "Добавь 10 фото в записи.", done: "10 фото сохранено 📷", btn: "Добавить фото", val: (s) => s.photos, goal: 10, check: (s) => s.photos >= 10 },
  ];

  // Шаблоны записей (v0.20): тап → новая запись с заготовкой.
  // v0.23: пастельные карточки — свой цвет у каждого шаблона (bg — светлая тема,
  // bgDark — приглушённый тон для тёмной).
  const TEMPLATES = [
    // v0.45: img = картинка-превью 1280×640 (2:1, assets/tpl), btn = цвет кнопки «Начать»
    // (самый тёмный цвет картинки, белый текст). icon/bg/bgDark больше не нужны.
    { name: "Благодарность", desc: "Выразите благодарность, чтобы осветить свой день", img: "assets/tpl/tpl-gratitude.jpg", btn: "#6C2F22", text: "За что я благодарен(а) сегодня?\n1. \n2. \n3. \n\nКому я хочу сказать спасибо?" },
    { name: "Что хорошего", desc: "Три хороших события дня — большие и маленькие", img: "assets/tpl/tpl-good.jpg", btn: "#BF8326", text: "Что хорошего случилось сегодня?\n1. \n2. \n3. \n\nПочему это было приятно?" },
    { name: "Цель дня", desc: "Одна главная цель и первый шаг к ней", img: "assets/tpl/tpl-goal.jpg", btn: "#B33724", text: "Моя главная цель сегодня:\n\nПочему она важна для меня?\n\nПервый маленький шаг, который я сделаю:" },
    { name: "Как прошёл день", desc: "Утро, день, вечер — и главные эмоции", img: "assets/tpl/tpl-day.jpg", btn: "#172353", text: "Утро:\n\nДень:\n\nВечер:\n\nГлавная эмоция дня:" },
    { name: "Дневник эмоций", desc: "Разобраться в чувствах: что и почему", img: "assets/tpl/tpl-emotions.jpg", btn: "#634987", text: "Что я сейчас чувствую?\n\nЧто вызвало эту эмоцию?\n\nКак я могу позаботиться о себе?" },
    { name: "Рефлексия недели", desc: "Итоги недели: успехи и зоны роста", img: "assets/tpl/tpl-week.jpg", btn: "#708777", text: "Что у меня получилось на этой неделе?\n\nЧто было трудным?\n\nЧто я хочу улучшить на следующей неделе?" },
    // lightText: картинка «Мысли на ночь» тёмная по всей левой части — текст белый
    { name: "Мысли на ночь", desc: "Лёгкое завершение дня перед сном", img: "assets/tpl/tpl-night.jpg", btn: "#0D1B44", lightText: true, text: "Что меня сегодня порадовало?\n\nЗа что я могу себя похвалить?\n\nС чем я отпускаю этот день?" },
    { name: "Свободный поток", desc: "Просто пишите всё, что приходит в голову", img: "assets/tpl/tpl-flow.jpg", btn: "#70323D", text: "О чём я думаю прямо сейчас? Пишу, не останавливаясь:\n" },
  ];

  function achIconHtml(a, popup) {
    // картинка-иконка (для №6 «Лучезарный» иконки нет — эмодзи 😊)
    if (a.img) {
      return '<img class="' + (popup ? "ach-popup-img" : "ach-img") + '" src="' + assetUrl(a.img) + '" alt="">';
    }
    return '<div class="' + (popup ? "ach-popup-icon" : "ach-ico") + '">' + a.icon + "</div>";
  }

  async function getFacts() {
    const g = (k, d) => Settings.get(k).then((v) => (v === null || v === undefined ? d : v));
    const legacyLock = await g("facts_lock", false);
    const lockCrypto = await g("lock_crypto", null);
    const lockPin = await g("lock_pin", null);
    const explicitExport = Number(await g("facts_export", 0)) || 0;
    const backupLastAt = Number(await g("backup_last_at", 0)) || 0;
    return {
      // Read the real lock/backup state; the old facts_* keys were never written.
      lock: !!legacyLock || !!lockCrypto || !!lockPin,
      export: Math.max(explicitExport, backupLastAt > 0 ? 1 : 0),
      share: await g("facts_share", 0),
      theme: await g("facts_theme", 0),
      templates: await g("facts_templates", 0),
      ai: await g("facts_ai", 0),
    };
  }

  async function refreshAchievementState() {
    try { await notifyNewAchievements(await computeAchStats()); }
    catch (e) { /* achievement feedback must not interrupt the primary action */ }
  }

  let factUpdateQueue = Promise.resolve();

  async function incFact(key) {
    // Theme/AI/share actions can arrive close together; serialize the
    // read-modify-write sequence so two increments cannot collapse into one.
    const update = factUpdateQueue.then(async () => {
      const cur = Number(await Settings.get(key)) || 0;
      const value = cur + 1;
      await Settings.set(key, value);
      return value;
    });
    factUpdateQueue = update.catch(() => 0);
    const value = await update;
    await refreshAchievementState();
    return value;
  }

  function countVoiceNotes(e) {
    const blocks = e && Array.isArray(e.blocks)
      ? e.blocks.filter((b) => b && b.type === "voice" && typeof b.src === "string" && b.src.trim()).length
      : 0;
    return blocks || (e && typeof e.voice === "string" && e.voice.trim() ? 1 : 0);
  }

  function countPhotos(e) {
    const blocks = e && Array.isArray(e.blocks)
      ? e.blocks.filter((b) => b && b.type === "photo" && typeof b.src === "string" && b.src.trim()).length
      : 0;
    return blocks || (e && Array.isArray(e.photos)
      ? e.photos.filter((src) => typeof src === "string" && src.trim()).length
      : 0);
  }

  async function computeAchStats() {
    const entries = await Entries.all();
    const daySet = new Set();
    const moods = new Set();
    let positive = 0, night = 0, voice = 0, photos = 0;
    entries.forEach((e) => {
      const k = entryDayKey(e);
      if (k) daySet.add(k);
      // Media and night facts are independent from mood; never skip them
      // when a diary entry has no mood selected.
      if (e && e.created_at) {
        const h = new Date(e.created_at).getHours();
        if (h >= 0 && h < 5) night++;
      }
      voice += countVoiceNotes(e);
      photos += countPhotos(e);
      const m = e.mood;
      if (!m || typeof m !== "string") return;
      if (/^mood[1-9]$/.test(m)) {
        // Базовая палитра ограничена mood1..mood9; значения mood10+ невалидны.
        moods.add(m);
        if (Number(m.slice(4)) >= 5 && Number(m.slice(4)) <= 9) positive++;
      } else if (PACKS.some((pack) => Array.isArray(pack.values) && pack.values.indexOf(m) >= 0)) {
        // Считаем только реально зарегистрированные значения наборов настроения.
        // Позитивность кастомных паков не оцениваем субъективно.
        moods.add(m);
      } else if (emojiFile(m)) {
        // Старые Noto-эмодзи принимаются только из известного набора.
        moods.add(m);
        if (MOOD_POSITIVE.indexOf(m) >= 0) positive++;
      }
    });
    return {
      total: entries.length,
      streak: computeStreak(entries),
      days: daySet.size,
      moods: moods.size,
      positive: positive,
      night: night,
      voice: voice,
      photos: photos,
      facts: await getFacts(),
    };
  }

  async function syncUnlockedAchievements(stats) {
    const stored = await Settings.get("achievements_unlocked");
    const unlocked = new Set(Array.isArray(stored) ? stored.map(Number).filter((id) => Number.isInteger(id)) : []);
    let changed = false;
    ACHIEVEMENTS.forEach((a) => {
      if (a.check(stats) && !unlocked.has(a.id)) { unlocked.add(a.id); changed = true; }
    });
    if (changed) await Settings.set("achievements_unlocked", Array.from(unlocked).sort((a, b) => a - b));
    return unlocked;
  }

  function achievementProgress(a, stats) {
    const goal = Math.max(1, Number(a.goal) || 1);
    const raw = Number(a.val ? a.val(stats) : 0);
    const current = Number.isFinite(raw) ? Math.max(0, raw) : 0;
    return { current, goal, percent: Math.max(0, Math.min(100, Math.round(current / goal * 100))) };
  }

  async function openAchieve() {
    const stats = await computeAchStats();
    const unlocked = await syncUnlockedAchievements(stats);
    const grid = $("achieve-grid");
    grid.innerHTML = "";
    const pending = ACHIEVEMENTS.filter((a) => !unlocked.has(a.id));
    const nextAchievement = pending.map((a) => ({ a, p: achievementProgress(a, stats) }))
      .sort((x, y) => y.p.percent - x.p.percent || x.a.id - y.a.id)[0];
    const nextPanel = $("achieve-next");
    if (nextAchievement) {
      const a = nextAchievement.a, p = nextAchievement.p;
      nextPanel.hidden = false;
      nextPanel.dataset.id = String(a.id);
      $("achieve-next-name").textContent = a.name;
      $("achieve-next-desc").textContent = a.how || a.desc || "";
      $("achieve-next-count").textContent = Math.min(p.current, p.goal) + " / " + p.goal;
      $("achieve-next-fill").style.width = p.percent + "%";
      $("achieve-next-fill").setAttribute("aria-valuenow", String(p.percent));
    } else {
      nextPanel.hidden = true;
      delete nextPanel.dataset.id;
    }
    ACHIEVEMENTS.forEach((a) => {
      const active = unlocked.has(a.id);
      const p = achievementProgress(a, stats);
      const card = document.createElement("div");
      card.className = "ach-card" + (active ? " active" : " locked");
      card.dataset.id = String(a.id);
      card.innerHTML = achIconHtml(a, false) + '<div class="ach-name">' + esc(a.name) + "</div>" +
        '<div class="ach-card-progress"><span>' + (active ? "Получено" : Math.min(p.current, p.goal) + " / " + p.goal) + '</span>' +
        '<div class="ach-card-track"><i style="width:' + (active ? 100 : p.percent) + '%"></i></div></div>';
      card.addEventListener("click", () => {
        if (active) {
          // активное — попап «Получено ✅»
          openAchPopup(a, true, stats);
          return;
        }
        openAchPopup(a, false, stats);
      });
      grid.appendChild(card);
    });
    navOpen("achieve");
  }

  function openAchPopup(a, isActive, stats) {
    $("ach-popup-icon").innerHTML = achIconHtml(a, true);
    $("ach-popup-name").textContent = a.name;
    const label = $("ach-popup-label");
    const btn = $("ach-popup-btn");
    if (isActive) {
      // получено: что сделано + кнопка закрытия
      label.textContent = "Получено ✅";
      label.classList.add("earned");
      $("ach-popup-desc").textContent = a.done || ("Ты выполнил(а): " + (a.how || a.name));
      btn.textContent = "Отлично";
      btn.dataset.action = "close";
    } else {
      // закрыто: как получить + кнопка действия внизу (ведёт туда, где делается)
      label.textContent = "Как получить";
      label.classList.remove("earned");
      $("ach-popup-desc").textContent = (a.how || "") + (a.desc ? "\n\n" + a.desc : "");
      btn.textContent = a.btn;
      btn.dataset.action = String(a.id);
    }
    $("ach-popup").classList.remove("hidden");
  }

  function closeAchPopup() {
    $("ach-popup").classList.add("hidden");
  }

  function achAction(id) {
    if (id === "close") { closeAchPopup(); return; }
    const a = ACHIEVEMENTS.find((x) => String(x.id) === String(id));
    if (!a) return;
    closeAchPopup();
    switch (a.btn) {
      case "Написать запись":
      case "Выбрать настроение":
      case "Записать голосовое":
      case "Добавить фото":
        openEditor(null);
        break;
      case "Поделиться приложением":
        shareApp();
        break;
      case "Сменить тему":
        toggleTheme();
        break;
      case "Открыть шаблоны":
        openTemplates();
        break;
      default:
        toast("Функция скоро появится");
    }
  }

  // ---------------------------------------------------------------- Шаблоны записей (v0.20)
  // v0.45 (фидбек Алексея 06.09): карточка-прямоугольник с картинкой-превью на всю
  // (2:1, cover); поверх слева текст (имя сверху, описание), снизу кнопка «Начать»
  // цветом tpl.btn (белый текст). Справа — сцена картинки, текст её не закрывает.
  function renderTemplates() {
    const list = $("tpl-list");
    list.innerHTML = "";
    TEMPLATES.forEach((tpl, i) => {
      const card = document.createElement("button");
      card.className = "tpl-card";
      card.dataset.idx = String(i);
      if (tpl.btn) card.style.setProperty("--tpl-btn", tpl.btn);
      card.innerHTML =
        '<img class="tpl-img" src="' + assetUrl(tpl.img) + '" alt="" onerror="this.remove()">' +
        '<span class="tpl-txt' + (tpl.lightText ? " light" : "") + '">' +
        '<span class="tpl-name">' + esc(tpl.name) + "</span>" +
        '<span class="tpl-desc">' + esc(tpl.desc) + "</span>" +
        '<span class="tpl-start">Начать</span>' +
        "</span>";
      card.addEventListener("click", () => openTemplate(tpl));
      list.appendChild(card);
    });
  }

  async function openTemplates() {
    renderTemplates();
    navOpen("templates");
    await incFact("facts_templates"); // факт для достижения «Исследователь»
  }

  // тап по шаблону → новая запись с текстом-заготовкой
  async function openTemplate(tpl) {
    await openEditor(null);
    editor.innerHTML = "";
    // вставка построчно (иначе \n внутри text-ноды схлопываются в пробелы)
    String(tpl.text || "").split("\n").forEach((line) => {
      const d = document.createElement("div");
      if (line.trim()) d.textContent = line;
      else d.appendChild(document.createElement("br"));
      editor.appendChild(d);
    });
    editor.dataset.placeholder = "Заполни заготовку своими мыслями…";
    // курсор в конец текста
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    editor.focus();
    // v0.34: запоминаем шаблон — ✨ (текст записи) будет вести по его структуре
    currentTemplate = { name: tpl.name, text: tpl.text || "" };
    toast("Шаблон «" + tpl.name + "» — заполни и сохрани");
  }

  // ---------------------------------------------------------------- аккаунт / меню / тема
  // v0.47: система тем — dark / light / rose / coral (v0.49; Алексей готовит 20)
  // v0.50: тема получает и фейды (П1), и полноэкранный фон ленты + прозрачный топбар (П5),
  // и вырезанные иконки — ВСЁ в базовых правилах CSS (без префиксов body.<тема>).
  // НОВАЯ ТЕМА = блок переменных (--bg/--card/--grad/--ico/…) + 2 картинки в assets/theme/
  // + строка в THEME_ART/THEME_KEYS (js) — отдельной работы по иконкам НЕ требуется.
  const THEME_KEYS = ["dark", "light", "rose", "coral"];
  function currentTheme() {
    if (document.body.classList.contains("coral")) return "coral";
    if (document.body.classList.contains("rose")) return "rose";
    return document.body.classList.contains("light") ? "light" : "dark";
  }
  function themeLabel(theme) {
    return theme === "dark" ? t("themeDark") : theme === "light" ? t("themeLight")
      : theme === "rose" ? t("themeRose") : t("themeCoral");
  }
  function applyTheme(theme) {
    if (THEME_KEYS.indexOf(theme) < 0) theme = "dark";
    const light = theme !== "dark";   // rose/coral — светлая база + свои переопределения
    const rose = theme === "rose";
    const coral = theme === "coral";
    // классы и на <html>, и на <body> (фон html резолвится от :root, v0.30)
    document.documentElement.classList.toggle("light", light);
    document.body.classList.toggle("light", light);
    document.documentElement.classList.toggle("rose", rose);
    document.body.classList.toggle("rose", rose);
    document.documentElement.classList.toggle("coral", coral);
    document.body.classList.toggle("coral", coral);
    applyFeedHero(); // фон ленты зависит от темы (таблица THEME_ART)
    applyDrawerHero(); // фон-картинка логотипа меню (тоже из THEME_ART)
    // applyIcoMasks() здесь НЕ нужен (v0.50): форма иконок от темы не зависит,
    // достаточно одного вызова в start(); тема меняет только цвет (--ico).
    const label = themeLabel(theme);
    const v = $("mi-theme-value");
    if (v) v.textContent = label;
    const dv = $("dr-theme-val");
    if (dv) dv.textContent = label;
    const sv = $("set-theme");
    if (sv) sv.textContent = label;
  }

  function renderAccount() {
    // v0.38: инициал-бейдж убран — в круге вырезанный логотип-ежедневник
    // v0.57 (М2): email убран в «Мой профайл»; имя и «Введение» берутся из профиля
    // (Settings: profile_name / profile_intro / avatar), в круге — своё фото, если задано.
    $("account-name").textContent = currentUser && currentUser.name ? currentUser.name : "—";
    renderProfileFields();
    applyAvatarPhoto();
    Settings.get("theme").then((t) => applyTheme(t)); // v0.47/0.49: applyTheme валидирует dark/light/rose/coral
    renderAccountStats();
    renderMood30();        // М7
    renderStatsBlock();    // п.5 (v0.62): блок «Статистика» вместо «Дневников»
    renderAccountStatus(); // v0.91 (п.2): строка FREE/PRO + остаток лимита ИИ (тап → PRO)
    renderAccountTiles();  // v0.91 (п.2): плитки Теги · Шаблоны из дерева
    renderWeekGrid();      // v0.91 (п.2): недельная сетка статистики (пн–вс)
    refreshOtdBadge();     // v0.89: бейдж «В этот день» — сколько записей этого дня в прошлом
  }

  // ---------------------------------------------------------------- v0.57: «Мой профайл» (П2–П5)
  // v0.59 (распоряжение Алексея 26.09 09:19): имя и почта — ИЗ АВТОРИЗАЦИИ (Яндекс и др.),
  // «Введение» (статус) по умолчанию НЕ заполнено — только плейсхолдер-подсказка.
  async function profileName() {
    const v = await Settings.get("profile_name");
    if (v && String(v).trim()) return String(v).trim();
    return (currentUser && currentUser.name) ? String(currentUser.name).trim() : "";
  }
  async function profileIntro() {
    const v = await Settings.get("profile_intro");
    return (v && String(v).trim()) ? String(v).trim() : "";
  }

  /** п.4 (v0.62): круглый аватар — своё фото из профиля либо СЕРЫЙ СИЛУЭТ-плейсхолдер (SVG) */
  async function applyAvatarPhoto() {
    const data = await Settings.get("avatar");
    ["account-photo", "profile-photo"].forEach((id) => {
      const img = $(id); if (!img) return;
      if (data) { img.src = data; img.classList.remove("hidden"); } else { img.removeAttribute("src"); img.classList.add("hidden"); }
    });
    document.querySelectorAll("svg.avatar-ph").forEach((n) => n.classList.toggle("hidden", !!data));
  }

  async function renderProfileFields() {
    const name = await profileName();
    const intro = await profileIntro();
    // «Моё»: имя — из авторизации (или заданное), email в профиле, статус — только если задан
    const nameEl = $("account-name"); if (nameEl) nameEl.textContent = name || "—";
    const st = $("profile-status");
    if (st) { st.textContent = intro || ""; st.classList.toggle("hidden", !intro); }
    const fn = $("field-name"); if (fn && document.activeElement !== fn) fn.value = name || "";
    const fi = $("field-intro"); if (fi && document.activeElement !== fi) fi.value = intro || "";
    const fe = $("field-email"); if (fe) fe.textContent = (currentUser && currentUser.email) ? currentUser.email : "—";
  }

  async function openProfile() {
    await renderProfileFields();
    await applyAvatarPhoto();
    navOpen("profile");
  }

  /** П2: выбор фото → квадратная обрезка по центру + ресайз 512 (без растяжения) → Settings.avatar */
  function initProfile() {
    const back = $("btn-profile-back"); if (back) back.addEventListener("click", () => navPopSub());
    const openBtn = $("btn-open-profile"); if (openBtn) openBtn.addEventListener("click", () => openProfile());
    const photoBtn = $("btn-photo-edit"); const input = $("profile-photo-input");
    if (photoBtn && input) {
      photoBtn.addEventListener("click", () => {
        // v0.66: в APK — нативный выбор (base64 через мост), в вебе — файловый input
        if (pickImageNative("avatar")) return;
        input.click();
      });
      input.addEventListener("change", async () => {
        const f = input.files && input.files[0];
        if (!f) return;
        try {
          await setAvatarFrom(f);
        } catch (e) { toast("Не удалось обновить фото: " + (e && e.message ? e.message : e)); }
        input.value = "";
      });
    }
    const fn = $("field-name");
    if (fn) fn.addEventListener("change", async () => {
      const v = (fn.value || "").trim();
      await Settings.set("profile_name", v);
      const n = await profileName();
      $("account-name").textContent = n;
      toast("Имя сохранено");
    });
    const fi = $("field-intro");
    if (fi) fi.addEventListener("change", async () => {
      const v = (fi.value || "").trim();
      await Settings.set("profile_intro", v);
      const i = await profileIntro();
      fi.value = i;
      const st = $("profile-status");
      if (st) { st.textContent = i || ""; st.classList.toggle("hidden", !i); }
      toast("Введение сохранено");
    });
  }

  /** квадратная обрезка по центру + ресайз (canvas), результат — data URL JPEG/PNG.
   *  v0.66: принимает и File/Blob, и готовый data URL (нативный путь из APK). */
  function squarePhotoDataUrl(fileOrUrl, size) {
    return new Promise((resolve, reject) => {
      const isStr = typeof fileOrUrl === "string";
      const url = isStr ? fileOrUrl : URL.createObjectURL(fileOrUrl);
      const img = new Image();
      img.onload = () => {
        try {
          const side = Math.min(img.naturalWidth, img.naturalHeight);
          const sx = (img.naturalWidth - side) / 2;
          const sy = (img.naturalHeight - side) / 2;
          const cv = document.createElement("canvas");
          cv.width = size; cv.height = size;
          const cx = cv.getContext("2d");
          cx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
          const isPng = isStr ? /^data:image\/png/i.test(fileOrUrl) : fileOrUrl.type === "image/png";
          const src = isPng ? cv.toDataURL("image/png") : cv.toDataURL("image/jpeg", 0.9);
          if (!isStr) URL.revokeObjectURL(url);
          resolve(src);
        } catch (e) { if (!isStr) URL.revokeObjectURL(url); reject(e); }
      };
      // v0.66: понятная причина вместо технического «не картинка»
      img.onerror = () => {
        if (!isStr) URL.revokeObjectURL(url);
        const kind = isStr
          ? String(fileOrUrl).slice(0, 32) + "…, " + String(fileOrUrl).length + " символов"
          : ((fileOrUrl.type || "тип неизвестен") + ", " + (fileOrUrl.size || 0) + " байт");
        console.warn("squarePhotoDataUrl: файл не распознан как картинка (" + kind + ")");
        reject(new Error("файл не распознан как картинка (" + kind + ")"));
      };
      img.src = url;
    });
  }

  /** v0.66: общий путь — из File или из data URL получить аватар 512 и показать его вместо силуэта. */
  async function setAvatarFrom(fileOrUrl) {
    const data = await squarePhotoDataUrl(fileOrUrl, 512);
    await Settings.set("avatar", data);
    await applyAvatarPhoto();
    toast("Фотография обновлена");
  }

  /** v0.66: нативный выбор фото в APK (Base64 через мост). true — если мост взял работу на себя. */
  function pickImageNative(mode) {
    if (!(window.VedaBridge && typeof window.VedaBridge.pickImage === "function")) return false;
    try { window.VedaBridge.pickImage(mode); return true; } catch (e) { return false; }
  }

  /** v0.66: вставка фото в запись — в APK нативный выбор, в вебе прежний файловый input. */
  function pickEditorPhoto() {
    if (pickImageNative("photo")) return;
    const inp = $("photo-input");
    if (inp) inp.click();
  }

  // v0.66: ответ моста — выбранное фото (или null при отмене/ошибке)
  window.onNativeImagePicked = async function (dataUrl, mode) {
    if (!dataUrl) { toast("Фото не выбрано"); return; }
    try {
      if (mode === "avatar") {
        await setAvatarFrom(dataUrl);
        return;
      }
      const small = await compressImage(dataUrl, 1200, 0.8);
      const img = document.createElement("img");
      img.className = "inline-photo";
      img.src = small;
      img.alt = "Фото";
      insertAtCursor(img);
    } catch (e) {
      console.warn("onNativeImagePicked failed:", e);
      toast(mode === "avatar" ? "Не удалось обновить фото: " + (e && e.message ? e.message : e) : "Не удалось вставить фото");
    }
  };

  // ---------------------------------------------------------------- п.5 (v0.62): «Статистика» на «Моё»
  /** Блок статистики вместо «Дневников»: записи / настроения / активные дни + мини-график
   *  активности за 14 дней (как их блок «настроения» — простая гистограмма). */
  async function renderStatsBlock() {
    const entries = await Entries.all();
    const days = new Set();
    const moods = new Set();
    entries.forEach((e) => {
      const k = entryDayKey(e); if (k) days.add(k);
      if (e.mood) moods.add(String(e.mood));
    });
    const set = (id, v) => { const el = $(id); if (el) el.textContent = String(v); };
    set("st-records", entries.length);
    set("st-moods", moods.size);
    set("st-days", days.size);
    const box = $("stats-mini");
    if (!box) return;
    box.innerHTML = "";
    const perDay = {};
    entries.forEach((e) => { const k = entryDayKey(e); if (k) perDay[k] = (perDay[k] || 0) + 1; });
    const N = 14;
    const vals = [];
    for (let i = N - 1; i >= 0; i--) {
      const k = dateKey(new Date(Date.now() - i * 86400000));
      vals.push({ key: k, n: perDay[k] || 0 });
    }
    const max = Math.max(1, ...vals.map((v) => v.n));
    vals.forEach((v) => {
      const col = document.createElement("div");
      col.className = "stats-bar" + (v.n ? " has" : "");
      col.title = v.key + " · " + v.n;
      col.style.height = Math.round(6 + (v.n / max) * 26) + "px";
      col.addEventListener("click", () => navOpen("stats"));
      box.appendChild(col);
    });
    const openBtn = $("btn-stats-open");
    if (openBtn && !openBtn.__wired) { openBtn.__wired = 1; openBtn.addEventListener("click", () => navOpen("stats")); }
  }
  /** дневники: список в Settings (по умолчанию один), записи помечаются полем diary */
  async function diariesList() {
    let list = await Settings.get("diaries");
    if (!Array.isArray(list) || !list.length) {
      list = [{ id: "main", name: "Мой дневник", created_at: Date.now() }];
    }
    return list;
  }
  async function activeDiaryId() {
    const v = await Settings.get("active_diary");
    return v || "main";
  }
  const entryDiary = (e) => (e && e.diary) ? e.diary : "main";

  async function renderDiaries() {
    const list = await diariesList();
    const active = await activeDiaryId();
    const entries = await Entries.all();
    const cnt = $("diaries-count"); if (cnt) cnt.textContent = String(list.length);
    const box = $("diaries-list"); if (!box) return;
    box.innerHTML = "";
    list.forEach((d) => {
      const n = entries.filter((e) => entryDiary(e) === d.id).length;
      const row = document.createElement("button");
      row.className = "diary-row" + (d.id === active ? " active" : "");
      row.dataset.diaryId = d.id;
      row.innerHTML = '<span class="diary-name">' + esc(d.name) + "</span><span class=\"diary-count\">" + n + " " + plural(n, ["запись", "записи", "записей"]) + "</span>";
      row.addEventListener("click", async () => {
        await Settings.set("active_diary", d.id);
        toast("Дневник «" + d.name + "» — активный");
        renderDiaries(); renderFeed();
      });
      box.appendChild(row);
    });
    const add = document.createElement("button");
    add.className = "diary-row add";
    add.id = "btn-diary-add";
    add.innerHTML = '<span class="diary-name">＋ Новый дневник</span>';
    add.addEventListener("click", async () => {
      const cur = await diariesList();
      const d = { id: "d" + Date.now(), name: "Дневник " + (cur.length + 1), created_at: Date.now() };
      await Settings.set("diaries", cur.concat([d]));
      await Settings.set("active_diary", d.id);
      toast("Создан дневник «" + d.name + "»");
      renderDiaries(); renderFeed();
    });
    box.appendChild(add);
  }

  // ---------------------------------------------------------------- v0.57: М7 «настроения · Последние 30 дней»
  async function renderMood30() {
    const box = $("mood30-bars"); if (!box) return;
    const entries = await Entries.all();
    const byDay = {};
    entries.forEach((e) => {
      const k = entryDayKey(e); if (!k) return;
      byDay[k] = e;   // entries отсортированы по created_at DESC → остаётся свежайшая за день
    });
    box.innerHTML = "";
    const days = [];
    for (let i = 29; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000);
      const k = dateKey(d);
      days.push({ key: k, e: byDay[k] || null });
    }
    const counts = {};
    days.forEach((d) => {
      const col = document.createElement("div");
      const has = !!(d.e && (d.e.mood || d.e.topic || d.e.text));
      col.className = "mood30-col" + (has ? " has" : "");
      col.title = d.key;
      if (has && d.e.mood) {
        const key = String(d.e.mood);
        counts[key] = (counts[key] || 0) + 1;
        col.innerHTML = moodValueImg(key, "mood30-ico");
      } else if (has) {
        col.innerHTML = '<span class="mood30-dot"></span>';
      }
      col.addEventListener("click", () => navOpen("stats"));
      box.appendChild(col);
    });
    const top = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
    const foot = $("mood30-foot");
    if (foot) {
      const active = days.filter((d) => d.e).length;
      foot.innerHTML = "<span>Записей: <b>" + active + "</b>/30</span>" +
        (top ? "<span>Чаще всего: " + moodValueImg(top, "mood30-ico") + "</span>" : "");
    }
  }

  // мини-статистика и превью достижений на экране «Моё»
  async function renderAccountStats() {
    const stats = await computeAchStats();
    const unlocked = await syncUnlockedAchievements(stats);
    $("stat-records").textContent = String(stats.total);
    $("stat-streak").textContent = String(stats.streak);
    $("stat-moods").textContent = String(stats.moods);
    const grid = $("prof-ach-grid");
    grid.innerHTML = "";
    // первые 8 достижений + ячейка «…» (остальные в полном списке)
    const shown = ACHIEVEMENTS.slice(0, 8);
    shown.forEach((a) => {
      const active = unlocked.has(a.id);
      const cell = document.createElement("div");
      cell.className = "prof-ach-cell" + (active ? " active" : " locked");
      cell.dataset.id = String(a.id);
      cell.title = a.name;
      cell.innerHTML = achIconHtml(a, false);
      cell.addEventListener("click", (ev) => {
        ev.stopPropagation();
        openAchPopup(a, active, stats);
      });
      grid.appendChild(cell);
    });
    const more = document.createElement("div");
    more.className = "prof-ach-cell more";
    more.title = "Все достижения";
    more.textContent = "…";
    more.addEventListener("click", () => openAchieve());
    grid.appendChild(more);
    renderChallenge(); // v0.21: карточка испытания в «Моё» (постоянная)
  }

  async function toggleTheme() {
    const cur = currentTheme();
    // v0.49: dark→light→rose→coral→dark
    const order = ["dark", "light", "rose", "coral"];
    const next = order[(order.indexOf(cur) + 1) % order.length];
    applyTheme(next);
    await Settings.set("theme", next);
    await incFact("facts_theme"); // факт для достижения «Эстет»
    const msg = next === "light" ? "Светлая тема" : next === "dark" ? "Тёмная тема"
      : next === "rose" ? "Тема: Утренняя роза" : "Тема: Коралловый закат";
    toast(msg);
  }

  // ---------------------------------------------------------------- «Поделиться» (v0.90, п.2/3/5 ТЗ)
  /** ЕДИНАЯ точка системного «Поделиться» ТЕКСТОМ.
   *  • APK: нативный мост VedaBridge.shareText(text, title) → Intent.ACTION_SEND +
   *    Intent.createChooser — системный share-sheet с иконками приложений;
   *  • веб: navigator.share (тот же системный лист), фолбэк — копирование в буфер.
   *  «Копировать» остаётся ДОПОЛНИТЕЛЬНЫМ пунктом меню (не заменой). */
  async function shareText(text, title, countAppRecommendation) {
    const body = String(text == null ? "" : text);
    const head = title || "Тайна мыслей — дневник";
    if (!body.trim()) { toast("Нечего отправить"); return false; }
    const br = window.VedaBridge;
    if (br && typeof br.shareText === "function") {
      try {
        br.shareText(body, head);
        if (countAppRecommendation) await incFact("facts_share");
        return true;
      } catch (e) { /* мост не сработал — пробуем веб-путь */ }
    }
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({ title: head, text: body });
        if (countAppRecommendation) await incFact("facts_share");
        return true;
      } catch (e) { return false; /* юзер закрыл share-sheet — это не ошибка */ }
    }
    try {
      await navigator.clipboard.writeText(body);
      // Copying locally is not the same as sharing with another person.
      toast("Текст скопирован");
      return true;
    } catch (e) {
      toast("Поделиться недоступно");
      return false;
    }
  }
  window.VedaShare = { text: (t, title) => shareText(t, title), app: () => shareApp() };

  // v0.90 (ТЗ 08.10): публичная конфигурация приложения с сервера — имя бота для диплинка
  // «Получить код», ссылка на донат (Boosty/СБП), контакты Центра помощи, дневной лимит ИИ.
  // Забираем best-effort при старте: значения меняются без пересборки APK. Оффлайн — игнорируем.
  /** v0.91: лицензии свободных шрифтов (webapp/fonts/LICENSES.md, в APK — assets/fonts/). */
  async function openLicenses() {
    const ov = $("about-overlay");
    if (!ov) return;
    $("settings-overlay").classList.add("hidden");
    ov.classList.remove("hidden");
    const box = ov.querySelector(".modal");
    let extra = ov.querySelector("#about-licenses");
    if (!extra) {
      extra = document.createElement("div");
      extra.className = "modal-text";
      extra.id = "about-licenses";
      const btn = ov.querySelector("#btn-about-close");
      if (btn) box.insertBefore(extra, btn); else box.appendChild(extra);
    }
    extra.textContent = "Лицензии шрифтов: см. «LICENSES.md» в папке assets/fonts (все — SIL OFL 1.1 и Apache 2.0).";
    try {
      const txt = await fetch(assetUrl("assets/fonts/LICENSES.md")).then((r) => (r.ok ? r.text() : ""));
      if (txt) extra.textContent = txt.slice(0, 1200);
    } catch (e) { /* оффлайн — оставляем краткую строку */ }
  }

  async function loadAppConfig() {
    try {
      const token = await Token.get();
      const cfg = await API.appConfig(token || "");
      if (!cfg || typeof cfg !== "object") return null;
      window.VedaAppConfig = cfg;
      const h = window.__VEDA_HELP__;
      if (h && h.contacts) {
        if (typeof cfg.support_email === "string" && cfg.support_email) h.contacts.email = cfg.support_email;
        if (typeof cfg.support_telegram === "string" && cfg.support_telegram) h.contacts.telegram = cfg.support_telegram;
      }
      // v0.92 (п.4): почта поддержки — сервер перекрывает константу из help-content.js
      if (typeof cfg.support_email === "string" && cfg.support_email) window.__VEDA_SUPPORT_EMAIL__ = cfg.support_email;
      if (Number(cfg.ai_free_daily) > 0) {
        const cur = Number(await Settings.get("ai_free_daily"));
        if (!Number.isFinite(cur) || cur <= 0) await Settings.set("ai_free_daily", Number(cfg.ai_free_daily));
      }
      return cfg;
    } catch (e) { return null; }
  }

  async function shareApp() {
    const text = "🌿 Тайна мыслей — дневник: личный дневник. Все записи хранятся только на устройстве.";
    return await shareText(text, "Тайна мыслей — дневник", true);
  }

  // ---------------------------------------------------------------- редактор: медиа-блоки
  let voiceState = null;
  let voiceTimer = null;
  let voiceSeq = 0;
  let voicePressAt = 0;
  let voiceCancelled = false;
  let voiceAutoStopMsg = "";
  const VOICE_MAX_MS = 120000;
  // v0.84: переопределяемый предел (тесты/отладка): можно задать короче, чем 2 минуты
  function voiceMaxMs() {
    const v = Number(window.__VEDA_VOICE_MAX_MS);
    return v > 0 ? v : VOICE_MAX_MS;
  }

  function fmtVoiceTimer(ms) {
    const s = Math.floor(ms / 1000);
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  }

  /** v0.84 (п.1 ТЗ): секунды обновляются РАЗ В СЕКУНДУ («🔴 0:05»); тикаем чаще,
   *  но текст пишем только при смене секунды (без дёрганья цифр). */
  function startVoiceTimer(t0) {
    clearInterval(voiceTimer);
    const start = t0 || Date.now();
    let last = -1;
    voiceTimer = setInterval(() => {
      const ms = Date.now() - start;
      const tick = Math.floor(ms / 1000);
      if (tick !== last) {
        last = tick;
        const elT = $("voice-timer");
        if (elT) elT.textContent = "🔴 " + fmtVoiceTimer(ms);
      }
      if (ms >= voiceMaxMs()) stopVoiceAuto();
    }, 250);
  }

  function stopVoiceTimer() {
    clearInterval(voiceTimer);
    voiceTimer = null;
  }

  /** v0.84 (п.1): панель записи видна всё время записи (индикатор + «Идёт запись…» + секунды + Стоп/отмена) */
  function showVoiceRec() {
    const rec = $("voice-rec");
    if (!rec) return;
    rec.classList.remove("hidden", "denied");
    const lbl = $("voice-rec-lbl"); if (lbl) lbl.textContent = "Идёт запись…";
    const t = $("voice-timer"); if (t) t.textContent = "🔴 0:00";
    $("btn-voice").classList.add("recording");
  }

  function stopVoiceUi(deniedMsg) {
    const rec = $("voice-rec");
    if (rec) {
      rec.classList.add("hidden");
      rec.classList.remove("denied");
    }
    const t = $("voice-timer"); if (t) t.textContent = "🔴 0:00";
    $("btn-voice").classList.remove("recording");
    stopVoiceTimer();
    if (deniedMsg) toast(deniedMsg);
  }

  /** v0.84 (п.1): показ ОШИБКИ записи внятно (микрофон/разрешение) — БЕЗ вставки заглушки в текст */
  function voiceDenied(msg) {
    voiceState = null;
    clearInterval(voiceTimer);
    voiceTimer = null;
    $("btn-voice").classList.remove("recording");
    const rec = $("voice-rec");
    if (rec) {
      rec.classList.remove("hidden");
      rec.classList.add("denied");
      const lbl = $("voice-rec-lbl");
      if (lbl) lbl.textContent = msg || "Микрофон недоступен";
      const t = $("voice-timer"); if (t) t.textContent = "—";
    }
    toast(msg || "Микрофон недоступен");
    setTimeout(() => { const r = $("voice-rec"); if (r) r.classList.add("hidden"); }, 4000);
  }

  // v0.83 (ТЗ 28.09, п.5): валидный ли payload голоса. У части WebView MediaRecorder
  // отдаёт ПУСТОЙ blob — раньше это вставляло в текст «пузырь с палочками» (заглушку)
  // без звука. Теперь такие записи не вставляем, а говорим причину.
  function voicePayloadOk(dataUrl) {
    if (!dataUrl || typeof dataUrl !== "string") return false;
    const m = /^data:audio\/[a-z0-9.+-]+;base64,([A-Za-z0-9+/=]+)$/i.exec(dataUrl.trim());
    if (!m) return false;
    return m[1].length >= 400; // ~300 байт — минимальный осмысленный фрагмент
  }

  function startVoice() {
    if (voiceState) return;
    showVoiceRec();
    const t0 = Date.now();
    if (window.VedaBridge && typeof window.VedaBridge.startVoiceRecording === "function") {
      // v0.83/0.84: нативный мост (MainActivity: MediaRecorder → m4a → base64) — приоритет;
      // старт подтверждается колбэком __vedaVoiceStartCb(id, ok, err), иначе говорим прямо
      // (при отсутствии разрешения запись молча не шла, а в текст попадал пузырь-заглушка).
      const id = "v" + (++voiceSeq);
      voiceState = { mode: "native", id: id, startedAt: t0, ack: false };
      startVoiceTimer(t0);
      try {
        window.VedaBridge.startVoiceRecording(id);
      } catch (e) {
        voiceDenied("Микрофон недоступен");
        return;
      }
      setTimeout(() => {
        if (voiceState && voiceState.id === id && voiceState.mode === "native" && !voiceState.ack) {
          try { window.VedaBridge.stopVoiceRecording("abort:" + id); } catch (e2) { /* ignore */ }
          voiceDenied("Разрешите доступ к микрофону");
        }
      }, 1500);
      return;
    }
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      navigator.mediaDevices.getUserMedia({ audio: true })
        .then((stream) => {
          let recorder;
          try { recorder = new MediaRecorder(stream); } catch (e) {
            stream.getTracks().forEach((t) => t.stop());
            voiceDenied("Запись голоса не поддерживается этим браузером");
            return;
          }
          const chunks = [];
          recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
          recorder.onstop = () => {
            stream.getTracks().forEach((t) => t.stop());
            if (voiceCancelled) { voiceCancelled = false; return; }
            const type = (recorder.mimeType || "audio/webm").split(";")[0];
            const blob = new Blob(chunks, { type });
            const fr = new FileReader();
            fr.onload = () => {
              voiceState = null;
              // v0.83: пустой blob → НЕ вставляем заглушку в текст (тост — внутри)
              insertVoiceBubble(fr.result);
            };
            fr.readAsDataURL(blob);
          };
          recorder.onerror = () => { voiceDenied("Ошибка записи голоса"); };
          recorder.start();
          voiceState = { mode: "html5", recorder: recorder, startedAt: t0 };
          startVoiceTimer(t0);
        })
        .catch(() => {
          voiceDenied("Микрофон недоступен");
        });
      return;
    }
    voiceDenied("Микрофон недоступен");
  }

  /** v0.84 (п.1): авто-стоп при достижении предела — с сообщением.
   *  Тост показываем ПОСЛЕ вставки пузыря (иначе его перетирал тост «Голосовая запись добавлена»). */
  function stopVoiceAuto() {
    if (!voiceState) return;
    voiceAutoStopMsg = "Запись остановлена: достигнут предел " + Math.round(voiceMaxMs() / 1000) + " с";
    stopVoice();
  }

  /** v0.84 (п.1): отмена записи (✕) — запись выбрасывается, в текст ничего не попадает */
  function cancelVoice() {
    const st = voiceState;
    voiceCancelled = true;
    voiceState = null;
    stopVoiceUi();
    if (st && st.mode === "html5") {
      try { st.recorder.stop(); } catch (e) { /* ignore */ }
    } else {
      try { window.VedaBridge.stopVoiceRecording("cancel:" + ((st && st.id) || "")); } catch (e) { /* ignore */ }
    }
    setTimeout(() => { voiceCancelled = false; }, 1500);
    toast("Запись отменена");
  }

  function stopVoice() {
    if (!voiceState) return;
    const st = voiceState;
    stopVoiceUi();
    if (st.mode === "native") {
      const id = st.id || ("v" + (++voiceSeq));
      voiceState = { mode: "native-wait", id: id };
      try {
        window.VedaBridge.stopVoiceRecording(id);
      } catch (e) {
        voiceState = null;
        toast("Ошибка записи голоса");
      }
    } else if (st.mode === "html5") {
      try { st.recorder.stop(); } catch (e) { voiceState = null; }
    }
  }

  // ---------- вставка в позицию курсора (contenteditable) ----------
  // v0.34: каретка «текстовая» только вне интерактивных/медиа-элементов поля
  // (кнопка ▶/✕ пузыря, сам .voice-bubble, вставленные фото/рисунки). Иначе
  // клик по ▶ оставляет каретку ВНУТРИ кнопки, и следующее фото/голос/рисунок
  // вставлялся внутрь кнопки и терялся при сохранении.
  function caretInText(sel) {
    if (!sel || !sel.rangeCount) return false;
    const an = sel.anchorNode;
    if (!an || !editor.contains(an)) return false;
    let el = an.nodeType === 1 ? an : an.parentElement;
    while (el && el !== editor) {
      const t = el.tagName;
      const cls = el.classList ? String(el.className) : "";
      if (t === "BUTTON" || t === "INPUT" || t === "TEXTAREA" || t === "A" || t === "SELECT") return false;
      if (/vb-|voice-bubble|inline-photo|inline-drawing/.test(cls)) return false;
      el = el.parentElement;
    }
    return true;
  }

  function insertAtCursor(node) {
    const sel = window.getSelection();
    let inserted = false;
    if (caretInText(sel)) {
      try {
        const range = sel.getRangeAt(0);
        range.collapse(false);
        range.insertNode(node);
        range.setStartAfter(node);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
        inserted = true;
      } catch (e) { /* fallback */ }
    }
    if (!inserted) {
      // каретка вне текста (кнопка ▶, пузырь и т.п.) → в конец записи
      editor.appendChild(node);
    }
    normalizeEditor();
    editor.focus();
  }

  // ---------------------------------------------------------------- v0.84 (п.2 ТЗ): удаление медиа ЦЕЛИКОМ
  /** Медиа-элемент (голосовой пузырь / фото / рисунок / стикер) вокруг узла — или null. */
  const MEDIA_RE = /(^|\s)(inline-photo|inline-drawing|voice-bubble|content-sticker)(\s|$)/;
  function mediaElOf(node) {
    let el = node && node.nodeType === 1 ? node : (node && node.parentElement ? node.parentElement : null);
    while (el && el !== editor) {
      const cls = typeof el.className === "string" ? el.className : "";
      if (MEDIA_RE.test(cls)) return el;
      el = el.parentElement;
    }
    return null;
  }

  /** Узел — сам медиа-блок ИЛИ контейнер, внутри которого ТОЛЬКО один медиа-блок без текста. */
  function mediaOnly(node) {
    if (!node || node.nodeType !== 1) return null;
    const direct = mediaElOf(node);
    if (direct) return direct;
    if ((node.textContent || "").trim()) return null;
    const inner = node.querySelector
      ? node.querySelector("img.inline-photo, img.inline-drawing, img.content-sticker, .voice-bubble")
      : null;
    return inner || null;
  }

  /** Сосед слева от каретки, если она в «краю» текста (иначе undefined — обычное удаление). */
  function prevNodeAtCaret(r) {
    const c = r.startContainer, o = r.startOffset;
    if (c.nodeType === 3) {
      if (o > 0) return undefined;
      return c.previousSibling || (c.parentNode && c.parentNode !== editor ? c.parentNode.previousSibling : null);
    }
    if (o > 0) return c.childNodes[o - 1] || null;
    return c === editor ? null : c.previousSibling;
  }

  /** Сосед справа от каретки (для Delete). */
  function nextNodeAtCaret(r) {
    const c = r.startContainer, o = r.startOffset;
    if (c.nodeType === 3) {
      if (o < c.textContent.length) return undefined;
      return c.nextSibling || (c.parentNode && c.parentNode !== editor ? c.parentNode.nextSibling : null);
    }
    return c.childNodes[o] || null;
  }

  /** v0.84 (п.2 ТЗ): Backspace/Delete у медиа-блока удаляют его ЦЕЛИКОМ одним нажатием,
   *  а не «по чуть-чуть» посимвольно (жалоба Алексея 28.09). */
  function initMediaDeleteGuard() {
    if (!editor || editor.dataset.mediaGuard === "1") return;
    editor.dataset.mediaGuard = "1";
    editor.addEventListener("keydown", (ev) => {
      if (ev.key !== "Backspace" && ev.key !== "Delete") return;
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) return;
      const r = sel.getRangeAt(0);
      // каретка ВНУТРИ медиа-блока → удаляем блок целиком
      const inside = mediaElOf(r.startContainer);
      if (inside) {
        ev.preventDefault();
        inside.remove();
        normalizeEditor();
        return;
      }
      if (!r.collapsed) return;
      const cand = ev.key === "Backspace" ? prevNodeAtCaret(r) : nextNodeAtCaret(r);
      if (cand === undefined) return;
      const victim = mediaOnly(cand);
      if (!victim) return;
      ev.preventDefault();
      victim.remove();
      normalizeEditor();
    });
  }

  function insertVoiceBubble(dataUrl) {
    // v0.83 (п.5): без валидного payload пузырь НЕ вставляем (было «пузырь с палочками»)
    if (!voicePayloadOk(dataUrl)) {
      stopVoiceUi();
      toast("Запись не удалась: запись звука здесь недоступна");
      return false;
    }
    const tmp = document.createElement("div");
    tmp.innerHTML = voiceBubbleHtml(dataUrl, true);
    const bubble = tmp.firstChild;
    bindVoiceBubble(bubble);
    insertAtCursor(bubble);
    if (voiceAutoStopMsg) {
      const m = voiceAutoStopMsg;
      voiceAutoStopMsg = "";
      toast(m);
    } else {
      toast("Голосовая запись добавлена");
    }
    return true;
  }

  // ---------- фото ----------
  function compressImage(dataUrl, maxSide, quality) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        let w = img.width, h = img.height;
        const m = Math.max(w, h);
        if (m > maxSide) {
          const k = maxSide / m;
          w = Math.round(w * k);
          h = Math.round(h * k);
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        canvas.getContext("2d").drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = () => reject(new Error("bad image"));
      img.src = dataUrl;
    });
  }

  async function onPhotoPicked(files) {
    if (!files || !files.length) return;
    for (const file of Array.from(files)) {
      try {
        const dataUrl = await new Promise((resolve, reject) => {
          const fr = new FileReader();
          fr.onload = () => resolve(fr.result);
          fr.onerror = () => reject(new Error("read failed"));
          fr.readAsDataURL(file);
        });
        const small = await compressImage(dataUrl, 1200, 0.8);
        const img = document.createElement("img");
        img.className = "inline-photo";
        img.src = small;
        img.alt = "Фото";
        insertAtCursor(img);
      } catch (e) {
        toast("Не удалось прочитать фото");
      }
    }
  }

  // ---------- сборка/рендер блоков ----------
  function normalizeEditor() {
    // пустые div → br, чтобы не плодить дыры
    editor.querySelectorAll("div").forEach((d) => {
      if (!d.textContent.trim() && !d.querySelector("img,.voice-bubble")) {
        d.replaceWith(document.createElement("br"));
      }
    });
  }

  function collectBlocks() {
    const blocks = [];
    let buf = "";
    const flush = () => {
      if (buf.trim()) blocks.push({ type: "text", text: buf.replace(/\n+$/, "") });
      buf = "";
    };
    const walk = (node) => {
      node.childNodes.forEach((child) => {
        if (child.nodeType === 3) {
          buf += child.textContent;
        } else if (child.nodeType === 1) {
          if (child.tagName === "IMG" && child.classList.contains("content-sticker")) {
            // v0.83: стикер — ОТДЕЛЬНЫЙ тип блока (несёт ссылку packId/stickerId),
            // а не «фото». Иначе при переоткрытии стикер терял свою сущность,
            // а в ленте считался фото.
            flush();
            const ref = child.dataset.contentSticker || "";
            const slash = ref.indexOf("/");
            blocks.push({
              type: "sticker",
              packId: slash > 0 ? ref.slice(0, slash) : (child.dataset.pack || null),
              stickerId: slash > 0 ? ref.slice(slash + 1) : (child.dataset.sid || null),
              src: child.getAttribute("src") || "",
            });
          } else if (child.tagName === "IMG" && child.classList.contains("inline-photo")) {
            flush();
            blocks.push({ type: "photo", src: child.getAttribute("src") });
          } else if (child.tagName === "IMG" && child.classList.contains("inline-drawing")) {
            flush();
            blocks.push({ type: "drawing", src: child.getAttribute("src") });
          } else if (child.classList && child.classList.contains("voice-bubble") && child.dataset.src) {
            flush();
            blocks.push({ type: "voice", src: child.dataset.src });
          } else if (child.tagName === "BR") {
            buf += "\n";
          } else {
            walk(child);
            if (child.tagName === "DIV" || child.tagName === "P") buf += "\n";
          }
        }
      });
    };
    walk(editor);
    flush();
    return blocks.filter((b) => !(b.type === "text" && !b.text));
  }

  function blocksToText(blocks) {
    return blocks.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
  }

  function renderBlocksToEditor(blocks) {
    editor.innerHTML = "";
    blocks.forEach((b) => {
      if (b.type === "text") {
        const lines = b.text.split("\n");
        lines.forEach((line, i) => {
          const div = document.createElement("div");
          div.textContent = line;
          editor.appendChild(div);
          if (i < lines.length - 1) editor.appendChild(document.createElement("br"));
        });
      } else if (b.type === "sticker") {
        // v0.83: восстанавливаем ссылку стикера (packId/stickerId) + data-атрибуты,
        // чтобы сохранённая запись снова открывалась со стикером
        const img = document.createElement("img");
        img.className = "inline-photo content-sticker";
        img.alt = "Стикер";
        if (b.packId && b.stickerId) {
          img.dataset.contentSticker = b.packId + "/" + b.stickerId;
          img.dataset.pack = b.packId;
          img.dataset.sid = b.stickerId;
        }
        img.src = b.src || "";
        editor.appendChild(img);
        if (!b.src && b.packId && b.stickerId && window.MindLogContent && window.MindLogContent.stickerAsset) {
          window.MindLogContent.stickerAsset(b.packId, b.stickerId)
            .then((u) => { if (u) img.src = u; }).catch(() => { /* ignore */ });
        }
      } else if (b.type === "photo" || b.type === "drawing") {
        const img = document.createElement("img");
        img.className = b.type === "drawing" ? "inline-drawing" : "inline-photo";
        img.src = b.src;
        img.alt = b.type === "drawing" ? "Рисунок" : "Фото";
        editor.appendChild(img);
      } else if (b.type === "voice") {
        const tmp = document.createElement("div");
        tmp.innerHTML = voiceBubbleHtml(b.src, true);
        const bubble = tmp.firstChild;
        bindVoiceBubble(bubble);
        editor.appendChild(bubble);
      }
    });
  }

  // ---------------------------------------------------------------- редактор: экран
  // настроение: смайл дня у заголовка (дефолт — первый эмодзи пака по умолчанию),
  // тап → попап быстрого выбора (эмодзи пака по умолчанию) → «Больше смайлов» →
  // витрина «Стиль настроения» (8 паков: бесплатные и Pro)

  // пак по умолчанию (IndexedDB moodGroupDefault); Pro/неизвестный — откат к Классике
  async function defaultMoodPack() {
    const gid = await Settings.get("moodGroupDefault");
    const p = packById(gid);
    if (p && p.free && !p.stub) return p;
    return PACKS[0]; // Обычные
  }

  function setMoodPill(mood, fallback) {
    const m = mood || fallback || "mood1"; // дефолт — первый смайл-картинка
    const pill = $("btn-mood");
    // ПОЛНАЯ замена без «призраков»: удаляем всех старых детей (в т.ч. старый
    // img/span), создаём НОВЫЙ элемент и форсируем перерисовку (reflow) —
    // старый смайл не остаётся под новым и не накладывается на него
    pill.replaceChildren();
    const tmp = document.createElement("div");
    tmp.innerHTML = moodValueImg(m);
    const node = tmp.firstChild;
    if (node) pill.appendChild(node);
    void pill.offsetWidth; // принудительный reflow (убирает «призрак» WebView)
  }

  // попап быстрого выбора: все 9 основных смайлов-картинок (mood1..9)
  async function renderQuickMoodPopup() {
    const p = await defaultMoodPack();
    const wrap = $("mood-quick");
    wrap.innerHTML = "";
    wrap.classList.toggle("wide", p.values.length > 9);
    p.values.forEach((v) => {
      const b = document.createElement("button");
      b.className = "m-opt" + (v === selectedMood ? " active" : "");
      b.dataset.mood = v;
      b.title = v;
      b.innerHTML = '<img src="' + valueFile(v) + '" alt="Настроение">';
      wrap.appendChild(b);
    });
  }

  function openMoodPopup() {
    renderQuickMoodPopup().then(() => {
      $("mood-popup").classList.remove("hidden");
      positionMoodPopup();
    });
  }

  // позиционирует «пузырь» рядом со смайлом-якорем (#btn-mood): ПОД ним по
  // умолчанию (хвостик на верхней грани, остриём ВВЕРХ — точно на смайл);
  // если под смайлом нет места — НАД ним (хвостик на нижней грани, остриём
  // вниз, тоже на смайл). Хвостик всегда смотрит на смайл и не вылезает
  // за края экрана (позиция и хвостик ограничены вьюпортом).
  function positionMoodPopup() {
    const body = $("mood-popup-body");
    const anchor = $("btn-mood");
    const ar = anchor.getBoundingClientRect();
    const br = body.getBoundingClientRect();
    const GAP = 10;
    const M = 8;
    const vh = window.innerHeight, vw = window.innerWidth;
    const spaceBelow = vh - ar.bottom;
    const spaceAbove = ar.top;
    const below = spaceBelow >= br.height + GAP || spaceAbove < br.height + GAP;
    body.classList.toggle("below", below);
    body.classList.toggle("above", !below);
    let top = below ? ar.bottom + GAP : ar.top - GAP - br.height;
    top = Math.max(M, Math.min(top, vh - br.height - M));
    let left = ar.left + ar.width / 2 - br.width / 2;
    left = Math.max(M, Math.min(left, vw - br.width - M));
    // хвостик — в сторону смайла (центр кнопки), но не за края пузыря
    const anchorCenter = ar.left + ar.width / 2;
    let tail = anchorCenter - left;
    tail = Math.max(16, Math.min(tail, br.width - 16));
    body.style.left = Math.round(left) + "px";
    body.style.top = Math.round(top) + "px";
    body.style.setProperty("--tail", Math.round(tail) + "px");
  }

  function closeMoodPopup() {
    $("mood-popup").classList.add("hidden");
  }

  function selectMood(emoji) {
    selectedMood = emoji;
    setMoodPill(emoji);
    closeMoodPopup();
  }

  // ---- модалка «Стиль настроения»: витрина паков ----
  let stylePackOpenId = null;

  function packPreviewHtml(p) {
    if (p.stub || !p.values.length) {
      let h = "";
      for (let i = 0; i < 4; i++) h += '<span class="pack-stub-img">' + p.stubEmoji + "</span>";
      return h;
    }
    // показываем ВСЕ смайлы пака
    return p.values.map((v) => '<img src="' + valueFile(v) + '" alt="">').join("");
  }

  async function renderStyleShelf() {
    stylePackOpenId = null;
    $("style-pack").classList.add("hidden");
    $("style-shelf").classList.remove("hidden");
    const def = await defaultMoodPack();
    const wrap = $("style-shelf");
    wrap.innerHTML = "";
    PACKS.forEach((p) => {
      const badge = p.free
        ? '<span class="free-badge">Бесплатно</span>'
        : '<span class="pro-badge">' + PRO_BADGE + " Pro</span>";
      const defBadge = p.id === def.id ? '<span class="style-def-badge">✓ по умолчанию</span>' : "";
      const count = p.stub ? "скоро" : (p.values.length || "?") + " эмодзи";
      const card = document.createElement("button");
      card.className = "pack-card" + (p.free ? "" : " pro") + (p.id === def.id ? " current-default" : "");
      card.dataset.pack = p.id;
      card.innerHTML =
        '<div class="pack-preview">' + packPreviewHtml(p) + "</div>" +
        '<div class="pack-name-row"><span class="pack-name">' + esc(p.name) + "</span>" + badge + "</div>" +
        '<div class="pack-desc">' + esc(p.desc) + "</div>" +
        '<div class="pack-meta"><span>' + count + "</span>" + defBadge + "</div>";
      wrap.appendChild(card);
    });
  }

  async function renderStylePack(p) {
    stylePackOpenId = p.id;
    $("style-shelf").classList.add("hidden");
    $("style-pack").classList.remove("hidden");
    $("style-pack-title").textContent = p.name;
    // сбрасываем кнопку сразу (на время async-рендера), чтобы не ловили disabled
    // от предыдущего пака
    const btn0 = $("style-default");
    btn0.disabled = true;
    btn0.textContent = "…";
    const def = await defaultMoodPack();
    const grid = $("style-pack-grid");
    grid.innerHTML = "";
    p.values.forEach((v) => {
      const b = document.createElement("button");
      b.className = "p-opt" + (v === selectedMood ? " active" : "");
      b.dataset.mood = v;
      b.innerHTML = '<img src="' + valueFile(v) + '" alt="Настроение">';
      grid.appendChild(b);
    });
    const btn = $("style-default");
    if (def.id === p.id) {
      btn.textContent = "✓ Этот пак уже по умолчанию";
      btn.disabled = true;
    } else {
      btn.textContent = "Установить паком по умолчанию";
      btn.disabled = false;
    }
  }

  function openStylePopup() {
    closeMoodPopup();
    renderStyleShelf().then(() => $("style-popup").classList.remove("hidden"));
  }

  function closeStylePopup() {
    $("style-popup").classList.add("hidden");
    stylePackOpenId = null;
  }

  function styleShelfClick(ev) {
    const card = ev.target.closest(".pack-card");
    if (!card) return;
    const p = packById(card.dataset.pack);
    if (!p) return;
    if (p.stub) { toast("Пак «" + p.name + "» скоро появится"); return; }
    if (!p.free) { const C = window.MindLogContent; if (C && C.openPro) C.openPro(); else toast("Доступно в Pro (скоро)"); return; }
    renderStylePack(p);
  }

  function styleGridClick(ev) {
    const opt = ev.target.closest(".p-opt");
    if (!opt) return;
    selectMood(opt.dataset.mood);
    closeStylePopup();
  }

  function stylePackDefaultClick() {
    const p = stylePackOpenId ? packById(stylePackOpenId) : null;
    if (!p || p.stub || !p.free) return;
    Settings.set("moodGroupDefault", p.id).then(() => {
      toast("Пак «" + p.name + "» — по умолчанию");
      if (!selectedMood) setMoodPill(null, p.values[0]);
      renderStylePack(p);
    });
  }

  let drawerTimer = null;
  function openDrawer() {
    // A previous close may still be waiting to add .hidden; cancel it before reopening.
    clearTimeout(drawerTimer);
    drawerTimer = null;
    applyThemeVal();
    const ov = $("drawer-overlay");
    ov.classList.remove("hidden");
    navPushHistory(); // Android-back закроет drawer через popstate
    // даём браузеру отрисовать оверлей (opacity 0), затем включаем transition
    requestAnimationFrame(() => requestAnimationFrame(() => ov.classList.add("open")));
  }
  function closeDrawer() {
    const ov = $("drawer-overlay");
    ov.classList.remove("open");
    clearTimeout(drawerTimer);
    drawerTimer = setTimeout(() => ov.classList.add("hidden"), 300); // после fade-out
  }
  // закрытие drawer кнопкой/оверлеем: синхронизируем историю (Android-back)
  function closeDrawerUi() {
    if (history.state && history.state.__nav) {
      navSuppressPop = true;
      try { history.back(); } catch (e) { /* ignore */ }
    }
    closeDrawer();
  }
  function applyThemeVal() {
    // v0.47/0.49: единый лейбл темы (dark/light/rose/coral)
    const label = themeLabel(currentTheme());
    const v = $("dr-theme-val");
    if (v) v.textContent = label;
    const m = $("mi-theme-value");
    if (m) m.textContent = label;
    const st = $("set-theme");
    if (st) st.textContent = label;
  }
  function renderSettings() {
    applyThemeVal();
    const sv = $("set-lang-val");
    if (sv) sv.textContent = LANGS[currentLang] || "русский";
  }

  // ===============================================================================
  // v0.92 (ТЗ п.3): НАСТРОЙКИ ПО РАЗДЕЛАМ (7 групп) + живые строки
  //
  // Разделы — аккордеон (.set-sec → .set-sec-body): Аккаунт и вход · Напоминания ·
  // Внешний вид · Безопасность · Данные · PRO · О приложении.
  // Строки ведут в УЖЕ существующие экраны/настройки (Темы, замок, бэкап, PRO, помощь),
  // а новые настройки (шрифт, размер текста, авто-замок, превью в уведомлениях, кэш)
  // работают по-настоящему — без «заглушек ради галочки».
  // ===============================================================================
  const TEXT_SCALES = [[0.9, "Мелкий"], [1, "Обычный"], [1.15, "Крупный"], [1.3, "Очень крупный"]];
  const AUTOLOCK_MIN = [[0, "Никогда"], [1, "1 минута"], [5, "5 минут"], [30, "30 минут"]];
  // шрифты записей — только НАШИ свободные (OFL) семейства с кириллицей (латинские скрыты)
  const SET_FONTS = ["Default", "Comfortaa", "Amatic SC", "Cardo", "Caveat", "Cormorant",
    "Marck Script", "Merriweather", "Neucha", "Playfair Display"];
  const SET_FONT_LABELS = { "Default": "Системный" };
  let notifHidePreview = false;   // v0.92: «Скрывать превью в уведомлениях» (дублируется в натив)
  // v0.92 (п.3, раздел «Данные»): авто-копия — частота и время последней копии
  const BACKUP_FREQ = [[1, "Каждый день"], [7, "Раз в неделю"], [30, "Раз в месяц"]];

  function settingsSectionIds() {
    return Array.from(document.querySelectorAll("#settings-overlay .set-sec")).map((s) => s.dataset.setSec);
  }
  /** Аккордеон раздела настроек (по умолчанию все свёрнуты — экран короче). */
  function setSecToggle(id, force) {
    const body = $("set-body-" + id);
    const sec = document.querySelector('#settings-overlay .set-sec[data-set-sec="' + id + '"]');
    if (!body || !sec) return null;
    const open = (force === undefined) ? body.classList.contains("hidden") : !!force;
    body.classList.toggle("hidden", !open);
    sec.classList.toggle("open", open);
    const h = sec.querySelector(".set-sec-head");
    if (open && h && h.scrollIntoView) { try { h.scrollIntoView({ block: "nearest" }); } catch (e) { /* ignore */ } }
    return open;
  }
  function settingsSectionOpen(id) {
    const body = $("set-body-" + id);
    return !!(body && !body.classList.contains("hidden"));
  }

  /** Масштаб текста записей (Настройки → Внешний вид → Размер текста). */
  async function applyTextScale(v, save) {
    let k = Number(v);
    if (!TEXT_SCALES.some((x) => x[0] === k)) k = 1;
    document.documentElement.dataset.tscale = String(k);
    document.documentElement.style.setProperty("--text-scale", String(k));
    if (save !== false) await Settings.set("text_scale", k);
    return k;
  }
  function textScaleLabel(k) {
    const hit = TEXT_SCALES.find((x) => x[0] === Number(k));
    return (hit || TEXT_SCALES[1])[1];
  }
  async function cycleTextScale() {
    const cur = await applyTextScale(await Settings.get("text_scale"));
    const i = TEXT_SCALES.findIndex((x) => x[0] === cur);
    const next = TEXT_SCALES[(i + 1) % TEXT_SCALES.length][0];
    await applyTextScale(next);
    toast("Размер текста: " + textScaleLabel(next));
    await renderSettingsValues();
    return next;
  }

  /** Шрифт записей: переключаем по кругу наши свободные шрифты (движок применяет сам). */
  async function cycleEntryFont() {
    const C = window.MindLogContent;
    if (!C || typeof C.applyFont !== "function") { toast("Шрифты недоступны"); return null; }
    const cur = (C.state && C.state.font) || "Default";
    const shown = SET_FONTS.indexOf(cur) >= 0 ? cur : "Default";
    const next = SET_FONTS[(SET_FONTS.indexOf(shown) + 1) % SET_FONTS.length];
    await C.applyFont(next);
    await renderSettingsValues();
    return next;
  }
  function fontLabel(id) { return SET_FONT_LABELS[id] || String(id || "Системный"); }

  /** Авто-замок: «Никогда / 1 / 5 / 30 минут» (реально применяется в maybeLockApp по времени). */
  async function setAutoLock(minutes) {
    const v = AUTOLOCK_MIN.some((x) => x[0] === Number(minutes)) ? Number(minutes) : 5;
    await Settings.set("lock_auto_min", v);
    return v;
  }
  function autoLockLabel(v) {
    const hit = AUTOLOCK_MIN.find((x) => x[0] === Number(v));
    return (hit || AUTOLOCK_MIN[2])[1];
  }
  async function cycleAutoLock() {
    const cur = Number(await Settings.get("lock_auto_min"));
    const i = AUTOLOCK_MIN.findIndex((x) => x[0] === (Number.isFinite(cur) ? cur : 5));
    const next = AUTOLOCK_MIN[(i + 1) % AUTOLOCK_MIN.length][0];
    await setAutoLock(next);
    toast("Авто-замок: " + autoLockLabel(next));
    await renderSettingsValues();
    return next;
  }

  /** v0.92 (п.3, «Данные»): АВТО-КОПИЯ — частота + время последней копии. */
  function backupFreqLabel(v) {
    const hit = BACKUP_FREQ.find((x) => x[0] === Number(v));
    return (hit || BACKUP_FREQ[1])[1];
  }
  async function backupFreqValue() {
    const raw = Number(await Settings.get("backup_auto_freq"));
    return BACKUP_FREQ.some((x) => x[0] === raw) ? raw : 7;
  }
  async function cycleBackupFreq() {
    const cur = await backupFreqValue();
    const next = BACKUP_FREQ[(BACKUP_FREQ.findIndex((x) => x[0] === cur) + 1) % BACKUP_FREQ.length][0];
    await Settings.set("backup_auto_freq", next);
    toast("Авто-копия: " + backupFreqLabel(next));
    await renderSettingsValues();
    return next;
  }
  async function backupLastAt() {
    const v = Number(await Settings.get("backup_last_at"));
    return Number.isFinite(v) && v > 0 ? v : 0;
  }
  function backupLastLabel(ts) {
    if (!ts) return "последней копии ещё не было";
    try {
      const d = new Date(ts);
      return "последняя копия: " + String(d.getDate()).padStart(2, "0") + "." +
        String(d.getMonth() + 1).padStart(2, "0") + "." + d.getFullYear();
    } catch (e) { return "последняя копия: —"; }
  }
  /** Пора ли копия и само создание: в APK — МОЛЧА в Загрузки/Тайна мыслей, в вебе — мягкое напоминание
   *  (молча качать файл в браузере нельзя — это выглядело бы как самовольная загрузка). */
  async function autoBackupMaybe(opts) {
    const o = opts || {};
    if (!(await Settings.get("backup_auto"))) return false;
    const freq = await backupFreqValue();
    const last = await backupLastAt();
    if (last && (Date.now() - last) < freq * 86400000) return false;   // копия ещё свежая
    const native = nativeBridge();
    if (o.promptOnly || !native || typeof native.exportBackupFile !== "function") {
      const dayKey = dateKey(new Date());
      if ((await Settings.get("backup_prompt_at")) !== dayKey) {
        await Settings.set("backup_prompt_at", dayKey);
        toast("Авто-копия: требуется сохранить резервную копию вручную");
      }
      return false;
    }
    const built = await buildBackupFile();
    if (!built) return false;
    const saved = await backupSaveFile(built.name, built.text, built.count, built.encrypted);
    if (!saved) return false;
    await Settings.set("backup_last_at", Date.now());
    const st = $("set-backup-last");
    if (st) st.textContent = backupLastLabel(Date.now());
    toast("Авто-копия сохранена: " + built.name);
    await refreshAchievementState();
    return true;
  }

  /** Значения всех строк настроек (вызывается при открытии и после правок). */
  async function renderSettingsValues() {
    applyThemeVal();
    const sv = $("set-lang-val");
    if (sv) sv.textContent = LANGS[currentLang] || "русский";
    // тема: id set-theme сохранён (текст = название темы, тап → экран «Темы»)

    const acc = $("set-account-val");
    if (acc) acc.textContent = (currentUser && (currentUser.email || currentUser.name)) ? (currentUser.email || currentUser.name) : "Гость (без входа)";
    const lo = $("set-logout-t"), los = $("set-logout-s");
    if (lo) lo.textContent = currentUser ? "Выйти из аккаунта" : "Войти в аккаунт";
    if (los) los.textContent = currentUser ? "Записи останутся на устройстве" : "Яндекс или VK — записи остаются на устройстве";

    // внешний вид
    const sch = (typeof currentTheme === "function") ? currentTheme() : "dark";
    document.querySelectorAll("#set-body-look .set-seg-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.scheme === sch);
    });
    const fv = $("set-font-val");
    if (fv) {
      const C = window.MindLogContent;
      fv.textContent = fontLabel((C && C.state && C.state.font) || "Default");
    }
    const tv = $("set-tscale-val");
    if (tv) tv.textContent = textScaleLabel(await Settings.get("text_scale"));
    const bgv = $("set-feedbg-val");
    if (bgv) {
      const C = window.MindLogContent;
      const cov = C && C.state && (C.state.cover || C.state.skin);
      bgv.textContent = cov ? "Своя картинка" : "Тема";
    }

    // безопасность
    const lockV = $("set-lock-val");
    if (lockV) {
      const t = await lockType();
      lockV.textContent = (await lockConfigured()) ? (t === "pat" ? "Графический ключ" : "Пароль") : "Выключен";
    }
    const bio = $("set-bio");
    if (bio) {
      const on = bioSupported() && !!(await LockBox.biometryOn());
      bio.checked = on;
      bio.disabled = !bioSupported();
    }
    const nh = $("set-notif-hide");
    if (nh) { notifHidePreview = !!(await Settings.get("notif_hide_preview")); nh.checked = notifHidePreview; }
    const screenshotsRow = $("set-screenshots-row");
    const screenshotsToggle = $("set-screenshots-allow");
    const nativeBridge = window.VedaBridge;
    const nativeScreenshotControl = !!(nativeBridge &&
      typeof nativeBridge.getScreenshotAllowed === "function" &&
      typeof nativeBridge.setScreenshotAllowed === "function");
    if (screenshotsRow && screenshotsToggle) {
      screenshotsRow.classList.toggle("hidden", !nativeScreenshotControl);
      screenshotsToggle.disabled = !nativeScreenshotControl;
      if (nativeScreenshotControl) {
        try { screenshotsToggle.checked = !!nativeBridge.getScreenshotAllowed(); }
        catch (e) { screenshotsToggle.disabled = true; }
      }
    }
    const alv = $("set-autolock-val");
    if (alv) {
      const raw = Number(await Settings.get("lock_auto_min"));
      alv.textContent = autoLockLabel(Number.isFinite(raw) ? raw : 5);
    }

    // данные: авто-копия + размер кэша
    const ab = $("set-autobackup");
    if (ab) ab.checked = !!(await Settings.get("backup_auto"));
    const bf = $("set-backupfreq-val");
    if (bf) bf.textContent = backupFreqLabel(await backupFreqValue());
    const bl = $("set-backup-last");
    if (bl) bl.textContent = backupLastLabel(await backupLastAt());
    const cv = $("set-cache-val");
    if (cv) {
      const C = window.MindLogContent;
      let txt = "Загруженные обложки и картинки тем";
      try {
        const st = C && typeof C.cacheStats === "function" ? C.cacheStats() : null;
        if (st && (st.bytes || st.blobs)) txt = "В кэше: " + (st.blobs || 0) + " файл(ов), " + Math.round((st.bytes || 0) / 1024) + " КБ";
      } catch (e) { /* ignore */ }
      cv.textContent = txt;
    }

    // PRO
    const pv = $("set-pro-val");
    if (pv) {
      const C = window.MindLogContent;
      let line = "FREE";
      try {
        if (C && typeof C.proStatusLine === "function") line = await C.proStatusLine();
        else if (C && typeof C.isPro === "function" && C.isPro()) line = "PRO активен";
      } catch (e) { /* ignore */ }
      pv.textContent = line;
    }

    // о приложении
    const ver = $("set-ver-val");
    if (ver) ver.textContent = appVersionText() || "—";
  }

  /** Открыть настройки: рисуем значения и (по умолчанию) сворачиваем все разделы. */
  async function openSettingsFull() {
    renderSettings();
    renderReminders();
    settingsSectionIds().forEach((id) => setSecToggle(id, false));
    $("settings-overlay").classList.remove("hidden");
    const bd = $("settings-body");
    if (bd) bd.scrollTop = 0;
    try { await renderSettingsValues(); } catch (e) { /* ignore */ }
  }

  /** v0.93 (п.1): закрыть полноэкранные настройки (кнопка «←» или свайп). */
  function closeSettings() {
    const ov = $("settings-overlay");
    if (ov) ov.classList.add("hidden");
    try { syncBottomNav(); } catch (e) { /* ignore */ }
  }

  /** v0.92 (п.3 ТЗ): обработчики строк настроек (один раз). */
  function initSettingsSections() {
    const sec = $("settings-overlay");
    if (!sec || sec.dataset.bound === "1") return;
    sec.dataset.bound = "1";
    sec.addEventListener("click", (ev) => {
      const head = ev.target.closest && ev.target.closest("[data-set-toggle]");
      if (head) { setSecToggle(head.dataset.setToggle); return; }
      const row = ev.target.closest && ev.target.closest("#settings-overlay [id]");
      const id = row ? row.id : (ev.target.id || "");
      if (id === "set-account-row") { $("settings-overlay").classList.add("hidden"); openProfile(); return; }
      if (id === "set-logout") {
        if (currentUser) {
          if (!window.confirm("Выйти из аккаунта? Записи останутся на устройстве.")) return;
          $("settings-overlay").classList.add("hidden");
          logout().catch(() => { /* ignore */ });
        } else {
          $("settings-overlay").classList.add("hidden");
          navResetBase("auth");
        }
        return;
      }
      if (id === "set-theme-row" || id === "set-feedbg-row") {
        $("settings-overlay").classList.add("hidden");
        const C = window.MindLogContent;
        if (C && C.openThemes) C.openThemes(); else toast("Темы недоступны");
        return;
      }
      if (id === "set-scheme-dark" || id === "set-scheme-light") {
        const t = (ev.target.closest("[data-scheme]") || {}).dataset;
        applyTheme(t ? t.scheme : (id === "set-scheme-dark" ? "dark" : "light"));
        Settings.set("theme", t ? t.scheme : (id === "set-scheme-dark" ? "dark" : "light")).catch(() => {});
        renderSettingsValues().catch(() => {});
        return;
      }
      if (id === "set-font-row") { cycleEntryFont().catch(() => {}); return; }
      if (id === "set-tscale-row") { cycleTextScale().catch(() => {}); return; }
      if (id === "set-lock-row") { $("settings-overlay").classList.add("hidden"); openLockManager(); return; }
      if (id === "set-autolock-row") { cycleAutoLock().catch(() => {}); return; }
      if (id === "set-backup-row" || id === "set-transfer-row") { $("settings-overlay").classList.add("hidden"); openBackup(); return; }
      if (id === "set-backupfreq-row") { cycleBackupFreq().catch(() => { /* ignore */ }); return; }
      if (id === "set-pro-row" || id === "set-pro-plans-row") {
        $("settings-overlay").classList.add("hidden");
        const C = window.MindLogContent;
        if (C && C.openPro) C.openPro(); else toast("PRO недоступно");
        return;
      }
      if (id === "set-cache-row") {
        const C = window.MindLogContent;
        if (!C || typeof C.clearCache !== "function") { toast("Кэш недоступен"); return; }
        Promise.resolve(C.clearCache()).then(() => { toast("Кэш и превью очищены"); return renderSettingsValues(); }).catch(() => toast("Не удалось очистить кэш"));
        return;
      }
      if (id === "set-pro-row") {
        $("settings-overlay").classList.add("hidden");
        const C = window.MindLogContent;
        if (C && C.openPro) C.openPro(); else toast("PRO недоступно");
        return;
      }
      if (id === "set-pro-code-row") {
        $("settings-overlay").classList.add("hidden");
        const C = window.MindLogContent;
        if (C && C.openProCode) C.openProCode(); else toast("Промокод недоступен");
        return;
      }
      if (id === "set-help-row") { $("settings-overlay").classList.add("hidden"); openHelpCenter(); return; }
    });
    // переключатели (change не всплывает в click-обработчике)
    sec.addEventListener("change", (ev) => {
      const t = ev.target;
      if (!t || !t.id) return;
      if (t.id === "set-bio") {
        LockBox.setBiometry(!!t.checked).then(() => toast(t.checked ? "Вход по отпечатку включён" : "Вход по отпечатку выключен"))
          .catch(() => toast("Биометрия недоступна"));
        return;
      }
      if (t.id === "set-screenshots-allow") {
        const bridge = window.VedaBridge;
        if (!bridge || typeof bridge.setScreenshotAllowed !== "function" ||
            typeof bridge.getScreenshotAllowed !== "function") {
          t.checked = false;
          t.disabled = true;
          toast("Нативное управление скриншотами недоступно");
          return;
        }
        const requested = !!t.checked;
        try {
          const queued = bridge.setScreenshotAllowed(requested);
          if (queued === false) {
            t.checked = !!bridge.getScreenshotAllowed();
            toast("Не удалось применить настройку скриншотов");
            return;
          }
          const actual = !!bridge.getScreenshotAllowed();
          if (actual !== requested) {
            t.checked = actual;
            toast("Не удалось применить настройку скриншотов");
            return;
          }
          toast(actual ? "Скриншоты разрешены" : "Скриншоты запрещены");
        } catch (e) {
          try { t.checked = !!bridge.getScreenshotAllowed(); } catch (_) {}
          toast("Не удалось изменить разрешение скриншотов");
        }
        return;
      }
      if (t.id === "set-notif-hide") {
        const previous = notifHidePreview;
        const requested = !!t.checked;
        notifHidePreview = requested;
        Settings.set("notif_hide_preview", requested ? 1 : 0)
          .then(() => {
            // Keep the native reminder scheduler in sync with the persisted privacy setting.
            pushRemindersToNative();
            toast(requested ? "Превью в уведомлениях скрыто" : "Превью в уведомлениях показано");
            return renderReminders();
          })
          .catch(() => {
            notifHidePreview = previous;
            t.checked = previous;
            toast("Не удалось сохранить настройку уведомлений");
          });
        return;
      }
      if (t.id === "set-autobackup") {
        Settings.set("backup_auto", t.checked ? 1 : 0)
          .then(() => { toast(t.checked ? "Авто-копия включена" : "Авто-копия выключена"); return renderSettingsValues(); })
          .catch(() => { /* ignore */ });
      }
    });
  }

  /** Авто-замок: дневник блокируется, если приложение было в фоне дольше N минут. */
  let hiddenAt = 0;
  function clearSessionForLifecycle() {
    lockUnlocked = false;
    Entries.clearKey();
    if (sessionDekRaw && typeof sessionDekRaw.fill === "function") sessionDekRaw.fill(0);
    sessionKey = null;
    sessionDekRaw = null;
    hiddenAt = 0;
  }
  async function autoLockOnVisible() {
    try {
      const min = Number(await Settings.get("lock_auto_min"));
      if (!Number.isFinite(min) || min <= 0) { maybeLockApp(); return; }
      if (!hiddenAt || !lockUnlocked) { maybeLockApp(); return; }
      if (Date.now() - hiddenAt >= min * 60000) {
        // Закрываем сессию на уровне хранилища, а не только интерфейса.
        clearSessionForLifecycle();
        maybeLockApp();
        toast("Дневник заблокирован (авто-замок)");
        return;
      }
      hiddenAt = 0;
    } catch (e) {
      // If the timeout setting cannot be read after focus loss, do not keep
      // the decrypted session alive on an unknown policy state.
      clearSessionForLifecycle();
      try { showLockScreen(); } catch (ignored) { /* fail closed */ }
      toast("Дневник заблокирован: не удалось проверить авто-замок");
    }
  }

  function dateLabel(k) {
    if (!k) return "Сегодня · " + capitalize(fmtDayLong(new Date()));
    const d = new Date(k + "T12:00:00");
    const today = dateKey(new Date());
    return k === today ? "Сегодня · " + capitalize(fmtDayLong(d)) : capitalize(fmtDayLong(d));
  }

  function renderTopic(value) {
    $("topic-input").value = value || "";
  }

  // v0.28: дата в шапке дня — крупно, без года; тап = системный календарь
  function renderDayDate() {
    const btn = $("btn-day-date");
    if (btn) btn.textContent = dateLabel(entryDate); // без года
  }

  function applyDayDate(iso) {
    if (!iso) return;
    entryDate = iso;
    renderDayDate();
  }

  function pickDayDate() {
    const cur = entryDate || dateKey(new Date());
    // APK: системный DatePickerDialog через мост (WebView не даёт нативный
    // пикер для input type=date)
    if (window.VedaBridge && typeof window.VedaBridge.showDatePicker === "function") {
      try { window.VedaBridge.showDatePicker(cur); return; } catch (e) { /* fallback */ }
    }
    // браузер/план Б: нативный input type=date
    const inp = $("date-input");
    if (!inp) return;
    inp.value = cur;
    if (typeof inp.showPicker === "function") {
      try { inp.showPicker(); return; } catch (e) { /* старые движки */ }
    }
    try { inp.click(); } catch (e) { /* ignore */ }
  }

  // ответ нативного моста: выбранная дата (ISO)
  window.__vedaDateCb = function (iso) {
    applyDayDate(iso);
  };

  async function openEditor(id, dateStr, fromDetail) {
    // v0.55: из просмотра записи (карандаш) — после «СОХРАНИТЬ» возвращаемся в просмотр этой записи
    detail.returnId = fromDetail ? (id || null) : null;
    editingId = id || null;
    entryDate = dateStr || null;
    selectedMood = null;
    $("btn-delete").classList.toggle("hidden", !editingId);
    $("editor-title").textContent = editingId ? "Запись" : "Новая запись";
    if (editingId) {
      const e = await Entries.get(editingId);
      // заход 41б (v0.65): если запись сохранялась с форматированием — восстанавливаем HTML,
      // иначе (старые записи) собираем из блоков, как раньше
      if (e && e.html) {
        editor.innerHTML = sanitizeEditorHtml(e.html);
        editor.dataset.placeholder = "Напишите здесь…";
      } else {
        renderBlocksToEditor(entryBlocks(e));
      }
      renderTopic(e ? e.topic : "");
      // v0.86 (п.4): теги записи в редакторе (поле tags:[] — «Метка» # в панели инструментов)
      entryTags = (e && Array.isArray(e.tags)) ? dedupeTags(e.tags) : [];
      entryDate = (e && e.date) || dateKey(new Date((e && e.created_at) || Date.now()));
      setMoodPill(e ? e.mood : null, (await defaultMoodPack()).values[0]);
    } else {
      currentTemplate = null; // v0.34: новая запись без шаблона
      entryTags = [];         // v0.86 (п.4): теги новой записи — пусто
      editor.innerHTML = "";
      renderTopic("");
      entryDate = entryDate || dateKey(new Date());
      setMoodPill(null, (await defaultMoodPack()).values[0]); // дефолт — первый эмодзи пака
      editor.dataset.placeholder = "Напишите здесь…";
    }
    renderDayDate();
    navOpen("editor");
    editor.focus();
  }

  // v0.39: анимация «Сохранено» — показывается ПОСЛЕ успешного сохранения записи
  // (SVG-галочка по центру, non-blocking). Повторные вызовы перезапускают анимацию.
  let saveAnimTimer = null;
  function showSaveAnim() {
    const el = $("save-anim");
    if (!el) return;
    el.classList.remove("hidden");
    el.classList.remove("show");
    void el.offsetWidth; // сброс CSS-анимаций для перезапуска
    el.classList.add("show");
    clearTimeout(saveAnimTimer);
    saveAnimTimer = setTimeout(() => el.classList.add("hidden"), 1750);
  }

  async function saveEntry() {
    const blocks = collectBlocks();
    const text = blocksToText(blocks);
    const hasMedia = blocks.some((b) => b.type !== "text");
    if (!text && !hasMedia) { toast("Пустая запись — не сохранено"); return; }
    const base = editingId ? await Entries.get(editingId) : {};
    const topic = ($("topic-input").value || "").trim();
    const diary = await activeDiaryId();   // v0.57 (М5): запись попадает в активный дневник
    // настроение: явный выбор юзера; иначе у новой записи — первый эмодзи пака
    // по умолчанию, у старой — как было
    const mood = selectedMood || (editingId ? (base.mood || null) : (await defaultMoodPack()).values[0]);
    const wasNew = !editingId;
    const prevStreak = computeStreak(await Entries.all()); // серия до сохранения
    await Entries.save({
      id: base.id,
      text: text,
      blocks: blocks,
      topic: topic || null,
      mood: mood,
      date: entryDate || dateKey(new Date()),
      created_at: base.created_at,
      diary: diary,   // v0.57 (М5): дневник, в котором создана/правится запись
      pinned: base.pinned === true,                              // v0.86 (п.3): закрепление сохраняется
      tags: dedupeTags(entryTags),                                // v0.86 (п.4): теги записи
      html: sanitizeEditorHtml($("entry-editor").innerHTML),   // заход 41б: форматирование текста сохраняется
    });
    toast("Сохранено");
    showSaveAnim(); // v0.39: анимация-подтверждение (только при успехе)
    currentTemplate = null; // v0.34: запись сохранена — шаблон больше не нужен
    // v0.55: пришли из просмотра (карандаш) → возвращаемся в просмотр этой же записи с новым текстом
    const backToDetail = detail.returnId;
    detail.returnId = null;
    if (backToDetail) {
      navCloseTop(() => { openDetail(backToDetail); });
      renderFeed();
      renderStreak();
    } else {
      navCloseToBase(() => { renderFeed(); renderStreak(); });
    }
    // v0.21: новая запись за сегодня продлила серию; при достижении цели
    // испытания (7/30/100) — модалка «Испытание пройдено» (v0.33: старый
    // streak-popup удалён — прогресс серии показывают баннер и карточка в «Моё»)
    if (wasNew) {
      const newStreak = computeStreak(await Entries.all());
      if (newStreak > prevStreak) {
        const milestone = [7, 30, 100].find((m) => prevStreak < m && newStreak >= m);
        if (milestone) {
          setTimeout(() => openChallWin(milestone, newStreak), 450);
        }
      }
    }
    // v0.86 (п.2): уведомление о новом достижении (их layout_notfication_headsup_achievement)
    notifyNewAchievements(await computeAchStats()).catch(() => { /* уведомление — необязательно */ });
  }

  async function deleteEntry() {
    if (!editingId) return;
    if (!confirm("Удалить запись?")) return;
    await Entries.remove(editingId);
    editingId = null;
    currentTemplate = null; // v0.34
    toast("Удалено");
    navCloseToBase(() => { renderFeed(); renderStreak(); });
  }

  // ---------------------------------------------------------------- ✨ ИИ-собеседник
  // Полный сценарий: настроение → ✨ → предупреждение приватности → диалог
  // наводящими вопросами (2–4, по одному) → «переписать мысли в дневник» →
  // финальный текст DeepSeek попадает в поле записи (юзер правит/сохраняет).
  const AI = {
    busy: false,
    history: [],
    draft: "",
    mood: null,
    replied: false,
    mode: "entry",      // v0.34: "entry" — текст записи | "topic" — короткая тема дня
    template: null,      // выбранный шаблон (для entry-режима) на время диалога
  };

  // v0.34: выбранный в «📋 Шаблоны» шаблон запоминаем, чтобы ИИ (✨) вёл
  // наводящие вопросы строго по его структуре. Сбрасывается при создании
  // новой записи без шаблона, при сохранении и при выходе из редактора.
  let currentTemplate = null;

  function aiBubble(role, text) {
    const chat = $("ai-chat");
    const div = document.createElement("div");
    div.className = "bub " + (role === "user" ? "me" : "ai");
    div.textContent = text;
    chat.appendChild(div);
    chat.scrollTop = chat.scrollHeight;
    return div;
  }

  function aiSetBusy(busy) {
    AI.busy = busy;
    $("ai-text").disabled = busy;
    $("ai-send").disabled = busy;
    $("ai-rewrite").disabled = busy;
    $("ai-text").placeholder = busy ? "ИИ печатает…" : "Напиши ответ…";
    if (busy) {
      const t = document.createElement("div");
      t.className = "bub ai typing";
      t.id = "ai-typing";
      t.textContent = "печатает…";
      $("ai-chat").appendChild(t);
      $("ai-chat").scrollTop = $("ai-chat").scrollHeight;
    } else {
      const t = $("ai-typing");
      if (t) t.remove();
    }
  }

  function aiShowTools() {
    if (AI.replied) $("ai-tools").classList.remove("hidden");
  }

  // ---- v0.33: вставка текста ИИ в позицию курсора (как setRangeText) ----
  let aiSel = null;   // сохранённый Range (каретка в поле до открытия диалога)
  let aiTyping = false;

  function snapshotAiSel() {
    // захват позиции курсора: pointerdown по ✨ (до потери фокуса полем).
    // v0.34: только «текстовая» каретка (не внутри кнопки ▶/пузыря — иначе
    // ИИ-текст печатался бы внутрь кнопки)
    const sel = window.getSelection();
    aiSel = null;
    try {
      if (caretInText(sel)) {
        aiSel = sel.getRangeAt(0).cloneRange();
      }
    } catch (e) { aiSel = null; }
  }

  // текст ИИ печатается посимвольно в позицию курсора; ручной ввод юзера
  // прерывает эффект — остаток дописывается сразу
  async function aiTypeText(text) {
    aiTyping = true;
    const stop = () => { aiTyping = false; };
    editor.addEventListener("input", stop, { once: true });
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));
    const lines = String(text).split("\n");
    const sel = window.getSelection();
    let range = aiSel;
    aiSel = null;
    if (!range || !editor.contains(range.commonAncestorContainer)) {
      range = document.createRange();
      range.selectNodeContents(editor);
      range.collapse(false); // конец поля
    }
    range.deleteContents(); // заменяем выделение, если было
    editor.focus();
    let textNode = null;
    for (let li = 0; li < lines.length; li++) {
      const line = lines[li];
      if (li === 0) {
        textNode = document.createTextNode("");
        range.insertNode(textNode);
      } else {
        const br = document.createElement("br");
        if (textNode && textNode.parentNode) {
          textNode.parentNode.insertBefore(br, textNode.nextSibling);
        } else {
          editor.appendChild(br);
        }
        const tn = document.createTextNode("");
        if (br.parentNode) br.parentNode.insertBefore(tn, br.nextSibling);
        else editor.appendChild(tn);
        textNode = tn;
      }
      let i = 0;
      while (i < line.length && aiTyping) {
        const chunk = line.slice(i, i + 3);
        textNode.appendData(chunk);
        i += chunk.length;
        const r = document.createRange();
        r.setStartAfter(textNode);
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
        await pause(14);
      }
      if (i < line.length) textNode.appendData(line.slice(i)); // прервано → остаток разом
      if (li < lines.length - 1) await pause(24);
    }
    // каретка в конец вставленного текста
    if (textNode && textNode.parentNode) {
      const r = document.createRange();
      r.setStartAfter(textNode);
      r.collapse(true);
      sel.removeAllRanges();
      sel.addRange(r);
    }
    aiTyping = false;
    normalizeEditor();
  }

  function aiApplyFinal(text) {
    // v0.90 (п.5 ТЗ): генеративный ответ НИКОГДА не вставляется молча — показываем
    // карточку в чате с кнопкой «Вставить в запись» (в позицию курсора) / «Копировать» / «Поделиться»;
    // для режима «тема дня» — «Вставить в тему дня».
    aiFinalCard(text, AI.mode);
  }

  // ===============================================================================
  // v0.92 (п.5 ТЗ, решение Алексея 05:55): ЛИМИТ СПИСЫВАЕТ ТОЛЬКО ЖИВОЙ ДИАЛОГ
  //
  //  • `aiSpendOne()` вызывается РОВНО в одном месте — отправка сообщения пользователя
  //    в чате ИИ (aiCall со spend=true); автостарт диалога (системная реплика) не считаем;
  //  • кнопки ИИ-меню действий НЕ списывают лимит вообще (включая генеративные) и не
  //    показывают стену: они работают всегда, даже когда лимит исчерпан;
  //  • стену «Лимит на сегодня исчерпан» видно только при попытке написать в чат.
  // ===============================================================================
  async function aiCall(userText, isFirst, opts) {
    if (AI.busy) return;
    // v0.92 (ТЗ п.5): лимит расходует только РЕАЛЬНОЕ сообщение пользователя в чате.
    // Автостарт диалога (первая системная реплика) идёт со spend:false и не списывает.
    const spend = !(opts && opts.spend === false);
    let used = 0;
    if (spend) {
      const q = await aiQuota();
      if (!q.pro && q.left <= 0) {
        aiQuotaWall($("ai-chat"), q.limit);
        aiSetBusy(false);
        await renderAiToolsMenu();
        return;
      }
      used = await aiSpendOne();
    }
    aiSetBusy(true);
    try {
      // v0.74 ФИКС (баг «при открытии новой записи ИИ пишет „нет токена“»):
      // в режиме без авторизации (DIARY_AUTH_DISABLED=1, так работает APK) бэкенд
      // принимает /api/ai/chat без токена — раньше здесь БРОСАЛИ ошибку и ИИ не работал.
      const token = await Token.get();
      const res = await API.aiChat(
        token || "",
        AI.history,
        AI.mood,
        isFirst ? AI.draft : null,
        AI.mode,       // v0.34: "entry" | "topic"
        AI.template    // v0.34: {name, text} | null
      );
      if (!res || typeof res.reply !== "string") throw new Error("пустой ответ ИИ");
      if (!AI.repliedFact) {
        AI.repliedFact = true;
        await incFact("facts_ai"); // одно засчитанное использование на диалог, после успешного ответа
      }
      if (res.final) {
        AI.history.push({ role: "assistant", content: res.reply });
        aiSetBusy(false);
        aiApplyFinal(res.reply);
        return;
      }
      AI.history.push({ role: "assistant", content: res.reply });
      aiBubble("ai", res.reply);
      AI.replied = true;
      aiShowTools();
      if (spend) await aiMaybeWarn(used, $("ai-chat"));
    } catch (e) {
      const t = document.createElement("div");
      t.className = "bub ai";
      t.textContent = "Не удалось связаться с ИИ: " + (e.message || e) + " Попробуй ещё раз.";
      $("ai-chat").appendChild(t);
      $("ai-chat").scrollTop = $("ai-chat").scrollHeight;
    } finally {
      aiSetBusy(false);
    }
  }

  function aiSendText(text) {
    text = (text || "").trim();
    if (!text || AI.busy) return;
    $("ai-text").value = "";
    AI.history.push({ role: "user", content: text });
    aiBubble("user", text);
    aiCall();
  }

  async function openAiDialog() {
    $("ai-warn").classList.add("hidden");
    const draftText = blocksToText(collectBlocks());
    const chat = $("ai-chat");
    chat.innerHTML = "";
    AI.history = [];
    AI.draft = draftText;
    AI.mood = selectedMood || (editingId ? (await Entries.get(editingId)).mood || null : null);
    AI.replied = false;
    AI.repliedFact = false;
    AI.template = currentTemplate; // шаблон на время диалога (для entry-режима)
    const topicMode = AI.mode === "topic";
    // v0.34: заголовок окна и текст кнопки действия — по режиму
    const hd = $("ai-head-title");
    if (hd) hd.textContent = topicMode ? "✨ Придумать тему дня" : "✨ ИИ-собеседник";
    const rw = $("ai-rewrite");
    if (rw) rw.textContent = topicMode ? "💡 Предложить тему дня" : "📝 Переписать мысли в дневник";
    $("ai-tools").classList.add("hidden");
    $("ai-dialog").classList.remove("hidden");
    let first;
    if (topicMode) {
      first = "Помоги придумать короткую тему дня (заголовок 2–6 слов). Задай не больше 1–2 коротких уточняющих вопроса по одному, а когда я попрошу — предложи тему.";
    } else if (currentTemplate && currentTemplate.name) {
      // v0.34: пользователь начал с шаблона — ИИ ведёт по его структуре
      first = 'Помоги заполнить шаблон "' + currentTemplate.name + '". Веди меня наводящими вопросами строго по его пунктам, по одному за раз.';
    } else {
      first = "Помоги мне записать мысли в дневник. Задавай наводящие вопросы по одному.";
    }
    AI.history.push({ role: "user", content: first });
    await renderAiActsChips();
    // v0.92 (ТЗ п.5): автостарт диалога — системная реплика, лимит НЕ списывает
    await aiCall(null, true, { spend: false });
    $("ai-text").focus();
  }

  function closeAiDialog() {
    $("ai-dialog").classList.add("hidden");
    $("ai-warn").classList.add("hidden");
    AI.busy = false;
  }

  // v0.34: клик по кнопке ✨ с учётом режима ("topic" | "entry")
  function onAiClick(mode) {
    AI.mode = mode === "topic" ? "topic" : "entry";
    if ($("ai-dialog").classList.contains("hidden")) {
      // v0.33: предупреждение приватности — только 1 раз (флаг в IndexedDB)
      Settings.get("ai_warn_seen").then((seen) => {
        if (seen) { openAiDialog(); return; }
        $("ai-warn").classList.remove("hidden");
      });
    }
  }

  // v0.34: действие по кнопке внизу диалога — зависит от режима
  function aiRewriteAction() {
    if (AI.mode === "topic") aiSendText("Предложи тему дня");
    else aiSendText("Да, перепиши мои мысли в виде дневника");
  }

  // ===============================================================================
  // v0.90 (п.4 ТЗ): ЦЕНТР ПОМОЩИ — ОТДЕЛЬНЫЙ ЭКРАН
  // Раньше #dr-help открывал about-overlay (тот же экран, что «О приложении») — это и была
  // причина замечания п.7. Теперь у помощи свой экран: разделы + частые вопросы,
  // данные — из js/help-content.js (window.__VEDA_HELP__, свои тексты, глобал как у quotes-data).
  // «О приложении» (заголовок + перечисление версий) НЕ тронут.
  // ===============================================================================
  function helpData() {
    const h = window.__VEDA_HELP__;
    return (h && Array.isArray(h.sections)) ? h : null;
  }

  /** Версия приложения для шаблона «Сообщить о проблеме» — берём из «О приложении»,
   *  чтобы не дублировать константу в двух местах. */
  function appVersionText() {
    const el = document.querySelector("#about-overlay .modal-ver");
    const t = el ? String(el.textContent || "").trim() : "";
    const m = t.match(/\d+\.\d+/);
    return m ? m[0] : "";
  }

  function deviceInfoText() {
    const ua = (typeof navigator !== "undefined" && navigator.userAgent) ? navigator.userAgent : "";
    const isApk = (typeof location !== "undefined" && location.protocol === "file:");
    const plat = isApk ? "Android (APK)" : (ua.length > 60 ? ua.slice(0, 60) : ua);
    return "Тайна мыслей " + (appVersionText() || "?") + " · " + plat;
  }

  function renderHelpCenter() {
    const h = helpData();
    const chips = $("help-chips");
    const body = $("help-body");
    if (!chips || !body) return;
    if (!h) {
      body.innerHTML = '<div class="modal-text">Раздел помощи недоступен.</div>';
      return;
    }
    const t = $("help-title");
    if (t) t.textContent = h.title || "Центр помощи";
    chips.innerHTML = "";
    h.sections.forEach((s) => {
      const b = document.createElement("button");
      b.className = "help-chip";
      b.dataset.helpGo = s.id;
      b.textContent = (s.icon ? s.icon + " " : "") + s.title;
      b.addEventListener("click", () => {
        const sec = $("help-sec-" + s.id);
        if (sec) sec.scrollIntoView({ block: "start", behavior: "smooth" });
      });
      chips.appendChild(b);
    });
    body.innerHTML = "";
    h.sections.forEach((s) => {
      const sec = document.createElement("section");
      sec.className = "help-sec";
      sec.id = "help-sec-" + s.id;
      sec.dataset.helpSec = s.id;
      const head = document.createElement("div");
      head.className = "help-sec-t";
      head.innerHTML = '<span class="help-sec-ico">' + (s.icon || "•") + "</span>" + escapeHtml(s.title || "");
      sec.appendChild(head);
      if (s.intro) sec.appendChild(pEl("help-sec-intro", s.intro));
      if (s.steps && s.steps.length) sec.appendChild(listEl("ol", "help-steps", s.steps));
      if (s.bullets && s.bullets.length) sec.appendChild(listEl("ul", "help-list", s.bullets));
      (s.faq || []).forEach((f) => sec.appendChild(faqEl(f.q, f.a)));
      // действия разделов: «Отправить отчёт» и «Написать нам» (п.4 ТЗ)
      if (s.id === "report") {
        const row = document.createElement("div");
        row.className = "help-actions";
        row.appendChild(btn("help-report-send", "btn btn-primary-violet", "✉️ Отправить отчёт", () => openHelpForm("report")));
        row.appendChild(btn("help-report-copy", "btn btn-ghost", "Копировать лог", async () => {
          try { await navigator.clipboard.writeText(autoLogText()); toast("Версия, устройство и лог скопированы"); }
          catch (e) { toast("Копирование недоступно"); }
        }));
        sec.appendChild(row);
      }
      if (s.id === "contact") {
        const row = document.createElement("div");
        row.className = "help-actions";
        const contacts = (h.contacts || {});
        const mail = supportEmail();
        if (mail) {
          row.appendChild(btnAttr("help-contact-mail", "btn btn-ghost", "✉️ " + mail,
            "mailto:" + mail + "?subject=" + encodeURIComponent("Тайна мыслей — дневник")));
        }
        if (contacts.telegram) row.appendChild(btnAttr("help-contact-tg", "btn btn-ghost", "Telegram", contacts.telegram));
        row.appendChild(btn("help-contact-send", "btn btn-primary-violet", "💬 Написать нам", () => openHelpForm("message")));
        sec.appendChild(row);
      }
      body.appendChild(sec);
    });
  }

  function escapeHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => (
      { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function pEl(cls, text) {
    const p = document.createElement("div");
    p.className = cls;
    p.textContent = text;
    return p;
  }
  function listEl(tag, cls, items) {
    const l = document.createElement(tag);
    l.className = cls;
    items.forEach((it) => { const li = document.createElement("li"); li.textContent = it; l.appendChild(li); });
    return l;
  }
  function faqEl(q, a) {
    const d = document.createElement("details");
    d.className = "help-faq";
    const s = document.createElement("summary");
    s.className = "help-faq-q";
    s.textContent = q;
    d.appendChild(s);
    const b = document.createElement("div");
    b.className = "help-faq-a";
    b.textContent = a;
    d.appendChild(b);
    return d;
  }
  function btn(id, cls, label, fn) {
    const b = document.createElement("button");
    b.id = id;
    b.className = cls;
    b.textContent = label;
    b.addEventListener("click", fn);
    return b;
  }
  function btnAttr(id, cls, label, href) {
    const a = document.createElement("a");
    a.id = id;
    a.className = cls;
    a.textContent = label;
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener";
    return a;
  }

  function openHelpCenter() {
    renderHelpCenter();
    helpShowList();
    const ov = $("help-overlay");
    if (ov) ov.classList.remove("hidden");
    const bd = $("help-body");
    if (bd) bd.parentElement.scrollTop = 0;
  }
  function closeHelpCenter() {
    const ov = $("help-overlay");
    if (ov) ov.classList.add("hidden");
  }

  // ===============================================================================
  // v0.92 (п.6 ТЗ): ЕДИНЫЙ ПАТТЕРН ВЫХОДА ИЗ ПОЛНОЭКРАННЫХ ЭКРАНОВ
  //
  // Проблема (тест 0.91 на телефоне): из экранов, открытых из бургера (Темы, Статистика,
  // Достижения, Центр помощи и пр.), не было выхода — ни кнопки, ни свайпа.
  // Решение: у каждого полноэкранного слоя есть кнопка/стрелка «←» в шапке И свайп
  // вправо / вниз для закрытия. Обработчик ОДИН (на document) — срабатывает на самый
  // верхний слой (порядок в EXIT_TARGETS = порядок z-index). Когда экран из бургера
  // открывается, меню уже закрыто (runNavItem → closeDrawerUi), а после закрытия экрана
  // обычный экран и бургер снова доступны — меню не «залипает».
  // ===============================================================================
  function hideEl(sel) { const n = $(sel) || document.querySelector(sel); if (n) n.classList.add("hidden"); }
  /** «Назад» для под-экранов «Моё» (то же, что кнопка «←» в их шапке). */
  function subScreenClose() {
    try { renderAccount(); } catch (e) { /* ignore */ }
    navPopSub();
  }
  const EXIT_TARGETS = [
    ["#ct-preview", () => { const C = window.MindLogContent; if (C && C.pvClose) C.pvClose(); }],
    ["#pro-overlay", () => { const C = window.MindLogContent; if (C && C.closePro) C.closePro(); }],
    ["#content-overlay", () => { const C = window.MindLogContent; if (C && C.close) C.close(); }],
    ["#sticker-overlay", () => { const C = window.MindLogContent; if (C && C.closeStickers) C.closeStickers(); }],
    ["#help-overlay", () => helpBack()],
    ["#pro-code-overlay", () => hideEl("#pro-code-overlay")],
    ["#about-overlay", () => hideEl("#about-overlay")],
    ["#settings-overlay", () => closeSettings()],
    ["#backup-popup", () => hideEl("#backup-popup")],
    ["#screen-stats", subScreenClose],
    ["#screen-achieve", subScreenClose],
    ["#screen-templates", subScreenClose],
    ["#screen-quote", subScreenClose],
    ["#screen-onthisday", subScreenClose],
    ["#screen-tags", subScreenClose],
    ["#screen-tag", () => { try { closeTagScreen(); } catch (e) { /* ignore */ } }],
    ["#screen-profile", subScreenClose],
  ];
  // зоны, где свайп — это НЕ «закрыть»: поля ввода, горизонтальные карусели/чипы, скроллы логов
  const SWIPE_BLOCKED = "input, textarea, select, [contenteditable], [data-no-swipe], .ct-tabs, .st-tabs, " +
    ".help-chips, .help-log-prev, .pro-plans, .pro-zone, .pv-stage, .weekdays, .fg-zone";

  function installFullscreenExits() {
    if (document.body.dataset.exitSwipe === "1") return;
    document.body.dataset.exitSwipe = "1";
    const SWIPE_MIN_X = 60;   // порог «вправо»: 60 px (не путать с листанием карточек)
    const SWIPE_MIN_Y = 90;   // порог «вниз»: 90 px
    let x0 = 0, y0 = 0, t0 = 0, target = null;

    function topLayer(node) {
      if (!node || !node.closest) return null;
      for (let i = 0; i < EXIT_TARGETS.length; i++) {
        const sel = EXIT_TARGETS[i][0];
        const el = document.querySelector(sel);
        if (el && !el.classList.contains("hidden") && node.closest(sel)) return EXIT_TARGETS[i];
      }
      return null;
    }

    function onDown(ev) {
      target = null;
      const t = ev.target;
      if (!t || (t.closest && t.closest(SWIPE_BLOCKED))) return;
      const hit = topLayer(t);
      if (!hit) return;
      target = hit[1];
      const p = (ev.touches && ev.touches[0]) || ev;
      x0 = p.clientX; y0 = p.clientY; t0 = Date.now();
      // v0.92: гасим НАТИВНЫЙ drag картинки — иначе на свайпе по обложке/превью
      // браузер начинает drag-&-drop и pointerup не приходит (свайп «не срабатывает»).
      try { ev.preventDefault(); } catch (e) { /* ignore */ }
    }

    function onUp(ev) {
      if (!target) return;
      const fn = target;
      target = null;
      const p = (ev.changedTouches && ev.changedTouches[0]) || ev;
      const dx = p.clientX - x0, dy = p.clientY - y0;
      if (Date.now() - t0 > 800) return;                       // долгое удержание — не свайп
      const right = dx > SWIPE_MIN_X && Math.abs(dx) > Math.abs(dy);
      const down = dy > SWIPE_MIN_Y && Math.abs(dy) > Math.abs(dx);
      if (right || down) { try { fn(); } catch (e) { /* ignore */ } }
    }

    if (window.PointerEvent) {
      document.addEventListener("pointerdown", onDown, true);
      document.addEventListener("pointerup", onUp, true);
      // страховка от нативного перетаскивания картинок во время свайпа-закрытия
      document.addEventListener("dragstart", (ev) => { if (target) { try { ev.preventDefault(); } catch (e) { /* ignore */ } } }, true);
    } else {
      document.addEventListener("touchstart", onDown, { capture: true, passive: true });
      document.addEventListener("touchend", onUp, true);
    }
  }

  function installFullscreenExitsPublic() { try { installFullscreenExits(); } catch (e) { /* ignore */ } }

  // ===============================================================================
  // v0.92 (п.4 ТЗ): «ОТПРАВИТЬ ОТЧЁТ» и «НАПИСАТЬ НАМ» — реальные формы с автологом
  //
  //  • автолог ошибок — кольцевой буфер js/errorlog.js (window.__VEDA_ERRLOG__):
  //    версия, устройство/ОС, последние N JS-ошибок + ресурсы, которые не загрузились;
  //  • уходит POST /api/support/report → сервер сохраняет обращение и шлёт на почту
  //    поддержки (VEDA_SUPPORT_EMAIL) либо админам в Telegram-бота;
  //  • если сети нет/бэкенд старый — фолбэк: открываем почтовый клиент (mailto:)
  //    с тем же текстом, чтобы обращение не потерялось;
  //  • выход: стрелка «←» в шапке (со списка — закрыть экран, из формы — назад к списку)
  //    + свайп вправо/вниз (единый паттерн v0.92, п.6).
  // ===============================================================================
  function errlog() { return window.__VEDA_ERRLOG__ || null; }

  /** Почта поддержки — ОДНА точка правки (v0.92, п.4 ТЗ):
   *  1) сервер `VEDA_SUPPORT_EMAIL` → `/api/app/config` → `support_email` (меняется без пересборки);
   *  2) иначе — константа `supportEmailDefault` в js/help-content.js (`contacts.email`). */
  function supportEmail() {
    const cfg = window.VedaAppConfig || {};
    const h = window.__VEDA_HELP__ || {};
    const fromCfg = String(cfg.support_email || "").trim();
    const fallback = String(h.supportEmailDefault || (h.contacts || {}).email || "").trim();
    return fromCfg || fallback || "";
  }

  /** Автоматический лог: версия + устройство/ОС + последние JS-ошибки. */
  function autoLogText() {
    const el = errlog();
    const ver = appVersionText();
    if (el && typeof el.text === "function") {
      try { if (typeof el.version === "function") el.version(ver); } catch (e) { /* ignore */ }
      return el.text({ device: deviceInfoText(), version: ver });
    }
    return deviceInfoText() + "\n\nJS-ошибок в этой сессии не зафиксировано.";   // без буфера (старая сборка)
  }

  function helpListNodes() { return ["help-chips", "help-body", "btn-help-close"].map($); }

  /** Показать список разделов (и убрать форму). */
  function helpShowList() {
    helpListNodes().forEach((n) => { if (n) n.classList.remove("hidden"); });
    const f = $("help-form");
    if (f) { f.classList.add("hidden"); f.replaceChildren(); }
    const t = $("help-title");
    const h = helpData();
    if (t) t.textContent = (h && h.title) || "Центр помощи";
    const b = $("btn-help-back");
    if (b) b.title = "Закрыть";
  }

  /** Стрелка «←»: из формы — назад к разделам, со списка — закрыть экран (п.4/п.6). */
  function helpBack() {
    const f = $("help-form");
    if (f && !f.classList.contains("hidden")) { helpShowList(); return; }
    closeHelpCenter();
  }

  function helpField(label, id, opts) {
    const o = opts || {};
    const wrap = document.createElement("div");
    wrap.className = "help-field";
    const lab = document.createElement("label");
    lab.className = "help-field-l";
    lab.setAttribute("for", id);
    lab.textContent = label;
    wrap.appendChild(lab);
    let inp;
    if (o.area) {
      inp = document.createElement("textarea");
      inp.rows = o.rows || 3;
    } else {
      inp = document.createElement("input");
      inp.type = o.type || "text";
      inp.autocomplete = "off";
    }
    inp.id = id;
    inp.className = "help-input" + (o.area ? " help-input-area" : "");
    if (o.placeholder) inp.placeholder = o.placeholder;
    wrap.appendChild(inp);
    return wrap;
  }

  /** Форма «Отправить отчёт» / «Написать нам» (п.4 ТЗ). */
  function openHelpForm(kind) {
    const form = $("help-form");
    if (!form) return;
    const isReport = kind === "report";
    helpListNodes().forEach((n) => { if (n) n.classList.add("hidden"); });
    form.replaceChildren();
    form.classList.remove("hidden");
    form.dataset.helpForm = isReport ? "report" : "message";
    const t = $("help-title");
    if (t) t.textContent = isReport ? "Отправить отчёт" : "Написать нам";
    const back = $("btn-help-back");
    if (back) back.title = "Назад";

    if (isReport) {
      form.appendChild(pEl("help-form-note",
        "Опишите проблему — к обращению автоматически приложатся версия, устройство и последние ошибки приложения."));
      form.appendChild(helpField("Что делал(а)", "hf-did", { area: true, rows: 2, placeholder: "Например: открыл бургер → Темы…" }));
      form.appendChild(helpField("Что ожидал(а)", "hf-expected", { area: true, rows: 2 }));
      form.appendChild(helpField("Что произошло", "hf-happened", { area: true, rows: 3 }));
      form.appendChild(helpField("Шаги повтора", "hf-steps", { area: true, rows: 3 }));
    } else {
      form.appendChild(pEl("help-form-note", "Напишите нам — ответим в течение суток."));
      form.appendChild(helpField("Тема", "hf-subject", { placeholder: "О чём вопрос" }));
      form.appendChild(helpField("Сообщение", "hf-message", { area: true, rows: 5, placeholder: "Опишите вопрос или предложение…" }));
    }
    form.appendChild(helpField("Контакт для ответа (почта или Telegram)", "hf-contact", { placeholder: "необязательно" }));

    // чекбокс «приложить лог»: в форме связи — переключаемый, в отчёте — уже включён (по ТЗ)
    const chk = document.createElement("label");
    chk.className = "help-check";
    chk.innerHTML = '<input type="checkbox" id="hf-log"> <span>Приложить лог ошибок и данные об устройстве</span>';
    form.appendChild(chk);
    const cb = chk.querySelector("input");
    cb.checked = isReport;
    const prev = document.createElement("details");
    prev.className = "help-log-prev";
    prev.innerHTML = '<summary>Показать, что уйдёт в поддержку</summary>';
    const pre = document.createElement("pre");
    pre.id = "hf-log-text";
    pre.textContent = autoLogText();
    prev.appendChild(pre);
    form.appendChild(prev);

    form.appendChild(pEl("help-form-dest", "Куда уйдёт: " + (supportEmail() ? supportEmail() : "поддержка приложения (через сервер)")));
    const row = document.createElement("div");
    row.className = "help-actions help-form-actions";
    const send = btn("help-form-send", "btn btn-primary-violet", isReport ? "✉️ Отправить отчёт" : "✉️ Отправить сообщение",
      () => helpSubmit(kind));
    row.appendChild(send);
    if (supportEmail()) {
      row.appendChild(btn("help-form-mail", "btn btn-ghost", "Открыть почту", () => helpOpenMail(kind)));
    }
    row.appendChild(btn("help-form-cancel", "btn btn-ghost", "← Назад", () => helpShowList()));
    form.appendChild(row);
    const st = document.createElement("div");
    st.className = "help-form-status";
    st.id = "help-form-status";
    form.appendChild(st);
    form.parentElement.scrollTop = 0;
  }

  function helpFormValues(kind) {
    const v = (id) => { const n = $(id); return n ? String(n.value || "").trim() : ""; };
    const withLog = !!($("hf-log") && $("hf-log").checked);
    if (kind === "report") {
      return { kind: "report", fields: { did: v("hf-did"), expected: v("hf-expected"),
        happened: v("hf-happened"), steps: v("hf-steps") }, contact: v("hf-contact"), withLog: withLog };
    }
    return { kind: "message", subject: v("hf-subject"), message: v("hf-message"),
      contact: v("hf-contact"), withLog: withLog };
  }

  function helpPayload(data) {
    const d = errlog() ? errlog().device() : { mode: (location.protocol === "file:" ? "apk" : "web"), os: "" };
    const payload = {
      kind: data.kind,
      subject: data.subject || (data.kind === "report" ? "Отчёт об ошибке (Тайна мыслей " + (appVersionText() || "?") + ")" : ""),
      message: data.message || "",
      fields: data.fields || {},
      contact: data.contact || "",
      log: data.withLog ? autoLogText() : "",
      device: deviceInfoText(),
      version: appVersionText() || "",
      platform: d.mode || "web",
    };
    return payload;
  }

  function helpFormStatus(text, cls) {
    const st = $("help-form-status");
    if (!st) return;
    st.textContent = text || "";
    st.className = "help-form-status" + (cls ? " " + cls : "");
  }

  /** Отправка обращения: сервер (почта/бот) → фолбэк на почтовый клиент. */
  async function helpSubmit(kind) {
    const data = helpFormValues(kind);
    const filled = (data.message || "").length || Object.values(data.fields || {}).some((x) => String(x || "").trim());
    if (!filled) { helpFormStatus("Заполните хотя бы одно поле.", "err"); toast("Заполните хотя бы одно поле"); return; }
    const sendBtn = $("help-form-send");
    if (sendBtn) { sendBtn.disabled = true; sendBtn.textContent = "Отправляем…"; }
    helpFormStatus("Отправляем…");
    const payload = helpPayload(data);
    let res = null, err = null;
    try { res = await API.supportReport(payload); } catch (e) { err = e; }
    if (res && res.ok) {
      const d = (res.delivered || {});
      helpFormStatus("Готово! Обращение №" + res.id + " принято" + (d.email ? " и отправлено на почту поддержки" : "") + ".", "ok");
      toast("Спасибо! Обращение отправлено");
      if (sendBtn) { sendBtn.disabled = false; sendBtn.textContent = "✉️ Отправлено"; }
      const m = errlog() && errlog().clear();
      return;
    }
    // сети нет / бэкенд старый → открываем почтовый клиент с тем же текстом
    if (sendBtn) { sendBtn.disabled = false; sendBtn.textContent = "✉️ Отправить ещё раз"; }
    if (supportEmail()) {
      helpOpenMail(kind);
      helpFormStatus("Сервер недоступен — открыли почтовый клиент, письмо уже готово" +
        (err ? " (" + (err.message || err) + ")" : "") + ".", "warn");
    } else {
      helpFormStatus("Не удалось отправить: " + (err ? (err.message || err) : "сервер недоступен") +
        ". Попробуйте позже или напишите на почту поддержки.", "err");
      toast("Не удалось отправить обращение");
    }
  }

  /** Фолбэк: письмо в почтовом клиенте (mailto:) — текст уже собран. */
  function helpOpenMail(kind) {
    const data = helpFormValues(kind);
    const p = helpPayload(data);
    const body = [
      p.subject || "",
      data.fields && data.fields.did ? "Что делал(а): " + data.fields.did : "",
      data.fields && data.fields.expected ? "Что ожидал(а): " + data.fields.expected : "",
      data.fields && data.fields.happened ? "Что произошло: " + data.fields.happened : "",
      data.fields && data.fields.steps ? "Шаги повтора: " + data.fields.steps : "",
      p.message || "",
      data.contact ? "Контакт: " + data.contact : "",
      "",
      p.log || "",
    ].filter((x) => x !== "").join("\n");
    const url = "mailto:" + supportEmail() + "?subject=" + encodeURIComponent(p.subject || "Тайна мыслей — обращение") +
      "&body=" + encodeURIComponent(body.slice(0, 1800));
    const br = window.VedaBridge;
    try {
      if (br && typeof br.openUrl === "function") { br.openUrl(url); return true; }
      window.open(url, "_blank");
      return true;
    } catch (e) { toast("Не удалось открыть почту"); return false; }
  }
  window.helpOpenForm = openHelpForm;

  // ===============================================================================
  // v0.90 (п.5/п.6 ТЗ + дополнение Алексея 08.10 17:22): МЕНЮ «ИИ-ПОМОЩНИК»
  //
  // 14 кнопок: Рефлексия недели · Рефлексия месяца · Итоги года · Подскажи тему ·
  // Вопросы для записи · Улучшить текст · Сократить · Придумать заголовок ·
  // Разбор настроения за период · Поиск по дневнику словами · Итоги челленджей/целей ·
  // Что я обещал себе · Перевести запись · Подобрать теги.
  //
  // ПРАВИЛА ВСТАВКИ (решение Алексея, выполняется буквально):
  //  • генеративные (тема/вопросы/заголовок/рефлексия/итоги) НИКОГДА не вставляются молча:
  //    в редакторе — карточка в чате + «Вставить в запись» (в позицию курсора, текст не затирается);
  //    вне редактора — «Создать запись с этим текстом» / «Копировать» / «Поделиться»;
  //  • трансформирующие (улучшить/сократить/перевести/теги) — превью «до/после» + «Применить»/«Отменить»,
  //    только к ТЕКУЩЕЙ записи (кнопка работает, когда открыт редактор);
  //  • аналитические (разбор настроения, поиск по дневнику, итоги челленджей, «что я обещал себе») —
  //    считаются ЛОКАЛЬНО на устройстве (без сети), карточкой/списком, в запись не вставляются;
  //  • обычный диалог без кнопки — ничего не вставляется.
  //
  // ЛИМИТ (Free): 5 запросов ИИ в сутки (значение — настройка ai_free_daily, дефолт 5;
  // сервер может прислать своё через /api/ai/quota — тогда меняется без пересборки APK).
  // v0.92 (ТЗ п.5): лимит расходуется ТОЛЬКО на реальные сообщения пользователя в чате ИИ.
  //   • кнопки ИИ-меню, которые отвечают СИСТЕМНО/локально («Пока мало данных…», разбор
  //     настроения, поиск по дневнику, итоги челленджей/обещаний) — НЕ расходуют лимит;
  //   • автоматическое приветствие при открытии диалога (system-prompt) — НЕ расходует;
  //   • кнопки меню действий лимит НЕ расходуют (v0.92, п.5 — решение Алексея 05:55),
  //     даже генеративные; лимит списывает только живое сообщение в чате.
  // PRO — без лимита. Записи, темы, базовые паки и базовые шрифты НЕ ограничиваются.
  // ===============================================================================
  // v0.92 (ТЗ п.5, решение Алексея 09.10 05:55): лимит расходуется ТОЛЬКО на сообщения
  // пользователя в живом диалоге ИИ. Кнопки меню действий (в т.ч. генеративные — «Рефлексия
  // недели», «Итоги года») и системные/автоответы («Пока мало данных…», «Осталось N…»)
  // НЕ расходуют лимит вообще. `aiSpendOne()` остался только в отправке сообщения чата.
  const AI_FREE_DEFAULT = 5;          // дефолт дневного лимита Free
  const AI_LIMIT_WARN_AT = 3;         // после 3-го сообщения — мягкое предупреждение
  let aiServerQuota = null;           // ответ /api/ai/quota (заготовка серверного счётчика)

  const AI_ACTIONS = [
    { id: "reflection_week", ico: "🗓", label: "Рефлексия недели", kind: "generative", days: 7, period: "последняя неделя" },
    { id: "reflection_month", ico: "📆", label: "Рефлексия месяца", kind: "generative", days: 30, period: "последний месяц" },
    { id: "year_summary", ico: "🎊", label: "Итоги года", kind: "generative", days: 365, period: "последний год" },
    { id: "suggest_topic", ico: "💡", label: "Подскажи тему", kind: "generative", days: 7 },
    { id: "entry_questions", ico: "❓", label: "Вопросы для записи", kind: "generative", days: 7 },
    { id: "make_title", ico: "🏷", label: "Придумать заголовок", kind: "generative", days: 0 },
    { id: "improve_text", ico: "✨", label: "Улучшить текст", kind: "transform" },
    { id: "shorten_text", ico: "✂️", label: "Сократить", kind: "transform" },
    { id: "translate_text", ico: "🌍", label: "Перевести запись", kind: "transform" },
    { id: "suggest_tags", ico: "#️⃣", label: "Подобрать теги", kind: "transform" },
    { id: "mood_stats", ico: "📊", label: "Разбор настроения за период", kind: "analysis" },
    { id: "search_words", ico: "🔎", label: "Поиск по дневнику словами", kind: "analysis" },
    { id: "challenge_totals", ico: "🏆", label: "Итоги челленджей/целей", kind: "analysis" },
    { id: "promises", ico: "🤝", label: "Что я обещал себе", kind: "analysis" },
  ];

  // ---------------------------------------------------------------- лимит Free
  function aiTodayKey() { return dateKey(new Date()); }

  async function aiIsProNow() {
    try { const C = window.MindLogContent; return !!(C && typeof C.isPro === "function" && C.isPro()); }
    catch (e) { return false; }
  }

  async function aiFreeLimit() {
    const s = Number(await Settings.get("ai_free_daily"));
    if (Number.isFinite(s) && s > 0) return Math.round(s);
    if (aiServerQuota && Number.isFinite(aiServerQuota.limit) && aiServerQuota.limit > 0) return Number(aiServerQuota.limit);
    return AI_FREE_DEFAULT;
  }

  async function aiUsedToday() {
    const v = Number(await Settings.get("ai_msg_" + aiTodayKey()));
    return Number.isFinite(v) && v > 0 ? v : 0;
  }

  /** Состояние лимита: {pro, limit, used, left}. */
  async function aiQuota() {
    const pro = await aiIsProNow();
    const limit = await aiFreeLimit();
    const used = await aiUsedToday();
    return { pro: pro, limit: limit, used: used, left: pro ? -1 : Math.max(0, limit - used) };
  }

  /** Списать один запрос ИИ (PRO — без лимита). Возвращает новый счётчик. */
  async function aiSpendOne() {
    if (await aiIsProNow()) return -1;
    const used = (await aiUsedToday()) + 1;
    await Settings.set("ai_msg_" + aiTodayKey(), used);
    return used;
  }

  /** Заготовка СЕРВЕРНОГО счётчика: включается флагом на бэкенде (по умолчанию выключен).
   *  Пока отвечает {enabled:false} — считаем локально. Ошибки сети игнорируем. */
  async function aiQuotaSync() {
    try {
      const token = await Token.get();
      const r = await API.aiQuota(token || "");
      if (r && typeof r === "object") aiServerQuota = r;
      if (r && r.enabled && Number(r.limit) > 0) await Settings.set("ai_free_daily", Number(r.limit));
    } catch (e) { /* оффлайн — локальный лимит */ }
  }

  /** Строка состояния лимита для карточек/меню. */
  async function aiQuotaLine() {
    const q = await aiQuota();
    if (q.pro) return "PRO — без лимита";
    if (q.left <= 0) return "Лимит ИИ на сегодня исчерпан";
    return "Осталось " + q.left + (q.left === 1 ? " сообщение" : (q.left < 5 ? " сообщения" : " сообщений")) + " ИИ до завтра";
  }

  /** Мягкое предупреждение после 3-го сообщения в сутки (ТЗ). */
  async function aiMaybeWarn(used, container) {
    if (used < 0) return false;                 // PRO
    const q = await aiQuota();
    const line = await aiQuotaLine();
    if (container) {
      const f = container.querySelector(".ai-card-quota") || (() => {
        const d = document.createElement("div");
        d.className = "ai-card-quota";
        container.appendChild(d);
        return d;
      })();
      f.textContent = line;
    }
    if (q.left <= 0) return false;              // стену рисует aiQuotaWall
    if (used === AI_LIMIT_WARN_AT) toast(line);
    return true;
  }

  /** Стена лимита: карточка вместо ответа. Ядро (записи) НЕ блокируется. */
  function aiQuotaWall(container, limit) {
    const box = document.createElement("div");
    box.className = "ai-card ai-card-wall";
    box.id = "ai-quota-wall";
    box.appendChild(aiTxt("div", "ai-card-t", "Лимит на сегодня исчерпан."));
    box.appendChild(aiTxt("div", "ai-card-p", "Завтра снова " + (limit || AI_FREE_DEFAULT) + " сообщений — или PRO: без лимита."));
    const row = document.createElement("div");
    row.className = "ai-card-row";
    row.appendChild(aiBtn("ai-wall-pro", "btn btn-primary-violet", "✨ Перейти на PRO", () => {
      const C = window.MindLogContent;
      if (C && C.openPro) C.openPro(); else toast("PRO скоро");
    }));
    row.appendChild(aiBtn("ai-wall-ok", "btn btn-ghost", "Понятно", () => { box.remove(); }));
    box.appendChild(row);
    box.appendChild(aiTxt("div", "ai-card-note", "Записи, темы и базовые стикеры работают без ограничений."));
    container.appendChild(box);
    return box;
  }

  // ---------------------------------------------------------------- мелкие DOM-хелперы карточек
  function aiTxt(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    n.textContent = text == null ? "" : String(text);
    return n;
  }
  function aiBtn(id, cls, label, fn) {
    const b = document.createElement("button");
    if (id) b.id = id;
    b.className = cls || "btn btn-ghost";
    b.textContent = label;
    b.addEventListener("click", fn);
    return b;
  }
  function aiCard(title, ico) {
    const c = document.createElement("div");
    c.className = "ai-card";
    if (title) c.appendChild(aiTxt("div", "ai-card-t", (ico ? ico + " " : "") + title));
    return c;
  }
  function aiCardTools(container) {
    const f = aiTxt("div", "ai-card-quota", "");
    container.appendChild(f);
    return f;
  }

  // ---------------------------------------------------------------- данные для действий
  async function aiDigest(days) {
    const all = await Entries.all();
    const cutoff = Date.now() - (days || 0) * 86400000;
    const list = all.filter((e) => e && (!days || (e.created_at && e.created_at >= cutoff)));
    list.sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
    const lines = [];
    list.slice(0, 60).forEach((e) => {
      const body = blocksToText(entryBlocks(e)).replace(/\s+/g, " ").trim().slice(0, 220);
      lines.push(entryDayKey(e) + (e.topic ? " · " + e.topic : "") + (e.mood ? " · " + aiMoodWord(e.mood) : "") + ": " + body);
    });
    return { count: list.length, text: lines.join("\n") };
  }

  function aiMoodWord(m) {
    const mm = /^mood(\d+)$/.exec(String(m || ""));
    if (mm) {
      const n = Number(mm[1]);
      return n >= 7 ? "настроение хорошее" : n >= 5 ? "настроение ровное" : n >= 3 ? "настроение так себе" : "настроение тяжёлое";
    }
    return m ? "настроение: " + m : "";
  }

  function aiEditorText() { return blocksToText(collectBlocks()); }
  function aiEditorOpen() {
    const s = $("screen-editor");
    return !!(s && !s.classList.contains("hidden"));
  }

  /** Вставка в позицию курсора — текст НЕ затирается (в отличие от «заменить всё»).
   *  v0.90: если живое выделение потеряно (кнопку жмут уже в карточке ИИ/оверлее),
   *  берём каретку, снятую при открытии ✨ (aiSel) — иначе вставка уезжала в конец записи. */
  function aiInsertAtCursor(text) {
    const sel = window.getSelection();
    let range = null;
    try {
      if (sel && sel.rangeCount && editor.contains(sel.getRangeAt(0).commonAncestorContainer)) range = sel.getRangeAt(0);
    } catch (e) { range = null; }
    if (!range && aiSel && editor.contains(aiSel.commonAncestorContainer)) range = aiSel.cloneRange();
    if (!range) {
      range = document.createRange();
      range.selectNodeContents(editor);
      range.collapse(false);
    }
    range.deleteContents();
    const lines = String(text == null ? "" : text).split("\n");
    const frag = document.createDocumentFragment();
    const nodes = [];
    lines.forEach((line, i) => {
      const tn = document.createTextNode(line);
      frag.appendChild(tn);
      nodes.push(tn);
      if (i < lines.length - 1) {
        const br = document.createElement("br");
        frag.appendChild(br);
        nodes.push(br);
      }
    });
    const last = nodes[nodes.length - 1];
    range.insertNode(frag);
    try {
      if (last && sel) {
        const r = document.createRange();
        r.setStartAfter(last);
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
      }
    } catch (e) { /* каретка не критична */ }
    normalizeEditor();
    editor.focus();
    return true;
  }

  /** Заменить ТЕКСТ текущей записи, сохранив блоки-медиа (стикеры/фото/голос). */
  function aiApplyEditorText(newText) {
    const blocks = collectBlocks();
    const out = [];
    let done = false;
    blocks.forEach((b) => {
      if (b.type === "text") { if (!done) { out.push({ type: "text", text: String(newText || "") }); done = true; } }
      else out.push(b);
    });
    if (!done) out.unshift({ type: "text", text: String(newText || "") });
    renderBlocksToEditor(out);
    normalizeEditor();
  }

  async function aiSearchEntries(q) {
    const words = String(q || "").toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const all = await Entries.all();
    const out = [];
    all.forEach((e) => {
      const body = blocksToText(entryBlocks(e));
      const hay = (body + " " + (e.topic || "") + " " + ((e.tags || []).join(" "))).toLowerCase();
      if (!words.every((w) => hay.indexOf(w) >= 0)) return;
      out.push({ id: e.id, date: entryDayKey(e), topic: e.topic || "", snippet: body.replace(/\s+/g, " ").trim().slice(0, 160) });
    });
    out.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    return out.slice(0, 30);
  }

  async function aiMoodStats(days) {
    const all = await Entries.all();
    const cutoff = Date.now() - days * 86400000;
    const counts = {};
    const daySet = new Set();
    let n = 0;
    all.forEach((e) => {
      if (!e || !e.created_at || e.created_at < cutoff) return;
      n++;
      const k = entryDayKey(e);
      if (k) daySet.add(k);
      if (e.mood) counts[e.mood] = (counts[e.mood] || 0) + 1;
    });
    const sorted = Object.keys(counts).map((m) => ({ mood: m, n: counts[m] })).sort((a, b) => b.n - a.n);
    return { entries: n, days: daySet.size, sorted: sorted };
  }

  const AI_PROMISE_RE = /(обеща(л|ла|ю)|пообеща(л|ла)|реши(л|ла|л\s)|даю слово|с завтрашнего дня|перестану|начну|постараюсь|надо будет|нужно будет|больше не )/i;

  async function aiPromises() {
    const all = await Entries.all();
    all.sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
    const out = [];
    for (const e of all) {
      const body = blocksToText(entryBlocks(e));
      body.split(/[.!?…]+\s+|\n+/).forEach((s) => {
        const t = s.replace(/\s+/g, " ").trim();
        if (t.length >= 10 && AI_PROMISE_RE.test(t)) out.push({ id: e.id, date: entryDayKey(e), text: t.slice(0, 200) });
      });
      if (out.length >= 40) break;
    }
    return out;
  }

  async function aiChallengeTotals() {
    const st = await computeAchStats();
    const goals = [{ d: 7, name: "Неделя осознанности" }, { d: 30, name: "Месяц привычки" }, { d: 100, name: "Ветеран мыслей" }];
    const active = ACHIEVEMENTS.filter((a) => { try { return a.check(st); } catch (e) { return false; } });
    return {
      streak: st.streak, total: st.total, days: st.days, moods: st.moods, positive: st.positive,
      reached: goals.filter((g) => st.streak >= g.d), next: goals.find((g) => st.streak < g.d) || null,
      active: active.length, activeNames: active.slice(0, 6).map((a) => a.name),
      aiCount: (st.facts && st.facts.facts_ai) || 0,
    };
  }

  // ---------------------------------------------------------------- вызов ИИ-действия
  async function aiActionCall(act, payload, token) {
    const res = await API.aiAction(token || "", payload);
    if (!res || typeof res.reply !== "string") throw new Error("пустой ответ ИИ");
    return res;
  }

  // ---------------------------------------------------------------- карточки результата
  /** ГЕНЕРАТИВНЫЙ ответ: никогда не вставляется молча.
   *  В редакторе — кнопка «Вставить в запись» (в позицию курсора); вне — «Создать запись с этим текстом». */
  function aiGenerativeCard(container, act, text) {
    const card = aiCard(act.ico + " " + act.label);
    card.dataset.aiAction = act.id;
    card.appendChild(aiTxt("div", "ai-card-body", text));
    const row = document.createElement("div");
    row.className = "ai-card-row";
    const inEditor = aiEditorOpen();
    if (inEditor) {
      row.appendChild(aiBtn("ai-insert", "btn btn-primary-violet", "📝 Вставить в запись", () => {
        aiInsertAtCursor(text);
        toast("Вставлено в позицию курсора");
      }));
    } else {
      row.appendChild(aiBtn("ai-new-entry", "btn btn-primary-violet", "Создать запись с этим текстом", async () => {
        await aiCreateEntryWithText(text);
      }));
    }
    row.appendChild(aiBtn("ai-copy", "btn btn-ghost", "Копировать", async () => {
      try { await navigator.clipboard.writeText(text); toast("Скопировано"); }
      catch (e) { toast("Копирование недоступно"); }
    }));
    row.appendChild(aiBtn("ai-share", "btn btn-ghost", "Поделиться", () => shareText(text, act.label + " — Тайна мыслей")));
    card.appendChild(row);
    card.appendChild(aiTxt("div", "ai-card-note", inEditor
      ? "ИИ ничего не вставил сам — текст попадёт в запись только по кнопке."
      : "Можно вставить в новую запись или отправить как есть."));
    container.appendChild(card);
    return card;
  }

  /** ТРАНСФОРМ: превью «до/после» + «Применить»/«Отменить», только текущая запись. */
  function aiTransformCard(container, act, before, after, onApply, onCancel, extraNote) {
    const card = aiCard(act.ico + " " + act.label);
    card.dataset.aiAction = act.id;
    const ba = document.createElement("div");
    ba.className = "ai-card-ba";
    ba.appendChild(aiTxt("div", "ai-card-lbl", "До"));
    ba.appendChild(aiTxt("div", "ai-card-before", before));
    ba.appendChild(aiTxt("div", "ai-card-lbl", "После"));
    ba.appendChild(aiTxt("div", "ai-card-after", after));
    card.appendChild(ba);
    const row = document.createElement("div");
    row.className = "ai-card-row";
    row.appendChild(aiBtn("ai-apply", "btn btn-primary-violet", "Применить", () => {
      onApply();
      card.querySelectorAll("button").forEach((b) => { b.disabled = true; });
    }));
    row.appendChild(aiBtn("ai-cancel", "btn btn-ghost", "Отменить", () => { onCancel(); card.remove(); }));
    row.appendChild(aiBtn("ai-copy-after", "btn btn-ghost", "Копировать", async () => {
      try { await navigator.clipboard.writeText(after); toast("Скопировано"); }
      catch (e) { toast("Копирование недоступно"); }
    }));
    card.appendChild(row);
    card.appendChild(aiTxt("div", "ai-card-note", extraNote || "Применяется только к текущей записи — отменить можно до сохранения."));
    container.appendChild(card);
    return card;
  }

  /** АНАЛИТИКА: карточка/список, в запись ничего не вставляется. */
  function aiAnalysisCard(container, act) {
    const card = aiCard(act.ico + " " + act.label);
    card.dataset.aiAction = act.id;
    card.appendChild(aiTxt("div", "ai-card-note", "Считается на устройстве — в запись не вставляется."));
    container.appendChild(card);
    return card;
  }

  async function aiCreateEntryWithText(text) {
    const body = String(text || "").trim();
    if (!body) { toast("Пустой текст"); return; }
    const rec = await Entries.save({
      text: body,
      blocks: [{ type: "text", text: body }],
      topic: null,
      mood: (await defaultMoodPack()).values[0],
      date: dateKey(new Date()),
      diary: await activeDiaryId(),
      pinned: false,
      tags: [],
      html: "",
    });
    toast("Запись создана ✨");
    renderFeed();
    if (rec && rec.id) openDetail(rec.id);
  }

  // ---------------------------------------------------------------- меню «ИИ-помощник» (экран/оверлей)
  function aiToolsBody() { return $("ai-tools-body"); }

  async function renderAiToolsMenu() {
    const grid = $("ai-actions");
    if (!grid) return;
    grid.innerHTML = "";
    AI_ACTIONS.forEach((act) => {
      const b = document.createElement("button");
      b.className = "ai-act";
      b.dataset.aiAct = act.id;
      b.dataset.aiKind = act.kind;
      b.title = act.label;
      b.innerHTML = '<span class="ai-act-ico">' + act.ico + '</span><span class="ai-act-lbl">' + act.label + "</span>";
      b.addEventListener("click", () => { runAiAction(act.id).catch((e) => toast("Ошибка ИИ: " + (e.message || e))); });
      grid.appendChild(b);
    });
    const line = $("ai-quota-line");
    if (line) line.textContent = await aiQuotaLine();
  }

  async function openAiTools() {
    const ov = $("ai-tools-overlay");
    if (!ov) return;
    await aiQuotaSync();
    await renderAiToolsMenu();
    ov.classList.remove("hidden");
    try { syncBottomNav(); } catch (e) { /* ignore */ }
  }
  function closeAiTools() {
    const ov = $("ai-tools-overlay");
    if (ov) ov.classList.add("hidden");
    try { syncBottomNav(); } catch (e) { /* ignore */ }
  }

  /** v0.90: быстрые кнопки меню ИИ прямо в чате редактора — результат приходит карточкой
   *  в тот же чат (генеративное — с «Вставить в запись», трансформирующее — с превью «до/после»). */
  async function renderAiActsChips() {
    const box = $("ai-acts");
    if (!box) return;
    box.innerHTML = "";
    AI_ACTIONS.forEach((act) => {
      const b = document.createElement("button");
      b.className = "ai-act-chip";
      b.dataset.aiActChip = act.id;
      b.title = act.label;
      b.textContent = act.ico + " " + act.label;
      b.addEventListener("click", () => {
        const chat = $("ai-chat");
        runAiAction(act.id, { container: chat }).catch((e) => toast("Ошибка ИИ: " + (e.message || e)));
      });
      box.appendChild(b);
    });
  }

  /** ЕДИНАЯ точка запуска действия (кнопки меню И из чата в редакторе). */
  async function runAiAction(id, opts) {
    const options = opts || {};
    const act = AI_ACTIONS.find((a) => a.id === id);
    if (!act) return null;
    const container = options.container || aiToolsBody();
    if (!container) return null;

    // 1) v0.92 (ТЗ п.5, решение Алексея 05:55): кнопки ИИ-меню НЕ списывают лимит вообще.
    //    Списание живёт ровно в одном месте — отправка сообщения пользователя в чате
    //    (aiCall со spend=true). Здесь только показываем карточку «ИИ думает…».
    const busy = aiTxt("div", "ai-card ai-card-busy", "✨ ИИ думает…");
    container.appendChild(busy);
    container.scrollTop = container.scrollHeight;
    try {
      const res = await aiRunActionInner(act, container, options);
      await renderAiToolsMenu();
      return res;
    } finally {
      busy.remove();
    }
  }

  async function aiRunActionInner(act, container, options) {
    const token = (await Token.get()) || "";
    // ---------- аналитические: считаем ЛОКАЛЬНО (сеть не нужна) ----------
    if (act.id === "mood_stats") {
      const card = aiAnalysisCard(container, act);
      const chips = aiTxt("div", "ai-act-chips", "");
      const box = aiTxt("div", "ai-card-chart", "");
      const draw = async (days) => {
        const s = await aiMoodStats(days);
        chips.querySelectorAll("button").forEach((b) => b.classList.toggle("active", Number(b.dataset.days) === days));
        box.innerHTML = "";
        box.appendChild(aiTxt("div", "ai-card-p", "Записей: " + s.entries + " · активных дней: " + s.days));
        if (!s.sorted.length) box.appendChild(aiTxt("div", "ai-card-note", "Настроение за этот период не отмечено."));
        s.sorted.slice(0, 6).forEach((m) => {
          const row = document.createElement("div");
          row.className = "ai-mood-row";
          const ico = document.createElement("span");
          ico.className = "ai-mood-ico";
          ico.innerHTML = moodValueImg(m.mood, "ai-mood-img");
          row.appendChild(ico);
          row.appendChild(aiTxt("span", "ai-mood-name", aiMoodWord(m.mood) || m.mood));
          row.appendChild(aiTxt("b", "ai-mood-n", String(m.n)));
          box.appendChild(row);
        });
      };
      [[7, "7 дней"], [30, "Месяц"], [365, "Год"]].forEach(([d, label]) => {
        const b = aiBtn("", "ai-time-chip", label, () => { draw(d); });
        b.dataset.days = d;
        chips.appendChild(b);
      });
      card.appendChild(chips);
      card.appendChild(box);
      await draw(30);
      return { card: card };
    }

    if (act.id === "search_words") {
      const card = aiAnalysisCard(container, act);
      const bar = document.createElement("div");
      bar.className = "ai-card-row";
      const inp = document.createElement("input");
      inp.type = "text";
      inp.id = "ai-search-q";
      inp.className = "ai-input";
      inp.placeholder = "Слова через пробел…";
      const list = aiTxt("div", "ai-card-list", "");
      const run = async () => {
        const hits = await aiSearchEntries(inp.value);
        list.innerHTML = "";
        if (!inp.value.trim()) { list.appendChild(aiTxt("div", "ai-card-note", "Введите слова — поиск идёт по тексту, теме и тегам.")); return; }
        if (!hits.length) { list.appendChild(aiTxt("div", "ai-card-note", "Ничего не найдено.")); return; }
        list.appendChild(aiTxt("div", "ai-card-note", "Найдено записей: " + hits.length));
        hits.forEach((h) => {
          const r = document.createElement("button");
          r.className = "ai-hit";
          r.dataset.entryId = h.id;
          r.appendChild(aiTxt("div", "ai-hit-d", h.date + (h.topic ? " · " + h.topic : "")));
          r.appendChild(aiTxt("div", "ai-hit-t", h.snippet));
          r.addEventListener("click", () => { closeAiTools(); openDetail(h.id); });
          list.appendChild(r);
        });
      };
      bar.appendChild(inp);
      bar.appendChild(aiBtn("ai-search-go", "btn btn-primary-violet", "Найти", run));
      inp.addEventListener("keydown", (ev) => { if (ev.key === "Enter") run(); });
      card.appendChild(bar);
      card.appendChild(list);
      await run();
      return { card: card };
    }

    if (act.id === "challenge_totals") {
      const card = aiAnalysisCard(container, act);
      const t = await aiChallengeTotals();
      const p = aiTxt("div", "ai-card-p", "Серия сейчас: " + t.streak + " дн. · всего записей: " + t.total + " · активных дней: " + t.days);
      card.appendChild(p);
      const ul = document.createElement("ul");
      ul.className = "ai-card-list-ul";
      ["Неделя осознанности — 7 дней", "Месяц привычки — 30 дней", "Ветеран мыслей — 100 дней"].forEach((s, i) => {
        const need = [7, 30, 100][i];
        const done = t.streak >= need;
        ul.appendChild(aiTxt("li", done ? "ai-ok" : "", (done ? "✅ " : "⬜ ") + s + (done ? " — достигнуто" : " — осталось " + (need - t.streak) + " дн. подряд")));
      });
      card.appendChild(ul);
      card.appendChild(aiTxt("div", "ai-card-p", "Открыто достижений: " + t.active + (t.activeNames.length ? " (" + t.activeNames.join(", ") + ")" : "")));
      card.appendChild(aiTxt("div", "ai-card-note", "Обращений к ИИ: " + t.aiCount + " (достижение «Друг ИИ» — после 3)."));
      return { card: card };
    }

    if (act.id === "promises") {
      const card = aiAnalysisCard(container, act);
      const list = await aiPromises();
      if (!list.length) card.appendChild(aiTxt("div", "ai-card-note", "Обещаний и решений в записях не нашлось — попробуйте писать их явно («решил…», «обещаю…»)."));
      else {
        card.appendChild(aiTxt("div", "ai-card-note", "Найдено фрагментов: " + list.length));
        list.slice(0, 15).forEach((p) => {
          const r = document.createElement("button");
          r.className = "ai-hit";
          r.appendChild(aiTxt("div", "ai-hit-d", p.date));
          r.appendChild(aiTxt("div", "ai-hit-t", p.text));
          r.addEventListener("click", () => { closeAiTools(); openDetail(p.id); });
          card.appendChild(r);
        });
      }
      return { card: card };
    }

    // ---------- трансформирующие: работают ТОЛЬКО с текущей записью ----------
    if (act.kind === "transform") {
      if (!aiEditorOpen()) {
        const card = aiCard(act.ico + " " + act.label);
        card.dataset.aiAction = act.id;
        card.appendChild(aiTxt("div", "ai-card-p", "Откройте запись — «" + act.label + "» работает только с текущей записью."));
        const row = document.createElement("div");
        row.className = "ai-card-row";
        row.appendChild(aiBtn("ai-open-editor", "btn btn-primary-violet", "Создать запись", async () => { closeAiTools(); await openEditor(null); }));
        card.appendChild(row);
        container.appendChild(card);
        return { card: card };
      }
      const before = aiEditorText();
      if (!before.trim()) {
        const card = aiCard(act.ico + " " + act.label);
        card.dataset.aiAction = act.id;
        card.appendChild(aiTxt("div", "ai-card-p", "В записи пока нет текста — сначала напишите пару строк."));
        container.appendChild(card);
        return { card: card };
      }
      const payload = { action: act.id, text: before, mood: selectedMood || null };
      if (act.id === "translate_text") payload.target = options && options.target ? options.target : "английский";
      const res = await aiActionCall(act, payload, token);
      if (act.id === "suggest_tags") {
        const tags = (res.tags && res.tags.length) ? res.tags : [];
        const card = aiTransformCard(container, act, "теги сейчас: " + (entryTags.length ? entryTags.join(", ") : "нет"),
          tags.length ? tags.join(", ") : "(теги не подобрались)",
          async () => {
            if (!tags.length) { toast("Нечего применять"); return; }
            tags.forEach((t) => { entryTags = dedupeTags(MindLogTags.addTag({ tags: entryTags }, t).tags); });
            if (editingId) {
              const e = await Entries.get(editingId);
              await Entries.save(Object.assign({}, e, { tags: entryTags }));
            }
            toast("Теги применены: " + tags.join(", "));
          },
          () => { /* отмена — теги не менялись */ },
          "Теги добавляются к текущей записи (без дублей).");
        return { card: card };
      }
      const card = aiTransformCard(container, act, before, res.reply, () => {
        aiApplyEditorText(res.reply);
        toast("Применено к записи");
      }, () => { /* отмена — текст не менялся */ });
      return { card: card };
    }

    // ---------- генеративные: контекст + карточка (никогда не вставляется молча) ----------
    const payload = { action: act.id, mood: selectedMood || null };
    const draft = aiEditorOpen() ? aiEditorText() : "";
    if (act.id === "make_title" || act.id === "suggest_topic" || act.id === "entry_questions") {
      if (draft.trim()) payload.text = draft;
    }
    if (act.days) {
      const dg = await aiDigest(act.days);
      if (dg.count) { payload.context = dg.text; payload.period = act.period || ("последние " + act.days + " дн."); }
    }
    if (!payload.text && !payload.context) {
      const card = aiCard(act.ico + " " + act.label);
      card.dataset.aiAction = act.id;
      card.appendChild(aiTxt("div", "ai-card-p", "Пока мало данных: напишите хотя бы пару записей — и я соберу итоги."));
      container.appendChild(card);
      return { card: card };
    }
    const res = await aiActionCall(act, payload, token);
    const card = aiGenerativeCard(container, act, res.reply);
    if (act.id === "suggest_topic" && options && options.intoTopic) {
      card.querySelector("#ai-insert").textContent = "💡 Вставить в тему дня";
    }
    return { card: card };
  }

  // ---------------------------------------------------------------- чат в редакторе: карточка вместо молчаливой вставки
  /** v0.90: генеративный ответ ИИ показывается КАРТОЧКОЙ в чате с кнопкой «Вставить в запись»
   *  (раньше текст печатался в поле сразу — это и запрещено п.5 ТЗ). */
  function aiFinalCard(text, mode) {
    if (!text) { toast("ИИ вернул пустой текст"); return; }
    const chat = $("ai-chat");
    const prev = chat.querySelector("#ai-final-card");
    if (prev) prev.remove();     // в чате живёт только последняя карточка-результат
    const card = document.createElement("div");
    card.className = "bub ai ai-final";
    card.id = "ai-final-card";
    card.appendChild(aiTxt("div", "ai-final-t", text));
    const row = document.createElement("div");
    row.className = "ai-final-row";
    if (mode === "topic") {
      row.appendChild(aiBtn("ai-final-insert", "btn btn-primary-violet", "💡 Вставить в тему дня", () => {
        const inp = $("topic-input");
        if (inp) inp.value = String(text).replace(/\s+/g, " ").trim().slice(0, 140);
        toast("Тема дня подставлена");
      }));
    } else {
      row.appendChild(aiBtn("ai-final-insert", "btn btn-primary-violet", "📝 Вставить в запись", () => {
        aiInsertAtCursor(text);
        toast("Вставлено в позицию курсора");
      }));
    }
    row.appendChild(aiBtn("ai-final-copy", "btn btn-ghost", "Копировать", async () => {
      try { await navigator.clipboard.writeText(text); toast("Скопировано"); }
      catch (e) { toast("Копирование недоступно"); }
    }));
    row.appendChild(aiBtn("ai-final-share", "btn btn-ghost", "Поделиться", () => shareText(text, "Тайна мыслей — ИИ-помощник")));
    card.appendChild(row);
    card.appendChild(aiTxt("div", "ai-card-note", "ИИ ничего не вставил сам — нажмите кнопку."));
    chat.appendChild(card);
    chat.scrollTop = chat.scrollHeight;
    aiShowTools();
  }

  // ---------------------------------------------------------------- оверлей фото
  function openPhotoOverlay(src) {
    $("photo-overlay-img").src = src;
    $("photo-overlay").classList.remove("hidden");
  }

  function closePhotoOverlay() {
    $("photo-overlay").classList.add("hidden");
    $("photo-overlay-img").removeAttribute("src");
  }

  // ---------------------------------------------------------------- ✏️ рисование (v0.28)
  const DRAW = {
    color: "#2d3436",
    size: 4,
    drawing: false,
    snapshots: [],
    last: null,
  };

  function drawCtx() {
    return document.getElementById("draw-canvas").getContext("2d");
  }

  function drawSnapshot() {
    const c = document.getElementById("draw-canvas");
    if (DRAW.snapshots.length > 12) DRAW.snapshots.shift();
    DRAW.snapshots.push(c.toDataURL());
  }

  function drawRestore() {
    const c = document.getElementById("draw-canvas");
    const ctx = drawCtx();
    const snap = DRAW.snapshots.pop();
    if (!snap) {
      ctx.clearRect(0, 0, c.width, c.height);
      return;
    }
    const im = new Image();
    im.onload = () => ctx.drawImage(im, 0, 0);
    im.src = snap;
  }

  function drawResizeCanvas() {
    const c = document.getElementById("draw-canvas");
    const rect = c.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(rect.width * dpr);
    c.height = Math.round(rect.height * dpr);
    const ctx = drawCtx();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
  }

  function drawPoint(ev) {
    const c = document.getElementById("draw-canvas");
    const rect = c.getBoundingClientRect();
    const kx = c.width / rect.width;
    const ky = c.height / rect.height;
    return { x: (ev.clientX - rect.left) * kx, y: (ev.clientY - rect.top) * ky };
  }

  function openDrawPopup() {
    DRAW.snapshots = [];
    DRAW.color = "#2d3436";
    DRAW.size = 4;
    $("draw-popup").classList.remove("hidden");
    drawResizeCanvas();
    document.querySelectorAll(".draw-tool").forEach((b) => {
      b.classList.toggle("active", b.dataset.color === DRAW.color);
    });
    bindDrawCanvas();
  }

  function closeDrawPopup() {
    $("draw-popup").classList.add("hidden");
  }

  function bindDrawCanvas() {
    const c = document.getElementById("draw-canvas");
    // убираем старые обработчики, вешая на клон-обёртку? проще: replace-with-self
    const c2 = c.cloneNode(false);
    c.parentNode.replaceChild(c2, c);
    const ctx = c2.getContext("2d");
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c2.width, c2.height);
    const move = (ev) => {
      if (!DRAW.drawing) return;
      const p = drawPoint(ev);
      ctx.strokeStyle = DRAW.color;
      ctx.lineWidth = DRAW.size;
      ctx.beginPath();
      ctx.moveTo(DRAW.last.x, DRAW.last.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      DRAW.last = p;
    };
    c2.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      c2.setPointerCapture(ev.pointerId);
      DRAW.drawing = true;
      DRAW.last = drawPoint(ev);
      drawSnapshot();
      ctx.beginPath();
      ctx.arc(DRAW.last.x, DRAW.last.y, DRAW.size / 2, 0, Math.PI * 2);
      ctx.fillStyle = DRAW.color;
      ctx.fill();
    });
    c2.addEventListener("pointermove", move);
    const end = () => { DRAW.drawing = false; };
    c2.addEventListener("pointerup", end);
    c2.addEventListener("pointercancel", end);
  }

  function drawInsert() {
    const c = document.getElementById("draw-canvas");
    // обрезка по нарисованному (bbox непрозрачных пикселей)
    let dataUrl = c.toDataURL("image/png");
    try {
      const ctx = c.getContext("2d");
      const imgData = ctx.getImageData(0, 0, c.width, c.height).data;
      let minX = c.width, minY = c.height, maxX = 0, maxY = 0;
      for (let y = 0; y < c.height; y++) {
        for (let x = 0; x < c.width; x++) {
          const a = imgData[(y * c.width + x) * 4 + 3];
          if (a > 20) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (maxX >= minX && maxY >= minY) {
        const pad = 12;
        const sx = Math.max(0, minX - pad), sy = Math.max(0, minY - pad);
        const sw = Math.min(c.width - sx, maxX - minX + pad * 2);
        const sh = Math.min(c.height - sy, maxY - minY + pad * 2);
        const out = document.createElement("canvas");
        out.width = sw; out.height = sh;
        out.getContext("2d").drawImage(c, sx, sy, sw, sh, 0, 0, sw, sh);
        dataUrl = out.toDataURL("image/png");
      }
    } catch (e) { /* оставляем полный холст */ }
    const img = document.createElement("img");
    img.className = "inline-drawing";
    img.src = dataUrl;
    img.alt = "Рисунок";
    insertAtCursor(img);
    closeDrawPopup();
    toast("Рисунок добавлен в запись");
  }

  // ---------------------------------------------------------------- v0.35: БЛОКИРОВКА ДНЕВНИКА
  // Пин 4–6 цифр, хранится только PBKDF2-хеш (WebCrypto, SHA-256, соль+120k итераций).
  // Биометрия — через нативный мост VedaBridge.requestBiometry (в APK); в вебе только пин.
  const LOCK = { step: "manage", mode: "create", pending: null, busy: false };
  let lockUnlocked = false; // разблокировано в текущей сессии (не показываем замок повторно на старте экранов)

  function b64FromBytes(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(s);
  }
  function bytesFromB64(s) {
    const bin = atob(s);
    const b = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    return b;
  }
  function randSaltBytes() {
    const b = new Uint8Array(16);
    try { crypto.getRandomValues(b); } catch (e) { /* fallback */ for (let i = 0; i < 16; i++) b[i] = (Math.random() * 256) | 0; }
    return b;
  }

  async function lockHash(pin, saltB64) {
    const salt = bytesFromB64(saltB64);
    try {
      if (crypto && crypto.subtle) {
        const enc = new TextEncoder();
        const km = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveBits"]);
        const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: salt, iterations: 120000, hash: "SHA-256" }, km, 256);
        return b64FromBytes(new Uint8Array(bits));
      }
    } catch (e) { /* ниже fallback */ }
    // fallback без WebCrypto: FNV-1a 64bit поверх salt+pin, 2000 итераций (не открытый пин)
    let h = 0xcbf29ce484222325n;
    const data = saltB64 + ":" + pin;
    for (let it = 0; it < 2000; it++) {
      for (let i = 0; i < data.length; i++) {
        h ^= BigInt(data.charCodeAt(i));
        h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
      }
    }
    return h.toString(16).padStart(16, "0");
  }

  async function lockVerify(pin) {
    const rec = await LockBox.getPin();
    if (!rec || !rec.salt || !rec.hash) return false;
    try {
      return (await lockHash(pin, rec.salt)) === rec.hash;
    } catch (e) { return false; }
  }

  function pinOk(v) { return /^\d{4,6}$/.test(v); }
  function bioSupported() {
    return !!(window.VedaBridge && typeof window.VedaBridge.requestBiometry === "function");
  }

  // ---- разблокировка по отпечатку (нативный мост, колбэк в JS) ----
  function requestBiometry() {
    return new Promise((resolve) => {
      if (!bioSupported()) { resolve(false); return; }
      const cbId = "bio" + Math.floor(Math.random() * 1e9);
      window.__vedaBioCb = function (id, ok) {
        if (String(id) === String(cbId)) resolve(ok === true || ok === "true" || ok === "1");
      };
      try {
        window.VedaBridge.requestBiometry("Тайна мыслей", "Подтвердите, чтобы открыть дневник", cbId);
      } catch (e) { resolve(false); }
    });
  }

  // ---- полноэкранный замок (v0.52: он же гейт шифрования) ----
  let unlockWaiters = [];
  let sessionKey = null;      // ключ расшифровки записей (в v0.53 — это DEK)
  let sessionDekRaw = null;   // сырой DEK ТОЛЬКО в памяти (для обёрток и шифрованного бэкапа)

  // замок включён, если есть пин ИЛИ параметры шифрования (keycheck)
  async function lockConfigured() {
    if (await LockBox.getPin()) return true;
    return CryptoBox.has();
  }

  // v0.52: замок показываем ДО ленты и ждём разблокировки
  async function lockGate() {
    if (lockUnlocked) return;
    if (!(await lockConfigured())) return;
    showLockScreen();
    await new Promise((res) => unlockWaiters.push(res));
  }

  function releaseUnlock() {
    const w = unlockWaiters;
    unlockWaiters = [];
    w.forEach((f) => { try { f(); } catch (e) { /* ignore */ } });
  }

  // пин → сессионный ключ. Главная проверка — keycheck (зашифрованная известная
  // строка): неверный пин её не расшифрует и записи в память не попадут.
  async function unlockWithPin(pin) {
    const rec = await LockBox.getPin();
    const crypt = await CryptoBox.get();
    if (!rec && !crypt) return { ok: false, msg: "Замок не настроен." };
    if (crypt) {
      if (!CryptoBox.cryptoAvailable()) {
        return { ok: false, msg: "Шифрование недоступно на этом устройстве." };
      }
      let key = null;
      let raw = null;
      if (CryptoBox.scheme(crypt) === "wrap") {
        // v0.53: обёртка пина → DEK
        raw = await CryptoBox.unwrapDek(crypt.wrappers.pin, pin);
        if (raw) key = await CryptoBox.dekKeyFromRaw(raw);
      } else {
        try { key = await CryptoBox.deriveKey(pin, crypt.salt, crypt.iterations); } catch (e) { key = null; }
      }
      if (!key || !(await CryptoBox.checkKey(key))) {
        return { ok: false, msg: "Неверный пин. Попробуйте ещё раз." };
      }
      applySessionKey(key, raw);
      // самовосстановление пин-записи (если пропала/рассинхронизировалась)
      let hashOk = false;
      if (rec && rec.salt && rec.hash) {
        try { hashOk = (await lockHash(pin, rec.salt)) === rec.hash; } catch (e) { hashOk = false; }
      }
      if (!hashOk) {
        const salt = b64FromBytes(randSaltBytes());
        await LockBox.setPin({ salt: salt, hash: await lockHash(pin, salt) });
      }
      // v0.53: дневник «v1» (ключ прямо из пина, v0.52) переводим на DEK —
      // записи перешифровываются ОДНОЙ транзакцией, пин-обёртка строится из уже
      // выведенного ключа (сам пин в памяти не держим); код восстановления
      // пользователь выпустит в менеджере («Создать код восстановления»).
      if (!raw) { try { await upgradeToDek(key); } catch (e) { /* остаёмся в v1 — данные целы */ } }
      // Перешифровываем чувствительные поля, добавленные после первоначального
      // включения замка (например html с форматированным текстом записей).
      try {
        await Entries.resealLegacySensitiveFields();
      } catch (e) {
        Entries.clearKey();
        sessionKey = null;
        sessionDekRaw = null;
        return { ok: false, msg: "Не удалось завершить защиту записей. Данные не удалены; повторите вход." };
      }
    } else if (rec && rec.salt && rec.hash) {
      // дневник со старым «пин без шифрования»
      let ok = false;
      try { ok = (await lockHash(pin, rec.salt)) === rec.hash; } catch (e) { ok = false; }
      if (!ok) return { ok: false, msg: "Неверный пин. Попробуйте ещё раз." };
    }
    lockUnlocked = true;
    return { ok: true };
  }

  async function maybeLockApp() {
    if (lockUnlocked) return;
    if (!(await lockConfigured())) return;
    const ov = $("lock-overlay");
    if (ov.classList.contains("hidden")) showLockScreen();
  }

  function showLockScreen() {
    const ov = $("lock-overlay");
    ov.classList.remove("hidden");
    try { syncBottomNav(); } catch (e) { /* ignore */ }
    const pin = $("lock-pin");
    pin.value = "";
    $("lock-error").classList.add("hidden");
    // биометрия — только если включена, есть мост И ключ уже выведен в сессии
    // (ключ шифрования в SharedPreferences не пишем — политика v0.52+)
    LockBox.biometryOn().then((on) => {
      const b = $("lock-bio");
      b.classList.toggle("hidden", !(on && bioSupported() && Entries.hasKey()));
    });
    // v0.53: «Забыли пин?» — только если для дневника выпущен код восстановления
    // их флоу: «Забыли пароль» на экране разблокировки есть всегда
    const f = $("lock-forgot");
    if (f) f.classList.remove("hidden");
    // п.1: тип замка (пароль/ключ) определяет способ ввода; «Забыли пароль» всегда внизу
    lockType().then((t) => {
      const isPat = (t === "pat");
      const pat = $("lock-pat-unlock");
      if (pat) pat.classList.toggle("hidden", !isPat);
      if (pin) pin.style.display = isPat ? "none" : "";
      const sb = $("lock-submit");
      if (sb) sb.style.display = isPat ? "none" : "";
    });
    clearAnswerFields();                              // п.3: никаких ответов в полях на этом экране
    setTimeout(() => { try { if (pin && pin.style.display !== "none") pin.focus(); } catch (e) { /* ignore */ } }, 260);
  }

  function hideLockScreen() {
    $("lock-overlay").classList.add("hidden");
    lockUnlocked = true;
    try { syncBottomNav(); } catch (e) { /* ignore */ }
  }

  // биометрия как гейт UI в рамках сессии (пин уже вводился, ключ в памяти)
  async function bioUnlock() {
    if (!Entries.hasKey()) {
      toast("Биометрия открывает дневник в текущей сессии. Введите пин — он разблокирует шифр.");
      return;
    }
    const ok = await requestBiometry();
    if (ok) { hideLockScreen(); releaseUnlock(); }
    else toast("Отпечаток не распознан");
  }

  // Shared persisted throttle for every local credential-unlock path (PIN, pattern and secret answer).
  // If IndexedDB cannot read or persist the limiter, fail closed for this app session:
  // a storage outage must never turn a failed credential check into an unthrottled retry.
  let lockAttemptStorageFault = false;
  function lockAttemptStorageError(error) {
    lockAttemptStorageFault = true;
    return error instanceof Error ? error : new Error(String(error || "Lockout storage unavailable"));
  }

  async function lockAttemptState() {
    if (lockAttemptStorageFault) throw new Error("Lockout storage is unavailable; unlock is blocked.");
    try {
      return await Settings.getLockAttemptState();
    } catch (e) {
      throw lockAttemptStorageError(e);
    }
  }

  function lockAttemptRemainingSeconds(state) {
    const until = Number(state && state.until) || 0;
    return until > Date.now() ? Math.ceil((until - Date.now()) / 1000) : 0;
  }

  async function lockAttemptFailed() {
    if (lockAttemptStorageFault) throw new Error("Lockout storage is unavailable; unlock is blocked.");
    try {
      const state = await Settings.recordLockAttemptFailure(Date.now());
      return lockAttemptRemainingSeconds(state);
    } catch (e) {
      throw lockAttemptStorageError(e);
    }
  }

  async function lockAttemptSucceeded(expectedRevision) {
    if (lockAttemptStorageFault) throw new Error("Lockout storage is unavailable; unlock is blocked.");
    try {
      return await Settings.completeLockAttemptSuccess(expectedRevision, Date.now());
    } catch (e) {
      throw lockAttemptStorageError(e);
    }
  }

  function discardUnlockKey() {
    Entries.clearKey();
    if (sessionDekRaw && typeof sessionDekRaw.fill === "function") sessionDekRaw.fill(0);
    sessionKey = null;
    sessionDekRaw = null;
    lockUnlocked = false;
  }

  function concurrentLockAttemptMessage(state) {
    const remaining = lockAttemptRemainingSeconds(state);
    return remaining
      ? "Слишком много попыток. Повторите через " + remaining + " сек."
      : "Состояние блокировки изменилось в другой вкладке. Повторите проверку.";
  }

  // PIN, pattern and secret-answer verification share one in-page critical section.
  // The IndexedDB transaction above additionally protects counter updates across tabs.
  let lockCredentialBusy = false;
  async function lockSubmit() {
    if (lockCredentialBusy) return;
    const pin = $("lock-pin").value;
    const err = $("lock-error");
    if (!pin) return;
    lockCredentialBusy = true;
    try {
      const attemptState = await lockAttemptState();
      const remaining = lockAttemptRemainingSeconds(attemptState);
      if (remaining) {
        err.textContent = "Слишком много попыток. Повторите через " + remaining + " сек.";
        err.classList.remove("hidden");
        $("lock-pin").value = "";
        return;
      }
      const res = await unlockWithPin(pin);
      if (res.ok) {
        const completed = await lockAttemptSucceeded(attemptState.revision);
        if (!completed.ok) {
          discardUnlockKey();
          err.textContent = concurrentLockAttemptMessage(completed);
          err.classList.remove("hidden");
          $("lock-pin").value = "";
          return;
        }
        hideLockScreen();
        releaseUnlock();
      } else {
        const remainingAfterFailure = await lockAttemptFailed();
        err.textContent = res.msg || "Неверный пин. Попробуйте ещё раз.";
        if (remainingAfterFailure) {
          err.textContent += " Повторите через " + remainingAfterFailure + " сек.";
        }
        err.classList.remove("hidden");
        $("lock-pin").value = "";
        $("lock-pin").focus();
      }
    } catch (e) {
      // unlockWithPin may already have derived/applied the DEK before the
      // revision-checked limiter commit failed. Never leave that key active.
      discardUnlockKey();
      err.textContent = "Не удалось проверить попытку входа. Повторите позже.";
      err.classList.remove("hidden");
      $("lock-pin").value = "";
    } finally {
      lockCredentialBusy = false;
    }
  }

  // ================================================================= v0.53: DEK, КОД ВОССТАНОВЛЕНИЯ
  // Схема: записи зашифрованы DEK (32 случ. байта); DEK обёрнут дважды —
  // KEK из ПИНА и KEK из КОДА ВОССТАНОВЛЕНИЯ (PBKDF2-SHA256, 120k, своя соль).
  // Любая обёртка возвращает DEK → доступ к записям при забытом пине.
  // Сырой DEK живёт только в памяти сессии; на диск уходят лишь обёртки.

  function applySessionKey(key, raw) {
    sessionKey = key;
    sessionDekRaw = raw || null;
    Entries.setKey(key);
  }

  function codeGroups(norm) {
    const parts = [];
    for (let i = 0; i < norm.length; i += 4) parts.push(norm.slice(i, i + 4));
    return parts.join("-");
  }

  // вход по коду восстановления ("wrap"-схема)
  async function unlockWithCode(code) {
    const crypt = await CryptoBox.get();
    if (!crypt || CryptoBox.scheme(crypt) !== "wrap" || !crypt.wrappers.rec) {
      return { ok: false, msg: "Для этого дневника код восстановления не создан." };
    }
    if (!CryptoBox.recoveryCodeValid(code)) {
      return { ok: false, msg: "Код — 20 символов: 5 групп по 4 (буквы/цифры)." };
    }
    const norm = CryptoBox.normalizeRecoveryCode(code);
    const raw = await CryptoBox.unwrapDek(crypt.wrappers.rec, norm);
    if (!raw) return { ok: false, msg: "Код не подходит. Проверьте символы." };
    const key = await CryptoBox.dekKeyFromRaw(raw);
    if (!(await CryptoBox.checkKey(key))) return { ok: false, msg: "Код не подходит. Проверьте символы." };
    applySessionKey(key, raw);
    try {
      await Entries.resealLegacySensitiveFields();
    } catch (e) {
      Entries.clearKey();
      sessionKey = null;
      sessionDekRaw = null;
      return { ok: false, msg: "Не удалось завершить защиту записей. Данные не удалены; повторите вход." };
    }
    lockUnlocked = true;
    return { ok: true };
  }

  // подтверждение текущего пина при уже открытом дневнике
  async function pinMatches(pin) {
    const crypt = await CryptoBox.get();
    if (crypt && CryptoBox.scheme(crypt) === "wrap") {
      const raw = await CryptoBox.unwrapDek(crypt.wrappers.pin, pin);
      if (!raw) return false;
      return sessionDekRaw ? CryptoBox.sameBytes(raw, sessionDekRaw) : true;
    }
    return await lockVerify(pin);
  }

  // v0.52 «direct» → v0.53 «wrap»: генерим DEK, перешифровываем записи, обёртка пина
  // строится из УЖЕ выведенного ключа (сам пин не нужен)
  async function upgradeToDek(directKey) {
    const crypt = await CryptoBox.get();
    const dekRaw = await CryptoBox.makeDekRaw();
    const dekKey = await CryptoBox.dekKeyFromRaw(dekRaw);
    const cryptRec = await CryptoBox.buildLockCrypto(dekKey, dekRaw,
      [{ kind: "pinKey", key: directKey, salt: crypt.salt, iterations: crypt.iterations }], crypt);
    cryptRec.wrappers.rec = null;   // код выпустит пользователь в менеджере
    cryptRec.codeHint = null;
    cryptRec.upgraded_from = 1;
    const resealed = await Entries.buildRekeyed(directKey, dekKey);
    await Entries.commit(resealed, [["lock_crypto", cryptRec]]);
    applySessionKey(dekKey, dekRaw);
  }

  // включение блокировки: DEK + обёртки (пин + код восстановления) + миграция записей
  async function createLock(pin, answer, question) {
    const dekRaw = await CryptoBox.makeDekRaw();
    const dekKey = await CryptoBox.dekKeyFromRaw(dekRaw);
    const norm = normAnswer(answer);   // п.2: обёртку закрывает ОТВЕТ на секретный вопрос
    const cryptRec = await CryptoBox.buildLockCrypto(dekKey, dekRaw,
      [{ kind: "pin", secret: pin }, { kind: "rec", secret: norm }], null);
    cryptRec.codeHint = null;   // п.2: подсказок/кодов нет — храним только вопрос + обёртку ответа
    const pinSalt = b64FromBytes(randSaltBytes());
    const pinRec = { salt: pinSalt, hash: await lockHash(pin, pinSalt) };
    const bioEl = $("lock-bio-check");
    const bioOn = bioSupported() && !!(bioEl && bioEl.checked);
    const sealed = await Entries.buildSealed(dekKey);
    const n = await Entries.commit(sealed,
      [["lock_crypto", cryptRec], ["lock_pin", pinRec], ["lock_question", question || ""], ["lock_biometry", bioOn ? 1 : undefined]]);
    applySessionKey(dekKey, dekRaw);
    return { n: n };
  }

  // новый пин: DEK СОХРАНЯЕМ (записи не перешифровываются), перевыпускаем обёртки
  // (пин + НОВЫЙ код восстановления — старый после смены работать не должен)
  async function setNewPin(newPin, answer, question) {
    const crypt = await CryptoBox.get();
    let dekRaw = sessionDekRaw;
    let dekKey = sessionKey;
    let resealed = null;
    if (!dekRaw) {
      // «direct»-дневник (v0.52): один раз переходим на DEK
      dekRaw = await CryptoBox.makeDekRaw();
      dekKey = await CryptoBox.dekKeyFromRaw(dekRaw);
      resealed = await Entries.buildRekeyed(sessionKey, dekKey);
    }
    const norm = normAnswer(answer);
    const cryptRec = await CryptoBox.buildLockCrypto(dekKey, dekRaw,
      [{ kind: "pin", secret: newPin }, { kind: "rec", secret: norm }], crypt);
    cryptRec.codeHint = null;   // п.2: подсказок/кодов нет — храним только вопрос + обёртку ответа
    const pinSalt = b64FromBytes(randSaltBytes());
    const pinRec = { salt: pinSalt, hash: await lockHash(newPin, pinSalt) };
    const settings = [["lock_crypto", cryptRec], ["lock_pin", pinRec]];
    if (question) settings.push(["lock_question", question]);
    await Entries.commit(resealed, settings);
    applySessionKey(dekKey, dekRaw);
    return true;
  }

  // пересоздать код восстановления (DEK тот же, меняется только обёртка кода)
  async function reissueCode() {
    const crypt = await CryptoBox.get();
    const code = CryptoBox.makeRecoveryCode();
    const norm = CryptoBox.normalizeRecoveryCode(code);
    const next = Object.assign({}, crypt, {
      wrappers: Object.assign({}, crypt.wrappers, { rec: await CryptoBox.wrapDek(norm, sessionDekRaw) }),
      codeHint: await CryptoBox.sealCodeHint(sessionKey, norm),
      rotated_at: Date.now(),
    });
    await Entries.commit(null, [["lock_crypto", next]]);
    return code;
  }

  async function showExistingCode() {
    const crypt = await CryptoBox.get();
    const norm = await CryptoBox.readCodeHint(sessionKey, crypt && crypt.codeHint);
    return norm ? codeGroups(norm) : null;
  }

  // ---------------------------------------------------------------- п.2 (v0.62): секретный вопрос
  // У них нет кодов восстановления: при настройке замка выбирается СЕКРЕТНЫЙ ВОПРОС и ответ,
  // а доступ возвращается по ответу (PrivateSetQuestionActivity / PrivateGetPwdActivityQuestion;
  // e-mail — второй вариант, у нас он показывается как контакт аккаунта).
  const SECRET_QUESTIONS = [
    "Девичья фамилия матери",
    "Кличка первого питомца",
    "Город, где вы родились",
    "Название первой школы",
    "Любимая книга детства",
  ];
  const normAnswer = (a) => String(a || "").trim().toLowerCase().replace(/\s+/g, " ");
  // п.3 (заход 41): ответ НИКОГДА не остаётся в поле и не попадает в UI/DOM открытым текстом
  function clearAnswerFields() {
    ["lock-pop-answer", "rec-input", "lock-pop-email"].forEach((id) => { const el = $(id); if (el) el.value = ""; });
  }
  // заход 41 (фикс 26.09): единая точка скрытия шага «секретный вопрос + ответ».
  // Вызывается во ВСЕХ render-функциях, кроме lockAskQA: иначе после визита на шаг вопроса
  // «Вопрос: …» и поле ответа остаются на экране менеджера/подтверждения (баг Алексея 26.09).
  // Значение ответа при этом всегда вычищается — открытым текстом в DOM он не живёт.
  function lockQaHide() {
    const qs = $("lock-pop-qs"), qline = $("lock-pop-qline"), ans = $("lock-pop-answer");
    if (qs) { qs.classList.add("hidden"); qs.innerHTML = ""; }
    if (qline) qline.classList.add("hidden");
    const custom = $("lock-pop-custom-question");
    if (custom) { custom.hidden = true; custom.value = ""; }
    if (ans) { ans.hidden = true; ans.value = ""; }
  }
  async function lockType() { return (await Settings.get("lock_type")) || "pwd"; }   // pwd | pat
  const normPattern = (seq) => (Array.isArray(seq) ? seq.join("-") : String(seq || ""));
  async function lockQuestion() { return (await Settings.get("lock_question")) || ""; }

  // вход по ответу на секретный вопрос (та же wrap-схема, что была у кода)
  async function unlockWithAnswer(answer) {
    if (lockCredentialBusy) {
      return { ok: false, msg: "Проверка уже выполняется. Повторите попытку." };
    }
    lockCredentialBusy = true;
    try {
      return await unlockWithAnswerAttempt(answer);
    } finally {
      lockCredentialBusy = false;
    }
  }

  async function unlockWithAnswerAttempt(answer) {
    const attemptState = await lockAttemptState();
    const remaining = lockAttemptRemainingSeconds(attemptState);
    if (remaining) return { ok: false, msg: "Слишком много попыток. Повторите через " + remaining + " сек." };
    const a = normAnswer(answer);
    if (a.length < 2) return { ok: false, msg: "Введите ответ на секретный вопрос." };
    const crypt = await CryptoBox.get();
    if (!crypt || CryptoBox.scheme(crypt) !== "wrap" || !crypt.wrappers.rec) {
      return { ok: false, msg: "Секретный вопрос не настроен — восстановление недоступно." };
    }
    let raw = null;
    try {
      raw = await CryptoBox.unwrapDek(crypt.wrappers.rec, a);
    } catch (e) {
      return { ok: false, msg: "Сбой разбора обёртки: " + (e && e.message ? e.message : e) };
    }
    if (!raw) {
      const wait = await lockAttemptFailed();
      return { ok: false, msg: "Ответ не подходит. Проверьте раскладку и регистр." +
        (wait ? " Повторите через " + wait + " сек." : "") };
    }
    let key = null;
    try {
      key = await CryptoBox.dekKeyFromRaw(raw);
      if (!(await CryptoBox.checkKey(key))) {
        const wait = await lockAttemptFailed();
        return { ok: false, msg: "Ответ не подходит." +
          (wait ? " Повторите через " + wait + " сек." : "") };
      }
    } catch (e) {
      return { ok: false, msg: "Сбой проверки ключа: " + (e && e.message ? e.message : e) };
    }
    applySessionKey(key, raw);
    try {
      await Entries.resealLegacySensitiveFields();
    } catch (e) {
      Entries.clearKey();
      sessionKey = null;
      sessionDekRaw = null;
      return { ok: false, msg: "Не удалось завершить защиту записей. Данные не удалены; повторите восстановление." };
    }
    let completed;
    try {
      completed = await lockAttemptSucceeded(attemptState.revision);
    } catch (e) {
      discardUnlockKey();
      throw e;
    }
    if (!completed.ok) {
      discardUnlockKey();
      return { ok: false, msg: concurrentLockAttemptMessage(completed) };
    }
    lockUnlocked = true;
    return { ok: true };
  }

  /** перевыпуск обёртки секретного вопроса (DEK тот же) + сохранение вопроса */
  async function setSecretQA(question, answer) {
    const crypt = await CryptoBox.get();
    const a = normAnswer(answer);
    const next = Object.assign({}, crypt, {
      wrappers: Object.assign({}, crypt.wrappers, { rec: await CryptoBox.wrapDek(a, sessionDekRaw) }),
      codeHint: null,
      qa_rotated_at: Date.now(),
    });
    await Entries.commit(null, [["lock_crypto", next], ["lock_question", question]]);
    return true;
  }

  const REC = { step: "show", code: "", norm: "", next: null, prev: null };

  function recErr(msg) {
    const el = $("rec-err");
    if (!msg) { el.textContent = ""; el.classList.add("hidden"); return; }
    el.textContent = msg;
    el.classList.remove("hidden");
  }

  function recActions(html) { $("rec-actions").innerHTML = html; }

  function recCodeEl(code, show) {
    const el = $("rec-code");
    el.textContent = show ? code : "";
    el.classList.toggle("hidden", !show);
  }

  function recInputEl(show, placeholder) {
    const el = $("rec-input");
    el.hidden = !show;
    el.value = "";                                  // п.3: поле всегда пустое при открытии/скрытии
    el.type = "password";                           // п.3: ответ замаскирован
    if (show) {
      el.placeholder = placeholder || "Ответ";
      setTimeout(() => { try { el.focus(); } catch (e) { /* ignore */ } }, 140);
    }
  }

  function recOpen() { $("recovery-popup").classList.remove("hidden"); }
  function recClose() { $("recovery-popup").classList.add("hidden"); recErr(null); clearAnswerFields(); }

  // показ кода ОДИН раз + подтверждение
  function recShow(code, title, text, next) {
    REC.step = "show";
    REC.code = code;
    REC.norm = CryptoBox.normalizeRecoveryCode(code);
    REC.next = next || null;
    REC.prev = null;
    $("rec-title").textContent = title || "Код восстановления";
    $("rec-text").textContent = text || "";
    recCodeEl(code, true);
    recInputEl(false);
    recErr(null);
    recActions(
      '<button class="btn btn-primary-violet" data-rec-act="copied">Я сохранил код</button>' +
      '<button class="btn btn-ghost" data-rec-act="copy">Скопировать</button>'
    );
    recOpen();
  }

  function recAskVerify() {
    REC.prev = { code: REC.code, title: $("rec-title").textContent, text: $("rec-text").textContent, next: REC.next };
    REC.step = "verify";
    $("rec-title").textContent = "Подтвердите код";
    $("rec-text").textContent = "Введите код восстановления ещё раз — проверим, что вы его записали. Регистр и дефисы не важны.";
    recCodeEl("", false);
    recInputEl(true, "XXXX-XXXX-XXXX-XXXX-XXXX");
    recErr(null);
    recActions(
      '<button class="btn btn-primary-violet" data-rec-act="verify">Готово</button>' +
      '<button class="btn btn-ghost" data-rec-act="back">Показать код снова</button>'
    );
  }

  /** Их `activity_private_get_psd_all`: тулбар «Забыли пароль» + ДВЕ строки по 72dp. */
  function recAskEnter() {
    REC.step = "choose";
    clearAnswerFields();
    $("rec-title").textContent = "Забыли пароль";
    $("rec-text").textContent = "Выберите способ восстановления доступа. Пароль и ответ проверяются только на устройстве.";
    recCodeEl("", false);
    recInputEl(false);
    $("rec-rows").classList.remove("hidden");
    recErr(null);
    recActions('<button class="btn btn-ghost" data-rec-act="close">Отмена</button>');
    recOpen();
  }

  /** по контрольному вопросу: показать вопрос, маскированное поле, локальная проверка */
  async function recQuestionFlow() {
    const q = await lockQuestion();
    REC.step = "question";
    clearAnswerFields();
    $("rec-rows").classList.add("hidden");
    $("rec-title").textContent = "Контрольный вопрос";
    $("rec-text").textContent = q ? q : "Контрольный вопрос не задан — включите блокировку заново и задайте вопрос с ответом.";
    recInputEl(!!q, "Пожалуйста, введите свой ответ.");
    recErr(null);
    recActions(
      (q ? '<button class="btn btn-primary-violet" data-rec-act="restore">Проверить</button>' : '') +
      '<button class="btn btn-ghost" data-rec-act="back_all">Назад</button>'
    );
  }

  /** по e-mail: ввод адреса (их activity_private_get_psd_email) */
  async function recEmailFlow() {
    REC.step = "email";
    clearAnswerFields();
    $("rec-rows").classList.add("hidden");
    $("rec-title").textContent = "Подтвердить по электронной почте";
    const mail = (currentUser && currentUser.email) ? currentUser.email : "";
    $("rec-text").textContent = "Введите адрес, на который зарегистрирован дневник" + (mail ? " (у аккаунта: " + mail + ")" : "") + ".";
    recInputEl(false);
    const inp = $("rec-input");
    inp.hidden = false; inp.type = "email"; inp.placeholder = "you@example.com"; inp.value = "";
    recErr(null);
    recActions(
      '<button class="btn btn-primary-violet" data-rec-act="mail_send">Отправить</button>' +
      '<button class="btn btn-ghost" data-rec-act="back_all">Назад</button>'
    );
  }

  // показ уже существующего кода (только чтение)
  function recView(code) {
    REC.step = "view";
    REC.code = code;
    $("rec-title").textContent = "Код восстановления";
    $("rec-text").textContent = "Храните код отдельно от телефона. В самом дневнике его держать не нужно — это аварийный доступ.";
    recCodeEl(code, true);
    recInputEl(false);
    recErr(null);
    recActions(
      '<button class="btn btn-primary-violet" data-rec-act="copy">Скопировать</button>' +
      '<button class="btn btn-ghost" data-rec-act="close">Закрыть</button>'
    );
    recOpen();
  }

  // после успешного восстановления — предложить новый пин
  function recOfferNewPin() {
    REC.step = "offer";
    $("rec-title").textContent = "Доступ восстановлен";
    $("rec-text").textContent = "Записи расшифрованы. Задайте новый пин — и заново выберите секретный вопрос с ответом.";
    recCodeEl("", false);
    recInputEl(false);
    recErr(null);
    recActions(
      '<button class="btn btn-primary-violet" data-rec-act="newpin">Задать новый пин</button>' +
      '<button class="btn btn-ghost" data-rec-act="later">Позже</button>'
    );
    recOpen();
  }

  function copyCode() {
    const text = REC.code || "";
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text);
        toast("Код скопирован");
        return;
      }
    } catch (e) { /* ниже — ручное выделение */ }
    try {
      const el = $("rec-code");
      const r = document.createRange();
      r.selectNodeContents(el);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
      toast("Код выделен — скопируйте вручную");
    } catch (e) { toast("Скопируйте код вручную"); }
  }

  async function recAct(act) {
    if (act === "back_all") { clearAnswerFields(); recAskEnter(); return; }
    if (act === "mail_send") {
      const v = ($("rec-input").value || "").trim();
      const ok = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v);
      clearAnswerFields();                       // п.3: поле очищается сразу после отправки
      if (!ok) { recErr("Проверьте адрес электронной почты"); return; }
      recErr(null);
      $("rec-text").textContent = "Отправка писем ещё не подключена в этой сборке — воспользуйтесь «Ответить на контрольный вопрос».";
      $("rec-actions").innerHTML = '<button class="btn btn-ghost" data-rec-act="back_all">Назад</button>';
      return;
    }
    if (act === "copy" || act === "copied" || act === "verify" || act === "view") {
      // п.2 (заход 41): кодов восстановления в интерфейсе НЕТ — эти действия убраны
      recAskEnter();
      return;
    }
    if (act === "back") {
      const p = REC.prev;
      if (p) { REC.next = p.next; $("rec-title").textContent = p.title; $("rec-text").textContent = p.text; }
      REC.step = "show";
      recCodeEl(REC.code, true);
      recInputEl(false);
      recErr(null);
      recActions(
        '<button class="btn btn-primary-violet" data-rec-act="copied">Я сохранил код</button>' +
        '<button class="btn btn-ghost" data-rec-act="copy">Скопировать</button>'
      );
      return;
    }
    if (act === "verify") {
      const v = CryptoBox.normalizeRecoveryCode($("rec-input").value);
      if (!v) return;
      if (v !== REC.norm) {
        recErr("Код не совпал — сверьтесь с записанным (нажмите «Показать код снова»).");
        return;
      }
      const next = REC.next;
      recClose();
      if (next) next();
      return;
    }
    if (act === "restore") {
      const v = $("rec-input").value;
      if (!v) return;
      // блокируем кнопки на время проверки (сообщение в #rec-err оставляем только для ошибок,
      // иначе тесты/пользователь читают «Проверяем…» как ошибку)
      $("rec-actions").querySelectorAll("button").forEach((b) => { b.disabled = true; });
      let res;
      try {
        res = await unlockWithAnswer(v);
      } catch (e) {
        $("rec-actions").querySelectorAll("button").forEach((b) => { b.disabled = false; });
        recErr("Ошибка восстановления: " + (e && e.message ? e.message : e));
        return;
      }
      if (!res.ok) {
        $("rec-actions").querySelectorAll("button").forEach((b) => { b.disabled = false; });
        clearAnswerFields();
        recErr(res.msg || "Ответ не подходит.");
        return;
      }
      clearAnswerFields();
      recClose();
      try { hideLockScreen(); } catch (e) { }
      try { releaseUnlock(); } catch (e) { }
      try { recOfferNewPin(); } catch (e) { toast("Доступ восстановлен"); }
      return;
    }
    if (act === "newpin") {
      recClose();
      $("lock-popup").classList.remove("hidden");
      LOCK.pending = null;
      lockAskRender("Новый пин", "Придумайте новый пин из 4–6 цифр — записи останутся расшифрованными", "recpin_next", "cancel");
      return;
    }
    if (act === "later") { recClose(); toast("Доступ восстановлен. Пин можно задать в меню → Блокировка"); return; }
    if (act === "close") { recClose(); return; }
  }

  // ---- менеджер блокировки (попап): установка / смена / выключение ----
  function lockErr(msg) {
    const el = $("lock-pop-err");
    if (!msg) { el.textContent = ""; el.classList.add("hidden"); return; }
    el.textContent = msg;
    el.classList.remove("hidden");
  }

  function lockPopPin(show) {
    const p = $("lock-pop-pin");
    p.hidden = !show;
    if (show) { p.value = ""; setTimeout(() => { try { p.focus(); } catch (e) { /* ignore */ } }, 120); }
  }

  function lockBioLine(show) {
    $("lock-bio-line").classList.toggle("hidden", !show);
    if (show) {
      LockBox.biometryOn().then((on) => { $("lock-bio-check").checked = on; });
    }
  }

  function lockActions(html) {
    $("lock-pop-actions").innerHTML = html;
  }

  async function lockManageRender() {
    LOCK.step = "manage";
    lockQaHide();                                     // фикс 26.09: шаг вопроса не «протекает» в менеджер
    const crypt = await CryptoBox.get();
    const hasRec = !!(crypt && crypt.wrappers && crypt.wrappers.rec);
    $("lock-pop-title").textContent = "Блокировка дневника";
    $("lock-pop-text").textContent = hasRec
      ? "Блокировка включена: при каждом открытии вводится пин. Записи зашифрованы (AES-GCM) — ключ открывается пином или ответом на секретный вопрос."
      : "Блокировка включена: при каждом открытии вводится пин. Записи зашифрованы (AES-GCM). Секретный вопрос пока не задан — вход по ответу не сработает.";
    lockErr(null);
    lockPopPin(false);
    lockBioLine(bioSupported());
    const q = await lockQuestion();
    lockActions(
      '<button class="btn btn-primary-violet" data-lock-act="qa">❓ ' + (q ? 'Секретный вопрос: ' + esc(q) : 'Задать секретный вопрос') + '</button>' +
      '<button class="btn btn-primary-violet" data-lock-act="change">🔁 Сменить пин</button>' +
      '<button class="btn btn-ghost" data-lock-act="disable">🚫 Выключить блокировку</button>' +
      '<button class="btn btn-ghost" data-lock-act="cancel">Закрыть</button>'
    );
  }

  /** п.2 (v0.62): шаг «секретный вопрос + ответ» (вместо кодов восстановления). */
  function lockAskQA(nextAct, opts) {
    const o = opts || {};
    LOCK.step = "qa";
    LOCK.act = nextAct;
    LOCK.qa = { question: o.question || (LOCK.qa && LOCK.qa.question) || SECRET_QUESTIONS[0] };
    $("lock-pop-title").textContent = o.title || "Секретный вопрос";
    $("lock-pop-text").textContent = o.text ||
      "Выберите вопрос и напишите ответ — по нему вы вернёте доступ, если забудете пин.";
    lockErr(null);
    lockPopPin(false);
    lockBioLine(false);
    const known = $("lock-pop-qline");
    if (o.keepQuestion) { known.classList.remove("hidden"); $("lock-pop-q").textContent = o.question || "—"; }
    else known.classList.add("hidden");
    const qs = $("lock-pop-qs");
    qs.classList.remove("hidden");
    qs.innerHTML = "";
    SECRET_QUESTIONS.forEach((q) => {
      const b = document.createElement("button");
      b.className = "lock-q" + (q === LOCK.qa.question ? " active" : "");
      b.textContent = q;
      b.addEventListener("click", () => lockAskQA(nextAct, Object.assign({}, o, { question: q })));
      qs.appendChild(b);
    });
    const customQuestion = $("lock-pop-custom-question");
    if (customQuestion) {
      customQuestion.hidden = false;
      customQuestion.value = SECRET_QUESTIONS.includes(LOCK.qa.question) ? "" : LOCK.qa.question;
    }
    const ans = $("lock-pop-answer");
    ans.value = "";                                  // п.3: поле пустое при каждом открытии шага
    ans.hidden = false;   // у этого input скрытие через АТРИБУТ hidden (не класс)
    setTimeout(() => { try { ans.focus(); } catch (e) { /* ignore */ } }, 140);
    lockActions(
      '<button class="btn btn-primary-violet" data-lock-act="' + nextAct + '">Готово</button>' +
      '<button class="btn btn-ghost" data-lock-act="cancel">Отмена</button>'
    );
  }

  function lockQaQuestionValue() {
    const custom = $("lock-pop-custom-question");
    const value = custom && custom.value.trim() ? custom.value.trim() : String(LOCK.qa && LOCK.qa.question || "").trim();
    if (value.length < 4 || value.length > 100) return "";
    return value;
  }

  function lockAskRender(title, text, nextAct, cancelAct) {
    LOCK.step = "ask";
    LOCK.act = nextAct;
    lockQaHide();                                     // п.3: поля шага вопроса скрыты и пусты
    $("lock-pop-type").classList.remove("hidden");    // тип замка (пароль/ключ) — их настройки
    lockType().then((t) => {
      const isPat = (t === "pat");
      const pat = $("lock-pop-pat");
      const pin = $("lock-pop-pin");
      if (pat) pat.classList.toggle("hidden", !isPat);
      if (pin) pin.style.display = isPat ? "none" : "";
    });
    $("lock-pop-title").textContent = title;
    $("lock-pop-text").textContent = text;
    lockErr(null);
    lockPopPin(true);
    lockBioLine(false);
    lockActions(
      '<button class="btn btn-primary-violet" data-lock-act="' + nextAct + '">Продолжить</button>' +
      '<button class="btn btn-ghost" data-lock-act="' + cancelAct + '">Отмена</button>'
    );
  }

  function lockConfirmRender(nextAct) {
    LOCK.step = "confirm";
    LOCK.act = nextAct;
    lockQaHide();                                     // фикс 26.09: на шаге подтверждения вопроса/ответа нет
    $("lock-pop-type").classList.add("hidden");
    $("lock-pop-title").textContent = "Повторите пин";
    $("lock-pop-text").textContent = "Введите тот же пин ещё раз";
    lockErr(null);
    lockPopPin(true);
    lockBioLine(bioSupported()); // биометрию включаем сразу при установке
    lockActions(
      '<button class="btn btn-primary-violet" data-lock-act="' + nextAct + '">Готово</button>' +
      '<button class="btn btn-ghost" data-lock-act="askback">Назад</button>'
    );
  }

  /** тип замка влияет на UI: пароль → поле, ключ → сетка */
  async function refreshLockTypeUi() {
    const t = await lockType();
    const showPat = t === "pat";
    [["lock-pop-pat", "lock-pop-pin", true], ["lock-pat-unlock", "lock-pin", false]].forEach(([patId, pinId, isPopup]) => {
      const pat = $(patId); const pin = $(pinId);
      if (pat) pat.classList.toggle("hidden", !showPat || isPopup !== (LOCK.step === "ask" || LOCK.step === "confirm" || LOCK.step === "qa"));
      if (pin) { if (showPat && isPopup) pin.style.display = "none"; else pin.style.display = ""; }
    });
  }

  /** ввод графического ключа в менеджере (создание/смена/подтверждение) */
  async function lockPatternDone(seq) {
    const val = normPattern(seq);
    if (!val || seq.length < 4) { lockErr("Ключ — минимум 4 точки"); return; }
    const pinEl = $("lock-pop-pin");
    if (pinEl) { pinEl.value = val; pinEl.hidden = false; pinEl.style.display = "none"; }
    const act = LOCK.act;
    if (LOCK.step === "ask" && (act === "create_next" || act === "change_next")) {
      LOCK.pending = val;
      lockConfirmRender(act === "create_next" ? "create_done" : "change_done");
      return;
    }
    if (LOCK.step === "confirm") { await lockAct(act); return; }
    await lockAct(act);
  }

  /** разблокировка графическим ключом */
  async function lockPatternUnlock(seq) {
    const val = normPattern(seq);
    const pinEl = $("lock-pin");
    if (pinEl) pinEl.value = val;
    await lockSubmit();
  }

  async function openLockManager() {
    $("lock-popup").classList.remove("hidden");
    LOCK.pending = null;
    LOCK.mode = "create";
    const rec = await LockBox.getPin();
    if (rec) {
      await lockManageRender();
    } else {
      // первичная установка
      lockAskRender("Установите пин", "Придумайте пин из 4–6 цифр. Записи будут зашифрованы на устройстве. Затем вы выберете секретный вопрос и ответ — по ответу вернёте доступ, если забудете пин.", "create_next", "cancel");
    }
  }

  function closeLockPopup() {
    $("lock-popup").classList.add("hidden");
    lockErr(null);
    lockQaHide();                                   // п.3: закрыли окно — ни вопроса, ни ответа в DOM
    $("lock-pop-pat").classList.add("hidden");
    $("lock-pop-email").hidden = true;
    $("lock-pop-type").classList.add("hidden");
  }

  async function lockAct(act) {
    const pinEl = $("lock-pop-pin");
    const v = pinEl.value;
    if (LOCK.busy && act !== "cancel") return;
    if (act === "cancel") { closeLockPopup(); return; }
    if (act === "askback") { lockAskRender("Установите пин", "Придумайте пин из 4–6 цифр. Записи будут зашифрованы на устройстве. Затем вы зададите секретный вопрос и ответ — по ответу вернёте доступ, если забудете пин.", "create_next", "cancel"); return; }
    if (act === "create_next" || act === "change_next" || act === "recpin_next") {
      if (!pinOk(v)) { lockErr("Пин — 4–6 цифр"); return; }
      LOCK.pending = v;
      lockConfirmRender(act === "create_next" ? "create_done" : (act === "change_next" ? "change_done" : "recpin_done"));
      return;
    }
    if (act === "create_done") {
      if (v !== LOCK.pending) { lockErr("Пины не совпадают — попробуйте ещё раз"); pinEl.value = ""; pinEl.focus(); return; }
      if (!CryptoBox.cryptoAvailable()) {
        lockErr("На этом устройстве недоступно шифрование — блокировка не включена");
        return;
      }
      LOCK.pending = v;
      lockAskQA("create_qa_done", { title: "Секретный вопрос" });
      return;
    }
    if (act === "create_qa_done") {
      const answer = ($("lock-pop-answer").value || "").trim();
      $("lock-pop-answer").value = "";               // п.3: сразу очищаем поле
      if (normAnswer(answer).length < 2) { lockErr("Напишите ответ (минимум 2 символа)"); return; }
      const question = lockQaQuestionValue();
      if (!question) { lockErr("Выберите готовый вопрос или напишите свой (4–100 символов)"); return; }
      LOCK.qa.question = question;
      LOCK.busy = true;
      lockErr("Шифруем записи…");
      lockActions('<button class="btn btn-ghost" disabled>Подождите…</button>');
      let res = null;
      try {
        res = await createLock(LOCK.pending, answer, question);
      } catch (e) {
        LOCK.busy = false;
        lockErr("Не удалось: " + (e && e.message ? e.message : e));
        lockActions('<button class="btn btn-ghost" data-lock-act="cancel">Закрыть</button>');
        return;
      }
      LOCK.busy = false;
      closeLockPopup();
      lockUnlocked = true; // текущая сессия уже открыта
      toast("🔒 Блокировка включена — зашифровано записей: " + res.n);
      return;
    }
    if (act === "change_done" || act === "recpin_done") {
      if (v !== LOCK.pending) { lockErr("Пины не совпадают — попробуйте ещё раз"); pinEl.value = ""; pinEl.focus(); return; }
      LOCK.pending = v;
      const q0 = await lockQuestion();
      lockAskQA("change_qa_done", { title: "Секретный вопрос", question: q0 || SECRET_QUESTIONS[0], keepQuestion: !!q0 });
      return;
    }
    if (act === "change_qa_done") {
      const answer = ($("lock-pop-answer").value || "").trim();
      $("lock-pop-answer").value = "";               // п.3: сразу очищаем поле
      if (normAnswer(answer).length < 2) { lockErr("Напишите ответ (минимум 2 символа)"); return; }
      const question = lockQaQuestionValue();
      if (!question) { lockErr("Выберите готовый вопрос или напишите свой (4–100 символов)"); return; }
      LOCK.qa.question = question;
      LOCK.busy = true;
      lockErr("Обновляем защиту…");
      lockActions('<button class="btn btn-ghost" disabled>Подождите…</button>');
      let code = null;
      try {
        code = await setNewPin(LOCK.pending, answer, question);
      } catch (e) {
        LOCK.busy = false;
        lockErr("Не удалось: " + (e && e.message ? e.message : e));
        lockActions('<button class="btn btn-ghost" data-lock-act="cancel">Закрыть</button>');
        return;
      }
      LOCK.busy = false;
      LOCK.pending = null;
      closeLockPopup();
      lockUnlocked = true;
      toast("🔒 Пин изменён, секретный вопрос и ответ обновлены");
      return;
    }
    if (act === "create_done" || act === "change_done") {
      if (v !== LOCK.pending) { lockErr("Пины не совпадают — попробуйте ещё раз"); pinEl.value = ""; pinEl.focus(); return; }
      const isCreate = act === "create_done";
      if (!CryptoBox.cryptoAvailable()) {
        lockErr("На этом устройстве недоступно шифрование — блокировка не включена");
        return;
      }
      lockErr(isCreate ? "Шифруем записи…" : "Перешифровываем записи…");
      lockActions('<button class="btn btn-ghost" disabled>Подождите…</button>');
      let n = 0;
      try {
        const iterations = CryptoBox.PBKDF2_ITERATIONS;
        // соль КЛЮЧА отдельная от соли пин-хеша (иначе хеш = ключ)
        const keySalt = b64FromBytes(randSaltBytes());
        const key = await CryptoBox.deriveKey(v, keySalt, iterations);
        const keycheck = await CryptoBox.makeKeycheck(key);
        const cryptRec = { v: 1, alg: "AES-GCM-256", kdf: "PBKDF2-SHA256", iterations: iterations, salt: keySalt, keycheck: keycheck };
        const pinSalt = b64FromBytes(randSaltBytes());
        const pinRec = { salt: pinSalt, hash: await lockHash(v, pinSalt) };
        const bioEl = $("lock-bio-check");
        const bioOn = bioSupported() && !!(bioEl && bioEl.checked);
        const bioPair = ["lock_biometry", bioOn ? 1 : undefined];
        if (isCreate) {
          const sealed = await Entries.buildSealed(key);
          n = await Entries.commit(sealed, [["lock_crypto", cryptRec], ["lock_pin", pinRec], bioPair]);
        } else {
          const resealed = await Entries.buildRekeyed(sessionKey, key);
          n = await Entries.commit(resealed, [["lock_crypto", cryptRec], ["lock_pin", pinRec]]);
        }
        sessionKey = key;
        Entries.setKey(key);
      } catch (e) {
        lockErr("Не удалось: " + (e && e.message ? e.message : e));
        lockActions('<button class="btn btn-ghost" data-lock-act="cancel">Закрыть</button>');
        return;
      }
      LOCK.pending = null;
      closeLockPopup();
      lockUnlocked = true; // текущая сессия уже открыта
      toast(isCreate ? ("🔒 Блокировка включена — зашифровано записей: " + n) : "🔒 Пин изменён");
      if (isCreate) await refreshAchievementState();
      return;
    }
    if (act === "change") {
      LOCK.mode = "change";
      lockAskRender("Смена пина", "Сначала введите текущий пин", "change_cur", "cancel");
      return;
    }
    if (act === "change_cur") {
      const ok = await pinMatches(v);
      if (!ok) { lockErr("Неверный текущий пин"); pinEl.value = ""; return; }
      LOCK.pending = null;
      lockAskRender("Новый пин", "Придумайте новый пин из 4–6 цифр. Затем заново введите ответ на секретный вопрос.", "change_next", "cancel");
      return;
    }
    if (act === "disable") {
      LOCK.mode = "disable";
      LOCK.step = "disable";
      LOCK.act = "disable_do";
      lockQaHide();                                   // фикс 26.09: вопрос/ответ не висят на экране выключения
      $("lock-pop-title").textContent = "Выключить блокировку";
      $("lock-pop-text").textContent = "Введите текущий пин, чтобы снять блокировку";
      lockErr(null);
      lockPopPin(true);
      lockBioLine(false);
      lockActions(
        '<button class="btn btn-primary-violet" data-lock-act="disable_do">Выключить</button>' +
        '<button class="btn btn-ghost" data-lock-act="cancel">Отмена</button>'
      );
      return;
    }
    if (act === "disable_do") {
      const ok = await pinMatches(v);
      if (!ok) { lockErr("Неверный пин"); pinEl.value = ""; return; }
      LOCK.busy = true;
      lockErr("Расшифровываем записи…");
      lockActions('<button class="btn btn-ghost" disabled>Подождите…</button>');
      try {
        const crypt = await CryptoBox.get();
        if (crypt && sessionKey) {
          const opened = await Entries.buildOpened(sessionKey);
          await Entries.commit(opened, [["lock_crypto", undefined], ["lock_pin", undefined], ["lock_biometry", undefined]]);
        } else {
          await LockBox.clearPin();
        }
        Entries.clearKey();
        sessionKey = null;
        sessionDekRaw = null;
      } catch (e) {
        LOCK.busy = false;
        lockErr("Не удалось: " + (e && e.message ? e.message : e));
        lockActions('<button class="btn btn-ghost" data-lock-act="cancel">Закрыть</button>');
        return;
      }
      LOCK.busy = false;
      LOCK.pending = null;
      lockUnlocked = true;
      closeLockPopup();
      toast("Блокировка выключена — записи снова открыты");
      return;
    }
    // v0.53: код восстановления из менеджера (с подтверждением пина)
    if (act === "qa_done") {
      const answer = ($("lock-pop-answer").value || "").trim();
      $("lock-pop-answer").value = "";               // п.3: сразу очищаем поле
      if (normAnswer(answer).length < 2) { lockErr("Напишите ответ (минимум 2 символа)"); return; }
      if (!sessionDekRaw) { lockErr("Дневник закрыт — сначала разблокируйте"); return; }
      try {
        await setSecretQA(LOCK.qa.question, answer);
      } catch (e) {
        lockErr("Не удалось: " + (e && e.message ? e.message : e));
        return;
      }
      closeLockPopup();
      toast("❓ Секретный вопрос сохранён");
      return;
    }
    if (act === "qa" || act === "show_code" || act === "new_code") {
      // п.2: вместо кода — секретный вопрос и ответ (доступен при открытом дневнике)
      LOCK.pending = null;
      lockAskQA("qa_done");
      return;
    }
    if (act === "new_code_do") {
      if (!(await pinMatches(v))) { lockErr("Неверный пин"); pinEl.value = ""; return; }
      if (!sessionDekRaw) { lockErr("Ключ недоступен — разблокируйте дневник заново"); return; }
      LOCK.busy = true;
      lockActions('<button class="btn btn-ghost" disabled>Подождите…</button>');
      let code = null;
      try { code = await reissueCode(); } catch (e) {
        LOCK.busy = false;
        lockErr("Не удалось: " + (e && e.message ? e.message : e));
        lockActions('<button class="btn btn-ghost" data-lock-act="cancel">Закрыть</button>');
        return;
      }
      LOCK.busy = false;
      closeLockPopup();
      recShow(code, "Новый код восстановления",
        "Старый код больше не работает. Сохраните новый код отдельно от телефона.",
        () => toast("Код восстановления обновлён"));
      return;
    }
    if (act === "change_cur_skip") { return; }
  }

  // ---------------------------------------------------------------- v0.35: РЕЗЕРВНАЯ КОПИЯ
  // Экспорт/импорт JSON (все записи). В вебе — download/файл; в APK — мост exportBackupFile.
  // v0.53: при включённой блокировке файл ШИФРУЕТСЯ (AES-GCM на DEK, в файл кладутся
  // обёртки DEK пином и кодом восстановления) — открытый экспорт обесценивал бы замок.
  let backupImportRecords = null;
  let backupImportInvalid = 0; // элементы entries, отфильтрованные как некорректные
  let backupPendingEnc = null; // расшифровываемый зашифрованный файл
  let backupDecryptBusy = false; // одна проверка пароля за раз
  function backupDecryptFinish(html, cls) {
    // Release the gate before publishing a terminal status, so an immediate retry
    // after the message is shown is not silently discarded.
    backupDecryptBusy = false;
    backupStatus(html, cls);
  }

  function backupDate() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }

  function backupStatus(html, cls) {
    const el = $("backup-status");
    el.innerHTML = html;
    el.className = "modal-text" + (cls ? " " + cls : "");
  }

  function backupDefaultUi() {
    backupImportRecords = null;
    backupImportInvalid = 0;
    backupPendingEnc = null;
    $("backup-pass").hidden = true;
    $("backup-pass").value = "";
    $("backup-title").textContent = "Резервная копия";
    backupStatus("Записи хранятся только на устройстве. В APK копия сохраняется в папку «Загрузки → Тайна мыслей». Для восстановления нажмите «Восстановить из файла» и выберите JSON. В браузере место сохранения определяет браузер.");
    $("backup-actions").innerHTML =
      '<button class="btn btn-primary-violet" id="backup-do-export">Создать копию</button>' +
      '<button class="btn btn-ghost" id="backup-do-import">Восстановить из файла</button>' +
      '<button class="btn btn-ghost" id="backup-close">Закрыть</button>';
    bindBackupButtons();
  }

  function openBackup() {
    $("backup-popup").classList.remove("hidden");
    backupDefaultUi();
  }

  function closeBackup() {
    $("backup-popup").classList.add("hidden");
    backupDefaultUi();
  }

  function bindBackupButtons() {
    const ex = $("backup-do-export");
    if (ex) ex.addEventListener("click", doBackupExport);
    const im = $("backup-do-import");
    if (im) im.addEventListener("click", () => { backupStatus("Ожидаю результат выбора JSON-файла…"); $("backup-file").click(); });
    const cl = $("backup-close");
    if (cl) cl.addEventListener("click", closeBackup);
  }

  // v0.53: конверт зашифрованного бэкапа. В файл кладём обёртки DEK (пин + код),
  // keycheck и шифротекст — файл открывается пином ИЛИ кодом восстановления
  // (на любом устройстве, т.к. DEK извлекается из обёртки внутри файла).
  async function encryptBackupPayload(entries) {
    const crypt = await CryptoBox.get();
    const payload = JSON.stringify({ entries: entries });
    const enc = await CryptoBox.encryptJsonWithKey(sessionKey, payload);
    const data = {
      app: "veda-diary",
      kind: "mindlog-backup-encrypted",
      version: 1,
      exported_at: new Date().toISOString(),
      entries_count: entries.length,
      alg: "AES-GCM-256",
      kdf: "PBKDF2-SHA256",
      iterations: (crypt && crypt.iterations) || CryptoBox.PBKDF2_ITERATIONS,
      keycheck: crypt ? crypt.keycheck : null,
      iv: enc.iv,
      ct: enc.ct,
    };
    if (sessionDekRaw && crypt && crypt.wrappers && crypt.wrappers.pin) {
      data.wrappers = crypt.wrappers; // openable пином или кодом
    } else if (crypt && crypt.salt) {
      data.direct = { salt: crypt.salt, iterations: crypt.iterations }; // v1-дневник: KEK из пина
    }
    return data;
  }

  async function backupSaveFile(name, text, count, encrypted) {
    const mark = encrypted ? " 🔒 зашифрована" : "";
    // APK: ждём явного ответа нативного Android-кода. Не считаем вызов метода сохранением.
    if (window.VedaBridge && typeof window.VedaBridge.exportBackupFile === "function") {
      return await new Promise((resolve) => {
        let settled = false;
        const finish = (ok) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          window.__vedaExportCb = null;
          if (ok) {
            backupStatus('Файл сохранён: <b>' + name + '</b> (' + count + ' зап.)' + mark + '<br>Путь: <b>/storage/emulated/0/Download/Тайна мыслей/' + name + '</b>', "backup-ok");
            resolve(true);
          } else {
            backupStatus("Android не подтвердил сохранение файла. Проверьте разрешение на запись или выберите другое место.", "backup-err");
            resolve(false);
          }
        };
        const timer = setTimeout(() => finish(false), 15000);
        window.__vedaExportCb = finish;
        try { window.VedaBridge.exportBackupFile(name, text); }
        catch (e) { finish(false); }
      });
    }
    // В APK без нативного моста WebView не гарантирует запись в Downloads.
    if (location.protocol === "file:") {
      backupStatus("Сохранение недоступно: Android-мост экспорта не подключён. Файл не создан.", "backup-err");
      return false;
    }
    // Браузер: передача через системное меню либо запуск загрузки.
    const file = new File([text], name, { type: "application/json" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: "Тайна мыслей — резервная копия" });
        backupStatus("Файл передан в выбранное приложение: <b>" + name + "</b> (" + count + " зап.)" + mark, "backup-ok");
        return true;
      } catch (e) {
        if (e && e.name === "AbortError") {
          backupStatus("Сохранение отменено. Файл не создан.", "backup-err");
          return false;
        }
      }
    }
    const blob = new Blob([text], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    backupStatus("Загрузка файла запущена браузером: <b>" + name + "</b>. Проверьте папку загрузок браузера.", "backup-ok");
    return true;
  }

  /** v0.92: сборка файла копии (используется и ручным экспортом, и авто-копией). */
  async function buildBackupFile() {
    const name = "mindlog-backup-" + backupDate() + ".json";
    let entries = [];
    let text = "";
    let encrypted = false;
    try {
      // Read both the raw IndexedDB rows and the opened records. A backup must
      // never silently serialize an empty list when the diary has no readable
      // records (or when the decrypted view does not match the stored row count).
      const rawEntries = await Entries.rawAll();
      entries = await Entries.all();
      if (!entries.length) {
        throw new Error("Пустая резервная копия не создана: в дневнике нет доступных записей.");
      }
      if (rawEntries.length !== entries.length) {
        throw new Error("Резервная копия отменена: прочитано записей " + entries.length +
          " из " + rawEntries.length + ". Исходные данные не изменены.");
      }
      encrypted = await CryptoBox.has();
      if (encrypted) {
        if (!sessionKey) throw new Error("дневник заблокирован");
        text = JSON.stringify(await encryptBackupPayload(entries), null, 1);
      } else {
        text = JSON.stringify({
          app: "veda-diary", kind: "mindlog-backup", version: 1,
          exported_at: new Date().toISOString(), entries: entries,
        }, null, 1);
      }
    } catch (e) {
      backupStatus("Не удалось создать копию: " + (e && e.message ? e.message : e), "backup-err");
      return null;
    }
    return { name: name, text: text, count: entries.length, encrypted: encrypted };
  }

  async function doBackupExport() {
    const built = await buildBackupFile();
    if (!built) return;
    const saved = await backupSaveFile(built.name, built.text, built.count, built.encrypted);
    if (!saved) return;
    // Отмечаем дату только после подтверждённой передачи/сохранения.
    await Settings.set("backup_last_at", Date.now());
    const st = $("set-backup-last");
    if (st) st.textContent = backupLastLabel(Date.now());
    await refreshAchievementState();
  }

  // Поддерживаем текущий формат v1 и legacy-файлы без version (включая старый raw array).
  // Не пытаемся «на глаз» импортировать неизвестные будущие версии или чужие приложения.
  function backupFormatError(data) {
    if (Array.isArray(data)) return "";
    if (!data || typeof data !== "object") return "Некорректная структура файла резервной копии.";
    if (data.app && data.app !== "veda-diary") return "Файл создан другим приложением — импорт отменён.";
    const kind = data.kind || "";
    if (kind && kind !== "mindlog-backup" && kind !== "mindlog-backup-encrypted") {
      return "Неизвестный формат резервной копии.";
    }
    if (data.version !== undefined && data.version !== null && data.version !== 1) {
      return "Версия резервной копии " + String(data.version) + " не поддерживается. Обновите приложение или выберите копию версии 1.";
    }
    if (kind === "mindlog-backup-encrypted") {
      if (data.alg !== "AES-GCM-256") return "Неизвестный алгоритм шифрования резервной копии.";
      if (typeof data.iv !== "string" || typeof data.ct !== "string") return "Зашифрованная копия повреждена: отсутствуют данные шифрования.";
      if (!data.wrappers && !data.direct) return "В зашифрованной копии отсутствует способ восстановления ключа.";
    }
    return "";
  }

  // Диагностика неизвестной структуры: показываем только имена полей и количество элементов,
  // никогда не читаем и не выводим пользовательский текст записей.
  function backupStructureHint(data) {
    const safeKeys = (value) => {
      if (!value || typeof value !== "object" || Array.isArray(value)) return [];
      return Object.keys(value).slice(0, 20).map((key) =>
        String(key).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]))
      );
    };
    if (Array.isArray(data)) {
      const first = data.find((item) => item && typeof item === "object" && !Array.isArray(item));
      return "Корень: массив (" + data.length + ")." +
        (first ? " Поля первой записи: " + (safeKeys(first).join(", ") || "нет") + "." : " Объекты записей не найдены.");
    }
    const rootKeys = safeKeys(data);
    const arrays = rootKeys.filter((key) => Array.isArray(data[key])).map((key) =>
      key + ": " + data[key].length
    );
    const candidate = Array.isArray(data.entries) ? data.entries :
      rootKeys.map((key) => data[key]).find((value) => Array.isArray(value));
    const first = candidate && candidate.find((item) => item && typeof item === "object" && !Array.isArray(item));
    return "Поля корня: " + (rootKeys.join(", ") || "нет") + "." +
      (arrays.length ? " Массивы: " + arrays.join("; ") + "." : " Массивы верхнего уровня не найдены.") +
      (first ? " Поля первого элемента массива: " + (safeKeys(first).join(", ") || "нет") + "." : "");
  }

  function backupValidate(data) {
    const formatError = backupFormatError(data);
    if (formatError) return { entries: [], error: formatError };
    if (Array.isArray(data)) {
      const entries = data.filter((e) => e && typeof e === "object" && (typeof e.text === "string" || Array.isArray(e.blocks)));
      return { entries: entries, invalid: data.length - entries.length, sourceVersion: 0 };
    }
    if (!Array.isArray(data.entries)) return null;
    const entries = data.entries.filter((e) => e && typeof e === "object" && (typeof e.text === "string" || Array.isArray(e.blocks)));
    return { entries: entries, invalid: data.entries.length - entries.length, sourceVersion: data.version === undefined ? 0 : data.version };
  }

  function readFileAsText(file) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result || ""));
      fr.onerror = () => reject(fr.error || new Error("read error"));
      fr.readAsText(file);
    });
  }

  function backupShowRestore(n, invalid) {
    $("backup-title").textContent = "Восстановление";
    backupStatus("Корректных записей: <b>" + n + "</b>." +
      (invalid ? " Некорректных элементов пропущено: <b>" + invalid + "</b>." : "") +
      " Как восстановить?");
    $("backup-actions").innerHTML =
      '<button class="btn btn-primary-violet" data-backup-act="merge">Дополнить</button>' +
      '<button class="btn btn-ghost" data-backup-act="replace">Заменить всё</button>' +
      '<button class="btn btn-ghost" data-backup-act="cancel">Отмена</button>';
    bindBackupButtons();
  }

  async function onBackupFile(file) {
    try {
      const text = await readFileAsText(file);
      const data = JSON.parse(text);
      const formatError = backupFormatError(data);
      if (formatError) {
        backupStatus(formatError, "backup-err");
        return;
      }
      // v0.53: зашифрованный конверт → нужен пин/код
      if (data && data.kind === "mindlog-backup-encrypted") {
        backupPendingEnc = data;
        backupImportRecords = null;
        $("backup-title").textContent = "Зашифрованная копия";
        backupStatus("Файл зашифрован. Введите <b>пин</b> (тот, что был при создании копии) или <b>ответ на секретный вопрос</b>.");
        const pass = $("backup-pass");
        pass.hidden = false;
        pass.value = "";
        $("backup-actions").innerHTML =
          '<button class="btn btn-primary-violet" data-backup-act="decrypt">Расшифровать</button>' +
          '<button class="btn btn-ghost" data-backup-act="cancel">Отмена</button>';
        bindBackupButtons();
        setTimeout(() => { try { pass.focus(); } catch (e) { /* ignore */ } }, 140);
        return;
      }
      const clean = backupValidate(data);
      if (clean && clean.error) {
        backupStatus(clean.error, "backup-err");
        return;
      }
      if (!clean || !clean.entries.length) {
        backupStatus("Записи не распознаны. " + backupStructureHint(data) +
          " Пришлите эту информацию вместе с обезличенным JSON — текст записей не нужен.", "backup-err");
        return;
      }
      backupImportRecords = clean.entries;
      backupImportInvalid = clean.invalid || 0;
      backupShowRestore(clean.entries.length, backupImportInvalid);
    } catch (e) {
      backupStatus("Не удалось прочитать файл: " + (e && e.message ? e.message : e), "backup-err");
    }
  }

  // v0.53: расшифровка зашифрованного бэкапа (обёртки DEK пином и кодом в самом файле).
  // Ошибочные PIN/ответ/legacy-код используют тот же persisted limiter, что и экран блокировки.
  async function backupDecrypt() {
    if (backupDecryptBusy) return;
    backupDecryptBusy = true;
    try {
      const data = backupPendingEnc;
      if (!data) { backupDefaultUi(); return; }
      const pass = ($("backup-pass").value || "").trim();
      if (!pass) { backupDecryptFinish("Введите пин или ответ на секретный вопрос.", "backup-err"); return; }
      if (!CryptoBox.cryptoAvailable()) {
        backupDecryptFinish("На этом устройстве недоступна расшифровка (нет WebCrypto).", "backup-err");
        return;
      }
      let attemptState;
      try {
        attemptState = await lockAttemptState();
      } catch (e) {
        backupDecryptFinish("Не удалось проверить попытку входа. Повторите позже.", "backup-err");
        return;
      }
      const remaining = lockAttemptRemainingSeconds(attemptState);
      if (remaining) {
        backupDecryptFinish("Слишком много попыток. Повторите через " + remaining + " сек.", "backup-err");
        return;
      }
      backupStatus("Расшифровываем…");
      let key = null;
      let credentialVerified = false;
      try {
        if (data.wrappers) {
          let raw = await CryptoBox.unwrapDek(data.wrappers.pin, pass);
          // Обёртка rec — ответ на секретный вопрос; сохраняем legacy-поддержку кода восстановления.
          if (!raw) raw = await CryptoBox.unwrapDek(data.wrappers.rec, normAnswer(pass));
          if (!raw) raw = await CryptoBox.unwrapDek(data.wrappers.rec, CryptoBox.normalizeRecoveryCode(pass));
          if (raw) {
            credentialVerified = true;
            key = await CryptoBox.dekKeyFromRaw(raw);
          }
        } else if (data.direct) {
          key = await CryptoBox.deriveKey(pass, data.direct.salt, data.direct.iterations);
        }
      } catch (e) { key = null; }
      if (key && data.keycheck) {
        if (await CryptoBox.checkKey(key, data.keycheck)) credentialVerified = true;
        else key = null;
      }
      if (!key) {
        if (!credentialVerified) {
          let wait;
          try {
            wait = await lockAttemptFailed();
          } catch (e) {
            backupDecryptFinish("Не удалось сохранить попытку проверки. Повторите позже.", "backup-err");
            return;
          }
          backupDecryptFinish("Не подошёл пин/код — файл не расшифрован." +
            (wait ? " Повторите через " + wait + " сек." : ""), "backup-err");
        } else {
          backupDecryptFinish("Файл повреждён или ключ не тот.", "backup-err");
        }
        return;
      }
      let obj = null;
      try {
        obj = await CryptoBox.decryptJsonWithKey(key, data.iv, data.ct);
      } catch (e) {
        // A wrapper that authenticated successfully proves the credential was correct;
        // a subsequent ciphertext error is corruption, not another password attempt.
        if (!credentialVerified) {
          let wait;
          try { wait = await lockAttemptFailed(); }
          catch (storageError) {
            backupDecryptFinish("Не удалось сохранить попытку проверки. Повторите позже.", "backup-err");
            return;
          }
          backupDecryptFinish("Не подошёл пин/код — файл не расшифрован." +
            (wait ? " Повторите через " + wait + " сек." : ""), "backup-err");
        } else {
          backupDecryptFinish("Файл повреждён или ключ не тот.", "backup-err");
        }
        return;
      }
      const clean = backupValidate(obj);
      if (clean && clean.error) {
        backupDecryptFinish(clean.error, "backup-err");
        return;
      }
      if (!clean || !clean.entries.length) {
        backupDecryptFinish("В расшифрованном файле нет записей.", "backup-err");
        return;
      }
      // A failure in another tab may have started cooldown while PBKDF2/decryption
      // was running. Complete against the original revision before accepting import.
      let completed;
      try {
        completed = await lockAttemptSucceeded(attemptState.revision);
      } catch (e) {
        backupDecryptFinish("Не удалось подтвердить попытку входа. Повторите позже.", "backup-err");
        return;
      }
      if (!completed.ok) {
        backupDecryptFinish(concurrentLockAttemptMessage(completed), "backup-err");
        return;
      }
      backupPendingEnc = null;
      $("backup-pass").hidden = true;
      $("backup-pass").value = "";
      backupImportRecords = clean.entries;
      backupImportInvalid = clean.invalid || 0;
      backupDecryptBusy = false;
      backupShowRestore(clean.entries.length, backupImportInvalid);
    } finally {
      backupDecryptBusy = false;
    }
  }

  async function backupApplyMerge(records) {
    const current = await Entries.all();
    const have = new Set(current.map((e) => Number(e.id)));
    const toAdd = [];
    let skipped = 0;
    records.forEach((r) => {
      const rec = Object.assign({}, r);
      if (rec.id !== undefined && rec.id !== null) {
        const id = Number(rec.id);
        // Проверяем также уже принятые записи из самого backup, а не только
        // исходную локальную базу: один ID не должен дважды попасть в toAdd.
        if (have.has(id)) { skipped++; return; }
        have.add(id);
      } else {
        delete rec.id; // новый авто-id
      }
      toAdd.push(rec);
    });
    if (toAdd.length) await Entries.saveMany(toAdd);
    return { added: toAdd.length, skipped: skipped };
  }

  async function backupAct(act) {
    if (act === "done") { closeBackup(); return; }
    if (act === "cancel") { backupDefaultUi(); return; }
    if (act === "decrypt") { await backupDecrypt(); return; }
    const records = backupImportRecords;
    if (!records) return;
    if (act === "merge") {
      const res = await backupApplyMerge(records);
      $("backup-title").textContent = "Готово";
      backupStatus("Добавлено записей: <b>" + res.added + "</b>." +
        (res.skipped ? " Дубликатов пропущено: <b>" + res.skipped + "</b>." : "") +
        (backupImportInvalid ? " Некорректных элементов пропущено: <b>" + backupImportInvalid + "</b>." : ""), "backup-ok");
    } else if (act === "replace") {
      // Не очищаем старые записи отдельной транзакцией: replaceAll сначала
      // подготавливает весь набор, затем атомарно заменяет entries в IndexedDB.
      try {
        const restored = await Entries.replaceAll(records);
        $("backup-title").textContent = "Готово";
        backupStatus("Восстановлено записей: <b>" + restored + "</b>." +
          (backupImportInvalid ? " Некорректных элементов пропущено: <b>" + backupImportInvalid + "</b>." : "") +
          " Лента обновлена.", "backup-ok");
      } catch (e) {
        backupStatus("Не удалось восстановить записи. Исходные данные сохранены. " +
          (e && e.message ? e.message : "Проверьте файл и свободное место."), "backup-err");
        return;
      }
    }
    $("backup-actions").innerHTML = '<button class="btn btn-primary-violet" data-backup-act="done">Готово</button>';
    bindBackupButtons();
    await refreshAfterImport();
  }

  async function refreshAfterImport() {
    if (!document.getElementById("screen-main").classList.contains("hidden")) {
      renderFeed();
      renderStreak();
    }
    await refreshAchievementState();
  }

  /** п.6 (v0.62): единый вход в «Темы» — из бокового меню и из «Моё» (один экран, одно поведение) */
  function openThemesScreen() {
    const c = window.MindLogContent;
    if (c && typeof c.openThemes === "function") { c.openThemes(); applyLangUi(); return; }
    toggleTheme();
    applyLangUi();
  }

  // ---------------------------------------------------------------- заход 41б (v0.65): полоса редактирования текста
  /** Их `text_select_layout` (56dp): шрифт, размер/стили, Ж/К/Ч, выравнивание, интервал, списки,
   *  цвет текста и цвет фона/выделения (с «прозрачным»), сброс. Применяется к ВЫДЕЛЕНИЮ. */
  const TT_COLORS = ["#e5484d", "#f97316", "#facc15", "#22c55e", "#14b8a6", "#3b82f6", "#8b5cf6", "#ec4899", "#111827", "#ffffff"];
  const TT_FONTS = ['Roboto', 'Georgia', 'Merriweather', 'Pacifico', 'Lobster', 'Amatic Regular', 'Cardo', 'Manrope Semibold', 'Amiri', 'Reem Kufi'];
  const TT_LH = ["1", "1.25", "1.5", "2"];
  const TT = { mode: "color", lh: "1", font: "Roboto" };

  const SANITIZE_TAGS = ["B", "STRONG", "I", "EM", "U", "S", "SPAN", "DIV", "BR", "P", "H1", "H2", "UL", "OL", "LI", "IMG"];
  const SANITIZE_STYLE = ["color", "background-color", "font-family", "font-size", "line-height", "text-align", "font-weight", "font-style", "text-decoration"];

  /** Очистка HTML редактора перед сохранением/восстановлением (только наши теги и стили). */
  function sanitizeEditorHtml(html) {
    const box = document.createElement("div");
    box.innerHTML = String(html || "");
    const walk = (node) => {
      [...node.childNodes].forEach((ch) => {
        if (ch.nodeType === 3) return;
        if (ch.nodeType !== 1) { ch.remove(); return; }
        if (!SANITIZE_TAGS.includes(ch.tagName)) {
          // неразрешённый тег — заменяем его содержимым
          const frag = document.createDocumentFragment();
          while (ch.firstChild) frag.appendChild(ch.firstChild);
          ch.replaceWith(frag);
          walk(node);
          return;
        }
        [...ch.attributes].forEach((a) => {
          const n = a.name.toLowerCase();
          const keepStyle = n === "style";
          const keepImg = ch.tagName === "IMG" && (n === "src" || n === "class" || n === "alt"
            // v0.83: ссылка на стикер должна пережить сохранение/восстановление
            || n === "data-content-sticker" || n === "data-pack" || n === "data-sid");
          // v0.84: медиа-блоки (пузырь голоса) помечены contenteditable=false —
          // без этого после переоткрытия записи пузырь можно было «стереть по символу»
          const keepCe = n === "contenteditable";
          if (!keepStyle && !keepImg && !keepCe) { ch.removeAttribute(a.name); return; }
          if (keepStyle) {
            const ok = [];
            a.value.split(";").forEach((pair) => {
              const k = pair.split(":")[0].trim().toLowerCase();
              if (SANITIZE_STYLE.includes(k)) ok.push(pair.trim());
            });
            if (ok.length) ch.setAttribute("style", ok.join("; ")); else ch.removeAttribute("style");
          }
          if (ch.tagName === "IMG" && n === "class") {
            const cls = ch.className.split(" ").filter((c) => c === "inline-photo" || c === "inline-drawing" || c === "content-sticker");
            ch.className = cls.join(" ");
            if (!ch.className) ch.removeAttribute("class");
          }
        });
        walk(ch);
      });
    };
    walk(box);
    return box.innerHTML;
  }

  /** обёртка выделения (для свойств, которых нет в execCommand: шрифт, интервал) */
  function wrapSelection(styleObj) {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return false;
    const r = sel.getRangeAt(0);
    if (r.collapsed) return false;
    const span = document.createElement("span");
    Object.keys(styleObj).forEach((k) => { span.style[k] = styleObj[k]; });
    try {
      span.appendChild(r.extractContents());
      r.insertNode(span);
      sel.removeAllRanges();
      const nr = document.createRange();
      nr.selectNodeContents(span);
      sel.addRange(nr);
    } catch (e) { return false; }
    return true;
  }

  /** абзацы, попавшие в выделение (для интервала/выравнивания) */
  function selectedBlocks() {
    const ed = $("entry-editor");
    const sel = window.getSelection();
    const out = [];
    if (!sel || !sel.rangeCount || !ed) return out;
    const r = sel.getRangeAt(0);
    [...ed.children].forEach((ch) => { if (r.intersectsNode(ch)) out.push(ch); });
    if (!out.length && r.collapsed) {
      let n = sel.anchorNode;
      while (n && n.parentNode !== ed) n = n.parentNode;
      if (n && n.nodeType === 1) out.push(n);
    }
    return out;
  }

  function ttExec(cmd, val) {
    const ed = $("entry-editor");
    if (!ed) return;
    try { document.execCommand("styleWithCSS", false, true); } catch (e) { /* ignore */ }
    try { ed.focus(); } catch (e) { /* ignore */ }
    document.execCommand(cmd, false, val === undefined ? null : val);
    ttSyncActive();
  }

  function ttSyncActive() {
    [["tt-bold", "bold"], ["tt-italic", "italic"], ["tt-underline", "underline"],
     ["tt-ul", "insertUnorderedList"], ["tt-ol", "insertOrderedList"]].forEach(([id, cmd]) => {
      const b = $(id); if (!b) return;
      let on = false;
      try { on = document.queryCommandState(cmd); } catch (e) { on = false; }
      b.classList.toggle("active", !!on);
    });
    const lh = $("tt-line"); if (lh) lh.textContent = "↕ " + TT.lh;
  }

  function ttApplyLineHeight() {
    const i = TT_LH.indexOf(TT.lh);
    TT.lh = TT_LH[(i + 1) % TT_LH.length];
    selectedBlocks().forEach((el) => { el.style.lineHeight = TT.lh; });
    ttSyncActive();
  }

  function ttOpenColorPop(mode) {
    TT.mode = mode;
    const pop = $("tt-pop");
    if (!pop) return;
    $("tt-pop-title").textContent = mode === "bg" ? "Цвет фона/выделения" : "Цвет текста";
    const box = $("tt-swatches");
    box.innerHTML = "";
    TT_COLORS.forEach((c) => {
      const b = document.createElement("button");
      b.className = "tt-sw";
      b.style.background = c;
      b.dataset.color = c;
      b.title = c;
      b.addEventListener("mousedown", (ev) => ev.preventDefault());
      b.addEventListener("click", () => { applyColor(c); });
      box.appendChild(b);
    });
    const tr = document.createElement("button");
    tr.className = "tt-sw tr";
    tr.title = "Прозрачный";
    tr.addEventListener("click", () => applyColor("transparent"));
    box.appendChild(tr);
    $("tt-font-pop").classList.add("hidden");
    pop.classList.remove("hidden");
  }

  function applyColor(color) {
    if (TT.mode === "bg") {
      if (color === "transparent") {
        selectedBlocks().forEach((el) => { el.style.backgroundColor = "transparent"; });
        document.execCommand("hiliteColor", false, "transparent");
      } else {
        ttExec("hiliteColor", color);
      }
    } else {
      ttExec("foreColor", color);
    }
    $("tt-pop").classList.add("hidden");
    ttSyncActive();
  }

  function ttOpenFontPop() {
    const pop = $("tt-font-pop");
    if (!pop) return;
    const box = $("tt-fonts");
    box.innerHTML = "";
    TT_FONTS.forEach((f) => {
      const b = document.createElement("button");
      b.className = "tt-font" + (f === TT.font ? " active" : "");
      b.style.fontFamily = f;
      b.textContent = f;
      b.addEventListener("mousedown", (ev) => ev.preventDefault());
      b.addEventListener("click", () => {
        TT.font = f;
        if (!wrapSelection({ fontFamily: f })) { const ed = $("entry-editor"); if (ed) ed.style.fontFamily = f; }
        pop.classList.add("hidden");
      });
      box.appendChild(b);
    });
    $("tt-pop").classList.add("hidden");
    pop.classList.remove("hidden");
  }

  function initTextTools() {
    const bar = $("text-tools"); const ed = $("entry-editor");
    if (!bar || !ed) return;
    const show = () => bar.classList.remove("hidden");
    const hide = () => { bar.classList.add("hidden"); $("tt-pop").classList.add("hidden"); $("tt-font-pop").classList.add("hidden"); };
    ed.addEventListener("focus", show);
    ed.addEventListener("keyup", () => { show(); ttSyncActive(); });
    ed.addEventListener("mouseup", () => { show(); ttSyncActive(); });
    document.addEventListener("selectionchange", () => { if (document.activeElement === ed) ttSyncActive(); });
    // клики по полосе не должны снимать выделение
    bar.addEventListener("mousedown", (ev) => ev.preventDefault());
    const acts = {
      "tt-bold": () => ttExec("bold"), "tt-italic": () => ttExec("italic"), "tt-underline": () => ttExec("underline"),
      "tt-left": () => ttExec("justifyLeft"), "tt-center": () => ttExec("justifyCenter"), "tt-right": () => ttExec("justifyRight"),
      "tt-ul": () => ttExec("insertUnorderedList"), "tt-ol": () => ttExec("insertOrderedList"),
      "tt-h1": () => ttExec("formatBlock", "H1"), "tt-h2": () => ttExec("formatBlock", "H2"),
      "tt-clear": () => { ttExec("removeFormat"); selectedBlocks().forEach((el) => { el.removeAttribute("style"); }); },
      "tt-line": () => ttApplyLineHeight(),
      "tt-color": () => ttOpenColorPop("color"),
      "tt-bg": () => ttOpenColorPop("bg"),
      "tt-font": () => ttOpenFontPop(),
    };
    Object.keys(acts).forEach((id) => { const b = $(id); if (b) b.addEventListener("click", acts[id]); });
    setTimeout(() => { try { document.execCommand("styleWithCSS", false, true); } catch (e) { /* ignore */ } }, 500);
  }

  // ---------------------------------------------------------------- заход 41: графический ключ (их «ключ»)
  /** Протяжка по 3×3: возвращает последовательность вида "0-1-2-5-8". */
  function initPatternGrid(gridEl, onDone, hintEl) {
    if (!gridEl) return;
    gridEl.innerHTML = "";
    for (let i = 0; i < 9; i++) { const d = document.createElement("i"); d.dataset.i = String(i); gridEl.appendChild(d); }
    let seq = []; let dragging = false;
    const idxAt = (ev) => {
      const r = gridEl.getBoundingClientRect();
      const x = ev.clientX - r.left, y = ev.clientY - r.top;
      const col = Math.floor(x / (r.width / 3)), row = Math.floor(y / (r.height / 3));
      if (col < 0 || col > 2 || row < 0 || row > 2) return null;
      return row * 3 + col;
    };
    const reset = () => { seq = []; [...gridEl.children].forEach((c) => c.classList.remove("on")); };
    const add = (i) => { if (i === null || seq.indexOf(i) >= 0) return; seq.push(i); const d = gridEl.children[i]; if (d) d.classList.add("on"); };
    gridEl.addEventListener("pointerdown", (ev) => { ev.preventDefault(); reset(); dragging = true; add(idxAt(ev)); try { gridEl.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ } });
    gridEl.addEventListener("pointermove", (ev) => { if (dragging) add(idxAt(ev)); });
    const finish = () => {
      if (!dragging) return;
      dragging = false;
      const out = seq.slice();
      if (hintEl) hintEl.textContent = out.length ? (out.length + " точек") : "Проведите линию по точкам";
      setTimeout(reset, 320);
      if (out.length) onDone(out);
    };
    gridEl.addEventListener("pointerup", finish);
    gridEl.addEventListener("pointercancel", finish);
  }

  // ---------------------------------------------------------------- v0.63: нижняя панель редактора + панель стикеров
  /** Их `editor_media_action_list`: один ряд кнопок, 60dp, 3-я — звёздочка = СТИКЕРЫ. */
  const TOOL_ACTIONS = [
    ["btn-tp-bg", "bg"], ["btn-tp-emoji", "emoji"], ["btn-tp-sticker", "sticker"], ["btn-photo", "photo"],
    ["btn-tp-font", "font"], ["btn-tp-list", "list"], ["btn-tp-tag", "tag"], ["btn-tp-file", "file"],
    ["btn-voice", "voice"], ["btn-draw", "draw"], ["btn-tp-eye", "eye"],
  ];

  function markTool(id) {
    document.querySelectorAll("#media-actions .tool-btn").forEach((b) => b.classList.toggle("active", b.id === id));
  }

  function insertTextAtCursor(txt) {
    const ed = $("entry-editor");
    if (!ed) return;
    try { ed.focus(); } catch (e) { /* ignore */ }
    const sel = window.getSelection();
    const r = document.createRange();
    if (sel && sel.rangeCount && ed.contains(sel.getRangeAt(0).startContainer)) {
      r.setStart(sel.getRangeAt(0).endContainer, sel.getRangeAt(0).endOffset);
    } else {
      r.selectNodeContents(ed); r.collapse(false);
    }
    const node = document.createTextNode(txt);
    r.insertNode(node);
    r.setStartAfter(node); r.collapse(true);
    if (sel) { sel.removeAllRanges(); sel.addRange(r); }
  }

  function openEditorTools(act) {
    const C = window.MindLogContent;
    if (act === "sticker") { openStickerPanel(); return; }
    if (act === "emoji") { openMoodPopup(); return; }
    if (act === "bg") { closeStickerPanel(); if (C && C.showTab) { C.openThemes(); C.showTab("backgrounds"); } return; }
    if (act === "font") { closeStickerPanel(); if (C && C.showTab) { C.openThemes(); C.showTab("fonts"); } return; }
    if (act === "list") { insertTextAtCursor("1. "); return; }
    if (act === "tag") { openTagPick(); return; }   // v0.86 (п.4): теги записи (поле tags:[])
    if (act === "file") { pickEditorPhoto(); return; }
    if (act === "eye") {
      const on = !document.body.classList.contains("eye-care");
      document.body.classList.toggle("eye-care", on);
      Settings.set("eye_care", on ? 1 : 0).catch(() => { /* ignore */ });
      return;
    }
    if (act === "photo") { pickEditorPhoto(); return; }
  }

  // ---- панель стикеров (их action_sticker_layout) ----
  let spPackId = null;
  function closeStickerPanel() { const p = $("sticker-panel"); if (p) p.classList.add("hidden"); }
  function toggleStickerPanel() { const p = $("sticker-panel"); if (p && !p.classList.contains("hidden")) closeStickerPanel(); else openStickerPanel(); }

  /** Правка Алексея 19:18: третья кнопка (✨ звёздочка) открывает панель со СКАЧАННЫМИ паками.
   *  v0.83 (ТЗ 28.09, п.4): НАШИ встроенные паки (emotion/pixel, есть в APK) показываются
   *  СРАЗУ — без шага «скачать» (иначе панель была пустой: «Стикеры не загружены»).
   *  Премиум без загрузки — замок/PRO. Картинки берём через MindLogContent.stickerAsset
   *  (сначала встроенный data-URI — в APK не зависит от file://-путей, п.4). */
  async function openStickerPanel(preselectId) {
    const panel = $("sticker-panel");
    if (!panel) return;
    panel.classList.remove("hidden");
    const LC = window.MindLogContent;
    const app = LC && LC._app;
    const cat = app && app.engine && app.engine.catalogs && app.engine.catalogs.stickers;
    const packsEl = $("sp-packs"); const grid = $("sp-grid");
    if (!cat) { grid.innerHTML = '<div class="hint">Стикеры недоступны</div>'; return; }
    /** пак есть в самом приложении (base.stickerPacks) — доступен без загрузки */
    const inBase = (id) => {
      if (LC && typeof LC.stickerPackInBase === "function") { try { return LC.stickerPackInBase(id); } catch (e) { /* ignore */ } }
      const b = app && app.baseCatalog;
      return !!b && ((b.base && b.base.stickerPacks) || []).indexOf(id) >= 0;
    };
    let downloaded = await Settings.get("downloaded_packs");
    if (!downloaded) downloaded = await Settings.get("dl_packs");
    const dl = new Set(Array.isArray(downloaded) ? downloaded : []);
    const seen = new Set(); const all = [];
    for (const g of cat.showList) for (const pack of g.elements) { if (!seen.has(pack.identify)) { seen.add(pack.identify); all.push(pack); } }
    const packs = all.filter((p) => dl.has(p.identify) || inBase(p.identify));
    if (!packs.length) {
      packsEl.innerHTML = "";
      grid.innerHTML = "";
      const box = document.createElement("div");
      box.className = "sp-empty";
      box.innerHTML = '<div class="sp-empty-t">Стикеры не загружены</div>' +
        '<div class="sp-empty-s">Скачайте пак в магазине кнопкой «⤓» — он появится здесь и в «Моих стикерах».</div>';
      const go = document.createElement("button");
      go.className = "btn btn-primary-violet";
      go.id = "sp-go-mall";
      go.textContent = "В магазин стикеров";
      go.addEventListener("click", () => { closeStickerPanel(); const C = window.MindLogContent; if (C && C.openStickers) C.openStickers(); });
      box.appendChild(go);
      grid.appendChild(box);
      return;
    }
    if (preselectId && packs.some((p) => p.identify === preselectId)) spPackId = preselectId;
    if (!spPackId || !packs.some((p) => p.identify === spPackId)) spPackId = packs[0].identify;
    packsEl.innerHTML = "";
    packs.forEach((pack) => {
      const label = cat.resolveLabel(pack.raw.packLabel) || pack.identify;
      const b = document.createElement("button");
      b.className = "sp-pack" + (pack.identify === spPackId ? " active" : "");
      b.dataset.packId = pack.identify;
      b.textContent = label;
      b.addEventListener("click", () => { spPackId = pack.identify; openStickerPanel(); });
      packsEl.appendChild(b);
    });
    const pack = packs.find((p) => p.identify === spPackId);
    grid.innerHTML = "";
    (pack.raw.stickers || ["001"]).slice(0, 60).forEach((sid) => {
      const img = document.createElement("img");
      img.className = "sp-st";
      img.alt = sid;
      img.src = app.assets.placeholder(String(sid), { w: 64, h: 64 });
      img.addEventListener("click", async () => { await window.MindLogContent.insertSticker(pack.identify, sid); });
      grid.appendChild(img);
      // v0.83: сначала встроенный data-URI пака (в APK работает всегда), затем файл/сеть
      const load = (LC && typeof LC.stickerAsset === "function")
        ? LC.stickerAsset(pack.identify, sid)
        : app.loader.remoteAsset(`assets/stickers/${pack.identify}/${sid}.webp`);
      Promise.resolve(load).then((u) => { if (u) img.src = u; }).catch(() => { /* плейсхолдер */ });
    });
  }

  window.addEventListener("mindlog-packs-changed", () => { const p = $("sticker-panel"); if (p && !p.classList.contains("hidden")) openStickerPanel(); });

  // v0.83: мост для контент-движка — со СТРАНИЦЫ ПАКА можно открыть редактор с панелью
  window.MindLogEditor = window.MindLogEditor || {};
  window.MindLogEditor.openStickerPanel = openStickerPanel;

  function initEditorTools() {
    document.querySelectorAll("#media-actions .tool-btn").forEach((btn) => {
      const act = (TOOL_ACTIONS.find(([id]) => id === btn.id) || [null, null])[1];
      if (!act) return;
      if (act === "voice" || act === "draw") return;   // у них свои обработчики (pointerdown/попап)
      btn.addEventListener("click", (ev) => { ev.preventDefault(); markTool(btn.id); openEditorTools(act); });
    });
    const add = $("sp-add");
    if (add) add.addEventListener("click", () => { closeStickerPanel(); const C = window.MindLogContent; if (C && C.openStickers) C.openStickers(); });
    const cl = $("sp-close");
    if (cl) cl.addEventListener("click", () => { closeStickerPanel(); markTool(null); });
    // рисование и голос подсвечиваем при использовании
    const dr = $("btn-draw"); if (dr) dr.addEventListener("click", () => markTool("btn-draw"));
    const vo = $("btn-voice"); if (vo) vo.addEventListener("pointerdown", () => markTool("btn-voice"));
  }

  // ---------------------------------------------------------------- init
  // ===================================================================================
  // v0.86 — ЭТАП B (ядро дневника): поиск (п.5), закрепление/свайп/сортировка (п.3),
  // теги (п.4), напоминания и уведомления (п.1–2).
  // Чистое ядро тегов/поиска/сортировки — js/tags.js (window.MindLogTags, чистые функции).
  // ===================================================================================

  /** Записи активного дневника (п.4/п.5 оперируют тем, что видно в ленте). */
  async function activeEntries() {
    const activeDiary = await activeDiaryId();
    return (await Entries.all()).filter((e) => entryDiary(e) === activeDiary);
  }

  // ---------- п.5: ПОИСК ПО ЗАПИСЯМ (текст / тема / теги) ----------
  /** Фильтр ленты: подстрока без регистра по теме+тексту ИЛИ совпадение по тегу/хэштегу. */
  function feedSearch(list, q) {
    const query = String(q == null ? "" : q).trim().toLowerCase();
    if (!query) return list;
    const key = TAG.tagKey(query);
    return list.filter((e) => {
      const hay = ((e && e.topic ? e.topic : "") + "\n" + (e && e.text ? e.text : "")).toLowerCase();
      if (hay.indexOf(query) >= 0) return true;
      if (!key) return false;
      return TAG.allTags([e]).some((t) => t.key.indexOf(key) >= 0);
    });
  }

  // ---------- п.3: СОРТИРОВКА + ЗАКРЕПЛЁННЫЕ СВЕРХУ ----------
  /** Порядок ленты: режим из диалога сортировки; закреплённые — стабильно наверху. */
  function orderFeed(list, mode) {
    const sorted = TAG.sortEntries(list, mode);
    if (mode === "pinned") return sorted;   // ядро уже подняло закреплённые
    const pin = [];
    const rest = [];
    sorted.forEach((e) => (e && e.pinned === true ? pin : rest).push(e));
    return pin.concat(rest);
  }

  /** п.3: закрепить/открепить (круг в свайп-действиях карточки). */
  async function togglePin(id, onDone) {
    try {
      const e = await Entries.get(id);
      if (!e) return;
      if (e.locked) { toast("Разблокируйте дневник, чтобы менять записи"); return; }
      const next = !(e.pinned === true);
      const rec = Object.assign({}, e, { pinned: next });
      delete rec.locked;
      await Entries.save(rec);
      toast(next ? "Закреплено — запись сверху" : "Откреплено");
    } catch (err) {
      toast(String(err && err.message ? err.message : err));
    }
    if (typeof onDone === "function") onDone();
    else renderFeed();
  }

  // ---------- п.3: ДИАЛОГ СОРТИРОВКИ (их dialog_home_sort) ----------
  function sortLabel(mode) {
    return mode === "updated" ? "По изменению" : mode === "pinned" ? "Закреплённые" : "По дате";
  }
  function renderSortPopup() {
    document.querySelectorAll("#sort-popup .sort-opt").forEach((b) => {
      b.classList.toggle("active", b.dataset.sort === FEED.sort);
    });
  }
  function openSortPopup() { renderSortPopup(); $("sort-popup").classList.remove("hidden"); }
  function closeSortPopup() { $("sort-popup").classList.add("hidden"); }
  async function setFeedSort(mode) {
    FEED.sort = (mode === "updated" || mode === "pinned") ? mode : "date";
    try { await Settings.set("feed_sort", FEED.sort); } catch (e) { /* ignore */ }
    closeSortPopup();
    renderFeed();
    toast("Сортировка: " + sortLabel(FEED.sort).toLowerCase());
  }

  // ---------- п.5: строка поиска в шапке ленты ----------
  function openFeedSearch(open) {
    const box = $("feed-search");
    if (!box) return;
    const show = open === undefined ? box.classList.contains("hidden") : !!open;
    box.classList.toggle("hidden", !show);
    if (show) {
      const inp = $("feed-search-input");
      if (inp) { inp.focus(); try { inp.select(); } catch (e) { /* ignore */ } }
    }
  }
  let feedSearchTimer = null;
  function onFeedSearchInput() {
    const inp = $("feed-search-input");
    FEED.query = inp ? String(inp.value || "") : "";
    clearTimeout(feedSearchTimer);
    feedSearchTimer = setTimeout(() => { renderFeed(); }, 120);
  }
  function clearFeedSearch() {
    const inp = $("feed-search-input");
    if (inp) inp.value = "";
    FEED.query = "";
    renderFeed();
  }

  // ---------- п.4: ТЕГИ ----------
  /** Все теги = теги записей (ядро) + свои теги без записей (custom_tags). */
  function mergeTagLists(fromEntries, custom) {
    const map = new Map();
    fromEntries.forEach((t) => map.set(t.key, { tag: t.tag, key: t.key, count: t.count }));
    (custom || []).forEach((name) => {
      const n = TAG.normalizeTag(name);
      if (!n) return;
      const k = TAG.tagKey(n);
      if (!map.has(k)) map.set(k, { tag: n, key: k, count: 0 });
    });
    return Array.from(map.values()).sort((a, b) => a.tag.localeCompare(b.tag, "ru"));
  }
  function dedupeTags(list) {
    const seen = new Set();
    const out = [];
    (list || []).forEach((raw) => {
      const n = TAG.normalizeTag(raw);
      if (!n) return;
      const k = TAG.tagKey(n);
      if (seen.has(k)) return;
      seen.add(k);
      out.push(n);
    });
    return out;
  }
  /** Список тегов записи: убрать старый (fromKey) и добавить новый (toName) без дублей. */
  function remapTagKeys(list, fromKey, toName) {
    const out = [];
    const seen = new Set();
    (list || []).forEach((raw) => {
      const n = TAG.normalizeTag(raw);
      if (!n) return;
      const k = TAG.tagKey(n);
      if (k === fromKey || seen.has(k)) return;
      seen.add(k);
      out.push(n);
    });
    const tn = TAG.normalizeTag(toName);
    if (tn && !seen.has(TAG.tagKey(tn))) out.push(tn);
    return out;
  }
  async function loadCustomTags() {
    try {
      const v = await Settings.get("custom_tags");
      customTags = Array.isArray(v) ? v.map((x) => TAG.normalizeTag(x)).filter(Boolean) : [];
    } catch (e) { customTags = []; }
  }
  async function saveCustomTags() {
    try { await Settings.set("custom_tags", customTags); } catch (e) { /* ignore */ }
  }
  async function allTagsList() {
    const entries = await activeEntries();
    return { entries: entries, tags: mergeTagLists(TAG.allTags(entries), customTags) };
  }

  /** #screen-tags: поиск + «Популярные теги» (ядро hotTags) + полный список с счётчиками. */
  async function renderTagsScreen() {
    const res = await allTagsList();
    const q = TAG.tagKey(tagsQuery);
    const tags = q ? res.tags.filter((t) => t.key.indexOf(q) >= 0) : res.tags;
    const hot = TAG.hotTags(res.entries, 10).filter((t) => !q || t.key.indexOf(q) >= 0);
    $("tags-hot").innerHTML = hot.map((t) => '<button class="tag-chip" data-tag="' + esc(t.tag) + '">#' +
      esc(t.tag) + ' <span class="tag-chip-cnt">' + t.count + "</span></button>").join("");
    $("tags-hot-block").classList.toggle("hidden", !hot.length);
    $("tags-list").innerHTML = tags.map((t) => '<button class="tag-row" data-tag="' + esc(t.tag) + '">' +
      '<span class="tag-row-ico">#</span><span class="tag-row-name">' + esc(t.tag) + "</span>" +
      '<span class="tag-row-count">' + t.count + '</span><span class="tag-row-arrow">›</span></button>'
    ).join("");
    const allTitle = $("tags-all-title");
    if (allTitle) allTitle.textContent = q ? "Найдено тегов: " + tags.length : "Все теги";
    $("tags-empty").classList.toggle("hidden", tags.length > 0);
  }

  async function openTagsScreen() {
    await loadCustomTags();
    tagsQuery = "";
    const si = $("tags-search-input");
    if (si) si.value = "";
    await renderTagsScreen();
    navOpen("tags");
  }

  /** «＋» на экране тегов: завести свой тег (без записи). */
  async function tagAddNew() {
    const name = prompt("Новый тег (без #):", "");
    if (name === null) return;
    const n = TAG.normalizeTag(name);
    if (!n) return;
    const k = TAG.tagKey(n);
    if (!customTags.some((x) => TAG.tagKey(x) === k)) {
      customTags.push(n);
      await saveCustomTags();
    }
    toast("Тег «" + n + "» добавлен");
    await renderTagsScreen();
  }

  /** #screen-tag — записи тега; слой ПОВЕРХ #screen-tags (тег из тега — тем же экраном). */
  async function openTagScreen(name) {
    tagCurrent = TAG.normalizeTag(name);
    if (!tagCurrent) { toast("Пустой тег"); return; }
    const key = TAG.tagKey(tagCurrent);
    const found = (await activeEntries()).filter((e) =>
      TAG.allTags([e]).some((t) => t.key === key));
    $("tag-title").textContent = "#" + tagCurrent;
    $("tag-count").textContent = found.length + (found.length === 1 ? " запись" : " записей");
    const box = $("tag-entries");
    box.innerHTML = "";
    if (!found.length) {
      box.innerHTML = '<div class="tags-empty">Записей с этим тегом пока нет. Добавьте тег к записи кнопкой «#» в редакторе.</div>';
    } else {
      orderFeed(found, FEED.sort).forEach((e) => {
        box.appendChild(makeEntryCard(e, (id) => openDetail(id), () => {
          openTagScreen(tagCurrent).then(() => renderFeed());
        }, false));
      });
    }
    const el = screens.tag;
    el.classList.remove("hidden", "nav-top", "nav-in", "nav-out", "nav-sub");
    el.classList.add("nav-top", "nav-sub");
    void el.offsetWidth;
    el.classList.add("nav-in");
    tagDetailOpen = true;
    navPushHistory();
  }
  function closeTagScreen() {
    if (!tagDetailOpen) return;
    tagDetailOpen = false;
    slideOut("tag", null);
  }

  async function renameCurrentTag() {
    const from = tagCurrent;
    if (!from) return;
    const input = prompt("Новое имя тега:", from);
    if (input === null) return;
    const to = TAG.normalizeTag(input);
    const fromKey = TAG.tagKey(from);
    const toKey = TAG.tagKey(to);
    if (!to) { toast("Пустое имя — тег не переименован"); return; }
    if (toKey === fromKey) return;
    const entries = await activeEntries();
    const touched = entries.filter((e) => (e.tags || []).some((t) => TAG.tagKey(t) === fromKey));
    let saved = 0, failed = 0;
    for (const e of touched) {
      try {
        const rec = Object.assign({}, e);
        delete rec.locked;
        rec.tags = remapTagKeys(e.tags || [], fromKey, to);
        await Entries.save(rec);
        saved++;
      } catch (err) { failed++; }
    }
    customTags = customTags.map((x) => (TAG.tagKey(x) === fromKey ? to : x));
    if (!customTags.some((x) => TAG.tagKey(x) === toKey)) customTags.push(to);
    customTags = dedupeTags(customTags);
    await saveCustomTags();
    toast(failed ? ("Тег заменён в " + saved + " записях, ошибок: " + failed) : ("«" + from + "» → «" + to + "»"));
    await openTagScreen(to);
    await renderTagsScreen();
    renderFeed();
  }

  async function deleteCurrentTag() {
    const from = tagCurrent;
    if (!from) return;
    const key = TAG.tagKey(from);
    if (!confirm("Удалить тег «" + from + "» из всех записей?")) return;
    const entries = await activeEntries();
    const touched = entries.filter((e) => (e.tags || []).some((t) => TAG.tagKey(t) === key));
    let failed = 0;
    for (const e of touched) {
      try {
        const rec = Object.assign({}, e);
        delete rec.locked;
        rec.tags = (e.tags || []).filter((t) => TAG.tagKey(t) !== key);
        await Entries.save(rec);
      } catch (err) { failed++; }
    }
    customTags = customTags.filter((x) => TAG.tagKey(x) !== key);
    await saveCustomTags();
    toast(failed ? ("Тег удалён, ошибок: " + failed) : ("Тег «" + from + "» удалён"));
    closeTagScreen();
    await renderTagsScreen();
    renderFeed();
  }

  // ---------- п.4: ВЫБОР ТЕГОВ ДЛЯ ЗАПИСИ (кнопка «#» в редакторе) ----------
  async function renderTagPick() {
    const res = await allTagsList();
    const box = $("tag-pick-chosen");
    box.innerHTML = entryTags.length
      ? entryTags.map((t) => '<span class="tag-chip on">#' + esc(t) + "</span>").join("")
      : '<span class="tag-pick-empty">Теги не выбраны</span>';
    const list = $("tag-pick-list");
    if (!res.tags.length) {
      list.innerHTML = '<span class="tag-pick-empty">Пока нет тегов — введите новый выше.</span>';
    } else {
      list.innerHTML = res.tags.map((t) => {
        const on = entryTags.some((x) => TAG.tagKey(x) === t.key);
        return '<button class="tag-chip' + (on ? " on" : "") + '" data-tag="' + esc(t.tag) + '">#' +
          esc(t.tag) + ' <span class="tag-chip-cnt">' + t.count + "</span></button>";
      }).join("");
    }
  }
  async function openTagPick() {
    await loadCustomTags();
    const inp = $("tag-pick-input");
    if (inp) inp.value = "";
    await renderTagPick();
    $("tag-pick").classList.remove("hidden");
  }
  function closeTagPick() { $("tag-pick").classList.add("hidden"); }
  async function tagPickToggle(name) {
    const n = TAG.normalizeTag(name);
    if (!n) return;
    const k = TAG.tagKey(n);
    const i = entryTags.findIndex((x) => TAG.tagKey(x) === k);
    if (i >= 0) entryTags.splice(i, 1);
    else entryTags.push(n);
    entryTags = dedupeTags(entryTags);
    await renderTagPick();
  }
  async function tagPickAddNew() {
    const inp = $("tag-pick-input");
    const n = TAG.normalizeTag(inp ? inp.value : "");
    if (!n) { toast("Введите название тега"); return; }
    const k = TAG.tagKey(n);
    const res = await allTagsList();
    if (!res.tags.some((t) => t.key === k) && !customTags.some((x) => TAG.tagKey(x) === k)) {
      customTags.push(n);
      await saveCustomTags();
    }
    if (!entryTags.some((x) => TAG.tagKey(x) === k)) entryTags.push(n);
    entryTags = dedupeTags(entryTags);
    if (inp) inp.value = "";
    await renderTagPick();
    toast("Тег «" + n + "» добавлен");
  }

  // ---------- п.1–2: НАПОМИНАНИЯ + УВЕДОМЛЕНИЯ ----------
  const REM_DAYS = [["Пн", 1], ["Вт", 2], ["Ср", 3], ["Чт", 4], ["Пт", 5], ["Сб", 6], ["Вс", 7]];
  const REM_SOUNDS = [
    { id: "system", name: "Системный" },
    { id: "notification", name: "Уведомление" },
    { id: "alarm", name: "Будильник" },
    { id: "ringtone", name: "Рингтон" },
    { id: "silent", name: "Без звука" },
    { id: "custom", name: "Свой звук…" },
  ];
  function nativeBridge() {
    return (window.VedaBridge && typeof window.VedaBridge === "object") ? window.VedaBridge : null;
  }
  async function loadReminders() {
    try {
      const v = await Settings.get("reminders");
      if (v && typeof v === "object") REM = Object.assign({}, REM_DEFAULT, v);
    } catch (e) { /* ignore */ }
    if (!Array.isArray(REM.days) || !REM.days.length) REM.days = REM_DEFAULT.days.slice();
  }
  function remDaysText() {
    const d = REM.days.slice().sort((a, b) => a - b);
    if (d.length === 7) return "Каждый день";
    if (d.join(",") === "1,2,3,4,5") return "По будням";
    if (d.join(",") === "6,7") return "По выходным";
    if (!d.length) return "Дни не выбраны";
    return d.map((n) => (REM_DAYS.find((x) => x[1] === n) || ["", ""])[0]).join(", ");
  }
  function remSoundName() {
    if (REM.sound === "custom" && REM.soundName) return REM.soundName;
    const s = REM_SOUNDS.find((x) => x.id === REM.sound);
    return s ? s.name : "Системный";
  }
  function renderReminders() {
    const on = $("rem-on"); if (on) on.checked = !!REM.on;
    const tv = $("rem-time-val"); if (tv) tv.textContent = REM.time || "21:00";
    const ti = $("rem-time"); if (ti && ti.value !== (REM.time || "21:00")) ti.value = REM.time || "21:00";
    const dv = $("rem-days-val"); if (dv) dv.textContent = remDaysText();
    const sv = $("rem-sound-val"); if (sv) sv.textContent = remSoundName();
    const pb = $("rem-pin"); if (pb) pb.checked = !!REM.pin;
    document.querySelectorAll("#rem-days .wd-btn").forEach((b) => {
      b.classList.toggle("on", REM.days.indexOf(Number(b.dataset.day)) >= 0);
    });
    const list = $("rem-sounds");
    if (list) {
      list.innerHTML = REM_SOUNDS.map((s) => {
        const act = s.id === REM.sound;
        const nm = (s.id === "custom" && act && REM.soundName) ? REM.soundName : s.name;
        return '<button class="rem-sound' + (act ? " on" : "") + '" data-sound="' + s.id + '">' + esc(nm) +
          '<span class="sort-chk">✓</span></button>';
      }).join("");
    }
    const hint = $("rem-hint");
    if (hint) {
      hint.textContent = nativeBridge()
        ? "Уведомления создаёт устройство: точное время, выбранные дни и звук. «Пин-напоминание» держит напоминание поверх экрана."
        : "В веб-версии настройки только сохраняются — системные уведомления приходят в приложении на Android.";
    }
  }
  function pushRemindersToNative() {
    const b = nativeBridge();
    if (!b || typeof b.remindersSync !== "function") return;
    // v0.92 (п.3 ТЗ): «Скрывать превью в уведомлениях» уезжает на натив тем же пакетом
    // (нативная сторона читает hidePreview; в вебе настройка просто хранится).
    try { b.remindersSync(JSON.stringify(Object.assign({}, REM, { hidePreview: !!notifHidePreview }))); } catch (e) { /* ignore */ }
  }
  function cloneReminderSettings() {
    return Object.assign({}, REM, { days: REM.days.slice() });
  }
  async function saveReminders() {
    try {
      await Settings.set("reminders", cloneReminderSettings());
    } catch (e) {
      toast("Не удалось сохранить настройки напоминаний");
      return false;
    }
    // Native scheduling must only receive settings that were durably stored.
    pushRemindersToNative();
    return true;
  }
  async function setReminderEnabled(on) {
    const previous = cloneReminderSettings();
    REM.on = !!on;
    if (!await saveReminders()) REM = previous;
    else {
      const b = nativeBridge();
      if (REM.on && b) {
        try { if (typeof b.requestNotificationPermission === "function") b.requestNotificationPermission(); } catch (e) { /* ignore */ }
        try { if (typeof b.requestExactAlarm === "function") b.requestExactAlarm(); } catch (e) { /* ignore */ }
      }
      toast(REM.on ? "Напоминания включены" : "Напоминания выключены");
    }
    renderReminders();
  }
  async function setReminderPin(on) {
    const previous = cloneReminderSettings();
    REM.pin = !!on;
    if (!await saveReminders()) REM = previous;
    renderReminders();
  }
  async function setReminderDay(day) {
    const previous = cloneReminderSettings();
    const i = REM.days.indexOf(day);
    if (i >= 0) REM.days.splice(i, 1);
    else REM.days.push(day);
    REM.days.sort((a, b) => a - b);
    if (!await saveReminders()) REM = previous;
    renderReminders();
  }
  async function setReminderTime(value) {
    const v = String(value || "").slice(0, 5);
    if (!/^\d{2}:\d{2}$/.test(v)) return;
    const previous = cloneReminderSettings();
    REM.time = v;
    if (!await saveReminders()) REM = previous;
    renderReminders();
  }
  async function setReminderSound(id) {
    if (id === "custom") {
      const b = nativeBridge();
      if (b && typeof b.pickReminderSound === "function") {
        try { b.pickReminderSound("sound-" + Date.now()); return; } catch (e) { /* ignore */ }
      }
      toast("Свой звук доступен в приложении на Android");
      return;
    }
    const previous = cloneReminderSettings();
    REM.sound = id;
    REM.soundUri = "";
    REM.soundName = (REM_SOUNDS.find((s) => s.id === id) || {}).name || "Системный";
    if (!await saveReminders()) REM = previous;
    else toast("Звук: " + REM.soundName.toLowerCase());
    renderReminders();
  }
  async function testReminderNotification() {
    const b = nativeBridge();
    if (!b || typeof b.testReminder !== "function") {
      toast("Проверка уведомления доступна в приложении на Android");
      return;
    }
    try {
      if (b.testReminder() === false) toast("Не удалось отправить тестовое уведомление");
    } catch (e) {
      toast("Не удалось отправить тестовое уведомление");
    }
  }
  /** Ответ нативного выбора своего звука: VedaBridge.pickReminderSound(cbId) → сюда. */
  window.__vedaSoundCb = function (cbId, ok, path, name) {
    if (!ok || !path) { toast("Звук не выбран"); return; }
    const previous = cloneReminderSettings();
    REM.sound = "custom";
    REM.soundUri = String(path);
    REM.soundName = String(name || "Свой звук");
    saveReminders().then((saved) => {
      if (!saved) REM = previous;
      else toast("Звук: " + REM.soundName);
      renderReminders();
    });
  };

  // ---------- п.2: ОТКРЫТИЕ ЗАПИСИ ПО ТАПУ НА УВЕДОМЛЕНИЕ ----------
  /** Нативный запуск из уведомления: {action:'editor'} | {action:'detail', id} | {action:'reminder'}. */
  async function handleLaunchAction() {
    const b = nativeBridge();
    if (!b || typeof b.getLaunchAction !== "function") return;
    let raw = "";
    try { raw = b.getLaunchAction() || ""; } catch (e) { return; }
    if (!raw) return;
    let act = null;
    try { act = JSON.parse(raw); } catch (e) { return; }
    if (!act || !act.action) return;
    if (act.action === "detail") {
      const id = Number(act.id);
      if (!Number.isSafeInteger(id) || id <= 0 || !await Entries.get(id)) {
        toast("Запись из уведомления не найдена");
        return;
      }
      await openDetail(id);
      return;
    }
    if (act.action === "editor" || act.action === "reminder") { openEditor(null); return; }
  }

  /** п.2: уведомление-«достижение» (их layout_notfication_headsup_achievement). */
  let achievementNotifyQueue = Promise.resolve();

  function notifyNewAchievements(stats) {
    // Several independent actions can refresh achievements in parallel. Serialize
    // the read -> native delivery -> persist sequence to prevent duplicate notices.
    const delivery = achievementNotifyQueue.then(() => deliverNewAchievements(stats));
    achievementNotifyQueue = delivery.catch(() => { /* keep the queue usable after a failed refresh */ });
    return delivery;
  }

  async function deliverNewAchievements(stats) {
    await syncUnlockedAchievements(stats);
    let done = [];
    try {
      const v = await Settings.get("ach_notified");
      done = Array.isArray(v) ? v : [];
    } catch (e) { done = []; }
    const just = ACHIEVEMENTS.filter((a) => a.check(stats) && done.indexOf(a.id) < 0);
    if (!just.length) return;
    const b = nativeBridge();
    const delivered = [];
    const failed = [];
    if (b && typeof b.notifyAchievement === "function") {
      // A single action may unlock several achievements at once. Persist only
      // IDs whose native notification call returned without an explicit failure.
      for (const achievement of just) {
        try {
          const result = b.notifyAchievement(achievement.name, achievement.done || achievement.desc || "");
          if (result === false) failed.push(achievement);
          else delivered.push(achievement.id);
        } catch (e) {
          failed.push(achievement);
        }
      }
      // Keep failed IDs pending so a later refresh/save can retry native delivery.
      if (failed.length) {
        const names = failed.slice(0, 3).map((a) => a.name).join(", ");
        toast("Новые достижения: " + names + (failed.length > 3 ? " и ещё " + (failed.length - 3) : ""), 4200);
      }
    } else {
      const names = just.slice(0, 3).map((a) => a.name).join(", ");
      toast("Новые достижения: " + names + (just.length > 3 ? " и ещё " + (just.length - 3) : ""), 4200);
      delivered.push(...just.map((a) => a.id));
    }
    if (delivered.length) {
      try { await Settings.set("ach_notified", done.concat(delivered)); } catch (e) { /* keep undelivered state retryable */ }
    }
  }

  function bind() {
    $("btn-yandex").addEventListener("click", () => oauthStart("yandex"));

    // v0.91: 5 табов нижней навигации (панель живёт в body — видна на всех экранах, кроме редактора/замка)
    $("btn-nav-cal").addEventListener("click", openCalendar);
    $("btn-nav-feed").addEventListener("click", () => navCloseToBase(() => { renderFeed(); renderStreak(); syncBottomNav(); }));
    $("btn-nav-ai").addEventListener("click", () => { openAiTools(); });
    $("btn-cal-back").addEventListener("click", () => navCloseToBase(() => renderFeed()));
    $("cal-prev").addEventListener("click", calPrev);
    $("cal-next").addEventListener("click", calNext);

    // бургер + боковое меню
    $("btn-burger").addEventListener("click", openDrawer);
    $("drawer-overlay").addEventListener("click", (ev) => {
      if (ev.target.id === "drawer-overlay") closeDrawerUi();
    });
    // п.6 (v0.62): «Темы» в боковом меню И в «Моё» — ОДИН экран и одно поведение
    // v0.90 (п.4 ТЗ): Центр помощи — свой экран (раньше открывал about-overlay).
    // «О приложении» остаётся отдельным пунктом (mi-about) и не меняется.
    const helpClose = $("btn-help-close");
    if (helpClose) helpClose.addEventListener("click", closeHelpCenter);
    // v0.92 (п.4/п.6 ТЗ): стрелка «←» в шапке помощи (из формы — к разделам, со списка — закрыть)
    const helpBackBtn = $("btn-help-back");
    if (helpBackBtn) helpBackBtn.addEventListener("click", helpBack);
    const helpOv = $("help-overlay");
    if (helpOv) helpOv.addEventListener("click", (ev) => { if (ev.target.id === "help-overlay") closeHelpCenter(); });
    // v0.92 (п.6 ТЗ): единый выход из полноэкранных экранов/оверлеев (стрелка + свайп)
    installFullscreenExitsPublic();
    // п.3 (v0.62): в настройках тема больше не переключается — оставлен только язык
    $("btn-settings-close").addEventListener("click", () => closeSettings());
    // v0.93 (п.1): выход из полноэкранных настроек — «←» в шапке (+ свайп, единый паттерн п.6)
    if ($("btn-settings-back")) $("btn-settings-back").addEventListener("click", () => closeSettings());
    // v0.92 (п.3 ТЗ): разделы/строки настроек (аккордеон + живые настройки)
    initSettingsSections();
    // v0.91: «О приложении» и «Лицензии шрифтов» — из «Настроек» (в «Моё» этих пунктов больше нет)
    if ($("set-about")) $("set-about").addEventListener("click", () => { $("settings-overlay").classList.add("hidden"); $("about-overlay").classList.remove("hidden"); });
    if ($("set-licenses")) $("set-licenses").addEventListener("click", () => { openLicenses(); });
    $("settings-overlay").addEventListener("click", (ev) => {
      if (ev.target.id === "settings-overlay") $("settings-overlay").classList.add("hidden");
    });
    // выбор языка (первый запуск: отдельный экран-онбординг)
    document.querySelectorAll("#lang-row .btn").forEach((b) => {
      b.addEventListener("click", () => chooseLang(b.dataset.lang));
    });

    $("btn-top-tpl").addEventListener("click", openTemplates);
    $("btn-account-back").addEventListener("click", () => navCloseToBase(() => renderFeed()));
    // ================= v0.86 — ЭТАП B: поиск · сортировка · теги · напоминания =================
    // п.5: строка поиска в шапке ленты + фильтр renderFeed
    $("btn-top-search").addEventListener("click", () => openFeedSearch());
    $("feed-search-input").addEventListener("input", onFeedSearchInput);
    $("feed-search-clear").addEventListener("click", clearFeedSearch);
    // п.3: диалог сортировки ленты (их dialog_home_sort)
    $("btn-top-sort").addEventListener("click", openSortPopup);
    document.querySelectorAll("#sort-popup .sort-opt").forEach((b) => {
      b.addEventListener("click", () => setFeedSort(b.dataset.sort));
    });
    $("sort-cancel").addEventListener("click", closeSortPopup);
    $("sort-popup").addEventListener("click", (ev) => { if (ev.target.id === "sort-popup") closeSortPopup(); });
    // п.4: теги — список/добавить/переименовать/удалить/популярные/поиск

    // ================= v0.89: цитата дня / «В этот день» / шаринг картинкой =================

    $("btn-quote-back").addEventListener("click", () => { renderAccount(); navPopSub(); });
    $("btn-question-back").addEventListener("click", () => { navPopSub(); });
    $("question-feed-card").addEventListener("click", () => { openQuestionScreen(); });
    $("question-feed-fav").addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const q = questionOfDay();
      if (!q) return;
      const on = await questionToggleFav(q.id);
      await applyQuestionCard();
      toast(on ? "Вопрос добавлен в избранное" : "Вопрос убран из избранного");
    });
    $("question-feed-answer").addEventListener("click", (ev) => { ev.stopPropagation(); answerQuestion(questionOfDay()); });
    $("question-fav").addEventListener("click", async () => {
      const q = questionOfDay();
      if (!q) return;
      await questionToggleFav(q.id);
      renderQuestionScreen();
    });
    $("question-answer").addEventListener("click", () => answerQuestion(questionOfDay()));
    $("question-template-answer").addEventListener("click", () => answerQuestionWithTemplate(questionOfDay()));
    $("question-fav-list").addEventListener("click", async (ev) => {
      const btn = ev.target.closest("[data-question-act]");
      if (!btn) return;
      const q = questionById(btn.dataset.questionId);
      if (!q) return;
      if (btn.dataset.questionAct === "answer") answerQuestion(q);
      if (btn.dataset.questionAct === "remove") {
        await questionToggleFav(q.id);
        renderQuestionScreen();
      }
    });
    $("question-category-list").addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-question-category]");
      if (!btn) return;
      questionCategoryFilter = btn.dataset.questionCategory || "all";
      renderQuestionScreen();
    });
    $("question-library-list").addEventListener("click", async (ev) => {
      const btn = ev.target.closest("[data-question-act]");
      if (!btn) return;
      const q = questionById(btn.dataset.questionId);
      if (!q) return;
      if (btn.dataset.questionAct === "answer") answerQuestion(q);
      if (btn.dataset.questionAct === "favorite") {
        await questionToggleFav(q.id);
        renderQuestionScreen();
      }
    });
    $("quote-copy").addEventListener("click", async () => {
      const txt = quoteShareText(quoteOfDay());
      try { await navigator.clipboard.writeText(txt); toast("Цитата скопирована"); }
      catch (e) { toast("Копирование недоступно"); }
    });
    $("quote-fav").addEventListener("click", async () => {
      const q = quoteOfDay();
      if (!q) return;
      const on = await quoteToggleFav(q.id);
      renderQuoteScreen();
      toast(on ? "Добавлено в избранное ★" : "Убрано из избранного");
    });
    $("quote-share").addEventListener("click", async () => {
      // v0.90 (п.2/3 ТЗ): системное «Поделиться» (APK — нативный share-sheet через
      // VedaBridge.shareText, веб — navigator.share → копирование). «Копировать» — рядом, отдельной кнопкой.
      const q = quoteOfDay();
      await shareText(quoteShareText(q), "Тайна мыслей — Цитата дня");
    });
    $("btn-otd-back").addEventListener("click", () => { renderAccount(); navPopSub(); });
    $("share-send").addEventListener("click", () => shareEntryImage());
    $("share-close").addEventListener("click", closeSharePreview);
    $("share-overlay").addEventListener("click", (ev) => { if (ev.target.id === "share-overlay") closeSharePreview(); });
    // п.4: карточка «Цитата дня» в ленте — тап → экран, ✕ → скрыть до конца дня
    $("quote-feed-card").addEventListener("click", () => { openQuoteScreen(); });
    $("qfeed-hide").addEventListener("click", (ev) => { ev.stopPropagation(); hideQuoteCardToday(); });
    $("btn-tags-back").addEventListener("click", () => { renderAccount(); navPopSub(); });
    $("btn-tag-add").addEventListener("click", tagAddNew);
    $("tags-search-input").addEventListener("input", (ev) => { tagsQuery = ev.target.value || ""; renderTagsScreen(); });
    $("tags-hot").addEventListener("click", (ev) => { const b = ev.target.closest("[data-tag]"); if (b) openTagScreen(b.dataset.tag); });
    $("tags-list").addEventListener("click", (ev) => { const b = ev.target.closest("[data-tag]"); if (b) openTagScreen(b.dataset.tag); });
    $("btn-tag-back").addEventListener("click", () => { closeTagScreen(); renderTagsScreen(); });
    $("btn-tag-rename").addEventListener("click", renameCurrentTag);
    $("btn-tag-del").addEventListener("click", deleteCurrentTag);
    // п.4: выбор тегов для записи (кнопка «#» в редакторе)
    $("tag-pick-close").addEventListener("click", closeTagPick);
    $("tag-pick-done").addEventListener("click", closeTagPick);
    $("tag-pick-add").addEventListener("click", tagPickAddNew);
    $("tag-pick-input").addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") { ev.preventDefault(); tagPickAddNew(); }
    });
    $("tag-pick-list").addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-tag]");
      if (b) tagPickToggle(b.dataset.tag);
    });
    $("tag-pick").addEventListener("click", (ev) => { if (ev.target.id === "tag-pick") closeTagPick(); });
    // п.1–2: напоминания (раздел в #settings-overlay)
    $("rem-days").innerHTML = REM_DAYS.map((d) =>
      '<button class="wd-btn" data-day="' + d[1] + '">' + d[0] + "</button>").join("");
    $("rem-on").addEventListener("change", (ev) => setReminderEnabled(ev.target.checked));
    $("rem-pin").addEventListener("change", (ev) => setReminderPin(ev.target.checked));
    $("rem-time-row").addEventListener("click", () => {
      const inp = $("rem-time");
      const show = inp.classList.contains("hidden");
      inp.classList.toggle("hidden", !show);
      if (show && typeof inp.showPicker === "function") { try { inp.showPicker(); } catch (e) { /* старые движки */ } }
    });
    $("rem-time").addEventListener("change", (ev) => setReminderTime(ev.target.value));
    $("rem-days").addEventListener("click", (ev) => {
      const b = ev.target.closest(".wd-btn");
      if (b) setReminderDay(Number(b.dataset.day));
    });
    $("rem-sound-row").addEventListener("click", () => $("rem-sounds").classList.toggle("hidden"));
    $("rem-sounds").addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-sound]");
      if (b) setReminderSound(b.dataset.sound);
    });
    $("rem-test").addEventListener("click", testReminderNotification);

    $("btn-tpl-back").addEventListener("click", () => { renderAccount(); navPopSub(); });
    $("btn-ach-all").addEventListener("click", openAchieve);
    $("btn-ach-back").addEventListener("click", () => { renderAccount(); navPopSub(); });
    $("ach-popup-close").addEventListener("click", closeAchPopup);
    $("ach-popup-btn").addEventListener("click", (ev) => achAction(ev.target.dataset.action));
    $("ach-popup").addEventListener("click", (ev) => {
      if (ev.target.id === "ach-popup") closeAchPopup();
    });
    // v0.21: испытание «Серия дней» — баннер/карточка/модалки
    $("chall-banner").addEventListener("click", (ev) => {
      if (ev.target.closest && ev.target.closest("#chall-banner-close")) return; // ✕ — своя кнопка
      openChallModal();
    });
    $("chall-banner-close").addEventListener("click", async (ev) => {
      ev.stopPropagation();
      // скрыть до конца текущей серии: запоминаем день её старта
      const entries = await Entries.all();
      const n = computeStreak(entries);
      if (n >= 1) {
        try { await Settings.set("chall_banner_hidden", streakRunStartKey(entries, n)); } catch (e) { /* ignore */ }
      }
      $("chall-banner").classList.add("hidden");
    });
    $("chall-card").addEventListener("click", openChallModal);
    $("chall-modal-close").addEventListener("click", closeChallModal);
    $("chall-modal-write").addEventListener("click", () => { closeChallModal(); openEditor(null); });
    $("chall-overlay").addEventListener("click", (ev) => {
      if (ev.target.id === "chall-overlay") closeChallModal();
    });
    $("chall-win-close").addEventListener("click", closeChallWin);
    $("chall-win-ok").addEventListener("click", closeChallWin);
    $("chall-win-achbtn").addEventListener("click", () => { closeChallWin(); openAchieve(); });
    $("chall-win-overlay").addEventListener("click", (ev) => {
      if (ev.target.id === "chall-win-overlay") closeChallWin();
    });
    $("btn-stats-back").addEventListener("click", () => { renderAccount(); navPopSub(); });
    // v0.91 (ТЗ 19:48): строка статуса «Моё» — шорткат на экран PRO; недельная сетка — на «Статистику»
    if ($("acc-status")) $("acc-status").addEventListener("click", () => { openProWithPlan("annual"); });
    if ($("btn-week-open")) $("btn-week-open").addEventListener("click", () => openStats());
    if ($("week-grid")) $("week-grid").addEventListener("click", () => openStats());
    // «В этот день» — дом пункта: кнопка в шапке Календаря (в ленте — блок, если есть записи)
    if ($("btn-cal-otd")) $("btn-cal-otd").addEventListener("click", () => openOnThisDay());
    if ($("feed-otd")) $("feed-otd").addEventListener("click", () => openOnThisDay());
    document.querySelectorAll("#stats-seg .seg-btn").forEach((b) => {
      b.addEventListener("click", () => renderStats(b.dataset.days === "all" ? "all" : Number(b.dataset.days)));
    });
    $("stats-calendar-prev").addEventListener("click", () => {
      statsCalendarMonth = new Date(statsCalendarMonth.getFullYear(), statsCalendarMonth.getMonth() - 1, 1);
      Entries.all().then(renderStatsCalendar);
    });
    $("stats-calendar-next").addEventListener("click", () => {
      const next = new Date(statsCalendarMonth.getFullYear(), statsCalendarMonth.getMonth() + 1, 1);
      const current = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
      if (next > current) return;
      statsCalendarMonth = next;
      Entries.all().then(renderStatsCalendar);
    });
    initEditorTools();   // v0.63: нижняя панель редактора (их editor_media_action_list) + панель стикеров
    initTextTools();     // заход 41б (v0.65): полоса редактирования текста (их text_select_layout)
    initMediaDeleteGuard(); // v0.84 (п.2): Backspace/Delete у медиа-блока — удаление целиком
    // v0.57: «Мой профайл» (М2/П2–П5), баннер PRO (М3), «НАЧАЛО» из подсказки шаблонов (М6)
    initProfile();
    const proB = $("pro-banner");
    if (proB) proB.addEventListener("click", () => { const C = window.MindLogContent; if (C && C.openPro) C.openPro(); else toast("PRO-подписка появится позже"); });
    const tplStart = $("btn-tpl-hint-start");
    if (tplStart) tplStart.addEventListener("click", () => openTemplates());
    // v0.74: пункт «Рассказать друзьям» объединён с «Поделиться приложением» (боковое меню,
    // #dr-share) — дубль из «Моё» удалён, здесь защита от отсутствующего элемента.
    // v0.90 (п.5): меню «ИИ-помощник» — из «Моё» и из бокового меню (вне редактора)
    if ($("ai-tools-close")) $("ai-tools-close").addEventListener("click", closeAiTools);
    if ($("ai-tools-overlay")) $("ai-tools-overlay").addEventListener("click", (ev) => { if (ev.target.id === "ai-tools-overlay") closeAiTools(); });
    // v0.91: пункты меню (бургер и «Моё») обрабатывает единый runNavItem из NAV_TREE.
    // «О приложении» переехало в «Настройки» (п.6 ТЗ) — биндинг безопасный и там же.
    { const miAbout = $("mi-about"); if (miAbout) miAbout.addEventListener("click", () => $("about-overlay").classList.remove("hidden")); }
    $("btn-about-close").addEventListener("click", () => $("about-overlay").classList.add("hidden"));
    $("about-overlay").addEventListener("click", (ev) => {
      if (ev.target.id === "about-overlay") $("about-overlay").classList.add("hidden");
    });

    // v0.35: блокировка дневника — менеджер (попап) и полноэкранный замок
    $("lock-popup").addEventListener("click", (ev) => {
      if (ev.target.id === "lock-popup") { closeLockPopup(); return; }
      const btn = ev.target.closest("[data-lock-act]");
      if (btn) lockAct(btn.dataset.lockAct);
    });
    const lockPopPinEl = $("lock-pop-pin");
    lockPopPinEl.addEventListener("input", () => { lockPopPinEl.value = lockPopPinEl.value.replace(/\D/g, "").slice(0, 6); });
    lockPopPinEl.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") { ev.preventDefault(); if (LOCK.act) lockAct(LOCK.act); }
    });
    $("lock-bio-check").addEventListener("change", (ev) => LockBox.setBiometry(ev.target.checked));
    $("lock-submit").addEventListener("click", lockSubmit);
    $("lock-bio").addEventListener("click", bioUnlock);
    // заход 41: графический ключ (настройка и разблокировка) + переключатель типа замка
    initPatternGrid($("lock-pat-grid"), (seq) => lockPatternDone(seq), $("lock-pat-hint"));
    initPatternGrid($("lock-pat-grid-unlock"), (seq) => lockPatternUnlock(seq));
    const setType = async (type) => {
      await Settings.set("lock_type", type);
      document.querySelectorAll(".lock-type-btn").forEach((b) => b.classList.remove("active"));
      const b = $(type === "pat" ? "lock-type-pat" : "lock-type-pwd");
      if (b) b.classList.add("active");
      refreshLockTypeUi();
    };
    const tp = $("lock-type-pwd"), tq = $("lock-type-pat");
    if (tp) tp.addEventListener("click", () => setType("pwd"));
    if (tq) tq.addEventListener("click", () => setType("pat"));
    lockType().then((t) => { const b = $(t === "pat" ? "lock-type-pat" : "lock-type-pwd"); if (b) b.classList.add("active"); });

    // заход 41: восстановление — две строки (e-mail / контрольный вопрос), кодов нет
    document.querySelectorAll("#rec-rows .rec-row").forEach((row) => {
      row.addEventListener("click", () => {
        if (row.dataset.recRow === "email") recEmailFlow();
        else recQuestionFlow();
      });
    });
    $("recovery-popup").addEventListener("click", (ev) => {
      if (ev.target.id === "recovery-popup") { recClose(); return; }
      const btn = ev.target.closest("[data-rec-act]");
      if (btn) recAct(btn.dataset.recAct);
    });
    const recInputElm = $("rec-input");
    recInputElm.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        if (REC.step === "question") recAct("restore");
        else if (REC.step === "email") recAct("mail_send");
      }
    });
    $("lock-forgot").addEventListener("click", recAskEnter);
    const lockPinEl = $("lock-pin");
    lockPinEl.addEventListener("input", () => { lockPinEl.value = lockPinEl.value.replace(/\D/g, "").slice(0, 6); });
    lockPinEl.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); lockSubmit(); } });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        autoLockOnVisible();
        autoBackupMaybe().catch(() => { /* ignore */ });
      } else hiddenAt = Date.now();          // v0.92 (п.3): отчёт для авто-замка
    });
    // WebView может потерять фокус без visibilitychange (системный диалог/оверлей).
    window.addEventListener("blur", () => { if (lockUnlocked) hiddenAt = Date.now(); });
    window.addEventListener("focus", () => { if (hiddenAt) autoLockOnVisible(); });
    // Freeze/pagehide покрывают заморозку вкладки и уход страницы из активного контекста.
    // При возврате через BFCache ключ не восстанавливаем: требуется PIN/графический ключ.
    const lockOnLifecycleExit = () => clearSessionForLifecycle();
    document.addEventListener("freeze", lockOnLifecycleExit);
    window.addEventListener("pagehide", lockOnLifecycleExit);
    window.addEventListener("pageshow", () => { maybeLockApp(); });

    // v0.35: резервная копия — экспорт/импорт
    $("backup-popup").addEventListener("click", (ev) => {
      if (ev.target.id === "backup-popup") { closeBackup(); return; }
      const btn = ev.target.closest("[data-backup-act]");
      if (btn) backupAct(btn.dataset.backupAct);
    });
    $("backup-file").addEventListener("change", (ev) => {
      const input = ev.target;
      const f = input.files && input.files[0];
      input.value = "";
      if (!f) {
        backupStatus("Android вернул пустой результат выбора файла: событие change пришло без файла. Повторите выбор JSON.", "backup-err");
        return;
      }
      backupStatus("Файл получен (" + f.size + " байт). Проверяю резервную копию…");
      onBackupFile(f);
    });

    $("btn-logout").addEventListener("click", logout);
    $("btn-nav-add").addEventListener("click", () => {
      // v0.34: «+» → редактор + СРАЗУ окно выбора смайла дня (у смайла-якоря),
      // чтобы настроение привязалось к новой записи ещё до текста. Открываем
      // окно ПОСЛЕ слайд-анимации редактора (~0.28s): иначе якорь ещё «едет»
      // справа и пузырь позиционируется мимо смайла.
      openEditor(null).then(() => setTimeout(openMoodPopup, 300));
    });
    $("btn-nav-profile").addEventListener("click", () => { renderAccount(); navOpen("account"); syncBottomNav(); });
    $("btn-editor-back").addEventListener("click", () => {
      currentTemplate = null; // v0.34: выход из редактора сбрасывает шаблон
      navCloseToBase(() => renderFeed());
    });
    $("btn-save").addEventListener("click", saveEntry);
    $("btn-delete").addEventListener("click", deleteEntry);

    // 🎙 v0.84 (п.1 ТЗ): ТАП = старт, ТАП = стоп; УДЕРЖАНИЕ (≥600 мс) = стоп по отпусканию.
    // В WebView pointerdown/pointerup событы надёжнее, чем click/жесты; гибрид удобнее:
    // можно и «диктофоном» (тап-тап), и «как в ТГ» (удерживаешь — пишешь).
    const micBtn = $("btn-voice");
    micBtn.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      if (voiceState) {
        // второй тап по кнопке — остановка (тап-режим)
        if (voiceState.mode !== "native-wait") stopVoice();
        return;
      }
      voicePressAt = Date.now();
      startVoice();
    });
    micBtn.addEventListener("pointerup", () => {
      if (!voiceState || voiceState.mode === "native-wait") return;
      // удержание → стоп по отпусканию; короткий тап — запись продолжается
      if (Date.now() - voicePressAt >= 600) stopVoice();
    });
    micBtn.addEventListener("pointercancel", () => {
      if (voiceState && voiceState.mode !== "native-wait") stopVoice();
    });
    micBtn.addEventListener("contextmenu", (ev) => ev.preventDefault());
    const stopBtn = $("voice-stop");
    if (stopBtn) stopBtn.addEventListener("click", (ev) => { ev.preventDefault(); stopVoice(); });
    const cancelBtn = $("voice-cancel");
    if (cancelBtn) cancelBtn.addEventListener("click", (ev) => { ev.preventDefault(); cancelVoice(); });
    $("btn-photo").addEventListener("click", () => pickEditorPhoto());
    // ✏️ рисование
    $("btn-draw").addEventListener("click", openDrawPopup);
    $("draw-close").addEventListener("click", closeDrawPopup);
    $("draw-cancel").addEventListener("click", closeDrawPopup);
    $("draw-ok").addEventListener("click", drawInsert);
    $("draw-undo").addEventListener("click", drawRestore);
    $("draw-clear").addEventListener("click", () => {
      const c = document.getElementById("draw-canvas");
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, c.width, c.height);
      DRAW.snapshots = [];
    });
    $("draw-thin").addEventListener("click", () => { DRAW.size = 2; $("draw-size").textContent = "▪"; });
    $("draw-thick").addEventListener("click", () => { DRAW.size = 7; $("draw-size").textContent = "⬤"; });
    document.querySelectorAll(".draw-tool").forEach((b) => {
      b.addEventListener("click", () => {
        DRAW.color = b.dataset.color;
        document.querySelectorAll(".draw-tool").forEach((x) => x.classList.toggle("active", x === b));
      });
    });
    // дата: тап → системный календарь
    $("btn-day-date").addEventListener("click", pickDayDate);
    $("date-input").addEventListener("change", (ev) => {
      if (ev.target.value) applyDayDate(ev.target.value);
    });
    // клик по фото/рисунку в тексте — просмотр на весь экран
    $("entry-editor").addEventListener("click", (ev) => {
      const img = ev.target.closest ? ev.target.closest("img.inline-photo,img.inline-drawing") : null;
      if (img) {
        ev.preventDefault();
        openPhotoOverlay(img.getAttribute("src"));
      }
    });
    $("photo-input").addEventListener("change", (ev) => {
      onPhotoPicked(ev.target.files);
      ev.target.value = "";
    });

    $("photo-overlay-close").addEventListener("click", closePhotoOverlay);
    $("photo-overlay").addEventListener("click", (ev) => {
      if (ev.target.id === "photo-overlay") closePhotoOverlay();
    });

    // смайл дня: тап → попап-пузырь у смайла; при скролле/ресайзе закрываем
    $("btn-mood").addEventListener("click", openMoodPopup);
    window.addEventListener("resize", closeMoodPopup);
    window.addEventListener("scroll", closeMoodPopup, true);
    $("mood-popup").addEventListener("click", (ev) => {
      if (ev.target.id === "mood-popup") { closeMoodPopup(); return; }
      const opt = ev.target.closest(".m-opt");
      if (opt) selectMood(opt.dataset.mood);
    });
    // «Больше смайлов» → модалка «Стиль настроения»
    $("mood-more").addEventListener("click", openStylePopup);
    $("style-close").addEventListener("click", closeStylePopup);
    $("style-popup").addEventListener("click", (ev) => {
      if (ev.target.id === "style-popup") closeStylePopup();
    });
    $("style-shelf").addEventListener("click", styleShelfClick);
    $("style-pack-grid").addEventListener("click", styleGridClick);
    $("style-default").addEventListener("click", stylePackDefaultClick);
    $("style-back").addEventListener("click", () => renderStyleShelf());

    // ✨ ИИ-собеседник. v0.34: два режима —
    // #ai-ico-topic (поле «Тема дня») → «тема»: короткий заголовок в #topic-input;
    // #ai-ico-editor-field / legacy #ai-ico-editor → «запись»: текст в поле.
    // Позицию каретки в поле снимаем на pointerdown (клик по кнопке уводит фокус).
    const aiTopicBtn = $("ai-ico-topic");
    if (aiTopicBtn) aiTopicBtn.addEventListener("click", () => onAiClick("topic"));
    const aiEntryBtn = $("ai-ico-editor-field") || $("ai-ico-editor");
    if (aiEntryBtn) {
      aiEntryBtn.addEventListener("pointerdown", snapshotAiSel);
      aiEntryBtn.addEventListener("click", () => onAiClick("entry"));
    }
    $("ai-warn-ok").addEventListener("click", () => {
      // v0.33: больше не показываем предупреждение этому пользователю
      Settings.set("ai_warn_seen", true);
      openAiDialog();
    });
    $("ai-warn-cancel").addEventListener("click", () => $("ai-warn").classList.add("hidden"));
    $("ai-warn").addEventListener("click", (ev) => {
      if (ev.target.id === "ai-warn") $("ai-warn").classList.add("hidden");
    });
    $("ai-close").addEventListener("click", closeAiDialog);
    $("ai-send").addEventListener("click", () => aiSendText($("ai-text").value));
    $("ai-text").addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") { ev.preventDefault(); aiSendText($("ai-text").value); }
    });
    $("ai-rewrite").addEventListener("click", aiRewriteAction);
    $("ai-dialog").addEventListener("click", (ev) => {
      if (ev.target.id === "ai-dialog") closeAiDialog();
    });
  }

  // ответ нативного моста: готовый data URL голосовой записи
  window.__vedaVoiceCb = function (id, data) {
    if (!voiceState || voiceState.mode !== "native-wait" || voiceState.id !== id) return;
    voiceState = null;
    if (data && data.indexOf("data:audio") === 0) {
      insertVoiceBubble(data);   // v0.83: пустой/битый payload отсекается внутри
    } else {
      stopVoiceUi();
      toast("Ошибка записи: " + (data && data.indexOf("error:") === 0 ? data.slice(6) : "микрофон недоступен"));
    }
  };

  // v0.83 (п.5): подтверждение старта нативной записи от MainActivity
  window.__vedaVoiceStartCb = function (id, ok, err) {
    if (!voiceState || voiceState.id !== id || voiceState.mode !== "native") return;
    if (ok) { voiceState.ack = true; return; }
    // v0.84: показываем ПРИЧИНУ в панели записи (не только тостом)
    voiceDenied("Запись не началась: " + (err || "микрофон недоступен"));
  };

  // язык уже выбран → false; первый запуск → показываем экран-онбординг и true
  async function maybeAskLang() {
    const saved = await Settings.get("lang");
    if (!saved) {
      navResetBase("lang");
      return true;
    }
    return false;
  }

  function consumeUrlToken() {
    try {
      const q = new URLSearchParams(location.search);
      const t = q.get("token");
      if (t) {
        history.replaceState(null, "", location.pathname);
        Token.set(t).then(() => { /* enterApp вызывается ниже */ });
      }
    } catch (e) { /* ignore */ }
  }

  function start() {
    renderBurgerMenu();   // v0.91: бургер из единого дерева (NAV_ITEMS/NAV_GROUPS) — ДО bind()
    bind();
    syncBottomNav();
    // статичные картинки из HTML: путь через assetUrl (file:// в APK)
    document.querySelectorAll("[data-asset]").forEach((el) => {
      el.src = assetUrl(el.getAttribute("data-asset"));
    });
    // жёсткая привязка иконок кнопок: 🎙 Голос = микрофон, 📎 Фото = скрепка
    // (не зависит от порядка data-asset в разметке)
    const mediaIconById = {
      "btn-voice": "assets/ui/icon-mic.png",
      "btn-photo": "assets/ui/icon-clip.png",
    };
    Object.keys(mediaIconById).forEach((bid) => {
      const img = $(bid) && $(bid).querySelector(".media-ico");
      if (img) img.src = assetUrl(mediaIconById[bid]);
    });
    applyFeedHero(); // фон ленты на #screen-main: путь через assetUrl (до выбора темы — тёмный)
    applyDrawerHero(); // фон меню (логотип) — тоже через assetUrl
    applyIcoMasks();   // v0.50: иконки-маски (единый механизм всех тем; один раз при старте)
    // v0.92 (п.4 ТЗ): сообщаем кольцевому буферу версию приложения — она уходит в автолог отчёта
    try { if (window.__VEDA_ERRLOG__ && window.__VEDA_ERRLOG__.version) window.__VEDA_ERRLOG__.version(appVersionText()); } catch (e) { /* ignore */ }
    initDetail();      // v0.55: просмотр записи — свайп-листание, карандаш, «Предыдущий/Далее», «беречь глаза»
    consumeUrlToken();
    loadAppConfig();   // v0.90: публичный конфиг с сервера (бот/донат/контакты) — фоном, не блокирует старт
    initLang().then(() => {
      Settings.get("theme").then((t) => applyTheme(t)); // v0.47/0.49: тема восстанавливается (rose/coral)
      // v0.86 (Этап B): восстановить поиск/сортировку ленты, свои теги и напоминания
      Settings.get("feed_sort").then((m) => { FEED.sort = (m === "updated" || m === "pinned") ? m : "date"; });
      loadCustomTags();
      loadReminders().then(() => renderReminders());
      // v0.92 (п.3 ТЗ): «Размер текста» из Настроек — применяем на старте
      Settings.get("text_scale").then((v) => applyTextScale(v, false));
      // v0.92 (п.3 ТЗ): авто-копия — если включена и срок вышел, создаём (APK) / напоминаем (веб)
      setTimeout(() => { autoBackupMaybe().catch(() => { /* ignore */ }); }, 4000);
      applyLangUi();
      enterApp();
    });
  }

  // ------------------------------------------------------------------ v0.55: ПРОСМОТР ЗАПИСИ
  // Их activity_detail: тулбар (← / карандаш / «ещё» / «беречь глаза»), свайп-листание
  // записей (ViewPager2: порог >40% ширины или быстрый флик), нижняя панель 54dp
  // «‹ Предыдущий» / «Далее ›», карандаш → редактор → «СОХРАНИТЬ» → назад в просмотр.
  const detail = { list: [], idx: 0, eye: false, returnId: null, animating: false };

  async function openDetail(id) {
    const all = await Entries.all();            // порядок — как в ленте
    detail.list = all.map((e) => e.id);
    detail.idx = Math.max(0, detail.list.indexOf(id));
    detail.returnId = null;
    $("screen-detail").classList.toggle("eye-care", !!detail.eye);
    await renderDetail();
    navOpen("detail");
  }

  async function renderDetail() {
    const page = $("detail-page");
    if (!page) return;
    const id = detail.list[detail.idx];
    const e = id ? await Entries.get(id) : null;
    page.dataset.entryId = id || "";
    page.innerHTML = "";
    if (!e) {
      const empty = document.createElement("div");
      empty.className = "detail-empty";
      empty.textContent = "Запись не найдена";
      page.appendChild(empty);
    } else {
      const dateEl = document.createElement("div");
      dateEl.className = "detail-date";
      dateEl.textContent = [entryDayKey(e), (e.topic ? "" : "")].filter(Boolean).join(" · ") || "";
      page.appendChild(dateEl);
      if (e.topic) {
        const t = document.createElement("div");
        t.className = "detail-topic";
        t.textContent = e.topic;
        page.appendChild(t);
      }
      const mood = moodCardHtml(e);
      if (mood) page.insertAdjacentHTML("beforeend", mood);
      const blocks = entryBlocks(e);
      const text = document.createElement("div");
      text.className = "detail-text";
      text.textContent = e.text || "";
      if (e.text) page.appendChild(text);
      blocks.filter((b) => b.type !== "text").forEach((b) => {
        if (b.type === "photo" || b.type === "drawing") {
          const img = document.createElement("img");
          img.className = "inline-photo";
          img.src = b.src || b.url || "";
          img.alt = b.type === "drawing" ? "Рисунок" : "Фото";
          if (img.src) page.appendChild(img);
        } else if (b.type === "voice") {
          const audio = document.createElement("audio");
          audio.controls = true;
          audio.src = b.src || b.url || "";
          if (audio.src) page.appendChild(audio);
        } else if (b.type === "sticker") {
          const img = document.createElement("img");
          img.className = "content-sticker";
          img.src = b.src || "";
          if (img.src) page.appendChild(img);
        }
      });
      if (!e.text && !blocks.length) {
        const empty = document.createElement("div");
        empty.className = "detail-empty";
        empty.textContent = "Пустая запись";
        page.appendChild(empty);
      }
    }
    const dateTitle = $("detail-title");
    if (dateTitle) dateTitle.textContent = e ? fmtDateShort(e) : "Запись";
    const pos = $("detail-pos");
    if (pos) pos.textContent = detail.list.length ? `${detail.idx + 1} / ${detail.list.length}` : "";
    const prev = $("btn-detail-prev"), next = $("btn-detail-next");
    if (prev) prev.disabled = detail.idx <= 0;
    if (next) next.disabled = detail.idx >= detail.list.length - 1;
  }

  function fmtDateShort(e) {
    try {
      const d = new Date((e && (e.created_at || e.date)) || Date.now());
      return d.toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
    } catch (err) { return "Запись"; }
  }

  async function detailGo(step) {
    if (detail.animating) return;
    const next = detail.idx + step;
    if (next < 0 || next >= detail.list.length) {
      toast(step > 0 ? "Это последняя запись" : "Это первая запись");
      return;
    }
    const pager = $("detail-pager");
    detail.animating = true;
    if (pager) pager.classList.add(step > 0 ? "anim-left" : "anim-right");
    await new Promise((r) => setTimeout(r, 180));
    detail.idx = next;
    await renderDetail();
    if (pager) {
      pager.style.transition = "none";
      pager.classList.remove("anim-left", "anim-right");
      pager.style.transform = `translateX(${step > 0 ? 28 : -28}%)`;
      void pager.offsetWidth;
      pager.style.transition = "";
      pager.style.transform = "";
    }
    setTimeout(() => { detail.animating = false; }, 200);
  }

  // их ViewPager2: страница меняется при сдвиге >40% ширины или быстром флике
  function initDetailSwipe() {
    const pager = $("detail-pager");
    if (!pager || pager.dataset.swipe) return;
    pager.dataset.swipe = "1";
    let active = false, sx = 0, sy = 0, st = 0;
    const reset = () => {
      pager.style.transition = "";
      pager.style.transform = "";
      pager.classList.remove("anim-left", "anim-right");
    };
    pager.addEventListener("pointerdown", (ev) => {
      active = true; sx = ev.clientX; sy = ev.clientY; st = Date.now();
    });
    pager.addEventListener("pointermove", (ev) => {
      if (!active) return;
      const dx = ev.clientX - sx, dy = ev.clientY - sy;
      if (Math.abs(dx) > Math.abs(dy) + 6) {
        pager.style.transition = "none";
        pager.style.transform = `translateX(${Math.round(dx * 0.4)}px)`;
      }
    });
    const finish = (ev) => {
      if (!active) return;
      active = false;
      const dx = (ev.clientX || sx) - sx, dy = (ev.clientY || sy) - sy;
      const dt = Math.max(1, Date.now() - st);
      const w = pager.getBoundingClientRect().width || 1;
      const far = Math.abs(dx) > w * 0.4;
      const flick = Math.abs(dx) > 30 && (Math.abs(dx) / dt) > 0.6;
      if (Math.abs(dx) > Math.abs(dy) && (far || flick)) detailGo(dx < 0 ? 1 : -1);
      else reset();
    };
    // ⚠️ ловим завершение жеста на window: палец/мышь может выйти за пределы панели,
    // иначе pointerup не приходит и листание «залипает» (проверено в headless-тестах)
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
  }

  // их detail_toolbar_eye_care — «беречь глаза»: тёплый фильтр, состояние запоминаем
  async function toggleEyeCare() {
    detail.eye = !detail.eye;
    $("screen-detail").classList.toggle("eye-care", detail.eye);
    try { await Settings.set("eye_care", detail.eye ? 1 : 0); } catch (e) { /* ignore */ }
    toast(detail.eye ? "Режим «беречь глаза» включён" : "Режим «беречь глаза» выключен");
  }

  // их detail_toolbar_more — «ещё»: копировать / поделиться / удалить
  function openDetailMore() {
    const id = detail.list[detail.idx];
    if (!id) return;
    const ov = document.createElement("div");
    ov.className = "modal-overlay";
    ov.id = "detail-more-popup";
    ov.innerHTML = '<div class="modal"><div class="modal-title">Запись</div>'
      + '<div style="display:flex;flex-direction:column;gap:8px;margin-top:10px">'
      + '<button class="btn btn-ghost" id="dm-copy">Скопировать текст</button>'
      + '<button class="btn btn-ghost" id="dm-share">Поделиться</button>'
      // v0.89 (п.3): превью записи картинкой (canvas 1080×1920 → PNG)
      + '<button class="btn btn-ghost" id="dm-share-img">Поделиться картинкой</button>'
      + '<button class="btn btn-ghost" id="dm-del">Удалить запись</button>'
      + '<button class="btn btn-ghost" id="dm-close">Закрыть</button></div></div>';
    document.body.appendChild(ov);
    const close = () => ov.remove();
    ov.addEventListener("click", (ev) => { if (ev.target === ov) close(); });
    ov.querySelector("#dm-close").addEventListener("click", close);
    ov.querySelector("#dm-copy").addEventListener("click", async () => {
      const e = await Entries.get(id);
      try { await navigator.clipboard.writeText((e && e.text) || ""); toast("Текст скопирован"); }
      catch (err) { toast("Копирование недоступно"); }
      close();
    });
    ov.querySelector("#dm-share").addEventListener("click", async () => {
      const e = await Entries.get(id);
      close();
      // v0.90 (п.2/5 ТЗ): системный share-sheet — шаринг текста записи;
      // «Скопировать текст» остаётся отдельным пунктом меню (не заменой)
      await shareText((e && e.text) || "", (e && e.topic) ? e.topic : "Запись из дневника «Тайна мыслей»");
    });
    // v0.89 (п.3): «Поделиться картинкой» → модалка-превью с canvas и экспортом PNG
    ov.querySelector("#dm-share-img").addEventListener("click", async () => {
      close();
      await openSharePreview(id);
    });
    ov.querySelector("#dm-del").addEventListener("click", async () => {
      close();
      await Entries.remove(id);
      detail.list = detail.list.filter((x) => x !== id);
      toast("Запись удалена");
      if (!detail.list.length) { navCloseToBase(() => { renderFeed(); renderStreak(); }); return; }
      detail.idx = Math.min(detail.idx, detail.list.length - 1);
      await renderDetail();
      renderFeed();
      renderStreak();
    });
  }

  async function initDetail() {
    initDetailSwipe();
    const p = $("screen-detail");
    if (!p || p.dataset.wired) return;
    p.dataset.wired = "1";
    $("btn-detail-back").addEventListener("click", () => navBackBtn(() => { renderFeed(); }));
    $("btn-detail-prev").addEventListener("click", () => detailGo(-1));
    $("btn-detail-next").addEventListener("click", () => detailGo(1));
    $("btn-detail-eye").addEventListener("click", () => toggleEyeCare());
    $("btn-detail-more").addEventListener("click", () => openDetailMore());
    $("btn-detail-edit").addEventListener("click", () => {
      const id = detail.list[detail.idx];
      if (id) openEditor(id, null, true);      // карандаш → редактор (возврат в просмотр после сохранения)
    });
    try { detail.eye = !!(await Settings.get("eye_care")); } catch (e) { detail.eye = false; }
  }

  // ================================================================================
  // v0.89 «быстрый пакет»: (1) Цитата дня + избранное, (2) «В этот день»,
  // (3) превью записи → шаринг картинкой. ФАЗА 1 (темы/стикеры) не тронута.
  // ================================================================================

  // ------------------------------------------------------- (1) ЦИТАТА ДНЯ
  // 40 цитат — js/quotes-data.js (window.__VEDA_QUOTES__, общественное достояние).
  // Файл подключён ДО app.js: в APK страница на file://, где fetch() не работает.
  function quotes() {
    const q = (typeof window !== "undefined" && window.__VEDA_QUOTES__) || [];
    return Array.isArray(q) ? q : [];
  }

  // детерминированный хеш строки (djb2, uint32) — одна дата → одна и та же цитата
  function hashStr(s) {
    let h = 5381;
    const str = String(s == null ? "" : s);
    for (let i = 0; i < str.length; i++) h = (((h << 5) + h) ^ str.charCodeAt(i)) >>> 0;
    return h >>> 0;
  }

  function quoteDayKey() { return dateKey(new Date()); }   // YYYY-MM-DD по локальному времени

  function quoteIndexOfDay(key) {
    const list = quotes();
    if (!list.length) return -1;
    return hashStr(key || quoteDayKey()) % list.length;
  }

  function quoteOfDay(key) {
    const idx = quoteIndexOfDay(key);
    return idx < 0 ? null : quotes()[idx];
  }

  function quoteById(id) { return quotes().find((q) => q && q.id === id) || null; }

  let quoteFavs = [];          // ids избранных цитат (Settings/IDB «quote_favorites»)

  async function loadQuoteFavs() {
    try {
      const v = await Settings.get("quote_favorites");
      quoteFavs = Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
    } catch (e) { quoteFavs = []; }
    return quoteFavs;
  }

  async function saveQuoteFavs() {
    try { await Settings.set("quote_favorites", quoteFavs.slice()); } catch (e) { /* ignore */ }
  }

  function quoteFavHas(id) { return quoteFavs.indexOf(id) >= 0; }

  async function quoteToggleFav(id) {
    if (!id) return false;
    const at = quoteFavs.indexOf(id);
    if (at >= 0) quoteFavs.splice(at, 1); else quoteFavs.push(id);
    await saveQuoteFavs();
    return quoteFavs.indexOf(id) >= 0;
  }

  function quoteShareText(q) {
    if (!q) return "";
    return String(q.ru || "") + "\n— " + String(q.a_ru || "") + "\n\nТайна мыслей · дневник";
  }

  function renderQuoteScreen() {
    const q = quoteOfDay();
    const textEl = $("quote-text");
    const auEl = $("quote-author");
    if (textEl) textEl.textContent = q ? q.ru : "—";
    if (auEl) auEl.textContent = q ? "— " + (q.a_ru || "") : "—";
    const star = $("quote-fav");
    if (star && q) {
      const on = quoteFavHas(q.id);
      star.textContent = on ? "★" : "☆";
      star.classList.toggle("on", on);
      star.setAttribute("aria-pressed", on ? "true" : "false");
      star.title = on ? "Убрать из избранного" : "В избранное";
    }
    const cnt = $("quote-fav-count");
    if (cnt) cnt.textContent = String(quoteFavs.length);
    const list = $("quote-fav-list");
    if (!list) return;
    list.innerHTML = "";
    const items = quoteFavs.slice().reverse().map(quoteById).filter(Boolean);
    if (!items.length) {
      const e = document.createElement("div");
      e.className = "quote-fav-empty";
      e.textContent = "Пока пусто — отметьте цитату звёздочкой ★";
      list.appendChild(e);
      return;
    }
    items.forEach((item) => {
      const row = document.createElement("div");
      row.className = "quote-fav-row";
      row.dataset.quoteId = item.id;
      row.innerHTML = '<span class="quote-fav-main">'
        + '<span class="quote-fav-txt">' + esc(item.ru) + "</span>"
        + '<span class="quote-fav-au">' + esc(item.a_ru || "") + "</span></span>"
        + '<button class="quote-fav-del" type="button" title="Удалить" aria-label="Удалить">✕</button>';
      row.addEventListener("click", (ev) => {
        if (ev.target.closest && ev.target.closest(".quote-fav-del")) return;
        toast("«" + item.ru + "»");   // тап → карточка (текст целиком)
      });
      row.querySelector(".quote-fav-del").addEventListener("click", async (ev) => {
        ev.stopPropagation();
        await quoteToggleFav(item.id);
        renderQuoteScreen();
        toast("Удалено из избранного");
      });
      list.appendChild(row);
    });
  }

  async function openQuoteScreen() {
    await loadQuoteFavs();
    renderQuoteScreen();
    navOpen("quote");
  }

  // ---- п.4 (07.10): карточка «Цитата дня» вверху ленты -------------------------------
  // Текст берётся ТОЙ ЖЕ функцией quoteOfDay() — одна логика с #screen-quote.
  // ✕ = «скрыть до конца дня»: Settings quote_card_hidden = YYYY-MM-DD; на следующий
  // день дата другая → карточка снова видна (без таймеров и фоновых задач).
  async function applyQuoteCard() {
    const card = $("quote-feed-card");
    if (!card) return false;
    const q = quoteOfDay();
    if (!q) { card.classList.add("hidden"); return false; }
    let hideKey = "";
    try { hideKey = String((await Settings.get("quote_card_hidden")) || ""); } catch (e) { hideKey = ""; }
    const show = hideKey !== quoteDayKey();
    const t = $("qfeed-text"), a = $("qfeed-author");
    if (t) t.textContent = q.ru || "";
    if (a) a.textContent = q.a_ru || "";
    card.classList.toggle("hidden", !show);
    return show;
  }

  async function hideQuoteCardToday() {
    try { await Settings.set("quote_card_hidden", quoteDayKey()); } catch (e) { /* ignore */ }
    const card = $("quote-feed-card");
    if (card) card.classList.add("hidden");
    toast("Цитата скрыта до завтра");
  }

  // ------------------------------------------------------- (2) ВОПРОС ДНЯ + ИЗБРАННОЕ
  function questionDayKey(key) { return key || quoteDayKey(); }
  function questionIndexOfDay(key) { return DAILY_QUESTIONS.length ? hashStr(questionDayKey(key)) % DAILY_QUESTIONS.length : -1; }
  function questionOfDay(key) { const i = questionIndexOfDay(key); return i < 0 ? null : DAILY_QUESTIONS[i]; }
  function questionById(id) { return DAILY_QUESTIONS.find((q) => q.id === id) || null; }
  let questionFavs = [];
  let questionCategoryFilter = "all";
  async function loadQuestionFavs() {
    try { const v = await Settings.get("question_favorites"); questionFavs = Array.isArray(v) ? v.filter((x) => typeof x === "string" && questionById(x)) : []; }
    catch (e) { questionFavs = []; }
    return questionFavs;
  }
  async function saveQuestionFavs() {
    try { await Settings.set("question_favorites", questionFavs.slice()); } catch (e) { /* ignore */ }
  }
  function questionFavHas(id) { return questionFavs.indexOf(id) >= 0; }
  async function questionToggleFav(id) {
    if (!questionById(id)) return false;
    if (questionFavHas(id)) questionFavs = questionFavs.filter((x) => x !== id);
    else questionFavs.push(id);
    await saveQuestionFavs();
    return questionFavHas(id);
  }
  async function applyQuestionCard() {
    const card = $("question-feed-card");
    if (!card) return false;
    const q = questionOfDay();
    if (!q) { card.classList.add("hidden"); return false; }
    await loadQuestionFavs();
    $("question-feed-category").textContent = QUESTION_CATEGORIES[q.category] || "Вопрос дня";
    $("question-feed-text").textContent = q.text;
    const fav = $("question-feed-fav");
    fav.textContent = questionFavHas(q.id) ? "★" : "☆";
    fav.setAttribute("aria-pressed", questionFavHas(q.id) ? "true" : "false");
    card.classList.remove("hidden");
    return true;
  }
  function renderQuestionScreen() {
    const q = questionOfDay();
    if (!q) return;
    $("question-category").textContent = QUESTION_CATEGORIES[q.category] || "Вопрос дня";
    $("question-text").textContent = q.text;
    const star = $("question-fav");
    star.textContent = questionFavHas(q.id) ? "★ В избранном" : "☆ В избранное";
    star.setAttribute("aria-pressed", questionFavHas(q.id) ? "true" : "false");

    const categories = $("question-category-list");
    categories.innerHTML = "";
    const filters = [{ id: "all", name: "Все" }].concat(
      Object.keys(QUESTION_CATEGORIES).map((id) => ({ id, name: QUESTION_CATEGORIES[id] }))
    );
    filters.forEach((item) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "question-chip" + (questionCategoryFilter === item.id ? " active" : "");
      btn.dataset.questionCategory = item.id;
      btn.textContent = item.name;
      categories.appendChild(btn);
    });

    const library = $("question-library-list");
    library.innerHTML = "";
    const visible = DAILY_QUESTIONS.filter((item) => questionCategoryFilter === "all" || item.category === questionCategoryFilter);
    visible.forEach((item) => {
      const row = document.createElement("article");
      row.className = "question-library-row";
      row.innerHTML = '<div class="question-fav-category">' + esc(QUESTION_CATEGORIES[item.category] || "Вопрос") + '</div>'
        + '<div class="question-fav-text">' + esc(item.text) + '</div>'
        + '<div class="question-fav-actions"><button type="button" class="quote-btn" data-question-act="answer" data-question-id="' + esc(item.id) + '">Ответить</button>'
        + '<button type="button" class="quote-btn" data-question-act="favorite" data-question-id="' + esc(item.id) + '">' + (questionFavHas(item.id) ? "★ В избранном" : "☆ В избранное") + '</button></div>';
      library.appendChild(row);
    });

    const list = $("question-fav-list");
    list.innerHTML = "";
    const items = questionFavs.slice().reverse().map(questionById).filter(Boolean);
    $("question-fav-count").textContent = String(items.length);
    if (!items.length) {
      const empty = document.createElement("div");
      empty.className = "question-fav-empty";
      empty.textContent = "Пока нет избранных вопросов. Отметьте вопрос звёздочкой, чтобы вернуться к нему позже.";
      list.appendChild(empty);
      return;
    }
    items.forEach((item) => {
      const row = document.createElement("article");
      row.className = "question-fav-row";
      row.innerHTML = '<div class="question-fav-category">' + esc(QUESTION_CATEGORIES[item.category] || "Вопрос") + '</div>'
        + '<div class="question-fav-text">' + esc(item.text) + '</div>'
        + '<div class="question-fav-actions"><button type="button" class="quote-btn" data-question-act="answer" data-question-id="' + esc(item.id) + '">Ответить</button>'
        + '<button type="button" class="quote-btn" data-question-act="remove" data-question-id="' + esc(item.id) + '">Убрать</button></div>';
      list.appendChild(row);
    });
  }
  async function openQuestionScreen() {
    await loadQuestionFavs();
    renderQuestionScreen();
    navOpen("question");
  }
  async function answerQuestion(q) {
    if (!q) return;
    await openEditor(null);
    renderTopic("Вопрос дня");
    editor.innerHTML = "";
    const prompt = document.createElement("div");
    prompt.className = "question-entry-prompt";
    prompt.textContent = q.text;
    editor.appendChild(prompt);
    editor.appendChild(document.createElement("br"));
    editor.appendChild(document.createElement("br"));
    editor.dataset.placeholder = "Напишите свой ответ…";
    editor.focus();
  }
  const QUESTION_TEMPLATE_BY_CATEGORY = {
    day: "Как прошёл день", gratitude: "Благодарность", goals: "Цель дня",
    emotions: "Дневник эмоций", relationships: "Свободный поток", memories: "Рефлексия недели",
  };
  async function answerQuestionWithTemplate(q) {
    if (!q) return;
    const templateName = QUESTION_TEMPLATE_BY_CATEGORY[q.category];
    const tpl = TEMPLATES.find((item) => item.name === templateName) || TEMPLATES.find((item) => item.name === "Свободный поток");
    if (!tpl) return answerQuestion(q);
    await openTemplate(tpl);
    renderTopic("Вопрос дня · " + tpl.name);
    const prompt = document.createElement("div");
    prompt.className = "question-entry-prompt";
    prompt.textContent = q.text;
    editor.insertBefore(prompt, editor.firstChild);
    editor.insertBefore(document.createElement("br"), prompt.nextSibling);
    editor.insertBefore(document.createElement("br"), prompt.nextSibling.nextSibling);
    editor.focus();
  }

  // ------------------------------------------------------- (2) «В ЭТОТ ДЕНЬ»
  function fmtOtdDate(key) {
    if (!key) return "";
    try {
      return new Date(key + "T12:00:00").toLocaleDateString("ru-RU",
        { day: "numeric", month: "long", year: "numeric" });
    } catch (e) { return key; }
  }

  // тема дня (у записи может не быть topic — берём начало текста)
  function otTopic(e) {
    const t = e && e.topic ? String(e.topic).trim() : "";
    if (t) return t;
    const txt = String((e && e.text) || "").trim().replace(/\s+/g, " ");
    return txt ? (txt.length > 48 ? txt.slice(0, 48) + "…" : txt) : "Без темы";
  }

  // записи, у которых день+месяц = сегодня, но год/месяц раньше (прошлые годы/месяцы)
  async function onThisDayEntries() {
    const today = dateKey(new Date());
    const mm = today.slice(5);            // MM-DD
    let active = "main";
    try { active = await activeDiaryId(); } catch (e) { active = "main"; }
    const all = await Entries.all();
    return all.filter((e) => {
      if (!e || entryDiary(e) !== active) return false;
      const k = entryDayKey(e);
      if (!k || k >= today) return false;       // прошлое (не сегодня и не будущее)
      return k.slice(5) === mm;                 // день+месяц совпали
    }).sort((a, b) => String(entryDayKey(b) || "").localeCompare(String(entryDayKey(a) || "")));
  }

  function otDayRow(e) {
    const row = document.createElement("button");
    row.className = "otd-row";
    row.dataset.entryId = String(e.id);
    row.innerHTML = '<span class="otd-main">'
      + '<span class="otd-topic">' + esc(otTopic(e)) + "</span>"
      + '<span class="otd-date">' + esc(fmtOtdDate(entryDayKey(e))) + "</span></span>"
      + (e.mood ? '<span class="otd-mood">' + moodImgHtml(e.mood, "entry-mood-big") + "</span>" : "");
    row.addEventListener("click", () => openDetail(e.id));
    return row;
  }

  async function renderOnThisDay() {
    const list = $("otd-list");
    if (!list) return 0;
    const items = await onThisDayEntries();
    list.innerHTML = "";
    if (!items.length) {
      const e = document.createElement("div");
      e.className = "otd-empty";
      e.textContent = "Пока пусто — записи этого дня появятся со временем";
      list.appendChild(e);
      await refreshOtdBadge(0);
      return 0;
    }
    let lastYear = null;
    items.forEach((e) => {
      const k = String(entryDayKey(e) || "");
      const y = k.slice(0, 4);
      if (y !== lastYear) {
        const yl = document.createElement("div");
        yl.className = "otd-year";
        yl.textContent = y;
        list.appendChild(yl);
        lastYear = y;
      }
      list.appendChild(otDayRow(e));
    });
    await refreshOtdBadge(items.length);
    return items.length;
  }

  async function openOnThisDay() {
    await renderOnThisDay();
    navOpen("onthisday");
  }

  // бейдж у пункта меню «В этот день» (только пока меню «Моё» открыто)
  async function refreshOtdBadge(count) {
    let n = count;
    if (n == null) {
      try { n = (await onThisDayEntries()).length; } catch (e) { n = 0; }
    }
    const b = $("mi-otd-badge");
    if (b) {
      b.textContent = String(n);
      b.classList.toggle("hidden", !n);
    }
    return n;
  }

  // ------------------------------------ (3) ПРЕВЬЮ ЗАПИСИ → ШАРИНГ КАРТИНКОЙ
  // canvas 1080×(по контенту, до 1920). Картинки (фон темы, moodN.png) НЕ растягиваем
  // (правило Алексея 26.09: пропорции сохраняем всегда, картинка видна целиком → contain).
  const SHARE_W = 1080;          // ширина картинки
  const SHARE_MINH = 1080;       // минимум по высоте (квадрат)
  const SHARE_MAXH = 1920;       // максимум по высоте (1080×1920 «по контенту»)
  const SHARE = { id: null, url: "" };

  function cssVar(name, fallback) {
    try {
      const v = getComputedStyle(document.body).getPropertyValue(name);
      return (v && v.trim()) || fallback;
    } catch (e) { return fallback; }
  }

  // #rrggbb → rgba(...,a); иные форматы (rgb/gradient) возвращаем как есть
  function withAlpha(color, a) {
    const c = String(color || "").trim();
    let m = /^#([0-9a-f]{6})$/i.exec(c);
    if (!m) {
      const m3 = /^#([0-9a-f]{3})$/i.exec(c);
      if (m3) { const h = m3[1]; m = [null, h[0] + h[0] + h[1] + h[1] + h[2] + h[2]]; }
    }
    if (m) {
      const n = parseInt(m[1], 16);
      return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + a + ")";
    }
    return c;
  }

  function loadImg(src) {
    return new Promise((resolve) => {
      if (!src) { resolve(null); return; }
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => resolve(null);
      im.src = src;
    });
  }

  // перенос текста по ширине (без обрезки — обрезка по высоте идёт ниже)
  function wrapTextAll(ctx, text, maxW) {
    const out = [];
    String(text == null ? "" : text).split(/\n/).forEach((para) => {
      const words = para.split(/\s+/).filter(Boolean);
      if (!words.length) { out.push(""); return; }
      let line = "";
      words.forEach((w) => {
        const test = line ? line + " " + w : w;
        if (ctx.measureText(test).width <= maxW || !line) line = test;
        else { out.push(line); line = w; }
      });
      if (line) out.push(line);
    });
    return out;
  }

  function trimToWidth(ctx, line, maxW) {
    let s = String(line || "");
    while (s.length > 1 && ctx.measureText(s).width > maxW) s = s.slice(0, -1);
    return s;
  }

  // РИСУЕМ превью. withBg=false — без фоновой картинки (фолбэк, если canvas «загрязнён»
  // file://-картинкой в APK и toDataURL падает SecurityError).
  async function drawShareCanvas(entry, withBg) {
    const cv = $("share-canvas");
    if (!cv || !entry) return "";
    const W = SHARE_W;
    const PAD = 72;
    const FONT = "Rubik, Roboto, 'Segoe UI', system-ui, sans-serif";
    const fDate = "600 40px " + FONT;
    const fTopic = "700 56px " + FONT;
    const fBody = "400 46px " + FONT;
    const fFoot = "500 34px " + FONT;
    const LH = 64, LH_TOPIC = 74;
    const maxW = W - PAD * 2;

    const bg = cssVar("--bg", "#17121f");
    const card = cssVar("--card", "#241c33");
    const fg = cssVar("--text", "#ece7f5");
    const dim = cssVar("--text-dim", "#a99fc0");
    const accent = cssVar("--accent-2", "#a78bfa");

    const dateStr = fmtOtdDate(entryDayKey(entry) || dateKey(new Date()));
    const topic = String(entry.topic || "").trim();
    const body = String(entry.text || "").trim();
    const moodSrc = entry.mood ? (valueFile(entry.mood) || "") : "";

    let ctx = cv.getContext("2d");

    // --- проход 1: измерение объёма (высота «по контенту») ---
    ctx.font = fTopic;
    const topicLines = topic ? wrapTextAll(ctx, topic, maxW) : [];
    ctx.font = fBody;
    const bodyAll = body ? wrapTextAll(ctx, body, maxW) : [];

    const moodImg = moodSrc ? await loadImg(moodSrc) : null;

    const fixed = PAD + 56 /*дата*/
      + (topicLines.length ? topicLines.length * LH_TOPIC + 30 : 0)
      + 40 /*зазор*/
      + 60 /*водяной знак*/ + PAD;
    ctx.font = fBody;
    const linesMax = Math.max(1, Math.floor((SHARE_MAXH - fixed) / LH));
    const bodyLines = bodyAll.slice(0, linesMax);
    const truncated = bodyAll.length > bodyLines.length;
    if (truncated && bodyLines.length) {
      bodyLines[bodyLines.length - 1] = trimToWidth(ctx, bodyLines[bodyLines.length - 1], maxW - 40) + "…";
    }
    let H = fixed + Math.max(1, bodyLines.length) * LH;
    H = Math.max(SHARE_MINH, Math.min(SHARE_MAXH, Math.round(H)));
    const band = Math.round(H * 0.40);   // верхняя полоса: картинка темы + смайл

    // --- проход 2: финальный размер canvas и отрисовка ---
    cv.width = W;
    cv.height = H;
    ctx = cv.getContext("2d");

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // фон темы — contain (НЕ растягиваем): вписываем в полосу по пропорциям картинки
    if (withBg) {
      const art = await loadImg(assetUrl(themeArt(currentTheme(), "feed")));
      if (art && art.width && art.height) {
        const s = Math.min(W / art.width, band / art.height);
        const dw = Math.round(art.width * s), dh = Math.round(art.height * s);
        ctx.drawImage(art, Math.round((W - dw) / 2), Math.round((band - dh) / 2), dw, dh);
        // мягкий переход полосы в цвет фона (без резкого шва)
        try {
          const g = ctx.createLinearGradient(0, band * 0.5, 0, band + 120);
          g.addColorStop(0, withAlpha(bg, 0));
          g.addColorStop(0.75, withAlpha(bg, 0.75));
          g.addColorStop(1, withAlpha(bg, 1));
          ctx.fillStyle = g;
          ctx.fillRect(0, band * 0.5, W, band * 0.5 + 120);
        } catch (e) { /* не-hex палитра скина — без градиента */ }
      }
    }

    // смайл настроения — картинка целиком (moodN.png / data-URI), НЕ растягиваем
    if (moodImg && moodImg.width && moodImg.height) {
      const box = 220;
      const s = Math.min(box / moodImg.width, box / moodImg.height);
      const dw = Math.max(1, Math.round(moodImg.width * s));
      const dh = Math.max(1, Math.round(moodImg.height * s));
      const cx = W - PAD - box / 2;
      const cy = Math.min(band, H - PAD) / 2 + 24;
      ctx.beginPath();
      ctx.arc(cx, cy, box * 0.7, 0, Math.PI * 2);
      ctx.fillStyle = withAlpha(card, 0.86);
      ctx.fill();
      ctx.drawImage(moodImg, Math.round(cx - dw / 2), Math.round(cy - dh / 2), dw, dh);
    }

    let y = Math.max(band, PAD + 40) + 30;
    // дата
    ctx.font = fDate;
    ctx.fillStyle = accent;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(dateStr, PAD, y + 40);
    y += 56 + 30;

    // тема дня
    if (topicLines.length) {
      ctx.font = fTopic;
      ctx.fillStyle = fg;
      topicLines.forEach((ln) => { ctx.fillText(ln, PAD, y + 44); y += LH_TOPIC; });
      y += 30;
    }

    // текст записи
    ctx.font = fBody;
    ctx.fillStyle = fg;
    bodyLines.forEach((ln) => { ctx.fillText(ln, PAD, y + 44); y += LH; });

    // водяной знак
    ctx.font = fFoot;
    ctx.fillStyle = withAlpha(dim, 0.9);
    ctx.textAlign = "center";
    ctx.fillText("Тайна мыслей · дневник", W / 2, H - PAD + 6);
    ctx.textAlign = "left";

    return cv.toDataURL("image/png");
  }

  // PNG-превью записи (data URL). При SecurityError (file://-картинка в APK)
  // автоматически перерисовываем без фона — палитра темы остаётся.
  async function renderSharePng(entry) {
    if (!entry) return "";
    let url = "";
    try { url = await drawShareCanvas(entry, true); } catch (e) { url = ""; }
    if (!url) {
      try { url = await drawShareCanvas(entry, false); } catch (e) { url = ""; }
    }
    return url;
  }

  async function openSharePreview(id) {
    const e = id ? await Entries.get(id) : null;
    if (!e) { toast("Запись не найдена"); return ""; }
    SHARE.id = id;
    SHARE.url = "";
    const ov = $("share-overlay");
    if (ov) ov.classList.remove("hidden");
    const hint = $("share-hint");
    if (hint) hint.textContent = "Готовим картинку…";
    SHARE.url = await renderSharePng(e);
    if (hint) {
      hint.textContent = SHARE.url
        ? "Превью 1080×«по контенту»: фон и палитра темы, дата, настроение, тема дня, текст, «Тайна мыслей · дневник». Картинки — без растяжения."
        : "Не удалось построить превью записи";
    }
    return SHARE.url;
  }

  function closeSharePreview() {
    const ov = $("share-overlay");
    if (ov) ov.classList.add("hidden");
    SHARE.id = null;
  }

  // отдать PNG: в APK — мост VedaBridge.shareImage(base64, fileName) (Intent.ACTION_SEND),
  // в вебе — скачивание blob. Возвращаем {ok, via, bytes, name} (для тестов/QA).
  async function shareEntryImage(id) {
    const target = id == null ? SHARE.id : id;
    const e = target ? await Entries.get(target) : null;
    if (!e) { toast("Запись не найдена"); return { ok: false, via: "none", bytes: 0 }; }
    const url = SHARE.url && SHARE.id === target ? SHARE.url : await renderSharePng(e);
    if (!url) { toast("Не удалось подготовить картинку"); return { ok: false, via: "none", bytes: 0 }; }
    const bytes = url.length;
    const name = "veda-" + (entryDayKey(e) || dateKey(new Date())) + ".png";
    const br = (typeof window !== "undefined") ? window.VedaBridge : null;
    if (br && typeof br.shareImage === "function") {
      try {
        br.shareImage(url.slice(url.indexOf(",") + 1), name);
        toast("Картинка — в «Поделиться»");
        return { ok: true, via: "bridge", bytes: bytes, name: name };
      } catch (err) { /* мост не сработал — падаем в скачивание */ }
    }
    try {
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast("Картинка сохранена");
      return { ok: true, via: "download", bytes: bytes, name: name };
    } catch (err) {
      toast("Не удалось сохранить картинку");
      return { ok: false, via: "none", bytes: bytes, name: name };
    }
  }

  // v0.54: программный доступ к теме для тестов/QA (пункт меню «Темы» больше не переключает тему).
  // v0.86 (Этап B, п.2): openLaunchAction — есть ли в интенте действие (тап по уведомлению) при
  // уже открытом приложении: native onNewIntent вызывает window.VedaApp.openLaunchAction().
  window.VedaApp = Object.assign(window.VedaApp || {}, { setTheme: applyTheme, toggleTheme, currentTheme,
    openDetail, detailGo, detailState: () => ({ list: detail.list.slice(), idx: detail.idx, eye: detail.eye }),
    openLaunchAction: () => handleLaunchAction().catch(() => { /* нет действия — ничего не делаем */ }),
    // ===== v0.89: хуки новых фич для smoke/QA =====
    quoteOfDay: (key) => quoteOfDay(key),
    questionOfDay: (key) => questionOfDay(key),
    questionCount: () => DAILY_QUESTIONS.length,
    questionCategories: () => Object.assign({}, QUESTION_CATEGORIES),
    questionFavorites: () => questionFavs.slice(),
    questionTemplateForCategory: (category) => QUESTION_TEMPLATE_BY_CATEGORY[category] || null,
    answerQuestionWithTemplate: (id) => answerQuestionWithTemplate(questionById(id)),
    questionToggleFav: (id) => questionToggleFav(id),
    openQuestionScreen: () => openQuestionScreen(),
    questionScreenState: () => ({ visible: !!($("screen-question") && !$("screen-question").classList.contains("hidden")), text: $("question-text") ? $("question-text").textContent : "", favorites: $("question-fav-count") ? Number($("question-fav-count").textContent) : 0 }),
    quoteDayKey: () => quoteDayKey(),
    quoteIndexOfDay: (key) => quoteIndexOfDay(key),
    quoteCount: () => quotes().length,
    quoteShareText: (key) => quoteShareText(quoteOfDay(key)),
    quoteFavorites: () => quoteFavs.slice(),
    quoteToggleFav: (id) => quoteToggleFav(id),
    openQuoteScreen: () => openQuoteScreen(),
    // ===== v0.90 (п.5/п.6 + доп. ТЗ): ИИ-помощник, лимит, «Поделиться» =====
    openAiTools: () => openAiTools(),
    closeAiTools: () => closeAiTools(),
    runAiAction: (id, opts) => runAiAction(id, opts),
    aiActions: () => AI_ACTIONS.map((a) => ({ id: a.id, label: a.label, kind: a.kind })),
    aiQuota: () => aiQuota(),
    aiQuotaLine: () => aiQuotaLine(),
    aiSpendOne: () => aiSpendOne(),
    aiSetUsed: async (n) => { await Settings.set("ai_msg_" + aiTodayKey(), Number(n) || 0); return aiUsedToday(); },
    aiTodayKey: () => aiTodayKey(),
    // ===== v0.90: конфигурация с сервера (бот/донат/контакты) =====
    appConfig: () => window.VedaAppConfig || null,
    // v0.91: язык и арт-шапка (для тестов/диагностики)
    setLang: async (l) => { if (LANGS[l]) { currentLang = l; try { await Settings.set("lang", l); } catch (e) { /* ignore */ } applyLangUi(); applyDrawerTitle(); } return currentLang; },
    currentLang: () => currentLang,
    // ===== v0.91: единое дерево меню (для тестов/диагностики) =====
    navItems: () => (typeof window.navItems === "function" ? window.navItems() : []),
    // v0.92: прямые входы в экраны, чей дом теперь НАСТРОЙКИ (для тестов/диагностики)
    openLock: () => openLockManager(),
    openBackupScreen: () => openBackup(),
    openAchievementsScreen: () => openAchieve(),
    openSettingsSection: (id) => { openSettings(); setTimeout(() => setSecToggle(id, true), 260); },
    closeSettings: () => closeSettings(),
    settingsSectionsOpen: () => settingsSectionIds().filter((id) => settingsSectionOpen(id)),
    autoBackupMaybe: (opts) => autoBackupMaybe(opts),
    syncBottomNav: () => { try { syncBottomNav(); } catch (e) { /* ignore */ } },
    reloadAppConfig: () => loadAppConfig(),
    shareText: (t, title) => shareText(t, title),
    insertAtCursor: (t) => aiInsertAtCursor(t),
    openEditor: (id, date) => openEditor(id, date),
    lastEntryId: () => Entries.all().then((list) => {
      const l = list.slice().sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
      return l[0] ? l[0].id : null;
    }),
    entriesCount: () => Entries.all().then((l) => l.length),
    // ===== v0.90 (п.4): Центр помощи (отдельный экран) =====
    openHelp: () => openHelpCenter(),
    closeHelp: () => closeHelpCenter(),
    helpSections: () => { const h = helpData(); return h ? h.sections.map((s) => ({ id: s.id, title: s.title, faq: (s.faq || []).length })) : []; },
    helpVisible: () => { const o = $("help-overlay"); return !!(o && !o.classList.contains("hidden")); },
    deviceInfo: () => deviceInfoText(),
    onThisDayList: () => onThisDayEntries().then((l) => l.map((e) => ({ id: e.id, date: entryDayKey(e), topic: otTopic(e) }))),
    openOnThisDay: () => openOnThisDay(),
    sharePreview: (id) => openSharePreview(id),
    sharePng: (id) => Entries.get(id).then((e) => renderSharePng(e)),
    shareEntryImage: (id) => shareEntryImage(id),
    closeSharePreview: () => closeSharePreview(),
    quoteCard: () => applyQuoteCard(),
    hideQuoteCard: () => hideQuoteCardToday(),
    quoteCardState: () => {
      const c = $("quote-feed-card");
      return { visible: !!(c && !c.classList.contains("hidden")), text: $("qfeed-text") ? $("qfeed-text").textContent : "",
               author: $("qfeed-author") ? $("qfeed-author").textContent : "" };
    } });

  document.readyState === "loading"
    ? document.addEventListener("DOMContentLoaded", start)
    : start();
})();
