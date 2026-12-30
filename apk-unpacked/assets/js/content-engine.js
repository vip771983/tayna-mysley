/* ============================================================================
   Тайна мыслей · Контент-движок (My Diary → Тайна мыслей). СГЕНЕРИРОВАНО — не править вручную!
   Сборка: poc-mydiary/tools/build_content.py
   Источники: poc-mydiary/web/js/engine/{util,assets,catalog,theme,lut}.js
              veda-diary/webapp/tools/content_ui.src.js
   Классический скрипт (file:// в APK не умеет ES-модули). Экспорт: window.MindLogContent
   ============================================================================ */
(function () {
  'use strict';

  // ==================== engine/util.js ====================
// util.js — мелкие помощники PoC-движка (без зависимостей).

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
    else if (k === 'html') node.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of [].concat(children)) {
    if (c === null || c === undefined || c === false) continue;
    node.append(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return node;
}

// v0.54: ЛОКАЛЬНЫЕ каталоги в APK грузятся без fetch (file:// его не поддерживает):
// tools/stage_webapp_content.py собирает assets/content/configs.js → window.__VEDA_CONTENT__.
const LOCAL_JSON = {
  'catalog.json': (r) => r.catalog,
  'fonts.json': (r) => r.fonts,
  'fonts-manifest.json': (r) => r.fontsmanifest || r.fontsManifest,
  'test/photo.json': (r) => r.testPhoto,
  'configs/config_skin.json': (r) => (r.configs || {}).config_skin,
  'configs/config_background.json': (r) => (r.configs || {}).config_background,
  'configs/config_font.json': (r) => (r.configs || {}).config_font,
  'configs/config_sticker.json': (r) => (r.configs || {}).config_sticker,
  'configs/filter.json': (r) => (r.configs || {}).filter,
  'configs/draw_bg.json': (r) => (r.configs || {}).draw_bg,
};

function isFileProtocol() {
  try { return typeof location !== 'undefined' && location.protocol === 'file:'; } catch (e) { return false; }
}

/** Глобальный локальный каталог по URL (или undefined, если такого ключа нет). */
function globalJson(url) {
  const reg = (typeof window !== 'undefined') ? window.__VEDA_CONTENT__ : null;
  if (!reg) return undefined;
  const p = String(url || '').split('?')[0];
  for (const [suffix, pick] of Object.entries(LOCAL_JSON)) {
    if (!p.endsWith(suffix)) continue;
    try {
      const v = pick(reg);
      if (v !== undefined && v !== null) return v;
    } catch (e) { /* ignore */ }
  }
  return undefined;
}

async function fetchJSON(url) {
  const local = globalJson(url);       // база из APK — уже в памяти, fetch не нужен
  if (local !== undefined) return local;
  if (isFileProtocol()) throw new Error(`локальный каталог недоступен без fetch (file://): ${url}`);
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return res.json();
}

function hexToRgb(hex) {
  let h = String(hex || '').trim().replace(/^#/, '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function rgbToHex(rgb) {
  return '#' + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

function withAlpha(hex, alpha) {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}

function luminance(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return 1;
  return (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
}

function contrastText(hex, dark = '#1b1b1f', light = '#ffffff') {
  // Выбираем цвет текста по фактическому WCAG-контрасту, а не по порогу
  // усреднённой яркости: насыщенные синие/красные оттенки иначе ошибочно
  // получают белый текст с недостаточной читаемостью.
  const rgb = hexToRgb(hex);
  if (!rgb) return light;
  const channel = (v) => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  };
  const bg = 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
  const score = (candidate) => {
    const c = hexToRgb(candidate);
    if (!c) return 0;
    const lum = 0.2126 * channel(c[0]) + 0.7152 * channel(c[1]) + 0.0722 * channel(c[2]);
    return (Math.max(bg, lum) + 0.05) / (Math.min(bg, lum) + 0.05);
  };
  return score(dark) >= score(light) ? dark : light;
}

function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0);
}

/** 'bg_moodsad' → 'Moodsad'; 'pinkCloud' → 'Pink Cloud'; 'drawdbg_basic_001' → 'Basic 001' */
function prettifyName(raw) {
  let s = String(raw || '');
  s = s.replace(/^(bg_|skin_|sticker_)/i, '');
  s = s.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
  s = s.split(/[_\-.]+/).filter(Boolean).join(' ');
  return s.replace(/\b\w/g, (c) => c.toUpperCase()).trim() || String(raw || '');
}

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

function fmtCount(n) { return new Intl.NumberFormat('ru-RU').format(n); }

/** Цвета-заглушка по строке: детерминированно, чтобы UI был стабилен между перезагрузками. */
function seedColors(seed) {
  const h = hashStr(seed);
  const hue = h % 360;
  const hue2 = (hue + 40 + (h >> 8) % 120) % 360;
  return [`hsl(${hue} 62% 58%)`, `hsl(${hue2} 55% 34%)`];
}

  // ==================== engine/assets.js ====================
// assets.js — мягкая загрузка ресурсов.
// Главный принцип PoC: отсутствующий файл НЕ ломает страницу, а деградирует
// в детерминированный плейсхолдер (canvas → dataURL) с пометкой «нет файла».


/** Приводит любые их «цвета» (строка с запятыми, массив, мусор) к 2 валидным цветам. */
function normalizeColors(input, fallback) {
  const raw = Array.isArray(input) ? input : (typeof input === 'string' ? input.split(',') : []);
  const valid = raw
    .map((c) => String(c == null ? '' : c).trim())
    .filter((c) => /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(c) || /^rgba?\(/i.test(c) || /^hsla?\(/i.test(c));
  if (valid.length >= 2) return [valid[0], valid[1]];
  if (valid.length === 1) return [valid[0], fallback[1]];
  return fallback;
}

class AssetStore {  /**
   * @param {string} base префикс к корню poc-mydiary/, например '../'
   */
  constructor(base = '../') {
    this.base = base;
    this.images = new Map();   // url → {ok, img, error}
    this.resolved = new Map(); // key → {ok, url}
    this.misses = [];
  }

  /** 'assets://images/x.png' | 'assets/images/x.png' | '../assets/x' → абсолютный для страницы URL */
  url(path) {
    let p = String(path || '');
    if (/^(https?:|data:|blob:)/.test(p)) return p;
    p = p.replace(/^assets:\/\//, 'assets/');
    p = p.replace(/^\.\//, '');
    if (p.startsWith('../')) return p; // уже относительный до корня страницы
    return this.base + p.replace(/^\//, '');
  }

  /** Пробуем кандидатов по очереди; возвращаем первый существующий. */
  async resolve(candidates) {
    const list = [].concat(candidates || []).filter(Boolean);
    if (!list.length) return { ok: false, url: null, tried: [] };
    const key = list.join('|');
    if (this.resolved.has(key)) return this.resolved.get(key);

    const tried = [];
    for (const c of list) {
      const url = this.url(c);
      const img = await this._loadImage(url);
      tried.push({ url, ok: !!img });
      if (img) {
        const r = { ok: true, url, img, tried };
        this.resolved.set(key, r);
        return r;
      }
    }
    if (!this.misses.includes(list[0])) this.misses.push(list[0]);
    const r = { ok: false, url: null, tried };
    this.resolved.set(key, r);
    return r;
  }

  _loadImage(url) {
    if (this.images.has(url)) return this.images.get(url);
    const p = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img.naturalWidth ? img : null);
      img.onerror = () => resolve(null);
      img.src = url;
    });
    this.images.set(url, p);
    return p;
  }

  /**
   * Плейсхолдер: градиент + название. Используется, когда файла нет.
   * @returns {string} dataURL
   */
  placeholder(label, { colors = null, w = 240, h = 320, kind = 'image' } = {}) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    const seed = seedColors(label || 'x');
    const [a, b] = normalizeColors(colors, seed);

    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, a);
    g.addColorStop(1, b);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // диагональная штриховка — визуальный маркер «это заглушка»
    ctx.save();
    ctx.globalAlpha = 0.10;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(2, Math.round(w / 40));
    for (let x = -h; x < w; x += Math.max(10, Math.round(w / 12))) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + h, h);
      ctx.stroke();
    }
    ctx.restore();

    const text = String(label || '');
    const fs = Math.max(10, Math.round(Math.min(w, h) / 9));
    ctx.font = `600 ${fs}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lines = [];
    const words = text.split(/\s+/);
    let line = '';
    for (const word of words) {
      const probe = line ? `${line} ${word}` : word;
      if (ctx.measureText(probe).width > w - 16 && line) { lines.push(line); line = word; }
      else line = probe;
    }
    if (line) lines.push(line);
    const fg = contrastText(a, '#1b1b1f', '#ffffff');
    ctx.fillStyle = fg;
    ctx.globalAlpha = 0.92;
    lines.slice(0, 4).forEach((l, i) => {
      ctx.fillText(l, w / 2, h / 2 + (i - (Math.min(lines.length, 4) - 1) / 2) * (fs * 1.25));
    });
    ctx.globalAlpha = 0.75;
    ctx.font = `500 ${Math.max(9, Math.round(fs * 0.55))}px system-ui, sans-serif`;
    ctx.fillText(kind === 'missing' ? 'файла нет — плейсхолдер' : 'placeholder', w / 2, h - fs * 0.9);
    return c.toDataURL('image/png');
  }
}

  // ==================== engine/catalog.js ====================
// catalog.js — «контент-движок» в схеме My Diary.
//
// Схема (скопирована из их config_*.json):
//   каталог  = showList[] → { identify, label, list[] }
//   элемент  = { identify, coverName, premium, light, colors, localRes }
//
// Дополнительно: strings{} для @string/... меток, groups[] у элемента (обратный индекс),
// synthetic:true — если элемент объявлен в showList, но в списке элементов его нет
// (в их конфигах таких «сирот»: 62 фона). Такие элементы не падают, а получают
// обобщённую запись + плейсхолдер.


const FALLBACK_STRINGS = {
  label_hot: 'Hot', label_dark: 'Dark', label_light: 'Light',
  label_popular: 'Popular', label_artsy: 'Artsy', label_cute: 'Cute',
  label_lifestyle: 'Lifestyle', label_colors: 'Colors', label_premium_free: 'Free',
  label_premium: 'Premium',
};

class Catalog {
  constructor({ id, title, showList = [], elements = {}, strings = {}, meta = {} }) {
    this.id = id;
    this.title = title;
    this.strings = strings;
    this.meta = meta;
    this.byId = new Map();

    // элементы: { identify, coverName, premium, light, colors, localRes, ... }
    for (const [identify, raw] of Object.entries(elements)) {
      this.byId.set(identify, this._normalizeElement(identify, raw));
    }

    // каталог: showList[] → { identify, label, list[] }
    this.showList = showList.map((group) => {
      const ids = (group.list || []).slice();
      return {
        identify: group.identify,
        labelKey: group.label,
        label: this.resolveLabel(group.label),
        list: ids,
        elements: ids.map((id) => this.get(id)),
        autoFill: !!group.autoFill,
      };
    });

    // обратный индекс: элемент → группы, где он встречается
    for (const g of this.showList) {
      for (const e of g.elements) {
        if (!e.groups.includes(g.identify)) e.groups.push(g.identify);
      }
    }
  }

  _normalizeElement(identify, raw = {}) {
    const textColor = raw.chText || raw.text || raw.colors || null;
    return {
      ...raw,                       // сохраняем все их поля (skinId, stickerCount, file, available…)
      identify,
      label: raw.label || prettifyName(identify),
      coverName: raw.coverName || raw.packCover || null,
      premium: !!raw.premium,
      light: !!raw.light,
      colors: textColor || (raw.chBg || null),
      localRes: raw.localRes !== undefined ? !!raw.localRes : true,
      synthetic: !!raw.synthetic,
      groups: raw.groups ? raw.groups.slice() : [],
      raw,
    };
  }

  get(id) {
    if (this.byId.has(id)) return this.byId.get(id);
    // их конфиги местами ссылаются с другим регистром (filter_list 'b&W' vs country 'b&w') —
    // сначала пробуем регистронезависимое совпадение, и только потом синтетический элемент
    const lower = String(id).toLowerCase();
    for (const [key, val] of this.byId) {
      if (key.toLowerCase() === lower) {
        this.caseAliases = this.caseAliases || [];
        this.caseAliases.push({ ref: id, resolvedTo: key });
        return val;
      }
    }
    // «сирота»: есть в showList, нет в описаниях → синтетический элемент
    return this.byId.set(id, this._normalizeElement(id, { synthetic: true })).get(id);
  }

  /** '@string/label_hot' → 'Hot' (их strings.en, затем наш fallback) */
  resolveLabel(label) {
    if (!label) return '';
    if (typeof label !== 'string') return String(label);
    if (!label.startsWith('@string/')) return label;
    const key = label.slice('@string/'.length);
    const dict = this.strings.en || {};
    return dict[key] || FALLBACK_STRINGS[key] || prettifyName(key.replace(/^label_/, ''));
  }

  group(identify) {
    return this.showList.find((g) => g.identify === identify) || null;
  }

  get size() { return this.byId.size; }
}

/** Нормализация имени шрифта: 'Poly Italic' → 'polyitalic' */
function normName(s) {
  return String(s || '').toLowerCase().replace(/[\s_\-.]+/g, '');
}

class ContentEngine {
  /**
   * @param {object} opts
   * @param {string} opts.configs  префикс к configs/ (напр. '../configs/')
   * @param {string} opts.data     префикс к web/data/ (манифесты)
   */
  constructor({ configs = '../configs/', data = 'data/' } = {}) {
    this.configs = configs;
    this.data = data;
    this.catalogs = {};
    this.warnings = [];
    this.loaded = false;
    this.fontManifest = {}; // normName → url
    this.fontFiles = [];
  }

  async load() {
    const [skins, backgrounds, fonts, stickers, filters, drawBg] = await Promise.all([
      fetchJSON(this.configs + 'config_skin.json'),
      fetchJSON(this.configs + 'config_background.json'),
      fetchJSON(this.configs + 'config_font.json'),
      fetchJSON(this.configs + 'config_sticker.json'),
      fetchJSON(this.configs + 'filter.json'),
      fetchJSON(this.configs + 'draw_bg.json').catch(() => ({ list: [] })),
    ]);

    // Манифест файлов шрифтов: сначала наш (web/data/fonts-manifest.json), затем данные free-агента.
    try {
      const man = await fetchJSON(this.data + 'fonts-manifest.json');
      this.fontManifest = man.files || {};
      this.fontFiles = man.list || Object.values(this.fontManifest);
    } catch (e) {
      this.warnings.push('fonts-manifest.json не найден: ' + e.message);
    }
    let fontData = null;
    try {
      fontData = await fetchJSON(this.data + 'fonts.json');
    } catch (e) {
      this.warnings.push('web/data/fonts.json не найден (данные free-агента) — работаю на своём манифесте');
    }

    this.catalogs.skins = this._buildSkins(skins);
    this.catalogs.backgrounds = this._buildBackgrounds(backgrounds);
    this.catalogs.fonts = this._buildFonts(fonts, fontData);
    this.catalogs.stickers = this._buildStickers(stickers);
    this.catalogs.filters = this._buildFilters(filters);
    this.catalogs.drawBg = new Catalog({
      id: 'drawBg', title: 'draw_bg', strings: {},
      showList: [{ identify: 'basic', label: 'Basic', list: (drawBg.list || []).map((x) => x.identify) }],
      elements: Object.fromEntries((drawBg.list || []).map((x) => [x.identify, x])),
    });
    this.loaded = true;
    return this;
  }

  _buildSkins(cfg) {
    const elements = {};
    for (const s of cfg.skins || []) {
      elements[s.skinId] = { ...s, identify: s.skinId, localRes: true };
    }
    return new Catalog({ id: 'skins', title: 'config_skin.json', strings: cfg.strings, showList: cfg.showList, elements, meta: { described: (cfg.skins || []).length } });
  }

  _buildBackgrounds(cfg) {
    const elements = {};
    for (const b of cfg.bgList || []) elements[b.identify] = { ...b, localRes: b.localRes !== false };
    // bgListColors — отдельная галерея градиентов (в их движке отдельный блок каталога)
    const colorsCat = new Catalog({
      id: 'bgColors', title: 'bgListColors', strings: cfg.strings,
      showList: [{ identify: 'colors', label: '@string/label_colors', list: (cfg.bgListColors || []).map((c) => c.identify) }],
      elements: Object.fromEntries((cfg.bgListColors || []).map((c) => [c.identify, c])),
    });
    const cat = new Catalog({ id: 'backgrounds', title: 'config_background.json', strings: cfg.strings, showList: cfg.showList, elements, meta: { described: (cfg.bgList || []).length, gradients: (cfg.bgListColors || []).length } });
    cat.gradients = colorsCat;
    return cat;
  }

  _buildFonts(cfg, fontData) {
    const elements = {};
    const described = cfg.fonts || [];
    const langs = [];
    const byLang = {};

    // все имена, встречающиеся в sort/hide + описанные шрифты
    const names = new Set(described.map((f) => f.fontName));
    for (const [lang, list] of Object.entries(cfg.sort || {})) {
      langs.push(lang);
      (list || []).forEach((n) => names.add(n));
      byLang[lang] = list || [];
    }

    for (const name of names) {
      const d = described.find((f) => f.fontName === name) || {};
      let file = null;
      if (fontData && fontData.fonts && fontData.fonts[name] && fontData.fonts[name].file) {
        file = fontData.fonts[name].file;
      } else if (d.fileName && (this.fontManifest[normName(d.fileName)] || this.fontFiles.some((f) => f.toLowerCase().endsWith(d.fileName.toLowerCase())))) {
        file = this.fontManifest[normName(d.fileName)] || this.fontFiles.find((f) => f.toLowerCase().endsWith(d.fileName.toLowerCase()));
      } else {
        file = this.fontManifest[normName(name)] || null;
      }
      elements[name] = {
        identify: name,
        fontName: name,
        premium: !!d.premium,
        languagesNon: d.languagesNon || [],
        file,
        cssFamily: FONT_ALIASES[name] || null,
        available: !!file || !!FONT_ALIASES[name],
      };
    }

    // каталог по языкам: showList → { identify: lang, label, list[] }
    const showList = langs.map((lang) => {
      const order = (byLang[lang] || []).filter((n, i, a) => a.indexOf(n) === i);
      const hidden = new Set((cfg.hide && cfg.hide[lang]) || []);
      const list = order.filter((n) => !hidden.has(n));
      // добираем шрифты, у которых есть файл, но которых нет в sort этого языка (чтобы 28 файлов не терялись)
      return { identify: lang, label: LANG_LABELS[lang] || lang, list, hidden: Array.from(hidden).filter((h) => order.includes(h)) };
    });

    const cat = new Catalog({ id: 'fonts', title: 'config_font.json', strings: {}, showList, elements, meta: { described: names.size, describedRaw: described.length, langs: langs.length } });
    for (const g of cat.showList) {
      g.hidden = showList.find((s) => s.identify === g.identify).hidden;
    }
    return cat;
  }

  _buildStickers(cfg) {
    const elements = {};
    const free = [];
    const premium = [];
    for (const p of cfg.remotePacks || []) {
      elements[p.packId] = {
        ...p, identify: p.packId, coverName: p.packCover,
        localRes: !!(p.stickerExtra && p.stickerExtra.localRes),
        stickerCount: (p.stickers || []).length,
      };
      (p.premium ? premium : free).push(p.packId);
    }
    return new Catalog({
      id: 'stickers', title: 'config_sticker.json', strings: cfg.strings,
      showList: [
        { identify: 'free', label: '@string/label_premium_free', list: free },
        { identify: 'premium', label: '@string/label_premium', list: premium },
      ],
      elements,
      meta: { described: (cfg.remotePacks || []).length },
    });
  }

  _buildFilters(cfg) {
    const elements = {};
    for (const f of cfg.filter_list || []) {
      elements[f.filter_unique_name] = {
        ...f,
        identify: f.filter_unique_name,
        label: f.filter_label,
        premium: !!f.filter_premium,
        localRes: !!f.filter_downloaded,
        light: false,
      };
    }
    const order = (cfg.country && cfg.country.default) || Object.keys(elements);
    return new Catalog({
      id: 'filters', title: 'filter.json', strings: cfg.strings,
      showList: [{ identify: 'default', label: '@string/label_filters', list: order }],
      elements,
      meta: { described: (cfg.filter_list || []).length },
    });
  }

  summary() {
    const c = this.catalogs || {};
    // v0.54: если каталоги не поднялись (например, локальный JSON недоступен) — не падаем,
    // а отдаём нулевую сводку: движок обязан деградировать мягко, без исключений в UI.
    if (!c.skins || !c.backgrounds || !c.fonts || !c.stickers || !c.filters) {
      return {
        skins: { groups: 0, described: 0, refs: 0 },
        backgrounds: { categories: 0, described: 0, refs: 0, gradients: 0 },
        fonts: { langs: 0, described: 0, describedRaw: 0, withFile: 0, aliases: 0 },
        stickers: { packs: 0, stickers: 0 },
        filters: { count: 0, refs: 0, orphans: 0, caseAliases: [] },
        failed: this.warnings.slice(0, 3),
      };
    }
    const orphans = (cat) => cat.showList.reduce((n, g) => n + g.list.filter((id) => cat.byId.get(id)?.synthetic).length, 0);
    return {
      skins: { groups: c.skins.showList.length, described: c.skins.size, refs: c.skins.showList.reduce((n, g) => n + g.list.length, 0) },
      backgrounds: { categories: c.backgrounds.showList.length, described: c.backgrounds.meta.described, refs: c.backgrounds.showList.reduce((n, g) => n + g.list.length, 0), gradients: c.backgrounds.meta.gradients },
      fonts: { langs: c.fonts.showList.length, described: c.fonts.meta.described, describedRaw: c.fonts.meta.describedRaw, withFile: Array.from(c.fonts.byId.values()).filter((f) => f.file).length, aliases: Array.from(c.fonts.byId.values()).filter((f) => f.cssFamily).length },
      stickers: { packs: c.stickers.size, stickers: Array.from(c.stickers.byId.values()).reduce((n, p) => n + (p.stickerCount || 0), 0) },
      filters: { count: c.filters.size, refs: c.filters.showList[0].list.length, orphans: orphans(c.filters), caseAliases: c.filters.caseAliases || [] },
    };
  }
}

const LANG_LABELS = {
  en: 'English', ru: 'Русский', ja: '日本語', th: 'ไทย', ar: 'العربية', ko: '한국어',
  de: 'Deutsch', es: 'Español', pt: 'Português', it: 'Italiano', fr: 'Français', zh_tw: '中文 (TW)',
};

// Системные/не-файловые шрифты из их config_font.json → CSS-эквивалент
const FONT_ALIASES = {
  Default: 'system-ui',
  Bold: 'system-ui',
  Monospace: 'monospace',
};

  // ==================== engine/theme.js ====================
// theme.js — превращение их скина в CSS-переменные + загрузка их шрифтов.
//
// Их грамматика значений (из config_skin.json):
//   '#RRGGBB' | 'transparent' | '<ref>' | '<ref>-<alpha%>'
//   ref ∈ primary, assist, bg, card, dialog, text, white, black
//   напр. 'primary-20', 'black-60', 'bg-20', 'white-92', 'primary-50'
// Токены, которые ссылаются на другие токены, разворачиваются по цепочке.


const REF_TO_FIELD = {
  primary: 'chPrimary',
  assist: 'chAssist',
  bg: 'chBg',
  card: 'chCard',
  dialog: 'chDialog',
  text: 'chText',
};

/** Разворачивает одно значение скина с учётом ссылок на другие его поля. */
function resolveToken(value, skin, depth = 0) {
  if (value === null || value === undefined) return null;
  const v = String(value).trim();
  if (depth > 5) return null;
  if (v === 'transparent') return 'transparent';
  if (/^#[0-9a-fA-F]{3,8}$/.test(v)) return v;
  if (v === 'white') return '#ffffff';
  if (v === 'black') return '#000000';

  const m = v.match(/^([a-zA-Z]+)(?:-(\d{1,3}))?$/);
  if (m) {
    const [, ref, alpha] = m;
    let base = null;
    if (ref === 'white') base = '#ffffff';
    else if (ref === 'black') base = '#000000';
    else if (REF_TO_FIELD[ref]) base = skin[REF_TO_FIELD[ref]];

    if (base === null || base === undefined) return null;
    if (base === 'transparent') return 'transparent';
    base = resolveToken(base, skin, depth + 1);
    if (!base) return null;
    if (alpha !== undefined) return withAlpha(base, Math.min(100, parseInt(alpha, 10)) / 100);
    return base;
  }
  return null; // напр. имя картинки skin_*_menu — не цвет
}

/** Полная палитра скина (то, что реально красит интерфейс в их приложении). */
function skinPalette(skin) {
  const raw = skin.raw || skin;
  const pick = (k) => resolveToken(raw[k], raw);
  const light = raw.light !== undefined ? !!raw.light : luminance(pick('chBg') || '#ffffff') > 0.6;
  const bg = pick('chBg') || (light ? '#f5f5f7' : '#15161c');
  const primary = pick('chPrimary') || '#7a7cf0';
  const text = pick('chText') || (light ? '#1b1b1f' : '#ffffff');
  return {
    light,
    primary,
    primarySoft: withAlpha(primary, 0.18),
    assist: pick('chAssist') || primary,
    bg,
    card: pick('chCard') || withAlpha('#ffffff', light ? 0.86 : 0.12),
    cardSelect: pick('chCardSelect') || pick('chCard') || bg,
    dialog: pick('chDialog') || (light ? '#ffffff' : '#20212a'),
    text,
    schemeText: pick('chSchemeText') || text,
    menuIcon: pick('chMenuIcon') || primary,
    editIcon: pick('chEditIcon') || (light ? '#000000' : '#ffffff'),
    editIconSelect: pick('chEditIconSelect') || primary,
    mainStart: pick('chMainStart') || 'transparent',
    mainEnd: pick('chMainEnd') || (light ? withAlpha(bg, 0.2) : 'rgba(0,0,0,0.6)'),
    mainCenter: pick('chNewMainCenter') || primary,
    newMainStart: pick('chNewMainStart') || primary,
    newMainEnd: pick('chNewMainEnd') || bg,
    vipStart: pick('chVipStart') || primary,
    vipEnd: pick('chVipEnd') || pick('chCard') || bg,
    vipCard: pick('chVipCard') || pick('chDialog') || bg,
    vipCardText: pick('chVipCardText') || text,
    vipContinueStart: pick('chVipContinueStart') || primary,
    vipContinueEnd: pick('chVipContinueEnd') || primary,
    vipHighlight: pick('chVipHighlight') || primary,
    textOnPrimary: contrastText(primary, '#12131a', '#ffffff'),
    textOnBg: contrastText(bg, '#1b1b1f', '#ffffff'),
    coverName: raw.coverName || null,
    menuImg: raw.menuImg || null,
    newBgImg: raw.newBgImg || null,
    mainHeadImg: raw.mainHeadImg || null,
    calendarImg: raw.calendarImg || null,
  };
}

/** Вешает палитру скина на элемент как CSS-переменные --sk-*. */
function applySkin(node, skin) {
  const p = skinPalette(skin);
  const vars = {
    '--sk-primary': p.primary,
    '--sk-primary-soft': p.primarySoft,
    '--sk-assist': p.assist,
    '--sk-bg': p.bg,
    '--sk-card': p.card,
    '--sk-card-select': p.cardSelect,
    '--sk-dialog': p.dialog,
    '--sk-text': p.text,
    '--sk-scheme-text': p.schemeText,
    '--sk-menu-icon': p.menuIcon,
    '--sk-edit-icon': p.editIcon,
    '--sk-main-start': p.mainStart,
    '--sk-main-end': p.mainEnd,
    '--sk-main-center': p.mainCenter,
    '--sk-new-start': p.newMainStart,
    '--sk-new-end': p.newMainEnd,
    '--sk-vip-start': p.vipStart,
    '--sk-vip-end': p.vipEnd,
    '--sk-vip-card': p.vipCard,
    '--sk-vip-card-text': p.vipCardText,
    '--sk-text-on-primary': p.textOnPrimary,
    '--sk-text-on-bg': p.textOnBg,
  };
  for (const [k, v] of Object.entries(vars)) if (v) node.style.setProperty(k, v);
  node.dataset.skin = skin.identify;
  node.dataset.skinLight = p.light ? '1' : '0';
  return p;
}

/** Загрузка их шрифтов через FontFace API (28 ttf/otf в assets/fonts). */
const fontCache = new Map();
async function ensureFont(entry, assets, { sample = 'AaБб 0123' } = {}) {
  const id = entry.identify || entry.fontName;
  if (entry.cssFamily) return entry.cssFamily;
  if (!entry.file) return null;
  if (fontCache.has(id)) return fontCache.get(id);
  const url = assets.url(entry.file);
  const p = (async () => {
    try {
      const ff = new FontFace(id, `url("${url}")`, { display: 'swap' });
      await ff.load();
      document.fonts.add(ff);
      return `"${id}"`;
    } catch (e) {
      console.warn('[theme] шрифт не загрузился:', id, url, e.message);
      return null;
    }
  })();
  fontCache.set(id, p);
  return p;
}

function fontStack(family) {
  return family ? `${family}, system-ui, sans-serif` : 'system-ui, sans-serif';
}

  // ==================== engine/lut.js ====================
// lut.js — движок фото-фильтров My Diary на canvas.
//
// Их filter.json задаёт фильтр строкой-командой, например:
//   'odLookup assets://images/filter_map_airy.png'
//   'toneCurve assets://images/violet.acv, overlayBlend assets://images/shadow_lit.webp'
//   'saturation 1.9' | 'saturation 0.0f, OverlayBlend assets://images/shadow_lit.webp, toneCurve assets://images/romance.acv'
//   'grayscale' | 'sepiaTone' | 'vignette' | 'boxBlur' | 'Lookup assets://images/color_table_tm01.jpg'
//
// Поддержанные операции (реализованы по форматам их ресурсов):
//   Lookup        — CLUT 512×512 «Hald level 8» (64³ = 512² , индекс r + g·64 + b·4096)
//   odLookup      — 1D-LUT-полоска 256×3: строка 0 → кривая R, 1 → G, 2 → B (значение в своём канале)
//   Lookup1D/dye  — градиентная карта 256×1 (luminance → цвет)
//   toneCurve     — Photoshop .acv (версия 4, кривые: composite, R, G, B, A)
//   overlayBlend  — наложение текстуры (blend mode overlay)
//   saturation x  — насыщенность (1.0 = без изменений)
//   grayscale, sepiaTone, vignette, boxBlur
//
// Незнакомая операция не роняет пайплайн: она попадает в warnings и пропускается.

const OP_NAMES = {
  lookup: 'Lookup (Hald CLUT 512×512)',
  odlookup: 'odLookup (1D-кривые 256×3)',
  gradientmap: 'Градиентная карта (256×1)',
  tonecurve: 'toneCurve (.acv)',
  overlayblend: 'overlayBlend (текстура)',
  saturation: 'saturation',
  grayscale: 'grayscale',
  sepiatone: 'sepiaTone',
  vignette: 'vignette',
  boxblur: 'boxBlur',
};

const OP_LIST_PLACEHOLDER = null;

/** 'odLookup assets://x.png, toneCurve assets://y.acv' → [{name, arg, raw}] */
function parseCommand(cmd) {
  return String(cmd || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((raw) => {
      const m = raw.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*(.*)$/);
      const name = (m ? m[1] : raw).toLowerCase();
      const arg = m ? m[2].trim() : '';
      return { name, arg, raw, known: Object.prototype.hasOwnProperty.call(OP_NAMES, name) };
    });
}

// ---------------------------------------------------------------- .acv (кривые Photoshop)

/** Парсит .acv. Поддерживает версию 4 (5 кривых: composite, R, G, B, A) и старые. */
function parseAcv(buffer) {
  const dv = new DataView(buffer);
  const version = dv.getUint16(0);
  const count = dv.getUint16(2);
  let off = 4;
  const curves = [];
  for (let i = 0; i < count; i++) {
    if (off + 2 > buffer.byteLength) break;
    const n = dv.getUint16(off); off += 2;
    const pts = [];
    for (let j = 0; j < n; j++) {
      if (off + 4 > buffer.byteLength) break;
      pts.push({ x: dv.getUint16(off), y: dv.getUint16(off + 2) });
      off += 4;
    }
    curves.push(pts);
  }
  const ok = off === buffer.byteLength;
  return { version, curves, consumed: off, size: buffer.byteLength, ok };
}

/** Монотонная кубическая интерполяция (Fritsch–Carlson) — как у Фотошопа без перелётов. */
function curveLut(points) {
  const lut = new Uint8Array(256);
  const pts = (points || []).slice().sort((a, b) => a.x - b.x);
  if (pts.length === 0) { for (let i = 0; i < 256; i++) lut[i] = i; return lut; }
  if (pts.length === 1) { lut.fill(clamp(pts[0].y, 0, 255)); return lut; }

  const n = pts.length;
  const dx = [], dy = [], slope = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = Math.max(1e-6, pts[i + 1].x - pts[i].x);
    dy[i] = pts[i + 1].y - pts[i].y;
    slope[i] = dy[i] / dx[i];
  }
  const m = new Array(n).fill(0);
  m[0] = slope[0];
  m[n - 1] = slope[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (slope[i - 1] * slope[i] <= 0) m[i] = 0;
    else m[i] = (slope[i - 1] + slope[i]) / 2;
  }
  // ограничение монотонности
  for (let i = 0; i < n - 1; i++) {
    if (slope[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / slope[i], b = m[i + 1] / slope[i];
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * slope[i];
      m[i + 1] = t * b * slope[i];
    }
  }

  let seg = 0;
  for (let x = 0; x < 256; x++) {
    while (seg < n - 2 && x > pts[seg + 1].x) seg++;
    const x0 = pts[seg].x, x1 = pts[seg].x + dx[seg];
    if (x <= x0) { lut[x] = clamp(pts[seg].y, 0, 255); continue; }
    if (x >= x1) {
      // за пределами сегмента — линейная экстраполяция к границам точек
      const k = seg + 1 < n ? seg : seg;
      const xa = pts[Math.min(k, n - 1)].x, ya = pts[Math.min(k, n - 1)].y;
      const xb = pts[Math.min(k + 1, n - 1)].x, yb = pts[Math.min(k + 1, n - 1)].y;
      const t = (x - xa) / Math.max(1e-6, xb - xa);
      lut[x] = clamp(ya + t * (yb - ya), 0, 255);
      continue;
    }
    const t = (x - x0) / dx[seg];
    const t2 = t * t, t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    const v = h00 * pts[seg].y + h10 * dx[seg] * m[seg] + h01 * pts[seg + 1].y + h11 * dx[seg] * m[seg + 1];
    lut[x] = clamp(v, 0, 255);
  }
  return lut;
}

/** composite-кривая + канальные → три итоговых LUT 256 */
function acvToChannelLuts(parsed) {
  const c = parsed.curves || [];
  const comp = curveLut(c[0] || []);
  const rl = curveLut(c[1] || []), gl = curveLut(c[2] || []), bl = curveLut(c[3] || []);
  const R = new Uint8Array(256), G = new Uint8Array(256), B = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const base = comp[i];
    R[i] = rl[base]; G[i] = gl[base]; B[i] = bl[base];
  }
  return { R, G, B, composite: comp };
}

// ---------------------------------------------------------------- движок

class FilterEngine {
  constructor(assets) {
    this.assets = assets;
    this.specs = new Map();   // command → {ops, unknown}
    this.resources = new Map(); // path → resource
    this.warnings = [];
    this.debug = {};
  }

  /** Разбирает команду и (при необходимости) грузит её ресурсы. */
  async prepare(cmd) {
    const key = String(cmd || '');
    if (this.specs.has(key)) return this.specs.get(key);
    const ops = parseCommand(key);
    const unknown = ops.filter((o) => !o.known);
    if (unknown.length) this.warnings.push(`незнакомые операции в "${key}": ${unknown.map((u) => u.raw).join(', ')}`);

    const prepared = [];
    for (const op of ops) {
      if (!op.known) continue;
      const res = op.arg ? await this._resource(op) : null;
      prepared.push({ ...op, res });
    }
    const spec = { command: key, ops: prepared, unknown };
    this.specs.set(key, spec);
    return spec;
  }

  async _resource(op) {
    const path = op.arg;
    const cacheKey = `${op.name}|${path}`;
    if (this.resources.has(cacheKey)) return this.resources.get(cacheKey);
    let res = null;
    if (op.name === 'lookup' || op.name === 'odlookup' || op.name === 'gradientmap') {
      res = await this._loadPixels(path);
    } else if (op.name === 'tonecurve') {
      res = await this._loadAcv(path);
    } else if (op.name === 'overlayblend') {
      res = await this._loadPixels(path);
    } else {
      res = { kind: 'param', value: parseFloat(op.arg) };
    }
    this.resources.set(cacheKey, res);
    if (!res || res.missing) this.warnings.push(`ресурс не найден: ${path}`);
    return res;
  }

  async _loadPixels(path) {
    const r = await this.assets.resolve([path, path.replace(/^assets:\/\//, 'assets/')]);
    if (!r.ok) return { kind: 'missing', path };
    const img = r.img;
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, c.width, c.height);
    return { kind: 'pixels', path, width: c.width, height: c.height, data: data.data, img, url: r.url };
  }

  async _loadAcv(path) {
    const url = this.assets.url(path);
    try {
      const buf = await (await fetch(url, { cache: 'force-cache' })).arrayBuffer();
      const parsed = parseAcv(buf);
      if (!parsed.ok) this.warnings.push(`${path}: .acv разобран не до конца (${parsed.consumed}/${parsed.size} байт) — версия ${parsed.version}`);
      return { kind: 'acv', path, url, parsed, luts: acvToChannelLuts(parsed) };
    } catch (e) {
      this.warnings.push(`.acv не загружен: ${path} (${e.message})`);
      return { kind: 'missing', path };
    }
  }

  /** Готовит маленький источник для превью. */
  static toCanvas(imgOrCanvas, maxSize = 640) {
    const w0 = imgOrCanvas.naturalWidth || imgOrCanvas.width;
    const h0 = imgOrCanvas.naturalHeight || imgOrCanvas.height;
    const k = Math.min(1, maxSize / Math.max(w0, h0));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w0 * k));
    c.height = Math.max(1, Math.round(h0 * k));
    c.getContext('2d').drawImage(imgOrCanvas, 0, 0, c.width, c.height);
    return c;
  }

  /** Применяет команду к источнику и рисует результат в dstCanvas. */
  async applyInto(src, cmd, dstCanvas, { maxSize = 640 } = {}) {
    const spec = await this.prepare(cmd);
    const srcCanvas = FilterEngine.toCanvas(src, maxSize);
    const w = srcCanvas.width, h = srcCanvas.height;
    dstCanvas.width = w; dstCanvas.height = h;
    const ctx = dstCanvas.getContext('2d', { willReadFrequently: true });
    ctx.clearRect(0, 0, w, h);
    if (!spec.ops.length) {
      ctx.drawImage(srcCanvas, 0, 0);
      return { ops: [], applied: 0, width: w, height: h };
    }

    ctx.drawImage(srcCanvas, 0, 0);
    const image = ctx.getImageData(0, 0, w, h);
    const px = image.data;
    const chain = [];
    let post = null;
    for (const op of spec.ops) {
      const fn = this._opFunction(op, w, h);
      if (!fn) continue;
      if (fn.post) post = fn.post;
      else chain.push(fn.pixel);
    }

    const size = w * h;
    if (chain.length) {
      for (let i = 0; i < size; i++) {
        const o = i * 4;
        let r = px[o], g = px[o + 1], b = px[o + 2];
        const x = i % w, y = (i / w) | 0;
        for (let k = 0; k < chain.length; k++) {
          const res = chain[k](r, g, b, x, y, w, h);
          r = res[0]; g = res[1]; b = res[2];
        }
        px[o] = r; px[o + 1] = g; px[o + 2] = b;
      }
    }
    ctx.putImageData(image, 0, 0);

    if (post) {
      const tmp = document.createElement('canvas');
      tmp.width = w; tmp.height = h;
      tmp.getContext('2d').drawImage(dstCanvas, 0, 0);
      ctx.save();
      ctx.filter = `blur(${post.radius}px)`;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(tmp, 0, 0);
      ctx.restore();
    }
    return { ops: spec.ops.map((o) => o.name), applied: chain.length, width: w, height: h, post };
  }

  _opFunction(op, w, h) {
    const res = op.res;
    switch (op.name) {
      case 'lookup': {
        if (!res || res.kind !== 'pixels') return null;
        const d = res.data, W = res.width;
        if (W !== 512 || res.height !== 512) this.warnings.push(`Lookup: неожиданный размер CLUT ${W}×${res.height} (ожидали 512×512) — читаю как Hald-8`);
        const ri = new Uint16Array(256), gi = new Uint16Array(256), bi = new Uint16Array(256);
        for (let i = 0; i < 256; i++) { ri[i] = Math.round((i * 63) / 255); gi[i] = ri[i]; bi[i] = ri[i]; }
        return { pixel: (r, g, b) => {
          const idx = (ri[r] + gi[g] * 64 + bi[b] * 4096) * 4;
          return [d[idx], d[idx + 1], d[idx + 2]];
        } };
      }
      case 'odlookup': {
        if (!res || res.kind !== 'pixels') return null;
        const d = res.data, W = res.width, H = res.height;
        if (H < 3) this.warnings.push(`odLookup: полоска ${W}×${H}, ожидали 256×3 (R,G,B)`);
        const rowR = new Uint8Array(256), rowG = new Uint8Array(256), rowB = new Uint8Array(256);
        for (let i = 0; i < 256; i++) {
          const x = Math.min(W - 1, Math.round((i * (W - 1)) / 255));
          rowR[i] = d[(0 * W + x) * 4];       // строка 0, значение в R-канале
          rowG[i] = d[(Math.min(1, H - 1) * W + x) * 4 + 1];
          rowB[i] = d[(Math.min(2, H - 1) * W + x) * 4 + 2];
        }
        return { pixel: (r, g, b) => [rowR[r], rowG[g], rowB[b]] };
      }
      case 'gradientmap': {
        if (!res || res.kind !== 'pixels') return null;
        const d = res.data, W = res.width;
        const map = new Uint8Array(256 * 3);
        for (let i = 0; i < 256; i++) {
          const x = Math.min(W - 1, Math.round((i * (W - 1)) / 255)) * 4;
          map[i * 3] = d[x]; map[i * 3 + 1] = d[x + 1]; map[i * 3 + 2] = d[x + 2];
        }
        return { pixel: (r, g, b) => {
          const lum = (0.299 * r + 0.587 * g + 0.114 * b) | 0;
          const o = lum * 3;
          return [map[o], map[o + 1], map[o + 2]];
        } };
      }
      case 'tonecurve': {
        if (!res || res.kind !== 'acv') return null;
        const { R, G, B } = res.luts;
        return { pixel: (r, g, b) => [R[r], G[g], B[b]] };
      }
      case 'overlayblend': {
        if (!res || res.kind !== 'pixels') return null;
        const tw = res.width, th = res.height, d = res.data;
        // текстуру приводим к размеру кадра (билинейно), как это делает их рендер
        const tex = new Float32Array(w * h * 3);
        for (let y = 0; y < h; y++) {
          const sy = (y + 0.5) * th / h - 0.5;
          const y0 = clamp(Math.floor(sy), 0, th - 1), y1 = clamp(y0 + 1, 0, th - 1);
          const fy = clamp(sy - y0, 0, 1);
          for (let x = 0; x < w; x++) {
            const sx = (x + 0.5) * tw / w - 0.5;
            const x0 = clamp(Math.floor(sx), 0, tw - 1), x1 = clamp(x0 + 1, 0, tw - 1);
            const fx = clamp(sx - x0, 0, 1);
            const o = (y * w + x) * 3;
            for (let c = 0; c < 3; c++) {
              const a = d[(y0 * tw + x0) * 4 + c], b2 = d[(y0 * tw + x1) * 4 + c];
              const c2 = d[(y1 * tw + x0) * 4 + c], d2 = d[(y1 * tw + x1) * 4 + c];
              tex[o + c] = (a * (1 - fx) + b2 * fx) * (1 - fy) + (c2 * (1 - fx) + d2 * fx) * fy;
            }
          }
        }
        return { pixel: (r, g, b, x, y) => {
          const o = (y * w + x) * 3;
          const ov = (base, blend) => {
            const bb = base / 255, bv = blend / 255;
            const v = bb < 0.5 ? 2 * bb * bv : 1 - 2 * (1 - bb) * (1 - bv);
            return v * 255;
          };
          return [ov(r, tex[o]), ov(g, tex[o + 1]), ov(b, tex[o + 2])];
        } };
      }
      case 'saturation': {
        const s = (res && res.kind === 'param' && isFinite(res.value)) ? res.value : parseFloat(op.arg);
        const amount = isFinite(s) ? s : 1;
        return { pixel: (r, g, b) => {
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          return [clamp(lum + (r - lum) * amount, 0, 255), clamp(lum + (g - lum) * amount, 0, 255), clamp(lum + (b - lum) * amount, 0, 255)];
        } };
      }
      case 'grayscale':
        return { pixel: (r, g, b) => { const l = 0.299 * r + 0.587 * g + 0.114 * b; return [l, l, l]; } };
      case 'sepiatone':
        return { pixel: (r, g, b) => [
          clamp(0.393 * r + 0.769 * g + 0.189 * b, 0, 255),
          clamp(0.349 * r + 0.686 * g + 0.168 * b, 0, 255),
          clamp(0.272 * r + 0.534 * g + 0.131 * b, 0, 255),
        ] };
      case 'vignette':
        return { pixel: (r, g, b, x, y, ww, hh) => {
          const cx = ww / 2, cy = hh / 2;
          const dx = (x - cx) / cx, dy = (y - cy) / cy;
          const dist = Math.sqrt(dx * dx + dy * dy) / Math.SQRT2;
          const t = clamp((dist - 0.35) / 0.65, 0, 1);
          const k = 1 - 0.72 * t * t;
          return [r * k, g * k, b * k];
        } };
      case 'boxblur': {
        const radius = isFinite(parseFloat(op.arg)) ? parseFloat(op.arg) : 3;
        return { post: { radius } };
      }
      default:
        return null;
    }
  }
}

  // ==================== UI приложения (content_ui.src.js) ====================
// ============================================================================
// ЧАСТЬ 2 (собирается в webapp/js/content-engine.js вместе с engine/*):
// UI раздела «Контент и стили» в самом Тайна мыслей + гибридная загрузка
// (база в APK → кеш IndexedDB → сеть → плейсхолдер).
// ============================================================================

(function () {
  'use strict';

  const CONTENT_BASE = 'assets/content/';
  const SETTINGS_KEY = 'content_state_v1';
  const REMOTE_SETTING = 'content_remote_base';
  const IDB_NAME = 'veda_content_cache';
  const IDB_VERSION = 1;

  /** Те же правила путей, что assetUrl() в app.js: в APK index.html лежит в корне
   *  file:///android_asset/, где нет префикса assets/ — там его надо убрать. */
  function appUrl(p) {
    try {
      if (typeof location !== 'undefined' && location.protocol === 'file:' && p.indexOf('assets/') === 0) {
        return p.slice('assets/'.length);
      }
    } catch (e) { /* ignore */ }
    return p;
  }

  /** v0.91: относительная яркость цвета (для авто-контраста текста в арт-шапке). */
  function hexLum(hex) {
    const c = hexToRgb(hex);
    if (!c) return 0.5;
    const f = (x) => { const v = x / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  }

  function mixHex(a, b, k) {
    const ca = hexToRgb(a), cb = hexToRgb(b);
    if (!ca || !cb) return a || b;
    return rgbToHex([0, 1, 2].map((i) => ca[i] + (cb[i] - ca[i]) * k));
  }

  // ------------------------------------------------------------------ кеш IndexedDB

  class ContentCache {
    constructor() { this.dbp = null; this.memory = new Map(); }

    open() {
      if (this.dbp) return this.dbp;
      this.dbp = new Promise((resolve) => {
        let req;
        try { req = indexedDB.open(IDB_NAME, IDB_VERSION); } catch (e) { resolve(null); return; }
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs', { keyPath: 'key' });
          if (!db.objectStoreNames.contains('json')) db.createObjectStore('json', { keyPath: 'key' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      });
      return this.dbp;
    }

    async _tx(store, mode, fn) {
      const db = await this.open();
      if (!db) return null;
      return new Promise((resolve) => {
        try {
          const t = db.transaction(store, mode);
          const r = fn(t.objectStore(store));
          t.oncomplete = () => resolve(r && 'result' in r ? r.result : null);
          t.onerror = () => resolve(null);
        } catch (e) { resolve(null); }
      });
    }

    getBlob(key) { return this._tx('blobs', 'readonly', (s) => s.get(key)); }
    putBlob(key, blob, meta) { return this._tx('blobs', 'readwrite', (s) => s.put({ key, blob, ts: Date.now(), ...(meta || {}) })); }
    getJson(key) { return this._tx('json', 'readonly', (s) => s.get(key)); }
    putJson(key, value) { return this._tx('json', 'readwrite', (s) => s.put({ key, value, ts: Date.now() })); }

    async stats() {
      const db = await this.open();
      if (!db) return { available: false, blobs: 0, json: 0, bytes: 0 };
      return new Promise((resolve) => {
        try {
          const t = db.transaction(['blobs', 'json'], 'readonly');
          const out = { available: true, blobs: 0, json: 0, bytes: 0 };
          const b1 = t.objectStore('blobs').getAll();
          b1.onsuccess = () => { out.blobs = b1.result.length; out.bytes = b1.result.reduce((n, r) => n + (r.blob ? r.blob.size : 0), 0); };
          const b2 = t.objectStore('json').getAll();
          b2.onsuccess = () => { out.json = b2.result.length; };
          t.oncomplete = () => resolve(out);
          t.onerror = () => resolve(out);
        } catch (e) { resolve({ available: false }); }
      });
    }

    async clear() {
      await this._tx('blobs', 'readwrite', (s) => s.clear());
      await this._tx('json', 'readwrite', (s) => s.clear());
    }
  }

  // ------------------------------------------------------------------ гибридный загрузчик

  class HybridLoader {
    constructor(cache, opts = {}) {
      this.cache = cache;
      this.remoteBase = (opts.remoteBase || '').replace(/\/+$/, '');
      this.ttlMs = (opts.cacheTtlHours || 168) * 3600e3;
      this.log = [];
      this.stats = { local: 0, network: 0, cache: 0, miss: 0, json: 0 };
      this.remoteManifest = null;
      this.remoteState = 'unknown'; // unknown | ok | offline | disabled
    }

    setRemoteBase(url) { this.remoteBase = (url || '').replace(/\/+$/, ''); this.remoteManifest = null; this.remoteState = this.remoteBase ? 'unknown' : 'disabled'; }

    /** JSON: локальная база → сеть → кеш. Никогда не бросает. */
    async json(localPath, remotePath) {
      // ключ кеша разделяем: локальная база и удалённый манифест — разные документы
      const key = 'json:' + (this.remoteBase && remotePath ? 'remote:' + remotePath : 'local:' + localPath);
      const cached = await this.cache.getJson(key);
      const fresh = cached && Date.now() - cached.ts < this.ttlMs;
      if (fresh) { this.stats.json++; return cached.value; }

      if (this.remoteBase && remotePath) {
        try {
          const r = await fetch(this.remoteBase + '/' + remotePath.replace(/^\/+/, ''), { cache: 'no-store' });
          if (r.ok) {
            const v = await r.json();
            this.cache.putJson(key, v);
            this.remoteState = 'ok';
            this.stats.json++;
            return v;
          }
        } catch (e) { this.remoteState = 'offline'; }
      }
      const localGlobal = globalJson(localPath);   // v0.54: база APK — из глобала, без fetch
      if (localGlobal !== undefined) {
        this.stats.json++;
        this.cache.putJson(key, localGlobal);
        return localGlobal;
      }
      if (!isFileProtocol()) {
        try {
          const r = await fetch(appUrl(localPath), { cache: 'no-store' });
          if (r.ok) { const v = await r.json(); this.cache.putJson(key, v); return v; }
        } catch (e) { /* ignore */ }
      }
      if (cached) return cached.value;   // офлайн: устаревший кеш лучше ничего
      return null;
    }

    /** Картинка по относительному пути: кеш → сеть → null (тогда UI ставит плейсхолдер). */
    async remoteAsset(relPath) {
      if (!relPath) { this.stats.miss++; return null; }
      const cached = await this.cache.getBlob(relPath);
      const fresh = cached && Date.now() - cached.ts < this.ttlMs;
      if (fresh) { this.stats.cache++; return URL.createObjectURL(cached.blob); }
      if (this.remoteBase) {
        try {
          const r = await fetch(this.remoteBase + '/' + relPath.replace(/^\/+/, ''));
          if (r.ok) {
            const blob = await r.blob();
            this.cache.putBlob(relPath, blob);
            this.remoteState = 'ok';
            this.stats.network++;
            return URL.createObjectURL(blob);
          }
        } catch (e) { this.remoteState = 'offline'; }
      }
      if (cached) { this.stats.cache++; return URL.createObjectURL(cached.blob); }
      this.stats.miss++;
      return null;
    }

    /** Локальный файл из базового набора (APK) — без сети. */
    baseAsset(relPath) { this.stats.local++; return appUrl(relPath); }

    async manifest() {
      if (this.remoteManifest) return this.remoteManifest;
      this.remoteManifest = await this.json(CONTENT_BASE + 'catalog.json', 'content-catalog.json');
      return this.remoteManifest;
    }
  }

  // ------------------------------------------------------------------ стор ресурсов приложения

  class AppAssetStore extends AssetStore {
    url(p) {
      let s = String(p || '');
      if (/^(https?:|data:|blob:)/.test(s)) return s;
      s = s.replace(/^assets:\/\//, 'assets/');
      // их LUT/ACV-ресурсы кладём в базовый набор content/images/
      if (s.indexOf('assets/images/') === 0) s = CONTENT_BASE + 'images/' + s.slice('assets/images/'.length);
      return appUrl(s);
    }
  }

  // ------------------------------------------------------------------ приложение

  const RESET_VARS = ['--bg', '--bg-soft', '--card', '--card-border', '--text', '--text-dim', '--accent-1', '--accent-2', '--grad', '--content-font', '--ico',
    // v0.55: семантика скина (см. skinVars) — тоже снимаем при сбросе,
    // иначе после «Сбросить» цвета текста на плашках/тени остались бы от скина
    '--ico-active', '--on-primary', '--on-accent', '--on-fab', '--on-image', '--on-image-dark', '--on-accent-dark',
    '--shadow', '--shadow-soft', '--danger', '--danger-soft', '--ok', '--ok-strong',
    '--grad-rose', '--grad-violet', '--shadow-btn-rose', '--shadow-btn-violet', '--shadow-fab',
    '--fab-ring', '--vb-wave', '--vb-dur', '--vb-del',
    // Сброс должен очищать также переменные арт-шапки и баннера серии,
    // которые выставляются skinVars(); иначе после снятия скина они остаются окрашенными.
    '--hero-a', '--hero-b', '--hero-ink',
    '--chall-grad', '--chall-border', '--chall-text', '--chall-text-soft',
    '--chall-dot-done', '--chall-dot-todo', '--chall-dot-next',
    '--chall-emb-bg', '--chall-card-line'];

  /** Зеркало скина в localStorage (v0.55): IndexedDB асинхронен, а тема нужна ДО первого
   *  рендера (никакого мигания старой темы при запуске, в т.ч. в APK на file://).
   *  Читает инлайн-скрипт в <head> index.html. */
  const BOOT_KEY = 'mindlog_skin_boot';
  function writeBoot() {
    try {
      if (!app.state.skin) { localStorage.removeItem(BOOT_KEY); return; }
      const cover = app.state.cover || null;
      localStorage.setItem(BOOT_KEY, JSON.stringify({
        identify: app.state.skin,
        vars: app.state.vars || null,
        cover: cover ? { url: cover.url, ratio: cover.ratio || 0 } : null,
      }));
    } catch (e) { /* нет localStorage — не критично, тема применится после старта */ }
  }

  const app = {
    cache: new ContentCache(),
    loader: null,
    assets: null,
    engine: null,
    filters: null,
    state: { skin: null, background: null, backgroundLabel: '', font: null, pack: null, filter: null, remoteBase: '' },
    baseCatalog: null,
    remoteCatalog: null,
    placeholders: 0,
    started: false,
    dom: {},
  };

  async function settingsGet(key) {
    try { return window.VDB && window.VDB.Settings ? await window.VDB.Settings.get(key) : null; } catch (e) { return null; }
  }
  // п.5 (правка Алексея 19:18): состояние загрузок — в Settings (`downloaded_packs`),
  // чтобы набор сохранялся после перезапуска приложения (и в APK на file://).
  async function downloadedPacks() {
    let v = await settingsGet("downloaded_packs");
    if (!v) v = await settingsGet("dl_packs");            // совместимость с прежним ключом
    return new Set(Array.isArray(v) ? v : []);
  }
  async function markDownloaded(id) {
    const cur = await downloadedPacks();
    cur.add(id);
    await settingsSet("downloaded_packs", Array.from(cur));
    try { window.dispatchEvent(new CustomEvent("mindlog-packs-changed", { detail: { id } })); } catch (e) { /* ignore */ }
    return cur;
  }

  async function settingsSet(key, val) {
    try { if (window.VDB && window.VDB.Settings) await window.VDB.Settings.set(key, val); } catch (e) { /* ignore */ }
  }

  async function start() {
    if (app.started) return;
    app.started = true;
    app.assets = new AppAssetStore('');
    app.loader = new HybridLoader(app.cache, {});
    app.engine = new ContentEngine({ configs: appUrl(CONTENT_BASE + 'configs/'), data: appUrl(CONTENT_BASE) });
    app.filters = new FilterEngine(app.assets);

    const saved = (await settingsGet(SETTINGS_KEY)) || {};
    const remoteSaved = (await settingsGet(REMOTE_SETTING)) || '';
    app.state.remoteBase = saved.remoteBase || remoteSaved || '';
    app.loader.setRemoteBase(app.state.remoteBase);

    app.baseCatalog = await app.loader.json(CONTENT_BASE + 'catalog.json', null);
    app.remoteCatalog = await app.loader.json(CONTENT_BASE + 'catalog.json', 'content-catalog.json');

    try { await app.engine.load(); } catch (e) { console.warn('[content] движок не поднялся:', e); }

    buildDrawerItem();
    buildOverlay();
    buildStickerOverlay();
    buildProOverlay();                       // v0.85: экран «Перейти на ПРО»
    // v0.85: флаг PRO из IndexedDB (демо-биллинг) → класс на <body> снимает замки/бейджи PRO
    const proSaved = !!(await settingsGet(PRO_SETTING));
    await proLoad();                       // v0.85: план/триал/бессрочность/автопродление из IndexedDB
    // Не доверяем локальному флагу PRO: старые версии могли записать его после имитации покупки.
    // Разрешаем только действующий trial или активацию по коду с серверным подтверждением/в офлайн-грейсе.
    const proSource = await settingsGet(PRO_SOURCE_SETTING);
    const codeServerOk = !!(await settingsGet(PRO_CODE_SERVER_SETTING));
    const codeGraceLeft = proSource === 'code' ? await proCodeGraceLeft() : 0;
    const validTrial = !!(app.dom.proTrial && app.dom.proTrialStart && app.dom.proExpires
      && proDaysLeft(app.dom.proExpires) > 0);
    const validCode = proSource === 'code' && (codeServerOk || (codeGraceLeft !== null && codeGraceLeft > 0))
      && (app.dom.proForever || (app.dom.proExpires && proDaysLeft(app.dom.proExpires) > 0));
    if (proSaved && (validTrial || validCode)) {
      app.state.pro = true;
      try { document.body.classList.add('pro'); document.documentElement.dataset.pro = '1'; } catch (e) { /* ignore */ }
    } else {
      app.state.pro = false;
      try { document.body.classList.remove('pro'); document.documentElement.dataset.pro = '0'; } catch (e) { /* ignore */ }
      if (proSaved) await settingsSet(PRO_SETTING, false);
    }
    await proRecompute({ silent: true });   // истёкшие/неподтверждённые доступы не активируются при старте
    if (saved.skin && app.engine.catalogs.skins && app.engine.catalogs.skins.byId && app.engine.catalogs.skins.byId.has(saved.skin)) { applySkin(saved.skin, { silent: true }); }
    if (saved.background) applyBackground(saved.background, { silent: true });
    if (saved.font) applyFont(saved.font, { silent: true });
    if (app.dom.status) renderStatus();
    window.dispatchEvent(new CustomEvent('mindlog-content-ready'));
  }

  // ------------------------------------------------------------------ применение к дневнику

  function setVars(node, vars) {
    for (const [k, v] of Object.entries(vars)) { if (v) node.style.setProperty(k, v); else node.style.removeProperty(k); }
  }

  /** v0.55: ПОЛНЫЙ набор переменных от скина — «единый слой темы».
   *  Помимо палитры (фон/карточки/текст/акценты/градиент/иконки) скин задаёт семантику,
   *  которая раньше жила только в app-теме: тени, danger, текст на плашках, волна голосового,
   *  кольцо FAB. Ставится ИНЛАЙНОМ на <html> и <body> → перебивает html.light/body.light/
   *  body.rose/body.coral (классовые темы), поэтому «Моё», статистика, календарь и прочие
   *  экраны меняются вместе с лентой. */
  function skinVars(p) {
    const shadowTint = mixHex(p.text, p.bg, 0.72);
    const vo = p.textOnPrimary;                       // контрастный текст на плашке скина
    // v0.91 (ТЗ 20:03): арт-шапка бургера — подложка из палитры скина (46 скинов автозаполняются),
    // цвет текста шапки — авто-контраст от яркости подложки (порог 0.55)
    const heroA = mixHex(p.primary, p.bg, 0.35);
    const heroB = mixHex(p.assist, p.card, 0.55);
    const heroLum = (hexLum(heroA) + hexLum(heroB)) / 2;
    // правило ТЗ (0.55) + гарантия контраста ≥ 4.5:1 (светлые палитры скинов иначе дают «белое на светлом»)
    const heroInk = (() => {
      const pick = heroLum < 0.55 ? '#ffffff' : '#3a2c40';
      const alt = pick === '#ffffff' ? '#3a2c40' : '#ffffff';
      const ratio = (a, b) => {
        const l1 = hexLum(a), l2 = hexLum(b);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      };
      const worst = Math.min(ratio(pick, heroA), ratio(pick, heroB));
      return worst >= 4.5 ? pick : alt;
    })();
    return {
      '--hero-a': heroA,
      '--hero-b': heroB,
      '--hero-ink': heroInk,
      '--bg': p.bg,
      '--bg-soft': mixHex(p.bg, p.card, 0.5),
      '--card': p.card,
      '--card-border': p.cardSelect,
      '--text': p.text,
      '--text-dim': mixHex(p.text, p.bg, 0.42),
      '--accent-1': p.primary,
      '--accent-2': p.assist,
      '--grad': `linear-gradient(135deg, ${p.primary}, ${p.assist})`,
      '--ico': p.menuIcon,
      '--ico-active': vo,
      '--on-primary': vo,
      '--on-accent': vo,
      '--on-fab': vo,
      '--on-image': vo,
      '--on-image-dark': p.light ? '#262a33' : vo,
      '--on-accent-dark': p.light ? '#262a33' : vo,
      '--shadow': `0 6px 18px ${withAlpha(shadowTint, p.light ? 0.14 : 0.34)}`,
      '--shadow-soft': `0 2px 10px ${withAlpha(shadowTint, p.light ? 0.10 : 0.28)}`,
      '--danger': mixHex(p.primary, '#e5484d', 0.45),
      '--danger-soft': mixHex(p.primary, p.light ? '#b91c1c' : '#f87171', 0.35),
      '--ok': mixHex('#22a06b', p.primary, 0.15),
      '--ok-strong': mixHex('#1a7f52', p.primary, 0.15),
      '--grad-rose': `linear-gradient(135deg, ${p.primary}, ${p.assist})`,
      '--grad-violet': `linear-gradient(135deg, ${p.assist}, ${p.primary})`,
      '--shadow-btn-rose': `0 6px 16px ${withAlpha(p.primary, 0.35)}`,
      '--shadow-btn-violet': `0 6px 16px ${withAlpha(p.assist, 0.35)}`,
      '--shadow-fab': `0 6px 18px ${withAlpha(p.primary, 0.38)}`,
      '--fab-ring': withAlpha(p.primary, 0.45),
      '--vb-wave': vo,
      '--vb-dur': vo,
      '--vb-del': mixHex(vo, p.primary, 0.35),
      // v0.87 (замечание Алексея): плашка испытания «Серия дней» раньше жила на своей
      // коричнево-кремовой палитре --chall-* из style.css и не реагировала на скины.
      // Выводим её из палитры скина, чтобы баннер был в цвете темы.
      '--chall-grad': `linear-gradient(135deg, ${withAlpha(p.primary, 0.30)}, ${withAlpha(p.assist, 0.22)})`,
      '--chall-border': withAlpha(p.primary, 0.45),
      '--chall-text': p.text,
      '--chall-text-soft': mixHex(p.text, p.bg, 0.35),
      '--chall-dot-done': `linear-gradient(135deg, ${p.primary}, ${p.assist})`,
      '--chall-dot-todo': withAlpha(p.text, 0.16),
      '--chall-dot-next': p.primary,
      '--chall-emb-bg': `radial-gradient(circle at 35% 30%, ${mixHex(p.card, '#ffffff', 0.35)}, ${mixHex(p.card, p.primary, 0.18)})`,
      '--chall-card-line': withAlpha(p.primary, 0.5),
    };
  }

  function applySkin(identify, opts = {}) {
    const item = app.engine && app.engine.catalogs.skins.get(identify);
    if (!item) return null;
    const previousSkin = app.state.skin || null;
    const p = skinPalette(item);
    const vars = skinVars(p);
    setVars(document.documentElement, vars);
    setVars(document.body, vars);
    app.state.vars = vars;
    document.documentElement.dataset.contentSkin = identify;
    app.state.skin = identify;
    applyCover(identify);          // v0.54: обложка скина — в hero дневника и в шапку меню
    // v0.55: приложение перерисовывает фон ленты/меню под скин (app.js слушает событие)
    try {
      window.dispatchEvent(new CustomEvent('mindlog-skin-change', {
        detail: { identify, light: p.light, userInitiated: !opts.silent, changed: previousSkin !== identify }
      }));
    } catch (e) {}
    if (!opts.silent) { toast(`Скин «${prettifyName(identify)}» применён`); persist(); markSelected(); }
    return p;
  }

  /** v0.54 (правка ТЗ Алексея 26.09 06:32): НИКОГДА не растягиваем и не обрезаем картинку.
   *  Пропорции сохраняются всегда, картинка видна целиком: обложка кладётся как
   *  background-size: contain во блок шириной 100% и высотой ПО ПРОПОРЦИЯМ картинки
   *  (aspect-ratio = naturalWidth/naturalHeight). Ни cover, ни 100% 100%, ни фикс. высоты. */
  async function applyCover(identify) {
    if (!identify) { clearCover(); return null; }
    const selected = app.engine && app.engine.catalogs.skins.get(identify);
    // Palette-only themes deliberately have no artwork asset; do not request a
    // non-existent remote/local image or leave a broken cover in the diary.
    if (selected && selected.raw && selected.raw.noCover) { clearCover(); return null; }
    let url = null;
    let group = 'hot';
    try {
      const item = app.engine && app.engine.catalogs.skins.get(identify);
      group = (item && item.groups && item.groups[0]) || 'hot';
      url = await imageForSkin(identify, group);
    } catch (e) { url = null; }
    if (!url) { clearCover(); return null; }
    // ⚠️ url() внутри CSS-переменной резолвится от САМОГО CSS-файла (css/content.css →
    // /css/assets/... — бито), поэтому в переменную кладём АБСОЛЮТНЫЙ url (как assetUrl в app.js).
    let abs = url;
    try { abs = new URL(url, location.href).href; } catch (e) { abs = url; }
    let ratio = 0;
    try {
      ratio = await new Promise((res) => {
        const im = new Image();
        im.onload = () => res((im.naturalWidth && im.naturalHeight) ? (im.naturalWidth / im.naturalHeight) : 0);
        im.onerror = () => res(0);
        im.src = abs;
      });
    } catch (e) { ratio = 0; }
    document.documentElement.style.setProperty('--content-cover', `url("${abs}")`);
    if (ratio > 0) document.documentElement.style.setProperty('--content-cover-ratio', String(ratio));
    else document.documentElement.style.removeProperty('--content-cover-ratio');
    document.documentElement.dataset.contentCover = identify;
    app.state.cover = { identify, url: abs, ratio };
    applyMenuCover(identify, group);   // v0.71: у бокового меню — своя картинка
    writeBoot();   // v0.55: зеркало для мгновенного применения темы при следующем запуске
    return app.state.cover;
  }

  /** v0.71 (правка Алексея 27.09): фон БОКОВОГО МЕНЮ должен отличаться от фона ленты.
   *  Берём отдельную картинку темы `<identify>_menu.webp` (у их тем — skin_X_menu, 840×576);
   *  если её нет — CSS-фолбэк на основную, как было раньше. */
  async function applyMenuCover(identify, group) {
    const clear = () => {
      document.documentElement.style.removeProperty('--content-menu-cover');
      document.documentElement.style.removeProperty('--content-menu-ratio');
    };
    if (!identify) { clear(); return null; }
    let url = null;
    try { url = await imageForSkin(identify, group, 'menu'); } catch (e) { url = null; }
    if (!url) { clear(); return null; }
    let abs = url;
    try { abs = new URL(url, location.href).href; } catch (e) { abs = url; }
    const r = await new Promise((res) => {
      const im = new Image();
      im.onload = () => res((im.naturalWidth && im.naturalHeight) ? (im.naturalWidth / im.naturalHeight) : 0);
      im.onerror = () => res(-1);   // отдельной картинки нет → остаётся основная
      im.src = abs;
    });
    if (r < 0) { clear(); return null; }
    document.documentElement.style.setProperty('--content-menu-cover', `url("${abs}")`);
    if (r > 0) document.documentElement.style.setProperty('--content-menu-ratio', String(r));
    else document.documentElement.style.removeProperty('--content-menu-ratio');
    return abs;
  }

  function clearCover() {
    document.documentElement.style.removeProperty('--content-cover');
    document.documentElement.removeAttribute('data-content-cover');
    document.documentElement.style.removeProperty('--content-cover-ratio');
    document.documentElement.style.removeProperty('--content-menu-cover');
    document.documentElement.style.removeProperty('--content-menu-ratio');
    app.state.cover = null;
    writeBoot();
  }

  function resetSkin() {
    for (const v of RESET_VARS) { document.documentElement.style.removeProperty(v); document.body.style.removeProperty(v); }
    document.documentElement.removeAttribute('data-content-skin');
    clearCover();
    app.state.skin = null;
    app.state.vars = null;
    writeBoot();
    applyFont(app.state.font, { silent: true });
    try { window.dispatchEvent(new CustomEvent('mindlog-skin-change', { detail: { identify: null } })); } catch (e) {}
    toast('Скин сброшен — вернулась тема приложения');
    persist();
    markSelected();
  }

  async function applyBackground(identify, opts = {}) {
    const els = ['screen-main'].map((id) => document.getElementById(id)).filter(Boolean);
    if (!identify) {
      els.forEach((el) => { el.style.backgroundImage = ''; el.style.backgroundSize = ''; el.style.backgroundPosition = ''; });
      document.body.style.backgroundImage = '';
      app.state.background = null; app.state.backgroundLabel = '';
    } else {
      const item = resolveBg(identify);
      if (!item) return null;
      let css = '';
      if (item.gradient) {
        const angle = ({ tl2br: 135, tr2bl: 225, bl2tr: 45, br2tl: 315 })[item.angle] || 135;
        css = `linear-gradient(${angle}deg, ${item.colors.join(', ')})`;
      } else {
        let url = await imageForBackground(item, opts);
        // v0.92 (п.7 ТЗ): если каталог не знает, что файл лежит в APK/веб-папке
        // (`base.backgrounds` был пуст — баг 0.92), пробуем ЛОКАЛЬНЫЙ файл и показываем
        // заглушку только если его реально нет (проверяем загрузкой, чтобы не подсунуть
        // битый url для фонов, которых у нас в сборке нет).
        // Источник правды по списку — scripts/background_registry.py.
        if (!url) {
          const local = await localFileIfExists(item.localPath);
          if (local) { url = local; item.isLocal = true; }
        }
        if (!url) { toast('Файл фона пока нет — показан плейсхолдер'); css = `linear-gradient(160deg, ${item.colors || '#6b7280'}, #1f2937)`; }
        else css = `url("${url}")`;
      }
      els.forEach((el) => { el.style.backgroundImage = css; el.style.backgroundSize = 'cover'; el.style.backgroundPosition = 'center'; });
      document.body.style.backgroundImage = css;
      document.body.style.backgroundSize = 'cover';
      app.state.background = identify;
      app.state.backgroundLabel = (item.gradient ? identify + ' (градиент)' : identify + (item.isLocal ? '' : ' (сеть/кеш)'));
      if (!opts.silent) { toast(`Фон «${prettifyName(identify)}» применён`); persist(); markSelected(); }
    }
    if (app.dom.status && !opts.silent) renderStatus();
    return app.state.background;
  }

  async function applyFont(name, opts = {}) {
    const entry = app.engine && app.engine.catalogs.fonts.byId.get(name);
    if (!entry) return null;
    const family = await ensureFont(entry, app.assets);
    const stack = fontStack(family);
    setVars(document.documentElement, { '--content-font': stack });
    setVars(document.body, { '--content-font': stack });
    document.documentElement.dataset.contentFont = name;
    app.state.font = name;
    if (!opts.silent) { toast(`Шрифт записи: ${name}`); persist(); markSelected(); }
    return stack;
  }

  function resolveBg(identify) {
    const cat = app.engine.catalogs.backgrounds;
    const grads = cat.gradients.byId.get(identify);
    if (grads) return { identify, gradient: true, colors: String(grads.raw.colors).split(',').map((s) => s.trim()), angle: grads.raw.angle };
    const item = cat.byId.get(identify);
    if (!item) return null;
    const groups = item.groups && item.groups.length ? item.groups : ['popular'];
    const local = isInBase('backgrounds', identify);
    const rel = `assets/backgrounds/${identify}.webp`;
    const remote = remoteBgPath(identify) || `assets/backgrounds/${identify}.webp`;
    return { identify, item, groups, isLocal: local, localPath: CONTENT_BASE + 'backgrounds/' + identify + '.webp', remotePath: remote, colors: item.raw.colors, local };
  }

  function isInBase(kind, identify) {
    const cat = app.baseCatalog || {};
    if (kind === 'stickers') return ((cat.base && cat.base.stickerPacks) || []).indexOf(identify) >= 0;
    if (kind === 'backgrounds') return ((cat.base && cat.base.backgrounds) || []).indexOf(identify) >= 0;
    if (kind === 'skins') {
      const b = (cat.base && cat.base.skins) || {};
      return Object.keys(b).some((g) => (b[g] || []).indexOf(identify) >= 0);
    }
    return false;
  }

  function remoteBgPath(identify) {
    const rc = app.remoteCatalog;
    if (!rc || !Array.isArray(rc.backgrounds)) return null;
    const hit = rc.backgrounds.find((b) => b.identify === identify);
    return hit ? hit.file : null;
  }

  function remoteSkinPath(identify) {
    const rc = app.remoteCatalog;
    if (!rc || !Array.isArray(rc.skins)) return null;
    const hit = rc.skins.find((s) => s.identify === identify);
    return hit ? hit.file : null;
  }

  // variant: '' (основная) | 'tile' (превью темы) | 'menu' (фон бокового меню)
  // Если отдельного файла нет — вызывающий код откатывается на основной (onerror).
  // v0.86-а (03.10.2026): у части тем есть ОТДЕЛЬНЫЙ рисунок превью 36:65 (<skin>_tile.webp).
  // Список таких тем ведётся в catalog.json → base.skinTiles (по группам).
  function isInBaseTile(identify, group) {
    const cat = app.baseCatalog || {};
    const t = (cat.base && cat.base.skinTiles) || {};
    const list = t[group] || [];
    if (list.indexOf(identify) >= 0) return true;
    return Object.keys(t).some((g) => (t[g] || []).indexOf(identify) >= 0);
  }

  async function imageForSkin(identify, group, variant) {
    // Lavender Dawn ships a complete local SVG set; use it for all image slots
    // without requiring a remote catalogue or raster conversion.
    if (identify === 'lavender_dawn') {
      const file = variant === 'tile' ? 'lavender_dawn_tile.svg'
        : (variant === 'menu' ? 'lavender_dawn_menu.svg' : 'lavender_dawn_art.svg');
      return app.loader.baseAsset(`${CONTENT_BASE}skins/light/${file}`);
    }
    if (identify === 'art_deco_city') {
      const file = variant === 'tile' ? 'art_deco_city_tile.svg'
        : (variant === 'menu' ? 'art_deco_city_menu.svg' : 'art_deco_city_art.svg');
      return app.loader.baseAsset(`${CONTENT_BASE}skins/dark/${file}`);
    }
    const suffix = variant === 'tile' ? '_tile' : (variant === 'menu' ? '_menu' : '');
    const name = identify + suffix;
    if (isInBase('skins', identify)) {
      if (variant === 'tile' && isInBaseTile(identify, group)) {
        return app.loader.baseAsset(`${CONTENT_BASE}skins/${group}/${identify}_tile.webp`);
      }
      // v0.86 (фикс): базовый (APK) набор содержит ТОЛЬКО основную картинку скина —
      // файлов вида <skin>_tile.webp / <skin>_menu.webp в assets нет. Раньше код всё равно
      // строил такой url → 404 в консоли и «битый локальный файл» в content_smoke на плитке
      // превью (визуально работало за счёт onerror-фолбэка, но запрос был лишний и битый).
      return app.loader.baseAsset(`${CONTENT_BASE}skins/${group}/${identify}.webp`);
    }
    const rel = remoteSkinPath(identify) || `assets/skins/${group}/${name}.webp`;
    return app.loader.remoteAsset(rel);
  }

  async function imageForBackground(info) {
    if (info.local) return app.loader.baseAsset(info.localPath);
    return app.loader.remoteAsset(info.remotePath);
  }

  /** v0.92 (п.7): локальный файл из APK/веб-папки, если он есть (проверка загрузкой).
   *  Нужна как страховка от рассинхрона `base.backgrounds` и от ветки «сеть/кеш». */
  function localFileIfExists(relPath) {
    return new Promise((resolve) => {
      let url = '';
      try { url = app.loader.baseAsset(relPath); } catch (e) { resolve(null); return; }
      if (!url) { resolve(null); return; }
      const img = new Image();
      let done = false;
      const finish = (ok) => { if (done) return; done = true; clearTimeout(timer); resolve(ok ? url : null); };
      const timer = setTimeout(() => finish(false), 3000);
      img.onload = () => finish(!!((img.naturalWidth || 0) > 0));
      img.onerror = () => finish(false);
      try { img.src = url; } catch (e) { finish(false); }
    });
  }

  /** v0.76: встроенные паки стикеров (наши) берутся из assets APK, без сети. */
  function stickerAsset(packId, sid) {
    // v0.79: сначала встроенный data-URI (работает в любом WebView), затем файл из APK/сети
    const inline = (window.__VEDA_STICKERS__ || {})[packId];
    if (inline && inline[sid]) return Promise.resolve(inline[sid]);
    const rel = `assets/stickers/${packId}/${sid}.webp`;
    if (isInBase('stickers', packId)) return Promise.resolve(app.loader.baseAsset(rel));
    return app.loader.remoteAsset(rel);
  }

  /** v0.83: пак стикера — встроенный (наш, есть в APK)? — для панели редактора и магазина. */
  function stickerPackInBase(packId) {
    return isInBase('stickers', packId);
  }

  /** v0.83: разбор ссылки стикера «packId/stickerId» из записи (data-content-sticker). */
  function parseStickerRef(ref) {
    const s = String(ref || '');
    const i = s.indexOf('/');
    if (i <= 0) return null;
    return { packId: s.slice(0, i), stickerId: s.slice(i + 1) };
  }

  /** v0.83: картинка стикера для записи — по сохранённой ссылке (packId/stickerId).
   *  Если в записи лежит готовый src (старые записи) — он приоритетнее. */
  async function resolveStickerSrc(packId, stickerId, storedSrc) {
    if (stickerId == null || !packId) return storedSrc || '';
    const ref = parseStickerRef(String(packId) + '/' + String(stickerId));
    if (!ref) return storedSrc || '';
    try {
      const url = await stickerAsset(ref.packId, ref.stickerId);
      if (url) return url;
    } catch (e) { /* нет арта — отдаём что есть */ }
    return storedSrc || '';
  }

  async function insertSticker(packId, stickerId) {
    const ed = document.getElementById('entry-editor');
    if (!ed) return false;
    const screen = document.getElementById('screen-editor');
    if (screen && screen.classList.contains('hidden')) {
      const addBtn = document.getElementById('btn-nav-add');
      if (addBtn) { addBtn.click(); await new Promise((r) => setTimeout(r, 350)); }
    }
    let src = await stickerAsset(packId, stickerId);
    if (!src) { src = app.assets.placeholder(stickerId, { w: 96, h: 96 }); app.placeholders++; }
    const img = document.createElement('img');
    img.className = 'inline-photo content-sticker';
    // v0.83: ссылка на стикер («packId/stickerId») — источник правды для ленты/редактора;
    // src оставляем как кеш для рендера (в записи сохраняется и он).
    img.dataset.contentSticker = `${packId}/${stickerId}`;
    img.dataset.pack = packId;
    img.dataset.sid = stickerId;
    img.src = src;
    img.alt = 'Стикер';
    const sel = window.getSelection && window.getSelection();
    if (sel && sel.rangeCount && ed.contains(sel.anchorNode)) {
      const r = sel.getRangeAt(0);
      r.deleteContents();
      r.insertNode(img);
      r.setStartAfter(img);
      r.collapse(true);
      sel.removeAllRanges();
      sel.addRange(r);
    } else {
      ed.appendChild(img);
    }
    toast('Стикер вставлен в запись');
    return true;
  }

  async function applyFilterToPhoto(item, cmd) {
    if (!app.demoPhoto) { toast('Сначала выберите фото'); return null; }
    const out = await app.filters.applyInto(app.demoPhoto, cmd, app.dom.photoCanvas, { maxSize: 720 });
    app.state.filter = item ? item.identify : null;
    if (app.dom.photoLabel) app.dom.photoLabel.textContent = item ? `${item.label || item.identify} · ${item.identify}` : 'оригинал';
    if (app.dom.opsBox) {
      const ops = parseCommand(cmd || '');
      app.dom.opsBox.replaceChildren(...(ops.length ? ops.map((o) => el('div', { class: 'ct-op' }, [
        el('b', {}, o.name), el('span', {}, OP_NAMES[o.name] || 'неизвестная'), el('span', {}, o.arg || '—'),
      ])) : [el('div', { class: 'ct-op' }, [el('b', {}, '—'), el('span', {}, 'оригинал')])]));
    }
    renderStatus();
    return out;
  }

  async function insertFilteredPhoto() {
    const cv = app.dom.photoCanvas;
    if (!cv) return false;
    const dataUrl = cv.toDataURL('image/jpeg', 0.9);
    const ed = document.getElementById('entry-editor');
    if (!ed) return false;
    const screen = document.getElementById('screen-editor');
    if (screen && screen.classList.contains('hidden')) {
      document.getElementById('btn-nav-add')?.click();
      await new Promise((r) => setTimeout(r, 350));
    }
    const img = document.createElement('img');
    img.className = 'inline-photo';
    img.src = dataUrl;
    img.alt = 'Фото с фильтром';
    ed.appendChild(img);
    toast('Фото с фильтром добавлено в запись');
    return true;
  }

  function persist() {
    settingsSet(SETTINGS_KEY, { ...app.state });
    writeBoot();   // v0.55: зеркало скина для мгновенного применения при следующем запуске
  }

  // ------------------------------------------------------------------ тосты/статус

  function toast(msg) {
    let t = document.getElementById('content-toast');
    if (!t) {
      t = el('div', { id: 'content-toast', class: 'ct-toast' });
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t.__t);
    t.__t = setTimeout(() => t.classList.remove('show'), 2400);
  }

  async function renderStatus() {
    if (!app.dom.status) return;
    const cache = await app.cache.stats();
    const e = app.engine;
    const s = e ? e.summary() : null;
    const lines = [
      `скин: ${app.state.skin || '— (тема приложения)'}`,
      `фон: ${app.state.backgroundLabel || '—'}`,
      `шрифт записи: ${app.state.font || '—'}`,
      `фильтр: ${app.state.filter || '—'}`,
      `источник: ${app.state.remoteBase || 'локальный набор (APK)'} · сеть: ${app.loader ? app.loader.remoteState : '—'}`,
      `кеш: ${cache.blobs} файлов / ${(cache.bytes / 1024).toFixed(0)} КБ, json: ${cache.json}`,
      s ? `каталоги: скины ${s.skins.described}/${s.skins.refs}, фоны ${s.backgrounds.described}/${s.backgrounds.refs}, шрифты ${s.fonts.withFile}/${s.fonts.described}, паки ${s.stickers.packs}, фильтры ${s.filters.count}` : 'каталоги не загружены',
      `плейсхолдеров: ${app.placeholders}`,
    ];
    app.dom.status.replaceChildren(...lines.map((l) => el('div', { class: 'ct-line' }, l)));
  }

  function markSelected() {
    if (!app.dom.overlay) return;
    app.dom.overlay.querySelectorAll('[data-skin-id]').forEach((n2) => n2.classList.toggle('sel', n2.dataset.skinId === app.state.skin));
    app.dom.overlay.querySelectorAll('[data-bg-id]').forEach((n2) => n2.classList.toggle('sel', n2.dataset.bgId === app.state.background));
    app.dom.overlay.querySelectorAll('[data-font-id]').forEach((n2) => n2.classList.toggle('sel', n2.dataset.fontId === app.state.font));
  }

  // ------------------------------------------------------------------ UI: пункты меню

  /** v0.54: как у них в боковом меню — ровно «Темы» (их general_themes) и
   *  «Магазин стикеров» (их setting_sticker_mall). Отдельного пункта «Контент и стили»
   *  больше нет: всё внутри «Тем». Слова «скины» в текстах UI нет (как у них). */
  function closeDrawerIfOpen() {
    try {
      if (typeof closeDrawerUi === 'function') { closeDrawerUi(); return; }
    } catch (e) { /* ignore */ }
    const ov = document.getElementById('drawer-overlay');
    // ⚠️ в APK-сборке app.js — свой IIFE, его closeDrawerUi() снаружи не виден: закрываем сами
    // (сначала снимаем .open для анимации, затем гарантированно .hidden).
    if (ov) {
      ov.classList.remove('open');
      ov.classList.add('hidden');
    }
  }

  /** Иконка для динамически созданного пункта меню — тот же механизм, что applyIcoMasks()
   *  в app.js (форма = PNG-маска, цвет = var(--ico), размер задаёт скрытый img). */
  function maskIconBox(path) {
    const src = appUrl(path);
    const img = el('img', { class: 'media-ico drawer-ico-img', src, alt: '💬' });
    const box = el('span', { class: 'ico-mask' }, [img]);
    try {
      let abs = src;
      try { abs = new URL(src, location.href).href; } catch (e) { /* оставляем как есть */ }
      box.style.setProperty('--mask', `url("${abs}")`);
    } catch (e) { /* ignore */ }
    return el('span', { class: 'dr-ico' }, [box]);
  }

  function buildDrawerItem() {
    // «Темы» — статичный пункт в index.html (#dr-theme). Перехватываем клик: он открывает
    // экран тем (переключение самой темы приложения осталось в настройках — #set-theme).
    const theme = document.getElementById('dr-theme');
    if (theme && !theme.dataset.storeHook) {
      theme.dataset.storeHook = '1';
      theme.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        closeDrawerIfOpen();
        openThemes();
      }, true);
    }
    // v0.91: пункт «Магазин стикеров» больше НЕ инжектится вручную — он описан в ЕДИНОМ дереве
    // меню (js/app.js → NAV_TREE, группа «Оформление»), откуда рисуются и бургер, и «Моё».
    if (document.getElementById('dr-stickers') && !document.getElementById('dr-stickers').dataset.storeHook) {
      const b = document.getElementById('dr-stickers');
      b.dataset.storeHook = '1';
      b.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        closeDrawerIfOpen();
        openStickers();
      }, true);
    }
  }

  // ------------------------------------------------------------------ UI: экран «Темы»

  function buildOverlay() {
    if (app.dom.overlay) return;
    // v0.55 (правка Алексея 26.09 07:26, скриншот их приложения): в «Темах» — ТОЛЬКО табы-категории
    // и сетка превью тем (у бесплатных — бейдж «Свободный»). Убраны: «Фоны», «Шрифты»,
    // «Фото · фильтры», «Сбросить», футер диагностики (источник догрузки/кеш/плейсхолдеры/статусы)
    // и все пояснительные подписи. Код движка (176 фонов, 28 шрифтов, 18 LUT) НЕ удалён —
    // он вернётся в редактирование записи на этапе D («Украсить» / «Фон» / «Шрифт»).
    const tabs = [['hot', 'Горячий'], ['dark', 'Тёмный'], ['light', 'Светлый'], ['color', 'Цвет']];
    const overlay = el('div', { class: 'ct-overlay hidden', id: 'content-overlay' }, [
      el('header', { class: 'ct-top' }, [
        el('button', { class: 'btn btn-ghost', id: 'ct-close' }, '←'),
        el('div', { class: 'ct-title', id: 'ct-title' }, 'Темы'),
        el('div', { class: 'ct-spacer' }),
      ]),
      el('div', { class: 'ct-tabs', id: 'ct-tabs' }, tabs.map(([t, label]) =>
        el('button', { class: 'ct-tab', dataset: { tab: t }, onclick: () => showTab(t) }, label))),
      el('main', { class: 'ct-body', id: 'ct-body' }),
    ]);
    document.body.appendChild(overlay);
    app.dom.overlay = overlay;
    app.dom.tabs = overlay.querySelector('#ct-tabs');
    app.dom.title = overlay.querySelector('#ct-title');
    app.dom.body = overlay.querySelector('#ct-body');

    overlay.querySelector('#ct-close').addEventListener('click', close);
  }

  // ------------------------------------------------------------------ UI: «Магазин стикеров»

  function buildStickerOverlay() {
    if (app.dom.stOverlay) return;
    const overlay = el('div', { class: 'ct-overlay hidden', id: 'sticker-overlay' }, [
      el('header', { class: 'ct-top' }, [
        el('button', { class: 'btn btn-ghost', id: 'st-close' }, '←'),
        el('div', { class: 'ct-title' }, 'Стикеры'),
        el('div', { class: 'ct-spacer' }),
      ]),
      el('div', { class: 'ct-tabs', id: 'st-tabs' }, [['stickers', 'Все стикеры'], ['mine', 'Мой стикер']].map(([t, label]) =>
        el('button', { class: 'ct-tab', dataset: { tab: t }, onclick: () => showStickerTab(t) }, label))),
      el('main', { class: 'ct-body', id: 'st-body' }),
    ]);
    document.body.appendChild(overlay);
    app.dom.stOverlay = overlay;
    app.dom.stBody = overlay.querySelector('#st-body');
    overlay.querySelector('#st-close').addEventListener('click', closeStickers);
  }

  // ------------------------------------------------------------------ UI: открытие/закрытие

  function openThemes() {
    if (!app.dom.overlay) return;
    pvHide();   // v0.67: «Темы» открываем с закрытой каруселью предпросмотра
    app.dom.overlay.classList.remove('hidden');
    const tab = app.dom.currentTab && app.dom.currentTab !== 'photo' ? app.dom.currentTab : 'hot';
    showTab(tab);
  }
  function open() { openThemes(); }
  function close() {
    pvHide();   // v0.67: закрывая «Темы», закрываем и карусель предпросмотра
    if (app.dom.overlay) app.dom.overlay.classList.add('hidden');
  }
  function openStickers() {
    if (!app.dom.stOverlay) return;
    app.dom.stOverlay.classList.remove('hidden');
    showStickerTab(app.dom.stTab || 'stickers');
  }
  function closeStickers() { if (app.dom.stOverlay) app.dom.stOverlay.classList.add('hidden'); }

  function showStickerTab(name) {
    app.dom.stTab = name;
    app.dom.stOverlay.querySelectorAll('.ct-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    const body = app.dom.stBody;
    body.replaceChildren(el('div', { class: 'ct-loading' }, 'Загрузка…'));
    // v0.83: третье состояние — СТРАНИЦА ПАКА (не таб: открывается тапом по паку)
    const render = name === 'mine' ? renderMySticker(body)
      : (name === 'pack' ? renderStickerPackPage(body, app.dom.stPackId) : renderStickerMall(body));
    Promise.resolve(render)
      .catch((e) => body.replaceChildren(el('div', { class: 'ct-line bad' }, 'Ошибка раздела: ' + e.message)));
  }

  function showTab(name) {
    app.dom.currentTab = name;
    app.dom.view = 'themes';
    if (app.dom.title) app.dom.title.textContent = 'Темы';
    app.dom.overlay.querySelectorAll('.ct-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    const body = app.dom.body;
    body.replaceChildren(el('div', { class: 'ct-loading' }, 'Загрузка…'));
    const fns = {
      hot: () => renderSkins(body, 'hot'),
      dark: () => renderSkins(body, 'dark'),
      light: () => renderSkins(body, 'light'),
      color: () => renderColors(body),
      // v0.55: разделы «Фоны» / «Шрифты» / «Фото · фильтры» убраны из «Тем» (вернутся
      // в редактирование записи, этап D), но рендеры и движок сохранены — на случай возврата.
      backgrounds: () => renderBackgrounds(body),
      fonts: () => renderFonts(body),
      photo: () => renderPhoto(body),
    };
    Promise.resolve((fns[name] || fns.hot)())
      .then(() => renderStatus())
      .catch((e) => body.replaceChildren(el('div', { class: 'ct-line bad' }, 'Ошибка раздела: ' + e.message)));
  }

  // ------------------------------------------------------------------ UI: разделы

  /** палитра темы → CSS-переменные превью (используют и плитка в сетке, и страница карусели) */
  function setSkinVars(node, p) {
    node.style.setProperty('--skin-bg', p.bg);
    node.style.setProperty('--skin-card', p.card);
    node.style.setProperty('--skin-dialog', p.dialog);
    node.style.setProperty('--skin-accent', p.primary);
    node.style.setProperty('--skin-accent-2', p.assist);
    node.style.setProperty('--skin-accent-alt', p.vipContinueStart || p.primary);
    node.style.setProperty('--skin-accent-alt-2', p.vipContinueEnd || p.assist || p.primary);
    node.style.setProperty('--skin-card-line', withAlpha(p.primary, p.light ? 0.18 : 0.28));
    node.style.setProperty('--skin-vip', p.vipStart || p.primary);
    node.style.setProperty('--skin-vip-end', p.vipEnd || p.card);
    node.style.setProperty('--skin-text', p.text);
  }

  /** п.1 (v0.62, их theme_page_item.xml / theme_item_main.xml): превью — МИНИ-МАКЕТ ЭКРАНА ЛЕНТЫ:
   *  шапка-картинка темы (скругление сверху), фон темы, иконки тулбара, строка года,
   *  2 карточки записи из фигур: блок дня + квадрат, полосы текста 45%/55%, ряд из 4 фото.
   *  v0.67: ОДИН и тот же макет для плитки в сетке и для полноэкранной страницы карусели
   *  (в карусели он просто крупнее — масштаб задаётся размером шрифта, размеры внутри в em). */
  function buildScreenMock(p, opts = {}) {
    const mock = el('div', { class: 'tprev' + (opts.name === 'sapphire_night' ? ' tprev-sapphire' : '') });
    const head = el('div', { class: 'tprev-head' });
    let coverImg = null;
    if (opts.cover === false) {
      // Palette-only themes still get a deliberate visual header instead of an empty cover slot.
      head.style.background = `linear-gradient(135deg, ${p.primary}, ${p.assist || p.primary} 58%, ${p.bg})`;
      if (opts.name === 'sapphire_night') head.dataset.skinArtwork = 'sapphire-night';
      if (opts.name === 'autumn') head.dataset.skinArtwork = 'autumn';
      if (opts.name === 'aurora') head.dataset.skinArtwork = 'aurora';
      if (opts.name === 'moon') head.dataset.skinArtwork = 'moon';
      if (opts.name === 'fairy') head.dataset.skinArtwork = 'fairy';
      if (opts.name === 'ginkgo') head.dataset.skinArtwork = 'ginkgo';
      if (opts.name === 'lavender_dawn') head.dataset.skinArtwork = 'lavender-dawn';
    }
    if (opts.cover !== false) {
      coverImg = el('img', { class: 'ct-thumb tprev-cover', loading: 'lazy', alt: '' });
      coverImg.src = app.assets.placeholder(prettifyName(opts.name || ''), { colors: [p.primary, p.bg], w: 200, h: 260 });
      app.placeholders++;
      head.append(coverImg);
    }
    head.append(el('div', { class: 'tprev-icons' }, [el('i'), el('i'), el('i')]));
    const year = el('div', { class: 'tprev-year' }, String(new Date().getFullYear()));
    const card = (withPhotos) => {
      const c = el('div', { class: 'tprev-card' }, [
        el('div', { class: 'tprev-day' }),
        el('div', { class: 'tprev-sq' }),
        el('div', { class: 'tprev-lines' }, [el('div', { class: 'tprev-l1' }), el('div', { class: 'tprev-l2' })]),
      ]);
      if (withPhotos) {
        c.append(el('div', { class: 'tprev-photos' }, [el('i'), el('i'), el('i'), el('i')]));
      }
      return c;
    };
    mock.append(head, year, card(false), card(true));
    return { mock, coverImg };
  }

  /** v0.54: вкладка-категория (Hot / Dark / Light) — сетка обложек ОДНОЙ их группы скинов.
   *  v0.67: тап по плитке НЕ применяет тему сразу, а открывает карусель предпросмотра. */
  async function renderSkins(body, groupId) {
    const cat = app.engine.catalogs.skins;
    const group = cat.showList.find((g) => g.identify === groupId) || cat.showList[0];
    body.replaceChildren();
    // v0.55: только сетка превью (без пояснений, без служебных подписей и счётчиков)
    const grid = el('div', { class: 'ct-grid skins' });
    body.append(grid);
    const list = group.elements.map((x) => x.identify);
    group.elements.forEach((item, i) => {
      const tile = el('div', { class: 'ct-tile portrait', dataset: { skinId: item.identify }, title: prettifyName(item.identify) });
      const p = skinPalette(item);
      setSkinVars(tile, p);
      const hasCover = !(item.raw && item.raw.noCover);
      const built = buildScreenMock(p, { name: item.identify, cover: hasCover });
      tile.append(built.mock);
      // v0.85: с активным PRO бейджи PRO снимаются («Свободный»), без PRO премиум-тема
      // не применяется, а открывает экран «Перейти на Про» (ТЗ 28.09)
      if (item.premium && proIsPro()) tile.append(el('span', { class: 'ct-badge free' }, 'PRO ✓'));
      else if (item.premium) tile.append(el('span', { class: 'ct-badge prem' }, 'PRO'));
      else tile.append(el('span', { class: 'ct-badge free' }, 'Свободный'));
      // v0.67 (заход 42): тап по теме открывает КАРУСЕЛЬ предпросмотра (их activity_theme_gallery),
      // а не применяет тему мгновенно.
      tile.addEventListener('click', () => {
        if (item.premium && !proIsPro()) { openPro(); return; }
        openPreview({ kind: 'skin', group: group.identify, items: list, idx: i });
      });
      grid.append(tile);
      // v0.68: сначала пробуем отдельный рисунок превью (36:65), если его нет — основной
      if (hasCover) imageForSkin(item.identify, group.identify, 'tile').then((url) => {
        if (!url || !built.coverImg) return;
        const img = built.coverImg;
        img.onerror = () => {
          img.onerror = null;
          imageForSkin(item.identify, group.identify).then((u2) => { if (u2) img.src = u2; }).catch(() => { /* плейсхолдер */ });
        };
        img.src = url;
      }).catch(() => { /* плейсхолдер остаётся */ });
    });
    markSelected();
  }

  /** v0.55: вкладка «Цвет» — их цветные фоны (config_background.json → bgListColors,
   *  14 градиентов, `colors: "#a,#b", angle tl2br`). Превью — сам градиент (пропорции плашки),
   *  v0.67 (заход 42): тап открывает карусель предпросмотра (фон применяется кнопкой «ПРИМЕНИТЬ»). */
  async function renderColors(body) {
    const cat = app.engine.catalogs.backgrounds;
    const grads = cat.gradients;
    const ids = ((grads.showList[0] && grads.showList[0].list) || []).filter((id) => grads.byId.get(id));
    body.replaceChildren();
    const grid = el('div', { class: 'ct-grid colors' });
    body.append(grid);
    ids.forEach((id, i) => {
      const g = grads.byId.get(id);
      const angle = ({ tl2br: 135, tr2bl: 225, bl2tr: 45, br2tl: 315 })[g.raw.angle] || 135;
      const tile = el('div', { class: 'ct-tile portrait', dataset: { bgId: id }, title: prettifyName(id) });
      tile.append(el('div', {
        class: 'ct-thumb fill grad',
        style: { background: `linear-gradient(${angle}deg, ${String(g.raw.colors).split(',').join(', ')})` },
      }));
      tile.addEventListener('click', () => openPreview({ kind: 'bg', group: 'colors', items: ids, idx: i }));
      grid.append(tile);
    });
    if (app.state.background) {
      const sel = grid.querySelector(`.ct-tile[data-bg-id="${app.state.background}"]`);
      if (sel) sel.classList.add('sel');
    }
  }

  // ------------------------------- v0.67 (заход 42): КАРУСЕЛЬ ПРЕДПРОСМОТРА ТЕМЫ
  /** Их activity_theme_gallery.xml: тулбар theme_preview_title = «Предварительный просмотр темы»,
   *  ниже заголовок choose_theme = «Выберите тему дневника» (20sp, bold), по центру Banner 960×1920
   *  (полноэкранное превью — наш мини-макет экрана), внизу general_apply = «ПРИМЕНИТЬ» и «Позже».
   *  Листание — свайпом влево/вправо по темам в порядке текущей вкладки; индикатор — точки + 01/02/03.
   *  Тап по плитке в сетке больше НЕ применяет тему мгновенно — только открывает эту карусель. */
  let pvSuppressPop = false;

  function pvState() { return app.dom.pv || null; }

  function buildPreviewOverlay() {
    if (app.dom.pvOverlay) return;
    const ov = el('div', { class: 'ct-overlay pv-overlay hidden', id: 'ct-preview' }, [
      el('header', { class: 'ct-top' }, [
        el('button', { class: 'btn btn-ghost', id: 'pv-close', title: 'Назад' }, '←'),
        el('div', { class: 'ct-title', id: 'pv-title' }, 'Предварительный просмотр темы'),
        el('div', { class: 'ct-spacer' }),
      ]),
      el('div', { class: 'pv-sub', id: 'pv-sub' }, 'Выберите тему дневника'),
      el('div', { class: 'pv-stage', id: 'pv-stage' }, [
        el('div', { class: 'pv-track', id: 'pv-track' }),
        el('button', { class: 'pv-nav prev', id: 'pv-prev', title: 'Предыдущая тема' }, '‹'),
        el('button', { class: 'pv-nav next', id: 'pv-next', title: 'Следующая тема' }, '›'),
      ]),
      el('div', { class: 'pv-ind' }, [
        el('div', { class: 'pv-name', id: 'pv-name' }),
        el('div', { class: 'pv-dots', id: 'pv-dots' }),
        el('div', { class: 'pv-pos', id: 'pv-pos' }, '01 / 01'),
      ]),
      el('footer', { class: 'pv-foot' }, [
        el('button', { class: 'btn btn-primary-violet pv-apply', id: 'pv-apply' }, [
          el('span', {
            class: 'ico-mask pv-vip',
            style: {
              maskImage: `url("${appUrl('assets/ui/masks/workspace_premium.png')}")`,
              WebkitMaskImage: `url("${appUrl('assets/ui/masks/workspace_premium.png')}")`,
            },
          }),
          'ПРИМЕНИТЬ',
        ]),
        el('button', { class: 'btn btn-ghost pv-later', id: 'pv-later' }, 'Позже'),
      ]),
    ]);
    document.body.appendChild(ov);
    app.dom.pvOverlay = ov;
    app.dom.pvStage = ov.querySelector('#pv-stage');
    app.dom.pvTrack = ov.querySelector('#pv-track');
    app.dom.pvDots = ov.querySelector('#pv-dots');
    app.dom.pvPos = ov.querySelector('#pv-pos');
    app.dom.pvName = ov.querySelector('#pv-name');
    app.dom.pvPrev = ov.querySelector('#pv-prev');
    app.dom.pvNext = ov.querySelector('#pv-next');
    ov.querySelector('#pv-close').addEventListener('click', () => pvClose());
    ov.querySelector('#pv-apply').addEventListener('click', () => pvApply());
    ov.querySelector('#pv-later').addEventListener('click', () => pvClose());
    app.dom.pvPrev.addEventListener('click', () => pvGo(-1));
    app.dom.pvNext.addEventListener('click', () => pvGo(1));
    initPreviewSwipe();
  }

  /** Страница карусели = тот же мини-макет, что в сетке, но в рамке экрана 960×1920 (их Banner). */
  function pvPageFor(st, i) {
    const id = st.items[i];
    if (st.kind === 'bg') {
      const g = app.engine.catalogs.backgrounds.gradients.byId.get(id);
      const colors = String((g && g.raw.colors) || '#6b7280,#1f2937').split(',').map((s) => s.trim());
      const angle = ({ tl2br: 135, tr2bl: 225, bl2tr: 45, br2tl: 315 })[g && g.raw.angle] || 135;
      const fg = contrastText(colors[0], '#1b1b1f', '#ffffff');
      const page = el('div', { class: 'pv-page pv-grad', dataset: { bgId: id } });
      page.style.background = `linear-gradient(${angle}deg, ${colors.join(', ')})`;
      page.style.setProperty('--skin-bg', 'transparent');
      page.style.setProperty('--skin-text', fg);
      page.style.setProperty('--skin-card', withAlpha(fg, 0.14));
      page.style.setProperty('--skin-accent', colors[0]);
      page.style.setProperty('--skin-accent-2', colors[1] || colors[0]);
      const phone = el('div', { class: 'pv-phone' });
      phone.append(buildScreenMock({ bg: 'transparent', card: 'transparent', primary: colors[0], assist: colors[1] || colors[0], text: fg }, { name: id, cover: false }).mock);
      page.append(phone);
      return page;
    }
    const item = app.engine.catalogs.skins.get(id);
    const p = skinPalette(item);
    const page = el('div', { class: 'pv-page', dataset: { skinId: id } });
    setSkinVars(page, p);
    const hasCover = !(item && item.raw && item.raw.noCover);
    const built = buildScreenMock(p, { name: id, cover: hasCover });
    const phone = el('div', { class: 'pv-phone' });
    phone.append(built.mock);
    page.append(phone);
    page.__cover = built.coverImg;
    return page;
  }

  /** Картинку темы грузим только для текущей страницы и её соседей (в паках до 46 тем). */
  function pvEnsureImage(i) {
    const st = pvState();
    if (!st || st.kind !== 'skin' || !st.pages) return;
    const page = st.pages[i];
    if (!page || page.dataset.imgLoaded) return;
    page.dataset.imgLoaded = '1';
    const skin = app.engine.catalogs.skins.get(st.items[i]);
    if (skin && skin.raw && skin.raw.noCover) return;
    imageForSkin(st.items[i], st.group, 'tile').then((url) => {
      if (!url || !page.__cover) return;
      const img = page.__cover;
      img.onerror = () => {
        img.onerror = null;
        imageForSkin(st.items[i], st.group).then((u2) => { if (u2) img.src = u2; }).catch(() => { /* плейсхолдер */ });
      };
      img.src = url;
    }).catch(() => { /* плейсхолдер остаётся */ });
  }

  function pvLayout(animate = true) {
    const st = pvState();
    if (!st || !app.dom.pvTrack) return;
    const track = app.dom.pvTrack;
    if (!st.pages) {
      st.pages = st.items.map((_, i) => pvPageFor(st, i));
      track.replaceChildren(...st.pages);
      app.dom.pvDots.replaceChildren(...st.items.map((_, i) =>
        el('button', { class: 'pv-dot', dataset: { idx: i }, onclick: () => pvJump(i) })));
    }
    track.style.transition = animate ? 'transform .26s ease' : 'none';
    track.style.transform = `translateX(${-st.idx * 100}%)`;
    if (!animate) { void track.offsetWidth; track.style.transition = 'transform .26s ease'; }
    const dots = app.dom.pvDots.querySelectorAll('.pv-dot');
    dots.forEach((d, i) => d.classList.toggle('on', i === st.idx));
    app.dom.pvPos.textContent = `${String(st.idx + 1).padStart(2, '0')} / ${String(st.items.length).padStart(2, '0')}`;
    app.dom.pvName.textContent = prettifyName(st.items[st.idx] || '');
    app.dom.pvPrev.disabled = st.idx <= 0;
    app.dom.pvNext.disabled = st.idx >= st.items.length - 1;
    pvEnsureImage(st.idx); pvEnsureImage(st.idx + 1); pvEnsureImage(st.idx - 1);
  }

  function pvGo(step) {
    const st = pvState();
    if (!st) return;
    const next = clamp(st.idx + step, 0, st.items.length - 1);
    if (next === st.idx) return;
    st.idx = next;
    pvLayout(true);
  }

  function pvJump(i) {
    const st = pvState();
    if (!st) return;
    st.idx = clamp(i, 0, st.items.length - 1);
    pvLayout(true);
  }

  /** Свайп влево/вправо листает темы (как их ViewPager2/Banner): порог 40% ширины или быстрый флик.
   *  Жест распознаётся как ГОРИЗОНТАЛЬНЫЙ только если |dx| заметно больше |dy| — вертикальный
   *  скролл и системный «назад» не перехватываются (их же правило: touch-action: pan-y). */
  function initPreviewSwipe() {
    const stage = app.dom.pvStage;
    if (!stage || stage.dataset.swipe) return;
    stage.dataset.swipe = '1';
    let active = false, sx = 0, sy = 0, st0 = 0, horiz = false;
    stage.addEventListener('pointerdown', (ev) => {
      if (ev.button !== undefined && ev.pointerType === 'mouse' && ev.button !== 0) return;
      active = true; sx = ev.clientX; sy = ev.clientY; st0 = Date.now(); horiz = false;
    });
    stage.addEventListener('pointermove', (ev) => {
      if (!active) return;
      const dx = ev.clientX - sx, dy = ev.clientY - sy;
      if (!horiz && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) + 4) horiz = true;
      if (!horiz) return;
      const st = pvState();
      if (!st) return;
      const track = app.dom.pvTrack;
      track.style.transition = 'none';
      track.style.transform = `translateX(calc(${-st.idx * 100}% + ${Math.round(dx)}px))`;
    });
    const finish = (ev) => {
      if (!active) return;
      active = false;
      const dx = (ev.clientX || sx) - sx, dy = (ev.clientY || sy) - sy;
      const st = pvState();
      if (!st) return;
      if (!horiz) { pvLayout(false); return; }
      horiz = false;
      const dt = Math.max(1, Date.now() - st0);
      const w = stage.getBoundingClientRect().width || 1;
      const far = Math.abs(dx) > w * 0.4;
      const flick = Math.abs(dx) > 30 && (Math.abs(dx) / dt) > 0.6;
      if (Math.abs(dx) > Math.abs(dy) && (far || flick)) pvGo(dx < 0 ? 1 : -1);
      else pvLayout(true);
    };
    // ловим завершение жеста на window: палец/мышь может уйти за пределы полосы (как в ленте)
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  }

  /** Открыть карусель предпросмотра: kind='skin' (вкладки Горячий/Тёмный/Светлый/Цвет — скины)
   *  или kind='bg' (вкладка «Цвет» — градиентные фоны). */
  function openPreview(opts) {
    const items = (opts && opts.items ? opts.items : []).slice();
    if (!items.length) return;
    if (!app.dom.pvOverlay) buildPreviewOverlay();
    app.dom.pv = {
      kind: opts.kind || 'skin',
      group: opts.group || 'hot',
      items,
      idx: clamp(opts.idx || 0, 0, items.length - 1),
      pages: null,
    };
    app.dom.pvOverlay.classList.remove('hidden');
    app.dom.pvOverlay.dataset.kind = app.dom.pv.kind;
    pvLayout(false);
    // Android-back закрывает карусель, а не приложение: своя запись истории (как NAV_SUB в app.js)
    if (!(history.state && history.state.__ctPreview)) {
      try { history.pushState({ __ctPreview: true }, ''); } catch (e) { /* ignore */ }
    }
  }

  function pvHide() {
    if (app.dom.pvOverlay) app.dom.pvOverlay.classList.add('hidden');
    app.dom.pv = null;
  }

  /** Закрыть карусель: без применения (кнопка «Позже», крестик, системный «назад»). */
  function pvClose() {
    pvHide();
    if (history.state && history.state.__ctPreview) {
      pvSuppressPop = true;
      try { history.back(); } catch (e) { pvSuppressPop = false; }
    }
  }

  /** «ПРИМЕНИТЬ»: применяет текущую тему карусели ко всем экранам и закрывает. */
  async function pvApply() {
    const st = pvState();
    if (!st) return;
    const id = st.items[st.idx];
    const kind = st.kind;
    pvClose();
    if (kind === 'bg') await applyBackground(id);
    else applySkin(id);   // скин = переменные + обложка + событие для hero/меню (все экраны, включая «Моё»)
  }

  // системная кнопка «назад» при открытой карусели закрывает её
  window.addEventListener('popstate', () => {
    if (pvSuppressPop) { pvSuppressPop = false; return; }
    if (app.dom.pvOverlay && !app.dom.pvOverlay.classList.contains('hidden')) pvHide();
  });

  async function renderBackgrounds(body) {
    const cat = app.engine.catalogs.backgrounds;
    const grads = cat.gradients;
    const cats = [{ identify: 'colors', label: 'Цветные (градиенты)', ids: grads.showList[0].list, gradient: true },
      ...cat.showList.map((g) => ({ identify: g.identify, label: g.label, ids: g.list, gradient: false }))];
    const current = app.dom.bgCat || 'colors';
    body.replaceChildren();
    const row = el('div', { class: 'ct-chips' });
    const wrap = el('div', {});
    body.append(el('div', { class: 'ct-note' }, `Их каталог фонов: ${cat.showList.length} категорий, ${cat.size} фонов + ${grads.size} градиентов. В APK — ${(app.baseCatalog.base.backgrounds || []).length} файлов, остальное догружается по сети.`), row, wrap);
    for (const c of cats) {
      row.append(el('button', {
        class: 'ct-chip' + (c.identify === current ? ' active' : ''),
        onclick: () => { app.dom.bgCat = c.identify; showTab('backgrounds'); },
      }, `${c.label} · ${c.ids.length}`));
    }
    row.append(el('button', { class: 'ct-chip', onclick: () => applyBackground(null) }, 'Убрать фон'));
    const conf = cats.find((c) => c.identify === current) || cats[0];
    const grid = el('div', { class: 'ct-grid bgs' });
    wrap.append(el('div', { class: 'ct-group' }, [el('b', {}, conf.label), grid]));
    for (const id of conf.ids) {
      const tile = el('div', { class: 'ct-tile wide', dataset: { bgId: id }, title: id });
      if (conf.gradient) {
        const g = grads.byId.get(id);
        const angle = ({ tl2br: 135, tr2bl: 225, bl2tr: 45, br2tl: 315 })[g.raw.angle] || 135;
        const img = el('div', { class: 'ct-thumb wide grad', style: { background: `linear-gradient(${angle}deg, ${String(g.raw.colors).split(',').join(', ')})` } });
        tile.append(img, el('div', { class: 'ct-meta' }, [el('b', {}, prettifyName(id)), el('small', {}, g.raw.angle || '')]));
      } else {
        const item = cat.get(id);
        const img = el('img', { class: 'ct-thumb wide', loading: 'lazy', alt: id });
        img.src = app.assets.placeholder(prettifyName(id), { colors: item.raw.colors || null, w: 240, h: 150 });
        app.placeholders++;
        tile.append(img, el('div', { class: 'ct-meta' }, [
          el('b', {}, prettifyName(id)),
          el('small', {}, `${item.light ? 'light' : 'dark'} · ${isInBase('backgrounds', id) ? 'в базе' : 'сеть'}${item.synthetic ? ' · нет описания' : ''}`),
        ]));
        if (item.premium) tile.append(el('span', { class: 'ct-badge ' + (proIsPro() ? 'free' : 'prem') }, proIsPro() ? 'PRO ✓' : 'premium'));
        imageForBackground(resolveBg(id)).then((url) => { if (url) img.src = url; });
      }
      tile.addEventListener('click', () => applyBackground(id));
      grid.append(tile);
    }
    markSelected();
  }

  async function renderFonts(body) {
    const cat = app.engine.catalogs.fonts;
    const lang = app.dom.lang || 'ru';
    body.replaceChildren();
    const row = el('div', { class: 'ct-chips' });
    for (const g of cat.showList) {
      row.append(el('button', { class: 'ct-chip' + (g.identify === lang ? ' active' : ''), onclick: () => { app.dom.lang = g.identify; showTab('fonts'); } }, g.identify));
    }
    const group = cat.group(lang) || cat.showList[0];
    const withFile = group.elements.filter((f) => f.file).length;
    const grid = el('div', { class: 'ct-grid fonts' });
    body.append(el('div', { class: 'ct-note' }, `Их config_font.json: порядок и скрытие по языкам + premium. Для «${lang}»: ${group.elements.length} шрифтов, файлов в базе ${withFile}. Шрифт применяется к тексту записей и редактору.`), row, grid);
    for (const item of group.elements) {
      const tile = el('div', { class: 'ct-font' + (item.available ? '' : ' unavailable'), dataset: { fontId: item.identify } });
      const sample = el('div', { class: 'ct-font-sample' }, 'Сегодня был хороший день · Aa 0123');
      tile.append(sample, el('div', { class: 'ct-font-meta' }, [
        el('small', {}, item.identify),
        el('span', { class: 'ct-chip tiny' + (item.available ? ' ok' : ' bad') }, item.available ? (item.file ? 'файл есть' : 'системный') : 'нет файла'),
      ]));
      // v0.85: без PRO премиум-шрифт не применяется — открывается экран «Перейти на Про»
      tile.addEventListener('click', () => {
        if (item.premium && !proIsPro()) { openPro(); return; }
        applyFont(item.identify);
      });
      if (item.premium) tile.append(el('span', { class: 'ct-badge ' + (proIsPro() ? 'free' : 'prem') }, proIsPro() ? 'PRO ✓' : 'PRO'));
      grid.append(tile);
      if (item.available) {
        ensureFont(item, app.assets).then((family) => { if (family) sample.style.fontFamily = family; });
      }
    }
    markSelected();
  }

  /** v0.54: «Магазин стикеров» → вкладка «Стикеры»: паки из их config_sticker.json
   *  (обложка/название/бейдж Pro|Free). У премиум-пака — кнопка «Получить сейчас».
   *  v0.83 (ТЗ 28.09, п.2): тап по миниатюре БОЛЬШЕ НЕ вставляет стикер в запись —
   *  пак открывается СТРАНИЦЕЙ ПАКА (сетка всех стикеров). Вставка — только из панели
   *  стикеров редактора (кнопка ✨). Пустой список — «Без стикеров». */
  async function renderStickerMall(body) {
    const cat = app.engine.catalogs.stickers;
    body.replaceChildren();
    const seen = new Set();
    const packs = [];
    for (const group of cat.showList) {
      for (const pack of group.elements) {
        if (seen.has(pack.identify)) continue;
        seen.add(pack.identify);
        packs.push(pack);
      }
    }
    if (!packs.length) {
      body.append(el('div', { class: 'st-empty' }, [el('div', { class: 'st-empty-t' }, 'Без стикеров')]));
      return;
    }
    // п.7 (v0.62, их stickerpack_item.xml): строка пака = название 16sp + вес 12sp (серым) + бейдж
    // (Готово / Свободный / Новое / PRO), НИЖЕ — СТРОКА САМИХ СТИКЕРОВ (66dp, миниатюры 48/40dp),
    // справа — кнопка 48dp «скачать» с прогрессом и галочкой; у PRO — замок.
    const dlSet = await downloadedPacks();
    // v0.77 (правка Алексея 27.09): в магазине показываем ТОЛЬКО паки с реальными
    // файлами в приложении (наши) — паки без картинок (их, сетевые) давали «заглушки».
    const own = packs.filter((p) => isInBase('stickers', p.identify));
    const show = own.length ? own : packs;
    const list = el('div', { class: 'st-list' });
    body.append(list);
    for (const pack of show) {
      const label = cat.resolveLabel(pack.raw.packLabel) || prettifyName(pack.identify);
      const size = pack.raw.packSize ? String(pack.raw.packSize) : '—';
      const ids = (pack.raw.stickers || ['001']);   // v0.77: показываем ВСЕ стикеры пака
      const done = dlSet.has(pack.identify);
      const inBase = isInBase('stickers', pack.identify);
      const badgeText = done ? 'Готово' : (pack.premium ? (proIsPro() ? 'PRO ✓' : 'PRO') : (inBase ? 'Свободный' : 'Новое'));
      const badgeCls = done ? 'done' : (pack.premium ? (proIsPro() ? 'done' : 'prem') : 'free');

      const row = el('div', { class: 'st-row', dataset: { packId: pack.identify }, title: label });
      // v0.83: тап по строке/паку — страница пака (сетка стикеров); вставки в запись здесь нет
      row.addEventListener('click', () => openStickerPackPage(pack.identify));
      const head = el('div', { class: 'st-row-head' });
      const main = el('div', { class: 'st-row-main' }, [
        el('b', { class: 'st-row-name' }, label),
        el('span', { class: 'st-row-size' }, size),
      ]);
      head.append(main, el('span', { class: 'ct-badge st-row-badge ' + badgeCls }, badgeText));

      const strip = el('div', { class: 'st-strip', dataset: { strip: pack.identify } });
      ids.forEach((sid) => {
        const th = el('img', { class: 'st-th', loading: 'lazy', alt: '' });
        th.src = app.assets.placeholder(String(sid), { w: 48, h: 48 });
        // v0.83: БЕЗ вставки в запись — только открытие страницы пака (п.2 ТЗ)
        th.addEventListener('click', (ev) => { ev.stopPropagation(); openStickerPackPage(pack.identify); });
        strip.append(th);
        stickerAsset(pack.identify, sid)
          .then((url) => { if (url) th.src = url; }).catch(() => { /* плейсхолдер остаётся */ });
      });
      row.append(head, strip);

      // действие справа: PRO — замок; иначе кнопка скачивания (прогресс → галочка)
      // v0.85: без PRO премиум-пак — замок, тап ведёт на экран «Перейти на Про»;
      // с активным PRO замок снят и пак качается как обычный.
      if (pack.premium && !done && !proIsPro()) {
        head.append(el('button', {
          class: 'st-dl lock', title: 'Доступно в PRO',
          onclick: (ev) => { ev.stopPropagation(); openPro(); },
        }, '🔒'));
      } else if (!done) {
        const btn = el('button', {
          class: 'st-dl', title: 'Скачать пак',
          onclick: async (ev) => {
            ev.stopPropagation();
            if (btn.dataset.busy) return;
            btn.dataset.busy = '1';
            let got = 0;
            btn.textContent = '0/' + ids.length;
            for (const sid of ids) {
              try { const u = await stickerAsset(pack.identify, sid); if (u) got++; } catch (e) { /* нет арта — считаем попытку */ }
              btn.textContent = (Number(btn.textContent.split('/')[0]) + 1) + '/' + ids.length;
            }
            delete btn.dataset.busy;
            await markDownloaded(pack.identify);       // п.2: пак сразу доступен в «Моём стикере» и в редакторе
            btn.textContent = '✓';
            btn.classList.add('done');
            const badge = row.querySelector('.st-row-badge');
            if (badge) { badge.textContent = 'Готово'; badge.className = 'ct-badge st-row-badge done'; }
            toast('Пак «' + label + '» загружен' + (got ? '' : ' (стикеры подставятся после догрузки арта)'));
          },
        }, '⤓');
        head.append(btn);
      } else {
        head.append(el('span', { class: 'st-dl done-static', title: 'Загружено' }, '✓'));
      }

      list.append(row);
    }
  }

  /** v0.83 (п.2 ТЗ): СТРАНИЦА ПАКА — ВСЕ стикеры пака сеткой.
   *  Вставки в запись здесь нет: тап по стикеру только подсказывает, где вставлять;
   *  кнопка «Вставить в записи» открывает редактор с панелью стикеров (правило ТЗ:
   *  «вставка в запись — только из панели стикеров редактора»). */
  async function renderStickerPackPage(body, packId) {
    const cat = app.engine.catalogs.stickers;
    let pack = null;
    for (const g of cat.showList) {
      const hit = g.elements.find((p) => p.identify === packId);
      if (hit) { pack = hit; break; }
    }
    const label = pack ? (cat.resolveLabel(pack.raw.packLabel) || prettifyName(packId)) : prettifyName(packId);
    const ids = (pack && pack.raw.stickers) || [];
    body.replaceChildren();
    const head = el('div', { class: 'st-page-head' }, [
      el('button', { class: 'st-page-back', id: 'st-page-back', title: 'К списку паков' }, '←'),
      el('b', { class: 'st-page-title' }, label),
      el('span', { class: 'ct-badge st-row-badge ' + (pack && pack.premium ? 'prem' : 'free') }, pack && pack.premium ? 'PRO' : 'Свободный'),
    ]);
    head.querySelector('#st-page-back').addEventListener('click', () => showStickerTab('stickers'));
    body.append(head);
    if (!ids.length) {
      body.append(el('div', { class: 'st-empty' }, [el('div', { class: 'st-empty-t' }, 'Стикеров нет')]));
      return;
    }
    const grid = el('div', { class: 'st-page-grid' });
    ids.forEach((sid) => {
      const cell = el('button', { class: 'st-page-cell', title: sid });
      const img = el('img', { class: 'st-page-st', loading: 'lazy', alt: '' });
      img.src = app.assets.placeholder(String(sid), { w: 96, h: 96 });
      cell.append(img);
      cell.addEventListener('click', () => toast('Стикер вставляется в записи: откройте редактор и нажмите ✨'));
      grid.append(cell);
      stickerAsset(packId, sid).then((u) => { if (u) img.src = u; }).catch(() => { /* плейсхолдер */ });
    });
    body.append(grid);
    const foot = el('div', { class: 'st-page-foot' }, [
      el('span', { class: 'st-page-note' }, `Стикеров: ${ids.length} · вставка — из редактора (✨)`),
      el('button', { class: 'btn btn-primary-violet', id: 'st-page-insert' }, 'Вставить в записи'),
    ]);
    foot.querySelector('#st-page-insert').addEventListener('click', () => {
      closeStickers();
      // редактор может быть не открыт (мы в магазине) — открываем, затем панель стикеров
      const screen = document.getElementById('screen-editor');
      const addBtn = document.getElementById('btn-nav-add');
      const needOpen = screen && screen.classList.contains('hidden');
      if (needOpen && addBtn) addBtn.click();
      setTimeout(() => {
        const ed = window.MindLogEditor;
        if (ed && ed.openStickerPanel) ed.openStickerPanel(packId);
      }, needOpen ? 420 : 0);
    });
    body.append(foot);
  }

  /** v0.83: открыть страницу пака из магазина (список паков или миниатюра). */
  function openStickerPackPage(packId) {
    app.dom.stPackId = packId;
    app.dom.stTab = 'pack';
    showStickerTab('pack');
  }

  /** v0.54: вкладка «Мой стикер» — пока заглушка с их текстом (стикеров у пользователя нет). */
  /** Правка Алексея 26.09 19:18: вкладка «Мой стикер» = СПИСОК ЗАГРУЖЕННЫХ паков
   *  (не «нарисуйте свой»). Пустой стейт — только пока ничего не скачано. */
  async function renderMySticker(body) {
    const cat = app.engine.catalogs.stickers;
    const dl = await downloadedPacks();
    const seen = new Set();
    const packs = [];
    for (const group of cat.showList) {
      for (const pack of group.elements) {
        if (seen.has(pack.identify)) continue;
        seen.add(pack.identify);
        if (dl.has(pack.identify)) packs.push(pack);
      }
    }
    body.replaceChildren();
    if (!packs.length) {
      body.append(el('div', { class: 'st-empty' }, [
        el('div', { class: 'st-empty-ico' }, '📥'),
        el('div', { class: 'st-empty-t' }, 'Пока ничего не скачано'),
        el('div', { class: 'st-empty-s' }, 'Скачайте пак во вкладке «Все стикеры» — он появится здесь и в панели стикеров редактора.'),
        el('button', { class: 'btn btn-primary-violet', id: 'st-go-mall', onclick: () => showStickerTab('stickers') }, 'В магазин стикеров'),
      ]));
      return;
    }
    const list = el('div', { class: 'st-list' });
    body.append(list);
    for (const pack of packs) {
      const label = cat.resolveLabel(pack.raw.packLabel) || prettifyName(pack.identify);
      const size = pack.raw.packSize ? String(pack.raw.packSize) : '—';
      const row = el('div', { class: 'st-row', dataset: { packId: pack.identify }, title: label });
      row.append(el('div', { class: 'st-row-head' }, [
        el('div', { class: 'st-row-main' }, [
          el('b', { class: 'st-row-name' }, label),
          el('span', { class: 'st-row-size' }, size),
        ]),
        el('span', { class: 'ct-badge st-row-badge done' }, 'Готово'),
      ]));
      const strip = el('div', { class: 'st-strip' });
      (pack.raw.stickers || ['001']).slice(0, 8).forEach((sid) => {
        const th = el('img', { class: 'st-th', loading: 'lazy', alt: '' });
        th.src = app.assets.placeholder(String(sid), { w: 48, h: 48 });
        // v0.83: без вставки — только страница пака (п.2 ТЗ)
        th.addEventListener('click', (ev) => { ev.stopPropagation(); openStickerPackPage(pack.identify); });
        strip.append(th);
        stickerAsset(pack.identify, sid)
          .then((url) => { if (url) th.src = url; }).catch(() => { /* плейсхолдер */ });
      });
      row.addEventListener('click', () => openStickerPackPage(pack.identify));
      row.append(strip);
      list.append(row);
    }
  }

  async function renderPhoto(body) {
    body.replaceChildren();
    const cat = app.engine.catalogs.filters;
    const wrap = el('div', { class: 'ct-photo-wrap' });
    const canvas = el('canvas', { class: 'ct-photo' });
    const box = el('div', { class: 'ct-photo-box' }, [canvas, el('span', { class: 'ct-photo-lbl', id: 'ct-photo-lbl' }, 'оригинал')]);
    const side = el('div', { class: 'ct-photo-side' }, [
      el('div', { class: 'ct-chips' }, [
        el('button', { class: 'ct-chip', onclick: () => applyFilterToPhoto(null, '') }, 'Оригинал'),
        el('button', { class: 'ct-chip', onclick: () => { const l = cat.showList[0].elements; applyFilterToPhoto(l[Math.floor(Math.random() * l.length)], l[Math.floor(Math.random() * l.length)].raw.filter_command); } }, 'Случайный'),
      ]),
      el('label', { class: 'ct-chip', for: 'ct-file' }, 'Выбрать фото'),
      el('input', { type: 'file', id: 'ct-file', accept: 'image/*', style: { display: 'none' } }),
      el('button', { class: 'ct-chip', onclick: insertFilteredPhoto }, 'Вставить в запись'),
      el('div', { class: 'ct-ops', id: 'ct-ops' }),
    ]);
    wrap.append(box, side);
    body.append(el('div', { class: 'ct-note' }, 'Их filter.json: 18 фильтров (Hald CLUT, 1D-кривые, .acv, текстуры, saturation/vignette/blur) — применяются к фото прямо в приложении, результат можно вставить в запись.'), wrap);
    const grid = el('div', { class: 'ct-grid filters' });
    body.append(el('div', { class: 'ct-group' }, [el('b', {}, 'Фильтры'), grid]));
    app.dom.photoCanvas = canvas;
    app.dom.photoLabel = box.querySelector('#ct-photo-lbl');
    app.dom.opsBox = side.querySelector('#ct-ops');

    body.querySelector('#ct-file').addEventListener('change', async (ev) => {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      const dataUrl = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(file); });
      const img = new Image();
      await new Promise((res) => { img.onload = res; img.onerror = res; img.src = dataUrl; });
      app.demoPhoto = img;
      await applyFilterToPhoto(null, '');
      await renderFilterGrid(grid, cat);
    });

    // по умолчанию — тестовое фото из базового набора
    const local = await app.loader.json(CONTENT_BASE + 'test/photo.json', null);
    const src = (local && local.file) || appUrl(CONTENT_BASE + 'test/photo.jpg');
    const img = new Image();
    img.onload = async () => { app.demoPhoto = img; await applyFilterToPhoto(null, ''); renderFilterGrid(grid, cat); };
    img.onerror = () => { app.demoPhoto = app.engine.photoFallback ? app.engine.photoFallback() : null; side.append(el('div', { class: 'ct-line bad' }, 'Тестового фото нет — выберите своё')); };
    img.src = src;
  }

  async function renderFilterGrid(grid, cat) {
    if (!app.demoPhoto || !grid) return;
    grid.replaceChildren();
    const small = document.createElement('canvas');
    const maxSide = 180;
    const k = maxSide / Math.max(app.demoPhoto.naturalWidth || app.demoPhoto.width, app.demoPhoto.naturalHeight || app.demoPhoto.height);
    small.width = Math.round((app.demoPhoto.naturalWidth || app.demoPhoto.width) * k);
    small.height = Math.round((app.demoPhoto.naturalHeight || app.demoPhoto.height) * k);
    small.getContext('2d').drawImage(app.demoPhoto, 0, 0, small.width, small.height);
    for (const item of cat.showList[0].elements) {
      const tile = el('div', { class: 'ct-tile', dataset: { filterId: item.identify }, title: item.raw.filter_command });
      const cv = el('canvas', { class: 'ct-thumb' });
      tile.append(cv, el('div', { class: 'ct-meta' }, [el('b', {}, item.label || item.identify), el('small', {}, item.identify)]));
      tile.addEventListener('click', () => applyFilterToPhoto(item, item.raw.filter_command));
      grid.append(tile);
      await app.filters.applyInto(small, item.raw.filter_command, cv, { maxSize: maxSide });
    }
  }

  // ==================================================================== v0.85: «ПЕРЕЙТИ НА ПРО»
  /** Их paywall (ресурсы из `poc-mydiary/meta/res-dump.txt`, string/vip_* и drawable/vip_*):
   *  заголовок vip_normal_title «Перейти на ПРО», список выгод vip_item_*,
   *  тарифы vip_month_desc «%s в месяц» / vip_year_desc «%s в год» /
   *  vip_main_process_forever «Плати один раз, разблокируй навсегда»,
   *  vip_unlock_all «Включить все функции», vip_bill_restore «Восстановить»,
   *  vip_terms «Условия», vip_cancel_tip «Отменить в любой момент»,
   *  активная подписка — vip_already_paid / vip_active_date / vip_active_off_desc.
   *  ЦЕНЫ — плейсхолдеры (TODO): у них цена приходит из биллинга (%s); RuStore не подключён. */
  const PRO_SETTING = 'pro';
  const PRO_UNTIL_SETTING = 'pro_until';
  /** v0.85 (ТЗ 29.09 08:40): рабочая механика подписки. Все ключи — в IndexedDB (Settings),
   *  переживают перезапуск приложения; истечение пересчитывается при старте и при открытии экрана. */
  const PRO_PLAN_SETTING = 'pro_plan';                 // выбранный/оплаченный тариф
  const PRO_TRIAL_SETTING = 'pro_trial';               // PRO выдан как триал
  const PRO_TRIAL_START_SETTING = 'pro_trial_start';   // ISO-дата старта триала (признак «триал использован»)
  const PRO_FOREVER_SETTING = 'pro_forever';           // тариф «Навсегда»
  const PRO_AUTORENEW_SETTING = 'pro_autorenew';       // автопродление подписки
  const PRO_END_SETTING = 'pro_end';                   // чем закончился период: trial_ended | sub_ended
  const PRO_RECEIPT_SETTING = 'pro_receipt';           // «чек» покупки/триала: переживает выключение PRO,
                                                       // по нему работает «Восстановить» (аналог записи в RuStore)
  const PRO_PLAN_DAYS = { monthly: 30, annual: 365 };   // срок подписки; forever — бессрочно
  let proStatus = 'none';   // none | trial | sub | forever | trial_ended | sub_ended
  const PRO_FEATURES = [
    ['🎨', 'Применить PRO-темы', 'PRO-темы и обложки на всех экранах'],
    ['⭐', 'Разблокировать все стикеры', '46 паков стикеров — эмоции, пиксель, животные, еда, праздники'],
    ['😊', 'Уникальные смайлы и настроения', 'PRO-паки настроений и анализ статистики настроения'],
    ['🔤', 'PRO-шрифты', '42 рукописных и акцидентных шрифта для записей'],
    ['🖼', 'Больше фонов', '381 фон и градиенты на каждый день'],
    ['🚫', 'Без рекламы', 'Ни баннеров, ни межстраничных блоков'],
    ['📤', 'Экспорт без водяных знаков', 'Выгрузка дневника и резервная копия'],
    ['🔒', 'Защита данных', 'PIN/биометрия и шифрование записей'],
  ];
  /** v0.85 (ТЗ 29.09 06:30, подтверждённая раскладка): 8 выгод → 8 слайдов, ровно по одному пункту.
   *  Раскладка по-прежнему правится ОДНОЙ строкой (массив индексов PRO_FEATURES на слайд).
   *  Если какая-то выгода не перечислена — остаток докладывается по PRO_FEAT_PER_SLIDE. */
  const PRO_SLIDES = [[0], [1], [2], [3], [4], [5], [6], [7]];
  const PRO_FEAT_PER_SLIDE = 2;   // запасной шаг для не попавших в PRO_SLIDES выгод
  /** Иллюстрации выгод: файлы кладутся в `webapp/assets/ui/pro/` как `feat-1.webp` … `feat-8.webp`
   *  (номер = позиция в PRO_FEATURES, 1-based). Путь/шаблон имени — в одном месте.
   *  Пока файлов нет — CSS-плейсхолдер: мягкая пастельная карточка без надписей. */
  const PRO_FEAT_ASSET = 'assets/ui/pro/';
  function proFeatArt(i) { return appUrl(PRO_FEAT_ASSET + 'feat-' + (i + 1) + '.webp'); }
  function proFeatFile(i) { return 'feat-' + (i + 1) + '.webp'; }
  const PRO_FEAT_HUES = [268, 205, 338, 168, 28, 288, 220, 12];   // мягкие тона плейсхолдеров (по слайдам)
  const PRO_CAROUSEL_MS = 4000;   // интервал автопрокрутки
  const PRO_PLANS = [
    { id: 'monthly', title: 'Месячный', price: '199 ₽', per: 'в месяц', perShort: 'мес', badge: '', desc: 'Отменить в любой момент',
      note: 'Оплата ежемесячно', bg: 'vip_monthly', icon: 'vip_ic_monthly' },
    { id: 'annual', title: 'Годовой', price: '1 490 ₽', per: 'в год', perShort: 'год', badge: 'Самый популярный', desc: 'СКИДКА 20% · ≈124 ₽ в месяц',
      note: 'Оплата ежегодно', bg: 'vip_annual', icon: 'vip_ic_annual' },
    { id: 'forever', title: 'Навсегда', price: '2 990 ₽', per: 'разово', perShort: 'разово', badge: 'Навсегда', desc: 'Плати один раз, разблокируй навсегда',
      note: 'Оплачивается единовременно', bg: 'vip_permanent', icon: 'vip_ic_permanent' },
  ];
  const PRO_PLAN_HOT = 'annual';   // средняя колонка с оранжевой плашкой (как на их скрине)
  const PRO_TRIAL_DAYS = 3;        // длительность пробного периода (ТЗ 08:40, п.2)
  /** v0.85 (решение Алексея 29.09.2026 07:35, «вариант B»): высота ЗОНЫ карусели (первый экран).
   *  Зона = картинка во всю ширину (высота = ширина / 1.5) + резерв PRO_ZONE_TEXT_H под подпись
   *  слайда и точки; тарифы/CTA/юр-текст идут сразу под первым экраном.
   *  PRO_ART_ZONE_H = 0 → авто по формуле выше (ВЫБРАННЫЙ вариант B);
   *  PRO_ART_ZONE_H > 0 → жёсткая высота зоны в px (для экспериментов);
   *  прежний режим «зона до низа экрана» ОТКЛЮЧЁН решением 29.09.2026 (половина экрана пустая). */
  const PRO_ART_ZONE_H = 0;
  const PRO_ZONE_TEXT_H = 54;      // резерв под подпись (18px) + точки
  const PRO_ZONE_MAX_VH = 0.62;    // страховка для широких/больших экранов: зона ≤ 62% высоты окна
  /** v0.85 (ТЗ 29.09 08:01, правка Алексея): */
  const PRO_TITLE_DROP = 0.10;     // заголовок+подзаголовок ниже на 10% высоты вьюпорта
  /** v0.85 (ТЗ 29.09 08:15, приоритет №1): арт ×0.72 (≈ −28 %) от прежнего размера во всю ширину,
   *  рамка = картинка + внутренние отступы (рамка тоже уже прежней ширины), отступ ≈7 % ширины рамки,
   *  но не меньше 12 и не больше 16 px. */
  const PRO_ART_SCALE = 0.72;
  const PRO_FRAME_PAD_PCT = 0.07;
  const PRO_FRAME_PAD_MIN = 12;
  const PRO_FRAME_PAD_MAX = 16;
  const PRO_PLAN_H = 168;          // высота плашки тарифа: 140 × 1.2 (+20%)
  const PRO_ART_MIN_W = 108;       // арт мельче этого не делаем (иначе «всё в экран» недостижимо)
  /** v0.85 (перед публикацией): ОТЛАДОЧНЫЙ режим. По умолчанию ВЫКЛЮЧЕН → демо-элементов в DOM нет.
   *  Включается только у нас: `window.MindLogDev = true` (до старта приложения) или `?dev=1` в URL.
   *  Резервный невидимый вход без флага: 5 быстрых тапов по «⋮» в шапке Про-экрана (или по логотипу
   *  на экране активного PRO) — переключает тестовый PRO и включает видимые демо-элементы. */
  const PRO_DEV_TAPS = 5;
  let proDevTaps = 0;
  let proDevTapAt = 0;
  let proDevForced = false;
  function proDevEnabled() {
    if (proDevForced) return true;
    try { if (window.MindLogDev === true) return true; } catch (e) { /* ignore */ }
    try { if (/[?&]dev=1(&|$)/.test(location.search || '')) return true; } catch (e) { /* ignore */ }
    return false;
  }
  function proDevTap() {
    const now = Date.now();
    if (now - proDevTapAt > 3000) proDevTaps = 0;
    proDevTapAt = now;
    proDevTaps += 1;
    if (proDevTaps < PRO_DEV_TAPS) return false;
    proDevTaps = 0;
    proDevForced = true;
    toast('dev: отладочные элементы PRO включены');
    proDemoToggle();
    return true;
  }

  /** Демо-переключатель PRO — отладочный блок. По ТЗ 08:01 его не трогаем (false).
   *  true → демо-блок скрыт, освободившиеся ~72 px отдаём арту: он получает ровно −25% (309×206). */
  const PRO_HIDE_DEMO = false;
  /** Их ассеты VIP-экрана (вынуты из их APK: `poc-mydiary/meta/res-map.json` → `res-extract/`):
   *  фоны карточек тарифов 1080×690 (тёмный/светлый вариант на каждый тариф),
   *  иконки тарифов ~474×384, фон диалога подписки 843×1386, логотип VIP 224×96,
   *  знак 40×40, стрелка 84×84. Лежат в `webapp/assets/ui/vip/` (в APK уезжают сами). */
  const PRO_ASSET = 'assets/ui/vip/';
  function proThemeSuffix() {
    try {
      if (document.body.classList.contains('light') || document.documentElement.classList.contains('light')) return 'light';
    } catch (e) { /* ignore */ }
    return 'dark';
  }
  function proAsset(name) { return appUrl(PRO_ASSET + name); }
  function proPlanBg(p) { return proAsset(p.bg + '_' + proThemeSuffix() + '.webp'); }
  function proPlanIcon(p) { return proAsset(p.icon + '.webp'); }
  function proLogo() { return proAsset(proThemeSuffix() === 'light' ? 'vip_logo_light.webp' : 'vip_logo_dark.webp'); }
  let proPlanId = 'annual';
  let proError = '';

  function proIsPro() { return !!app.state.pro; }

  /** PRO вкл/выкл: флаг в IndexedDB + класс на <body> (по нему снимаем замки/бейджи PRO). */
  function setPro(on, opts = {}) {
    app.state.pro = !!on;
    try {
      document.body.classList.toggle('pro', !!on);
      document.documentElement.dataset.pro = on ? '1' : '0';
    } catch (e) { /* ignore */ }
    settingsSet(PRO_SETTING, !!on);
    if (on) {
      if (opts.until !== undefined) app.dom.proExpires = opts.until || null;
      if (!app.dom.proExpires && !opts.trial && opts.forever === undefined) {
        // демо-включение без параметров: считаем покупкой выбранного тарифа
        const p = PRO_PLANS.find((x) => x.id === proPlanId) || PRO_PLANS[0];
        if (p.id === 'forever') { app.dom.proForever = true; app.dom.proExpires = null; }
        else app.dom.proExpires = proAddDays(PRO_PLAN_DAYS[p.id] || 365);
        app.dom.proPlan = p.id;
      }
      if (opts.plan !== undefined) app.dom.proPlan = opts.plan;
      if (opts.trial !== undefined) app.dom.proTrial = !!opts.trial;
      if (opts.trialStart !== undefined) app.dom.proTrialStart = opts.trialStart;
      if (opts.forever !== undefined) app.dom.proForever = !!opts.forever;
      if (opts.autorenew !== undefined) app.dom.proAutorenew = !!opts.autorenew;
      if (app.dom.proTrial && !app.dom.proTrialStart) app.dom.proTrialStart = proDay(Date.now());
      proStatus = app.dom.proTrial ? 'trial' : (app.dom.proForever || !app.dom.proExpires ? 'forever' : 'sub');
      app.dom.proEnd = null;
      settingsSet(PRO_END_SETTING, '');
      // «чек» покупки/триала — по нему работает «Восстановить» после потери локального флага
      settingsSet(PRO_RECEIPT_SETTING, JSON.stringify({
        plan: app.dom.proPlan || null, until: app.dom.proExpires || null, forever: !!app.dom.proForever,
        trial: !!app.dom.proTrial, trialStart: app.dom.proTrialStart || null,
        autorenew: app.dom.proAutorenew !== false, at: proDay(Date.now()),
      }));
      settingsSet(PRO_UNTIL_SETTING, app.dom.proExpires || '');
      settingsSet(PRO_PLAN_SETTING, app.dom.proPlan || '');
      settingsSet(PRO_TRIAL_SETTING, !!app.dom.proTrial);
      if (app.dom.proTrialStart) settingsSet(PRO_TRIAL_START_SETTING, app.dom.proTrialStart);
      settingsSet(PRO_FOREVER_SETTING, !!app.dom.proForever);
      settingsSet(PRO_AUTORENEW_SETTING, app.dom.proAutorenew !== false);
    } else {
      app.dom.proExpires = null;
      app.dom.proTrial = false;
      app.dom.proForever = false;
      app.dom.proAutorenew = true;
      app.dom.proEnd = opts.reason === 'trial_ended' ? 'trial_ended'
        : (opts.reason === 'sub_ended' ? 'sub_ended'
          : (opts.reason === 'code_need_server' ? 'code_need_server' : null));
      proStatus = app.dom.proEnd || 'none';
      settingsSet(PRO_END_SETTING, app.dom.proEnd || '');
      settingsSet(PRO_UNTIL_SETTING, '');
      settingsSet(PRO_TRIAL_SETTING, false);
      settingsSet(PRO_FOREVER_SETTING, false);
      settingsSet(PRO_AUTORENEW_SETTING, true);
    }
    if (!opts.silent) toast(on ? 'PRO включён' : 'PRO выключен');
    // перерисовать открытые экраны, где есть PRO-метки
    if (app.dom.stOverlay && !app.dom.stOverlay.classList.contains('hidden')) showStickerTab(app.dom.stTab || 'stickers');
    if (app.dom.overlay && !app.dom.overlay.classList.contains('hidden')) showTab(app.dom.currentTab || 'hot');
  }

  function proRemainingText() {
    const until = app.dom.proExpires;
    if (!until) return '';
    return proDateText(until);
  }
  function proDateText(until) {
    if (!until) return '';
    const d = new Date(until + 'T12:00:00');
    try { return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }); } catch (e) { return until; }
  }
  const proDay = (ms) => new Date(ms).toISOString().slice(0, 10);
  function proAddDays(n, fromMs) {
    // «сегодня + n дней» от указанной даты (или от сегодня)
    const base = fromMs || new Date(proDay(Date.now()) + 'T00:00:00').getTime();
    return proDay(base + n * 86400000);
  }
  /** Сколько дней осталось (0 = сегодня последний день, null = бессрочно/нет данных). */
  function proDaysLeft(until) {
    if (!until) return null;
    const today = new Date(proDay(Date.now()) + 'T00:00:00').getTime();
    const end = new Date(until + 'T00:00:00').getTime();
    if (isNaN(end)) return null;
    return Math.max(0, Math.round((end - today) / 86400000));
  }
  function proState() {
    return {
      pro: !!app.state.pro,
      until: app.dom.proExpires || null,
      plan: app.dom.proPlan || null,
      trial: !!app.dom.proTrial,
      trialStart: app.dom.proTrialStart || null,
      forever: !!app.dom.proForever,
      autorenew: app.dom.proAutorenew !== false,
    };
  }
  /** Чтение всех PRO-ключей из IndexedDB. */
  async function proLoad() {
    app.dom.proExpires = (await settingsGet(PRO_UNTIL_SETTING)) || null;
    app.dom.proPlan = (await settingsGet(PRO_PLAN_SETTING)) || null;
    app.dom.proTrial = !!(await settingsGet(PRO_TRIAL_SETTING));
    app.dom.proTrialStart = (await settingsGet(PRO_TRIAL_START_SETTING)) || null;
    app.dom.proForever = !!(await settingsGet(PRO_FOREVER_SETTING));
    const ar = await settingsGet(PRO_AUTORENEW_SETTING);
    app.dom.proAutorenew = ar === null || ar === undefined ? true : !!ar;
    app.dom.proEnd = (await settingsGet(PRO_END_SETTING)) || null;
    if (app.dom.proPlan && PRO_PLANS.some((x) => x.id === app.dom.proPlan)) proPlanId = app.dom.proPlan;
    return proState();
  }
  /** Пересчёт статуса: вызывается при старте приложения и при каждом открытии Про-экрана.
   *  Истёкший триал/подписка выключаются; новый период может подтвердить только платёжный сервис. */
  async function proRecompute(opts = {}) {
    const st = proState();
    if (!st.pro) {
      // выключено, но помним, чем закончилось (для пометки на экране продажи)
      if (st.trial && st.until && proDaysLeft(st.until) === 0) { proStatus = 'trial_ended'; await settingsSet(PRO_END_SETTING, 'trial_ended'); }
      else proStatus = app.dom.proEnd || 'none';
      return proStatus;
    }
    if (st.forever) { proStatus = 'forever'; return proStatus; }
    if (!st.until) { proStatus = 'forever'; return proStatus; }      // PRO без даты = бессрочно
    const left = proDaysLeft(st.until);
    if (st.trial) {
      if (left > 0) { proStatus = 'trial'; return proStatus; }
      await proTurnOff({ reason: 'trial_ended', silent: opts.silent });
      return proStatus;
    }
    if (left > 0) { proStatus = 'sub'; return proStatus; }
    // Не продлеваем доступ локально: следующий период должен подтвердить платёжный сервис.
    await proTurnOff({ reason: 'sub_ended', silent: opts.silent });
    return proStatus;
  }
  /** Выключение PRO с запоминанием причины (trial_ended | sub_ended) для экрана продажи. */
  async function proTurnOff(opts = {}) {
    proStatus = opts.reason === 'trial_ended' ? 'trial_ended'
      : (opts.reason === 'sub_ended' ? 'sub_ended'
        : (opts.reason === 'code_need_server' ? 'code_need_server' : 'none'));
    setPro(false, { silent: true, reason: opts.reason });   // setPro сохранит причину в pro_end
    return proStatus;
  }
  /** Строка «что будет после триала/что списывается» по тарифу (ТЗ 08:40, п.1 и п.9). */
  function proPlanSub(p) {
    if (!p) return '';
    if (p.id === 'forever') return 'разовый платёж ' + p.price + ', без продления';
    return 'затем ' + p.price + ' ' + p.per;      // «в месяц» / «в год»
  }
  /** Главная строка CTA: триал доступен только один раз. */
  function proCtaText() {
    const trialUsed = !!(app.dom.proTrialStart);
    return trialUsed ? 'Получить код PRO ›' : 'Начать пробный период ›';
  }
  /** Подпись под CTA — без обещания неподключённой оплаты. */
  function proCtaSub(plan) {
    const trialUsed = !!(app.dom.proTrialStart);
    if (!trialUsed) return `${PRO_TRIAL_DAYS} дня бесплатного пробного периода, затем оформление выбранного тарифа через бота и активация кода.`;
    if (proStatus === 'trial_ended') return 'Пробный период закончился — получите код в боте и активируйте его здесь';
    if (proStatus === 'sub_ended') return 'Доступ закончился — получите новый код в боте';
    return 'После пробного периода получите код выбранного тарифа в боте.';
  }

  function buildProOverlay() {
    if (app.dom.proOverlay) return;
    const ov = el('div', { class: 'ct-overlay pro-overlay hidden', id: 'pro-overlay' }, [
      el('header', { class: 'ct-top' }, [
        // v0.85 (ТЗ 29.09 07:01): как на их скрине — ✕ слева, ⋮ справа, без логотипа в шапке
        el('button', { class: 'btn btn-ghost pro-ic', id: 'pro-close', title: 'Закрыть', 'aria-label': 'Закрыть' }, '✕'),
        el('div', { class: 'ct-spacer' }),
        el('button', { class: 'btn btn-ghost pro-ic', id: 'pro-more', title: 'Ещё', 'aria-label': 'Ещё' }, '⋮'),
      ]),
      el('main', { class: 'ct-body pro-body', id: 'pro-body' }),
    ]);
    document.body.appendChild(ov);
    app.dom.proOverlay = ov;
    app.dom.proBody = ov.querySelector('#pro-body');
    app.dom.proTitle = ov.querySelector('#pro-title');
    ov.querySelector('#pro-close').addEventListener('click', closePro);
    ov.querySelector('#pro-more').addEventListener('click', () => {
      if (proDevTap()) return;   // 5 быстрых тапов = отладочный вход, иначе — обычная заглушка меню
      toast('Меню (⋮) — TODO: Условия/Политика/Восстановление уже ссылками внизу');
    });
    // (5) страховка: любое скрытие оверлея (в т.ч. системный «назад») гасит таймер автопрокрутки
    try {
      new MutationObserver(() => { if (ov.classList.contains('hidden')) proCarouselStop(); })
        .observe(ov, { attributes: true, attributeFilter: ['class'] });
    } catch (e) { /* ignore */ }
    document.addEventListener('visibilitychange', () => proCarouselStart());
  }

  function openPro() {
    buildProOverlay();
    proError = '';
    app.dom.proOverlay.classList.remove('hidden');
    // v0.90: есть незавершённый заказ — проверяем статус (вернулся из бота → включаем PRO)
    settingsGet(PRO_ORDER_SETTING).then((oid) => { if (oid) proOrderCheck(oid); }).catch(() => null);
    // ТЗ 08:40, п.2: при каждом открытии пересчитываем истёкший триал/подписку;
    // v0.90 (ТЗ 08.10): плюс проверяем 30-дневный грейс промокода (нет подтверждения в сети → гасим)
    proCheckCodeGrace()
      .catch(() => true)
      .then(() => proRecompute({ silent: true }))
      .then(() => renderPro(app.dom.proBody))
      .catch(() => renderPro(app.dom.proBody));
  }

  function closePro() {
    proCarouselStop();
    if (app.dom.proOverlay) app.dom.proOverlay.classList.add('hidden');
  }

  /* ===== v0.85 (ТЗ 29.09 06:24): КАРУСЕЛЬ ВЫГОД «Что открывается» =====
     Автопрокрутка setInterval(4с) по кругу + точки + свайп. Таймер ровно один:
     start всегда сначала гасит предыдущий; любое скрытие оверлея (в т.ч. системный
     «назад») гасит его через MutationObserver в buildProOverlay; вход/выход из фона
     обрабатывается visibilitychange. prefers-reduced-motion → автопрокрутки нет. */
  const proCar = { idx: 0, n: 0, timer: null };

  /** Слайды карусели выгод = PRO_SLIDES (одна правка меняет всю раскладку).
   *  Возвращает массив массивов ИНДЕКСОВ PRO_FEATURES; невалидные индексы и дубли отбрасываются. */
  function proSlideGroups() {
    const groups = [];
    const used = new Set();
    [].concat(PRO_SLIDES || []).forEach((g) => {
      const idx = [].concat(g).map((n) => Number(n));
      const rows = idx.filter((n) => Number.isInteger(n) && n >= 0 && n < PRO_FEATURES.length && !used.has(n));
      if (!rows.length) return;
      rows.forEach((n) => used.add(n));
      groups.push(rows);
    });
    const rest = PRO_FEATURES.map((_, i) => i).filter((i) => !used.has(i));
    for (let i = 0; i < rest.length; i += PRO_FEAT_PER_SLIDE) groups.push(rest.slice(i, i + PRO_FEAT_PER_SLIDE));
    return groups.length ? groups : [PRO_FEATURES.map((_, i) => i)];
  }

  /** Одинаковая высота всех слайдов: тарифы внизу не должны прыгать при смене слайда. */
  function proEqualizeSlides() {
    const track = document.getElementById('pro-feat-track');
    if (!track) return 0;
    const slides = [...track.children];
    slides.forEach((s) => { s.style.minHeight = ''; });
    let h = 0;
    slides.forEach((s) => { h = Math.max(h, s.getBoundingClientRect().height); });
    h = Math.ceil(h);
    slides.forEach((s) => { s.style.minHeight = h + 'px'; });
    return h;
  }

  let proResizeBound = false;
  function proBindResize() {
    if (proResizeBound) return;
    proResizeBound = true;
    window.addEventListener('resize', () => {
      if (document.getElementById('pro-feat-track')) { proFitZone(); proEqualizeSlides(); proCarouselLayout(false); }
    });
  }

  function proReducedMotion() {
    try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
  }
  function proCarouselStop() {
    if (proCar.timer) { clearInterval(proCar.timer); proCar.timer = null; }
  }
  function proCarouselStart() {
    proCarouselStop();
    if (proReducedMotion()) return;                       // (6) анимацию движения уважаем
    if (document.hidden) return;
    const ov = app.dom.proOverlay;
    if (!ov || ov.classList.contains('hidden') || !document.getElementById('pro-feat-track')) return;
    proCar.timer = setInterval(() => proCarouselGo(1, false), PRO_CAROUSEL_MS);
  }
  /** Переставить трек/точки. animate=false — без анимации (первый показ, откат свайпа). */
  function proCarouselLayout(animate) {
    const track = document.getElementById('pro-feat-track');
    if (!track) return;
    if (!animate) track.style.transition = 'none';
    track.style.transform = `translateX(${-proCar.idx * 100}%)`;
    if (!animate) { void track.offsetWidth; track.style.transition = ''; }
    document.querySelectorAll('#pro-feat-dots .pro-dot')
      .forEach((d, i) => d.classList.toggle('on', i === proCar.idx));
  }
  /** Шаг вперёд/назад по кругу. restart — после действия пользователя 4 с отсчитываются заново. */
  function proCarouselGo(step, restart = true) {
    if (!proCar.n) return;
    proCar.idx = (proCar.idx + step + proCar.n) % proCar.n;
    proCarouselLayout(true);
    if (restart) proCarouselStart();
  }
  function proCarouselJump(i) {
    if (!proCar.n) return;
    proCar.idx = clamp(i, 0, proCar.n - 1);
    proCarouselLayout(true);
    proCarouselStart();
  }
  /** v0.85 (ТЗ 29.09 08:01): раскладка первого экрана Про.
   *  1) заголовок/подзаголовок сдвигаются вниз на PRO_TITLE_DROP × высота вьюпорта (потоком);
   *  2) рамка арта получает внутренний отступ PRO_FRAME_PAD от своей ширины;
   *  3) арт получает ВСЁ, что осталось до низа первого экрана (высота), ширина = высота × 1.5,
   *     не больше внутренней ширины рамки — поэтому пропорция 3:2 не ломается и ничего не режется;
   *  4) тарифы/CTA/юр-текст/ссылки/демо должны остаться в первом экране (без скролла). */
  function proFitZone() {
    const zone = document.getElementById('pro-feat-zone');
    const body = document.getElementById('pro-body');
    if (!zone || !body) return 0;
    const head = document.querySelector('#pro-overlay .pro-head');
    const frame = zone.querySelector('.pro-art-frame');
    const cap = zone.querySelector('.pro-slide .pro-feat');
    const dots = document.getElementById('pro-feat-dots');

    // 1) сдвиг заголовка (вместе с подзаголовком — они в одном .pro-head)
    body.scrollTop = 0;
    app.dom.proOverlay.classList.remove('pro-tight');   // каждый замер начинаем с обычной раскладки
    app.dom.proOverlay.classList.toggle('pro-hide-demo', !!PRO_HIDE_DEMO);
    if (head) {
      const drop = PRO_TITLE_DROP > 0 ? Math.max(PRO_TITLE_DROP * 10, Math.round(window.innerHeight * PRO_TITLE_DROP)) : 0;
      head.style.marginTop = drop + 'px';
      head.style.setProperty('--pro-title-drop', drop + 'px');
    }
    // 2) отступ рамки: 7 % её ширины, но в диапазоне 12…16 px (ТЗ 08:15)
    const zoneW = zone.clientWidth || body.clientWidth;
    const targetW = Math.max(40, Math.round(zoneW * PRO_ART_SCALE));      // арт ×0.72 от прежней ширины
    const clampPad = (w) => Math.min(PRO_FRAME_PAD_MAX, Math.max(PRO_FRAME_PAD_MIN, Math.round((w + 2 * PRO_FRAME_PAD_MIN) * PRO_FRAME_PAD_PCT)));
    let pad = clampPad(targetW);
    if (frame) frame.style.setProperty('--pro-frame-pad', pad + 'px');

    // 3) арт: всё, что осталось до низа первого экрана (меряем поток со «схлопнутым» артом)
    const innerW = Math.max(60, targetW);      // ширина арта = цель ×0.72, но не больше остатка высоты
    const setArt = (preferMin = true) => {
      // снимаем прежнюю выровненную min-height слайдов, иначе замер «сколько осталось» врёт
      zone.querySelectorAll('.pro-slide').forEach((s) => { s.style.minHeight = ''; });
      body.scrollTop = 0;                                  // замер делаем без прокрутки контейнера
      zone.style.setProperty('--pro-art-w', '0px');
      const base = proContentHeight(body);
      const avail = Math.max(0, Math.floor(body.clientHeight - base) - 2);   // -2 px запас на округления
      const capH = Math.round(body.clientHeight * PRO_ZONE_MAX_VH);
      // цель — ×0.72; если по высоте не влезает, отдаём меньше (обрезать картинку нельзя)
      let w = Math.min(targetW, Math.round(Math.min(avail, capH) * 1.5));
      const wMin = Math.min(targetW, PRO_ART_MIN_W);
      if (preferMin && w < wMin) w = wMin;   // хотим арт не меньше минимума, но только если это влезает
      w = Math.max(40, w);
      zone.style.setProperty('--pro-art-w', w + 'px');
      zone.dataset.baseNoArt = String(base);
      zone.dataset.availArt = String(avail);
      zone.dataset.targetW = String(targetW);
      return w;
    };
    // 4) выбираем раскладку: обычная или компактная (меньше отступы + скрыт демо-блок).
    //    Компактную берём, если обычная не влезает ИЛИ картинка в ней меньше цели ×0.72 (ТЗ 08:15).
    const applyMode = (tight) => {
      app.dom.proOverlay.classList.toggle('pro-tight', tight);
      pad = tight ? Math.max(PRO_FRAME_PAD_MIN, Math.round(clampPad(targetW) * 0.85)) : clampPad(targetW);
      if (frame) frame.style.setProperty('--pro-frame-pad', pad + 'px');
      const w = setArt(true);
      zone.dataset.framePadPx = String(pad);
      return { w, fits: body.scrollHeight <= body.clientHeight + 1 };
    };
    let artW;
    if (PRO_ART_ZONE_H > 0) {
      artW = setArt(true);
    } else {
      const normal = applyMode(false);
      const tight = applyMode(true);
      const useTight = tight.fits && (!normal.fits || tight.w > normal.w);
      const chosen = applyMode(useTight);
      artW = chosen.w;
      if (!chosen.fits) artW = setArt(false);   // даже так не влезает — отдаём арту ровно остаток
    }

    // диагностика для тестов
    zone.dataset.artW = String(artW);
    zone.dataset.artH = String(Math.round(artW / 1.5));
    zone.dataset.framePadPx = String(pad);
    zone.dataset.framePad = String(pad);
    zone.dataset.fits = String(body.scrollHeight <= body.clientHeight + 1);
    if (cap) zone.dataset.capH = String(Math.ceil(cap.getBoundingClientRect().height));
    if (dots) zone.dataset.dotsH = String(Math.ceil(dots.getBoundingClientRect().height));
    proEqualizeSlides();   // одинаковая высота слайдов по факту новой картинки
    return Math.round(zone.getBoundingClientRect().height);
  }

  /** Высота содержимого #pro-body по последнему блоку (scrollHeight не годится: он ≥ clientHeight). */
  function proContentHeight(body) {
    const kids = [...body.children].filter((k) => k.getBoundingClientRect().height > 0);
    if (!kids.length) return 0;
    const br = body.getBoundingClientRect();
    const padB = parseFloat(getComputedStyle(body).paddingBottom) || 0;
    return Math.round(kids[kids.length - 1].getBoundingClientRect().bottom - br.top + padB + body.scrollTop);
  }

  function proCarouselInit(n) {
    proCar.n = n; proCar.idx = 0;
    proFitZone();          // зона = картинка + подпись/точки (или PRO_ART_ZONE_H)
    // подгонку повторяем на следующем кадре и после загрузки шрифтов: первый замер бывает до финальной вёрстки
    requestAnimationFrame(() => { if (document.getElementById('pro-feat-track')) proFitZone(); });
    try {
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (document.getElementById('pro-feat-track')) proFitZone(); });
    } catch (e) { /* ignore */ }
    setTimeout(() => { if (document.getElementById('pro-feat-track')) proFitZone(); }, 180);
    proCarouselLayout(false);
    proEqualizeSlides();   // фиксированная высота карусели (слайды одинаковые)
    initProCarouselSwipe();
    proBindResize();
    proCarouselStart();
  }

  /** Свайп влево/вправо по карусели (как ViewPager2 в превью тем): порог 25% ширины или флик.
   *  Вертикальный скролл и системный жест не перехватываем (touch-action: pan-y). */
  let proSwipeGest = null;
  let proSwipeBound = false;
  function initProCarouselSwipe() {
    const box = document.getElementById('pro-feat-carousel');
    if (!box || box.dataset.swipe) return;
    box.dataset.swipe = '1';
    box.addEventListener('pointerdown', (ev) => {
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      proSwipeGest = { box, sx: ev.clientX, sy: ev.clientY, st0: Date.now(), dx: 0, dy: 0, horiz: false };
    });
    box.addEventListener('pointermove', (ev) => {
      const g = proSwipeGest;
      if (!g || g.box !== box) return;
      g.dx = ev.clientX - g.sx; g.dy = ev.clientY - g.sy;
      if (!g.horiz && Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy) + 4) g.horiz = true;
      if (!g.horiz) return;
      const track = document.getElementById('pro-feat-track');
      if (!track) return;
      track.style.transition = 'none';
      track.style.transform = `translateX(calc(${-proCar.idx * 100}% + ${Math.round(g.dx)}px))`;
    });
    if (proSwipeBound) return;
    proSwipeBound = true;   // завершение жеста ловим на window: палец может уйти за пределы карусели
    const finish = (ev) => {
      const g = proSwipeGest;
      if (!g) return;
      proSwipeGest = null;
      if (ev) { g.dx = (ev.clientX || g.sx) - g.sx; g.dy = (ev.clientY || g.sy) - g.sy; }
      if (!g.horiz) return;
      const dt = Math.max(1, Date.now() - g.st0);
      const w = (g.box.getBoundingClientRect().width || 1);
      const far = Math.abs(g.dx) > w * 0.25;
      const flick = Math.abs(g.dx) > 30 && (Math.abs(g.dx) / dt) > 0.6;
      if (Math.abs(g.dx) > Math.abs(g.dy) && (far || flick)) proCarouselGo(g.dx < 0 ? 1 : -1);
      else proCarouselLayout(true);
    };
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  }

  /** Экран: (а) продажа (б) активная подписка (в) ошибка оплаты. */
  async function renderPro(body) {
    proCarouselStop();   // перерисовка (выбор тарифа) не должна оставлять старый таймер
    body.replaceChildren();
    if (app.dom.proTitle) app.dom.proTitle.textContent = 'Перейти на ПРО';
    const pro = proIsPro();
    // v0.85 (07:01): шапка как на их скрине — по центру заголовок 26 dp и подзаголовок 15 dp (2 строки),
    // логотип VIP остаётся только в диалоге активной подписки
    body.append(el('div', { class: 'pro-head' }, [
      el('div', { class: 'ct-title pro-head-title', id: 'pro-title' }, pro ? 'Тайна мыслей ПРО активен' : 'Перейти на ПРО'),
      // v0.90 (правка 19:15): статус сверху — «FREE • осталось N сообщений ИИ сегодня» / «PRO активен до …».
      // Живёт НА МЕСТЕ прежнего подзаголовка, чтобы не тратить высоту (у экрана жёсткий бюджет).
      el('div', { class: 'pro-head-sub pro-status', id: 'pro-status' }, await proStatusLine()),
    ]));

    if (pro) {
      // на экране активного PRO компакт-режим не нужен (иначе прячется демо-кнопка проверки)
      app.dom.proOverlay.classList.remove('pro-tight', 'pro-hide-demo');
      body.append(renderProActive());
      return;
    }

    // v0.85 (ТЗ 29.09): выгоды — карусель; раскладка = PRO_SLIDES (8 выгод → 8 слайдов)
    const slides = proSlideGroups();
    const track = el('div', { class: 'pro-track', id: 'pro-feat-track' });
    slides.forEach((idxs, si) => {
      const slide = el('div', { class: 'pro-slide', dataset: { slide: si, feat: idxs[0] } });
      // слот иллюстрации СВЕРХУ: 3:2 во всю ширину слота (≈208 dp по центру), object-fit: contain,
      // арт «плавает» без подложки; пока файла нет — пастельный плейсхолдер той же пропорции
      // v0.85 (08:01): арт — в полупрозрачной рамке со скруглением; внутри арт меньше на четверть
      const frame = el('div', { class: 'pro-art-frame' });
      const art = el('div', { class: 'pro-slide-art' });
      const hue = PRO_FEAT_HUES[idxs[0] % PRO_FEAT_HUES.length];
      art.style.setProperty('--h', String(hue));
      art.style.setProperty('--h2', String((hue + 42) % 360));
      const img = el('img', { class: 'pro-feat-img', alt: '', loading: 'lazy' });
      img.addEventListener('load', () => { if (img.naturalWidth) art.classList.add('has-img'); });
      img.addEventListener('error', () => { art.classList.add('no-img'); });   // слот остаётся, виден плейсхолдер
      img.src = proFeatArt(idxs[0]);
      art.append(img);
      frame.append(art);
      slide.append(frame);
      idxs.forEach((fi) => {
        const [ico, title, sub] = PRO_FEATURES[fi];
        slide.append(el('div', { class: 'pro-feat' }, [
          el('span', { class: 'pro-feat-ico' }, ico),
          el('div', { class: 'pro-feat-txt' }, [el('b', {}, title), el('span', {}, sub)]),
        ]));
      });
      track.append(slide);
    });
    const dotBox = el('div', { class: 'pro-dots', id: 'pro-feat-dots' });
    slides.forEach((_, i) => dotBox.append(el('button', {
      class: 'pro-dot' + (i === 0 ? ' on' : ''), type: 'button',
      'aria-label': 'Слайд ' + (i + 1),
      onclick: () => proCarouselJump(i),
    })));
    const feat = el('div', { class: 'pro-feats' }, [
      // зона карусели (первый экран): картинка прижата к низу, заголовок и точки — поверх, внизу зоны
      el('div', { class: 'pro-zone', id: 'pro-feat-zone' }, [
        el('div', { class: 'pro-carousel', id: 'pro-feat-carousel' }, [track]),
        dotBox,
      ]),
    ]);
    // заголовки секций «Что открывается»/«Тарифы» убраны — их нет на скрине (ТЗ 07:01)
    body.append(feat);

    const plans = el('div', { class: 'pro-plans' });
    PRO_PLANS.forEach((p) => plans.append(renderProPlan(p)));
    body.append(plans);

    // CTA: градиентная полоса 58 dp, две строки — тексты считаются от тарифа и статуса (ТЗ 08:40)
    const cur = PRO_PLANS.find((p) => p.id === proPlanId) || PRO_PLANS[0];
    if (proStatus === 'trial_ended') body.append(el('div', { class: 'pro-error', id: 'pro-trial-ended' }, 'Пробный период закончился — оформите подписку.'));
    if (proStatus === 'code_need_server') body.append(el('div', { class: 'pro-error', id: 'pro-code-need-server' }, 'PRO по промокоду ждёт подтверждения в сети — включите интернет и откройте этот экран.'));
    body.append(el('button', { class: 'pro-cta', id: 'pro-cta', onclick: () => proCtaAction() }, [
      el('span', { class: 'pro-cta-main', id: 'pro-cta-main' }, proCtaText()),
      el('span', { class: 'pro-cta-sub', id: 'pro-cta-sub' }, proCtaSub(cur)),
    ]));
    if (proError) body.append(el('div', { class: 'pro-error' }, proError));

    // v0.90 (ТЗ 08.10): временный путь PRO — промокод. Правка Алексея 19:15: «понятное меню» —
    // ТРИ ШАГА на одном экране: 1) тариф → 2) получить код в боте → 3) ввести код здесь.
    body.append(el('div', { class: 'pro-steps', id: 'pro-steps' }, [
      el('div', { class: 'pro-step', id: 'pro-step-1' }, [
        el('span', { class: 'pro-step-n' }, '1'), el('span', { class: 'pro-step-t' }, 'Тариф'),
      ]),
      el('button', { class: 'pro-step act', id: 'pro-get-code', onclick: () => proGetCode() }, [
        el('span', { class: 'pro-step-n' }, '2'), el('span', { class: 'pro-step-t' }, 'Получить код'),
      ]),
      el('button', { class: 'pro-step act', id: 'pro-have-code', onclick: () => openProCode() }, [
        el('span', { class: 'pro-step-n' }, '3'), el('span', { class: 'pro-step-t' }, 'У меня есть код'),
      ]),
    ]));
    body.append(el('div', { class: 'pro-steps-cap', id: 'pro-steps-cap' },
      'Код приходит в боте @' + proBotUsername() + ' и активируется на этом экране.'));
    if (proCodeMsg) body.append(el('div', { class: 'pro-error pro-code-msg' }, proCodeMsg));

    // v0.90 (ТЗ 18:18, п.6): «Поддержать проект» — ОТДЕЛЬНАЯ кнопка (не покупка),
    // ссылка приходит из конфига сервера (Boosty/СБП); пусто → кнопки нет.
    const donate = proDonateUrl();
    if (donate) {
      body.append(el('div', { class: 'pro-code-row' }, [
        el('button', { class: 'pro-code-btn ghost', id: 'pro-donate', onclick: () => openExternal(donate) }, '💛 Поддержать проект'),
      ]));
    }

    body.append(el('div', { class: 'pro-note' },
      `Пробный период — ${PRO_TRIAL_DAYS} дня. Для оформления выбранного тарифа получите заказ в боте, завершите оплату там и активируйте выданный код на этом экране. Встроенная оплата RuStore пока не подключена.`));

    body.append(el('div', { class: 'pro-links' }, [
      el('button', { class: 'pro-link', id: 'pro-terms', onclick: () => toast('Условия использования — откроются на сайте (TODO)') }, 'Условия'),
      el('span', { class: 'pro-links-sep' }, '|'),
      el('button', { class: 'pro-link', id: 'pro-privacy', onclick: () => toast('Политика конфиденциальности — откроется на сайте (TODO)') }, 'Политика'),
      el('span', { class: 'pro-links-sep' }, '|'),
      el('button', { class: 'pro-link', id: 'pro-restore', onclick: () => proRestore() }, 'Восстановить'),
    ]));
    // ТЗ 08:40/п.8 + правка перед публикацией: ссылка «Демо» — ТОЛЬКО в отладочном режиме.
    // В релизе её нет в DOM вовсе (проверяется тестами). Тестовый доступ — 5 тапов по «⋮»/логотипу или флаг dev.
    if (proDevEnabled()) {
      const linksRow = body.querySelector('.pro-links');
      if (linksRow) {
        linksRow.append(el('span', { class: 'pro-links-sep' }, '|'));
        linksRow.append(el('button', { class: 'pro-link pro-link-demo', id: 'pro-demo-on', onclick: () => proDemoToggle() }, 'Демо'));
      }
    }

    // ТЗ 08:40, п.8: отдельный демо-блок убран (экономит 72 px бюджета), переключатель — ссылкой «Демо»

    // v0.85: карусель и подгонка раскладки — ПОСЛЕ того, как добавлены все блоки (иначе замер врёт)
    proCarouselInit(slides.length);
  }

  /** Колонка тарифа — макет их скрина: три колонки, средняя выделена (оранжевая плашка + розовый корпус). */
  function renderProPlan(p) {
    const col = el('button', {
      class: 'pro-plan' + (p.id === PRO_PLAN_HOT ? ' hot' : '') + (p.id === proPlanId ? ' sel' : ''),
      dataset: { plan: p.id },
      'aria-label': p.title,
      onclick: () => { proPlanId = p.id; settingsSet(PRO_PLAN_SETTING, p.id); renderPro(app.dom.proBody); },
    }, [
      el('span', { class: 'pro-plan-title' }, p.title),
      el('span', { class: 'pro-plan-price' }, p.price),
      el('span', { class: 'pro-plan-note' }, p.note),
    ]);
    if (p.id === PRO_PLAN_HOT) col.prepend(el('span', { class: 'pro-plan-badge' }, p.badge || 'Самый популярный'));
    return col;
  }

  /** Старт пробного периода: 3 дня (PRO_TRIAL_DAYS), сохраняем план/дату/флаги. */
  async function startProTrial() {
    const plan = PRO_PLANS.find((p) => p.id === proPlanId) || PRO_PLANS[0];
    proError = '';
    await setPro(true, {
      plan: plan.id, trial: true, trialStart: proDay(Date.now()),
      until: proAddDays(PRO_TRIAL_DAYS), forever: false, autorenew: false, silent: true,
    });
    await proRecompute({ silent: true });
    // персистентность: план выбора (не только оплаты)
    settingsSet(PRO_PLAN_SETTING, plan.id);
    toast(`Пробный период: ${PRO_TRIAL_DAYS} дня — PRO включён`);
    renderPro(app.dom.proBody);
    return proStatus;
  }

  /** Защита от фиктивной покупки: PRO выдаётся только после подтверждения заказа сервером
   *  (proOrderCheck) или валидного промокода. Платёжный SDK пока не подключён. */
  async function proBillPurchase(planId) {
    const plan = PRO_PLANS.find((p) => p.id === planId) || PRO_PLANS.find((p) => p.id === proPlanId) || PRO_PLANS[0];
    proPlanId = plan.id;
    proError = 'Оплата внутри приложения пока не подключена. Получите код выбранного тарифа через бота и активируйте его здесь.';
    toast('Покупка пока доступна через бота и промокод');
    if (app.dom.proBody) renderPro(app.dom.proBody);
    return proStatus;
  }

  /** ТЗ 08:40, п.8: тестовое включение/выключение PRO одной ссылкой (без роста высоты экрана). */
  async function proDemoToggle() {
    // Только визуальный dev-переключатель: не пишет PRO_SETTING/receipt и не меняет право доступа.
    const enabled = !proIsPro();
    app.state.pro = enabled;
    try {
      document.body.classList.toggle('pro', enabled);
      document.documentElement.dataset.pro = enabled ? '1' : '0';
    } catch (e) { /* ignore */ }
    toast(enabled ? 'Демо: PRO включён до перезагрузки' : 'Демо: PRO выключен');
    renderPro(app.dom.proBody);
    return proState();
  }

  /** CTA: сначала пробный период, после него — реальный заказ через бота. */
  async function proCtaAction() {
    if (!app.dom.proTrialStart) return startProTrial();
    return proGetCode();
  }

  /** «Восстановить»: поднимаем состояние из сохранённых ключей (ТЗ 08:40, п.5). */
  async function proRestore() {
    await proLoad();
    let st = proState();
    // Локальный receipt не доказывает оплату: в старых версиях он создавался и при fake purchase.
    // Восстанавливаем trial по его датам, а платный доступ — только по подтверждённому коду.
    if (!st.pro) {
      let rec = null;
      try { const raw = await settingsGet(PRO_RECEIPT_SETTING); rec = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : null; } catch (e) { rec = null; }
      const source = await settingsGet(PRO_SOURCE_SETTING);
      const serverOk = !!(await settingsGet(PRO_CODE_SERVER_SETTING));
      const graceLeft = source === 'code' ? await proCodeGraceLeft() : 0;
      const receiptActive = !!(rec && (rec.forever || (rec.until && proDaysLeft(rec.until) > 0)));
      const trialReceipt = receiptActive && !!rec.trial && !!rec.trialStart
        && !!rec.until && proDaysLeft(rec.until) > 0;
      const verifiedCodeReceipt = receiptActive && source === 'code'
        && (serverOk || (graceLeft !== null && graceLeft > 0));
      if (trialReceipt || verifiedCodeReceipt) {
        await setPro(true, { plan: rec.plan, until: rec.until, forever: !!rec.forever,
          trial: !!trialReceipt, trialStart: trialReceipt ? rec.trialStart : null,
          autorenew: false, silent: true });
        st = proState();
        toast(trialReceipt ? 'Пробный период восстановлен' : 'PRO по коду восстановлен');
      }
    }
    const hadState = st.pro || st.trialStart || st.plan || st.until || st.forever;
    const status = await proRecompute({ silent: true });
    if (st.pro) {
      if (status === 'trial') {
        const left = proDaysLeft(st.until);
        toast(`Восстановлено: пробный период активен, осталось ${left} дн.`);
      } else if (status === 'forever') {
        toast('Восстановлено: PRO навсегда активен');
      } else {
        toast('Восстановлено: подписка активна до ' + proDateText(st.until));
      }
    } else {
      toast(hadState ? 'Покупок не найдено — прошлый период закончился' : 'Покупок не найдено');
    }
    renderPro(app.dom.proBody);
    return status;
  }

  /** «Отключить автопродление»: доступ сохраняется до конца оплаченного периода (ТЗ 08:40, п.4). */
  async function proToggleAutoRenew() {
    app.dom.proAutorenew = app.dom.proAutorenew === false;
    await settingsSet(PRO_AUTORENEW_SETTING, app.dom.proAutorenew);
    toast(app.dom.proAutorenew
      ? 'Настройка автопродления включена. Автоматические списания появятся после подключения платёжного сервиса.'
      : 'Автопродление отключено — доступ сохранится до ' + (proDateText(app.dom.proExpires) || 'конца периода'));
    renderPro(app.dom.proBody);
    return proState();
  }

  /** Тексты блока активного состояния. */
  function proStatusText() {
    const st = proState();
    const left = proDaysLeft(st.until);
    if (st.forever || st.until === null) return { kind: 'forever', title: 'PRO навсегда', line: 'Активирован бессрочно', days: null };
    if (st.trial) return { kind: 'trial', title: 'Пробный период активен', line: `осталось ${left} дн. (до ${proDateText(st.until)})`, days: left };
    return { kind: 'sub', title: 'Подписка активна', line: `до ${proDateText(st.until)} · осталось ${left} дн.`, days: left };
  }

  /** (б) PRO активен: диалог активной подписки (vip_active_dialog_root / vip_active_date /
   *  vip_active_off_desc / vip_active_close). */
  function renderProActive() {
    const st = proState();
    const info = proStatusText();
    const plan = PRO_PLANS.find((p) => p.id === st.plan) || null;
    const kindLabel = info.kind === 'trial' ? 'Пробный период' : (info.kind === 'forever' ? 'Навсегда' : 'Подписка');
    const autoLine = st.forever
      ? 'Бессрочный доступ, продлевать не нужно.'
      : (st.trial
        ? `Дальше — ${plan ? plan.title.toLowerCase() : 'подписка'} (${plan ? proPlanSub(plan).replace(/^затем /, '') : '—'}). Автопродления в триале нет.`
        : (st.autorenew
          ? 'Настройка автопродления включена. Автоматические списания пока не подключены; продление возможно только после подтверждения оплаты.'
          : 'Автопродление отключено — доступ сохранится до ' + (proDateText(st.until) || 'конца периода')));
    // v0.85: фон диалога — ИХ `dialog_vip_stay_bg` (843×1386, contain, без обрезки)
    const card = el('div', { class: 'pro-active-card' }, [
      (() => { const i = el('img', { class: 'pro-active-bg', alt: '', loading: 'lazy' }); i.src = proAsset('vip_dialog_bg.webp'); return i; })(),
      el('div', { class: 'pro-active-inner' }, [
        (() => {
          const i = el('img', { class: 'pro-active-logo', alt: 'PRO', loading: 'lazy' });
          i.src = proLogo();
          i.addEventListener('click', () => proDevTap());   // 5 тапов → тестовый PRO (невидимый вход)
          return i;
        })(),
        el('b', { class: 'pro-active-title', id: 'pro-active-title' }, info.title),
        el('span', { class: 'pro-active-date', id: 'pro-active-date' }, info.line),
        el('span', { class: 'pro-active-desc', id: 'pro-active-kind' }, 'Тариф: ' + kindLabel + (plan ? ' · ' + plan.title + ' (' + plan.price + ')' : '')),
        el('span', { class: 'pro-active-desc old', id: 'pro-active-auto' }, autoLine),
        el('div', { class: 'pro-active-actions' }, [
          el('button', { class: 'btn btn-ghost', id: 'pro-off-auto', disabled: st.forever || st.trial, onclick: () => { if (!st.forever && !st.trial) proToggleAutoRenew(); } }, st.forever ? 'Продление не требуется' : (st.trial ? 'Автопродления в триале нет' : (st.autorenew ? 'Отключить автопродление' : 'Включить автопродление'))),
          el('button', { class: 'btn btn-primary-violet', id: 'pro-active-close', onclick: closePro }, 'Закрыть'),
        ]),
      ]),
    ]);
    const active = el('div', { class: 'pro-active', id: 'pro-active' }, [card]);
    if (proDevEnabled()) {
      // отладочный блок: в релизной сборке элементов нет вовсе
      active.append(el('div', { class: 'pro-demo' }, [
        el('span', { class: 'pro-demo-lbl' }, 'Демо (проверка, вместо биллинга):'),
        el('button', { class: 'btn btn-ghost pro-demo-btn', id: 'pro-demo-off', onclick: () => { setPro(false); renderPro(app.dom.proBody); } }, 'Демо: выключить PRO'),
      ]));
    }
    return active;
  }

  // ==================================================================================
  // v0.90 (ТЗ Алексея 08.10, 18:18/18:25): «PRO ПО КОДУ» — временный путь PRO,
  // пока нет ИП и RuStore Billing. Механика не мешает позже перейти на RuStore Pay SDK.
  //
  //  • код `MYSLEI-XXXX-XXXX-XXXX`: тип (месяц/год/навсегда) + серийник + HMAC-подпись;
  //  • сначала ОФФЛАЙН-проверка подписи (ключ вшит — так требует ТЗ), затем (если есть сеть)
  //    серверная регистрация активации (1 код = 1 активация); без сети работаем по подписи
  //    не более PRO_OFFLINE_GRACE_DAYS, потом просим интернет;
  //  • PRO-состояние: источник (trial/paid/code/promo) + pro_until; истёк → FREE, записи не трогаем;
  //  • тексты нейтральные: «промокод», «У меня есть код», никаких упоминаний обхода магазина.
  // ==================================================================================
  const PRO_CODE_KEY = 'myslei-pro-codes-v1';            // тот же ключ, что на бэкенде (оффлайн-проверка)
  const PRO_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const PRO_CODE_SERIAL_BITS = 32, PRO_CODE_HMAC_BITS = 26;
  const PRO_CODE_KINDS = { 1: 'monthly', 2: 'yearly', 3: 'lifetime' };
  const PRO_CODE_PLAN = { monthly: 'monthly', yearly: 'annual', lifetime: 'forever' };
  const PRO_CODE_DAYS = { monthly: 30, yearly: 365, lifetime: 0 };
  const PRO_CODE_TITLE = { monthly: 'месяц', yearly: 'год', lifetime: 'навсегда' };
  const PRO_OFFLINE_GRACE_DAYS = 30;                    // оффлайн-активация живёт не дольше 30 дней
  const PRO_SOURCE_SETTING = 'pro_source';
  const PRO_CODE_AT_SETTING = 'pro_code_at';
  const PRO_CODE_SERVER_SETTING = 'pro_code_server_ok';
  const PRO_ORDER_SETTING = 'pro_order_id';
  const PRO_DEVICE_SETTING = 'veda_device_id';
  let proCodeMsg = '';
  let proCodeServerErr = '';      // диагностика: чем ответил сервер при активации (для тестов/поддержки)
  let proOrderTimer = null;

  /** Тонкие обёртки к мосту данных app.js: content-engine живёт отдельным IIFE и видит
   *  только глобалы (window.VDB.Token / window.VEDA_API) — так же, как остальной движок. */
  function proApi() { return (typeof window !== 'undefined' && window.VEDA_API) || null; }
  async function proApiToken() {
    try { const t = window.VDB && window.VDB.Token; return t && t.get ? await t.get() : null; } catch (e) { return null; }
  }
  async function proApiCall(name, ...args) {
    const api = proApi();
    if (!api || typeof api[name] !== 'function') throw new Error('API недоступен');
    return api[name](...args);
  }

  async function proDeviceId() {
    let id = await settingsGet(PRO_DEVICE_SETTING);
    if (!id) {
      try {
        id = (crypto && crypto.randomUUID) ? crypto.randomUUID()
          : ('dev-' + Math.random().toString(36).slice(2) + Date.now().toString(36));
      } catch (e) { id = 'dev-' + Date.now().toString(36); }
      await settingsSet(PRO_DEVICE_SETTING, id);
    }
    return id;
  }

  /** Маска ввода: любые символы → MYSLEI-XXXX-XXXX-XXXX. */
  function proCodeMask(raw) {
    let s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (s.startsWith('MYSLEI')) s = s.slice(6);
    s = s.slice(0, 12);
    const groups = [];
    for (let i = 0; i < s.length; i += 4) groups.push(s.slice(i, i + 4));
    return 'MYSLEI' + (groups.length ? '-' + groups.join('-') : '');
  }

  /** ОФФЛАЙН-проверка подписи кода (HMAC-SHA256, 26 бит). → {ok, kind, error} */
  async function proCodeVerify(raw) {
    let body = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (body.startsWith('MYSLEI')) body = body.slice(6);
    if (body.length !== 12) return { ok: false, error: 'Введите код полностью: MYSLEI-XXXX-XXXX-XXXX' };
    for (const c of body) {
      if (PRO_CODE_ALPHABET.indexOf(c) < 0) return { ok: false, error: 'В коде недопустимый символ: ' + c };
    }
    let n = 0n;
    for (const c of body) n = n * 32n + BigInt(PRO_CODE_ALPHABET.indexOf(c));
    const kindBits = Number((n >> BigInt(PRO_CODE_SERIAL_BITS + PRO_CODE_HMAC_BITS)) & 3n);
    const serial = (n >> BigInt(PRO_CODE_HMAC_BITS)) & ((1n << BigInt(PRO_CODE_SERIAL_BITS)) - 1n);
    const sig = n & ((1n << BigInt(PRO_CODE_HMAC_BITS)) - 1n);
    const kind = PRO_CODE_KINDS[kindBits];
    if (!kind) return { ok: false, error: 'Код не подходит — проверьте написание' };
    const want = await proCodeHmac(kindBits, serial);
    if (want === null) return { ok: false, error: 'Проверка кода недоступна на этом устройстве' };
    if (want !== sig) return { ok: false, error: 'Код не подходит — проверьте написание' };
    return { ok: true, kind: kind, error: '' };
  }

  async function proCodeHmac(kindBits, serial) {
    try {
      const enc = new TextEncoder();
      const key = await crypto.subtle.importKey('raw', enc.encode(PRO_CODE_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
      const mac = await crypto.subtle.sign('HMAC', key, enc.encode(kindBits + ':' + serial.toString()));
      const bytes = new Uint8Array(mac).subarray(0, 8);
      let v = 0n;
      for (const b of bytes) v = (v << 8n) | BigInt(b);
      return v & ((1n << BigInt(PRO_CODE_HMAC_BITS)) - 1n);
    } catch (e) { return null; }
  }

  /** Активация промокода: оффлайн-подпись + серверная регистрация (1 код = 1 активация). */
  async function activateProCode(raw) {
    const norm = proCodeMask(raw);
    const chk = await proCodeVerify(norm);
    if (!chk.ok) throw new Error(chk.error || 'Код не подходит');
    const kind = chk.kind;
    const plan = PRO_CODE_PLAN[kind];
    const days = PRO_CODE_DAYS[kind];
    const forever = kind === 'lifetime';
    let until = forever ? null : proAddDays(days);
    let serverOk = false;
    let serverMsg = '';
    try {
      const res = await proApiCall('proRedeem', (await proApiToken()) || '', norm, await proDeviceId());
      if (res && res.kind) {
        serverOk = true;
        until = res.forever ? null : (res.pro_until || until);
      }
    } catch (e) {
      // 409 «уже активирован» и прочие серверные отказы — это НЕ оффлайн: показываем причину
      const msg = (e && e.message) ? String(e.message) : '';
      proCodeServerErr = msg;
      if (/\b(409|410|400)\b/.test(msg) || /активир|отозван|не найден/.test(msg)) {
        throw new Error(msg.replace(/^\d+\s*·?\s*/, '') || 'Код отклонён сервером');
      }
      serverMsg = 'Без сети: PRO включён по коду до ' + proDateText(until)
        + ' — для продления после ' + PRO_OFFLINE_GRACE_DAYS + ' дней понадобится интернет.';
    }
    await setPro(true, { plan: plan, until: until, forever: forever, trial: false, autorenew: false, silent: true });
    await settingsSet(PRO_SOURCE_SETTING, 'code');
    await settingsSet(PRO_CODE_AT_SETTING, proDay(Date.now()));
    await settingsSet(PRO_CODE_SERVER_SETTING, serverOk);
    await proRecompute({ silent: true });
    proCodeMsg = serverMsg || ('Код активирован: PRO на ' + (forever ? 'всегда' : PRO_CODE_TITLE[kind] + ' — до ' + proDateText(until)) + '.');
    toast('Код активирован ✨');
    return { kind: kind, until: until, serverOk: serverOk };
  }

  /** Осталось ли право работать на оффлайн-активации (источник code + нет серверного подтверждения). */
  async function proCodeGraceLeft() {
    const at = await settingsGet(PRO_CODE_AT_SETTING);
    const ok = !!(await settingsGet(PRO_CODE_SERVER_SETTING));
    if (!at) return null;
    if (ok) return null;
    const passed = Math.round((Date.now() - new Date(at + 'T00:00:00').getTime()) / 86400000);
    return Math.max(0, PRO_OFFLINE_GRACE_DAYS - passed);
  }

  /** Проверка при старте/открытии PRO: если оффлайн-грейс кончился — просим интернет и гасим PRO. */
  async function proCheckCodeGrace() {
    const left = await proCodeGraceLeft();
    if (left === null || left > 0) return true;
    const src = await settingsGet(PRO_SOURCE_SETTING);
    if (src !== 'code') return true;
    try {
      const did = await proDeviceId();
      // проверим, не закрылся ли вопрос оплатой (заказ paid → PRO по заказу)
      const res = await proApiCall('proOrderStatus', (await settingsGet(PRO_ORDER_SETTING)) || '');
      if (res && res.status === 'paid' && res.pro_until) {
        await settingsSet(PRO_CODE_SERVER_SETTING, true);
        return true;
      }
      void token; void did;
    } catch (e) { /* нет сети — ниже гасим */ }
    await proTurnOff({ reason: 'code_need_server', silent: true });
    toast('Нужен интернет, чтобы продлить PRO по коду');
    return false;
  }

  let proCodeBound = false;
  function openProCode() {
    const ov = document.getElementById('pro-code-overlay');
    if (!ov) return;
    proCodeMsg = '';
    const err = document.getElementById('pro-code-err');
    if (err) err.textContent = '';
    const inp = document.getElementById('pro-code-input');
    if (!proCodeBound) {
      proCodeBound = true;
      if (inp) {
        // маска ввода: только A–Z/0–9 (без 0/O/1/I), дефисы расставляем сами
        inp.addEventListener('input', () => {
          const atEnd = inp.selectionStart === inp.value.length;
          inp.value = proCodeMask(inp.value);
          if (atEnd) { try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) { /* ignore */ } }
        });
        inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') proCodeSubmit(); });
      }
      const go = document.getElementById('pro-code-go');
      const cancel = document.getElementById('pro-code-cancel');
      if (go) go.addEventListener('click', () => proCodeSubmit());
      if (cancel) cancel.addEventListener('click', closeProCode);
      ov.addEventListener('click', (ev) => { if (ev.target === ov) closeProCode(); });
    }
    if (inp) inp.value = 'MYSLEI-';
    ov.classList.remove('hidden');
    if (inp) { try { inp.focus(); } catch (e) { /* ignore */ } }
  }
  function closeProCode() {
    const ov = document.getElementById('pro-code-overlay');
    if (ov) ov.classList.add('hidden');
  }

  async function proCodeSubmit() {
    const inp = document.getElementById('pro-code-input');
    const err = document.getElementById('pro-code-err');
    const btn = document.getElementById('pro-code-go');
    const code = inp ? inp.value : '';
    if (err) err.textContent = '';
    if (btn) { btn.disabled = true; btn.textContent = 'Проверяем…'; }
    try {
      await activateProCode(code);
      closeProCode();
      proError = '';
      renderPro(app.dom.proBody);
    } catch (e) {
      if (err) err.textContent = (e && e.message) ? e.message : 'Код не подходит';
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Активировать'; }
    }
  }

  /** «Получить код»: заказ на сервере + диплинк в бот (openUrl) + опрос статуса (авто-PRO). */
  async function proGetCode() {
    const plan = PRO_PLANS.find((p) => p.id === proPlanId) || PRO_PLANS[0];
    const kind = plan.id === 'forever' ? 'lifetime' : (plan.id === 'annual' ? 'yearly' : 'monthly');
    try {
      const order = await proApiCall('proOrderCreate', (await proApiToken()) || '', kind);
      if (!order || !order.order_id) throw new Error('сервер не вернул номер заказа');
      await settingsSet(PRO_ORDER_SETTING, order.order_id);
      const bot = (order && order.bot) ? String(order.bot).replace(/^@/, '') : proBotUsername();
      const link = 'https://t.me/' + bot + '?start=' + order.order_id;
      const br = window.VedaBridge;
      if (br && typeof br.openUrl === 'function') br.openUrl(link);
      else window.open(link, '_blank');
      proCodeMsg = 'Заказ ' + order.order_id + ' создан — открой бота и заверши оформление.';
      toast('Открываю бота…');
      proOrderStartPolling(order.order_id);
    } catch (e) {
      proCodeMsg = 'Не удалось создать заказ: ' + ((e && e.message) || e) + '. Можно ввести готовый промокод — «У меня есть код».';
    }
    renderPro(app.dom.proBody);
  }

  function proAppConfig() {
    try { return (typeof window !== 'undefined' && window.VedaAppConfig) || {}; } catch (e) { return {}; }
  }
  /** Имя бота для диплинка «Получить код»: конфиг с сервера → ответ заказа → дефолт. */
  function proBotUsername() {
    const cfg = proAppConfig();
    if (cfg.bot) return String(cfg.bot).replace(/^@/, '');
    try { if (app.state && app.state.botUsername) return String(app.state.botUsername).replace(/^@/, ''); } catch (e) { /* ignore */ }
    return 'Veda_promo_bot';
  }
  /** Ссылка на донат (Boosty/СБП) — из конфига сервера; пусто → кнопки нет. */
  function proDonateUrl() {
    const cfg = proAppConfig();
    return cfg.donate_url ? String(cfg.donate_url) : '';
  }
  function openExternal(url) {
    const br = (typeof window !== 'undefined') ? window.VedaBridge : null;
    try {
      if (br && typeof br.openUrl === 'function') { br.openUrl(url); return; }
      window.open(url, '_blank');
    } catch (e) { /* ignore */ }
  }

  /** Опрос статуса заказа: 4 раза в минуту до ~5 минут + при возврате в приложение (focus/visibility). */
  function proOrderStartPolling(orderId) {
    proOrderStopPolling();
    let tries = 0;
    const tick = async () => {
      tries++;
      if (tries > 60) { proOrderStopPolling(); return; }
      const res = await proOrderCheck(orderId);
      if (res && res.status === 'paid') proOrderStopPolling();
    };
    proOrderTimer = setInterval(tick, 5000);
    window.addEventListener('focus', () => { if (proOrderTimer) tick(); });
  }
  function proOrderStopPolling() {
    if (proOrderTimer) { clearInterval(proOrderTimer); proOrderTimer = null; }
  }

  /** Проверка заказа: paid → сразу включаем PRO (код остаётся запасным путём). */
  async function proOrderCheck(orderId) {
    if (!orderId) return null;
    try {
      const res = await proApiCall('proOrderStatus', orderId);
      if (res && res.status === 'paid') {
        const forever = !!res.forever;
        const until = forever ? null : (res.pro_until || null);
        await setPro(true, { plan: res.plan || 'annual', until: until, forever: forever, trial: false, autorenew: !forever, silent: true });
        await settingsSet(PRO_SOURCE_SETTING, 'code');
        await settingsSet(PRO_CODE_AT_SETTING, proDay(Date.now()));
        await settingsSet(PRO_CODE_SERVER_SETTING, true);
        await proRecompute({ silent: true });
        toast('PRO активирован по заказу ✨');
        if (app.dom.overlay && !app.dom.overlay.classList.contains('hidden')) renderPro(app.dom.proBody);
      }
      return res;
    } catch (e) { return null; }
  }

  /** v0.90 (правка Алексея 19:15): строка статуса на экране PRO —
   *  «FREE • осталось N сообщений ИИ сегодня» либо «PRO активен до …». */
  function proPlural(n, one, few, many) {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  }
  async function proStatusLine() {
    if (proIsPro()) {
      const st = proState();
      if (st.forever || !st.until) return 'PRO активен · бессрочно';
      return 'PRO активен до ' + proDateText(st.until);
    }
    let left = null;
    try { const q = await window.VedaApp.aiQuota(); left = q.left; } catch (e) { /* нет данных — просто FREE */ }
    if (left === null || left < 0) return 'FREE';
    if (left === 0) return 'FREE • лимит ИИ на сегодня исчерпан';
    return 'FREE • осталось ' + left + ' ' + proPlural(left, 'сообщение', 'сообщения', 'сообщений') + ' ИИ сегодня';
  }

  async function proSourceLabel() {
    const src = await settingsGet(PRO_SOURCE_SETTING);
    if (src === 'code') {
      const left = await proCodeGraceLeft();
      return left === null ? 'по промокоду' : 'по промокоду (подтвердить в сети: ' + left + ' дн.)';
    }
    if (src === 'paid') return 'по подписке';
    if (src === 'promo') return 'по акции';
    return '';
  }

  // ------------------------------------------------------------------ экспорт

  window.MindLogContent = {
    start, open, close, showTab, openThemes, openStickers, closeStickers,
    showStickerTab,     // v0.90: переключение вкладок «Все стикеры» / «Мой стикер» (для тестов/диагностики)
    openPreview, pvClose, pvGo, pvApply,
    previewState: () => {
      const st = pvState();
      if (!st) return null;
      return { kind: st.kind, group: st.group, count: st.items.length, idx: st.idx,
        id: st.items[st.idx], open: !!(app.dom.pvOverlay && !app.dom.pvOverlay.classList.contains('hidden')) };
    },
    state: app.state,
    applySkin, resetSkin, applyBackground, applyFont, applyCover, clearCover,
    openPro, closePro, setPro, isPro: proIsPro,
    // v0.90 (ТЗ 08.10): PRO по промокоду
    openProCode, closeProCode, proCodeSubmit, proCodeVerify, proCodeMask, activateProCode,
    proGetCode, proOrderCheck, proCodeGraceLeft, proSourceLabel, proDeviceId,
    proBotUsername, proDonateUrl, appConfig: proAppConfig, proStatusLine,
    proCodeState: async () => ({ source: await settingsGet(PRO_SOURCE_SETTING), serverErr: proCodeServerErr,
                                 at: await settingsGet(PRO_CODE_AT_SETTING),
                                 serverOk: !!(await settingsGet(PRO_CODE_SERVER_SETTING)),
                                 graceLeft: await proCodeGraceLeft(),
                                 orderId: await settingsGet(PRO_ORDER_SETTING),
                                 label: await proSourceLabel() }),
    // v0.85: механика подписки (для тестов/диагностики)
    proBillPurchase, startProTrial, proRestore, proToggleAutoRenew, proDemoToggle,
    proDevEnabled, proDevTap,   // отладочный режим (в релизе выключен)
    proState: () => ({ ...proState(), status: proStatus, end: app.dom.proEnd || null,
                       daysLeft: proDaysLeft(app.dom.proExpires), planDays: PRO_PLAN_DAYS[app.dom.proPlan] || null }),
    proRecompute: () => proRecompute({ silent: true }),
    proSetState: async (patch) => { await setPro(!!patch.pro, patch); await proRecompute({ silent: true }); return proState(); },
    // карусель выгод (для диагностики/тестов)
    proCarousel: { state: proCar, go: proCarouselGo, jump: proCarouselJump, stop: proCarouselStop, start: proCarouselStart,
                   equalize: proEqualizeSlides, fitZone: proFitZone, zoneConst: () => PRO_ART_ZONE_H,
                   groups: () => proSlideGroups().map((g) => g.map((i) => PRO_FEATURES[i][1])),
                   artFiles: () => PRO_FEATURES.map((_, i) => proFeatFile(i)),
                   artPath: (i) => proFeatArt(i) },
    insertSticker, stickerAsset, resolveStickerSrc, stickerPackInBase, openStickerPackPage,
    applyFilterToPhoto, insertFilteredPhoto,
    setRemoteBase: (url) => { app.state.remoteBase = url; app.loader && app.loader.setRemoteBase(url); return settingsSet(REMOTE_SETTING, url); },
    cacheStats: () => app.cache.stats(),
    clearCache: () => app.cache.clear(),
    _app: app,
    debug: () => ({
      started: app.started,
      state: { ...app.state },
      placeholders: app.placeholders,
      loader: app.loader ? { ...app.loader.stats, remoteState: app.loader.remoteState, remoteBase: app.loader.remoteBase } : null,
      catalogs: app.engine ? app.engine.summary() : null,
      warnings: app.engine ? app.engine.warnings.concat(app.filters.warnings) : [],
      cache: null,
    }),
  };

  // приложение инициализируется своим DOMContentLoaded — наш раздел поднимаем следом
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(start, 300));
  } else {
    setTimeout(start, 300);
  }
})();

})();
