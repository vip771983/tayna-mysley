// tags.js — модуль тегов/поиска/сортировки для Тайна мыслей (Tayna Mysley).
// Чистое ядро без зависимостей: подключается обычным <script> в SPA и переиспользуется тестами в Node.
// ES2017 (WebView-safe): без import/export, без `?.`, `??`, class-полей, top-level await.
// Все функции чистые — входные записи/массивы не мутируются, всегда возвращаются новые.
//
// Запись (entry): { id, date:"YYYY-MM-DD", created_at:ms, updated_at:ms, topic, text, tags:[], pinned:bool, ... }
// Авторы: рутинер coder-free-1 (первая версия, заход 38г) + Кодер (доведение: экспорт, дедуп,
// renameTag, режимы sortEntries, исправление самотеста).

const MindLogTags = {
  // "#  Путешествия " → "Путешествия" (снять ведущие #, схлопнуть пробелы, обрезать до 40)
  normalizeTag(s) {
    if (typeof s !== "string") return "";
    let t = s.trim();
    while (t.startsWith("#")) t = t.slice(1);
    t = t.replace(/\s+/g, " ").trim();
    if (t.length > 40) t = t.slice(0, 40);
    return t;
  },

  // ключ сравнения/дедупа
  tagKey(s) {
    return MindLogTags.normalizeTag(s).toLowerCase();
  },

  // массив хэштегов "#тег" из topic + text, без дублей по ключу, в порядке появления
  entryHashtags(entry) {
    if (!entry) return [];
    const text = (entry.topic || "") + " " + (entry.text || "");
    const re = /#([\p{L}\p{N}_-]{1,40})/gu;
    const out = [];
    const seen = new Set();
    let m;
    while ((m = re.exec(text)) !== null) {
      const key = m[1].toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push("#" + m[1]);
    }
    return out;
  },

  // [{tag, key, count}] — count = число ЗАПИСЕЙ с тегом (одна запись даёт максимум +1 на тег)
  allTags(entries) {
    if (!Array.isArray(entries)) return [];
    const map = new Map();
    for (const entry of entries) {
      if (!entry) continue;
      const keys = new Set();
      const push = (raw) => {
        const key = MindLogTags.tagKey(raw);
        if (!key || keys.has(key)) return;
        keys.add(key);
        const tag = MindLogTags.normalizeTag(raw);
        const cur = map.get(key);
        if (cur) cur.count += 1;
        else map.set(key, { tag, key, count: 1 });
      };
      if (Array.isArray(entry.tags)) entry.tags.forEach(push);
      MindLogTags.entryHashtags(entry).forEach(push);
    }
    const out = Array.from(map.values());
    out.sort((a, b) => a.tag.localeCompare(b.tag, "ru"));
    return out;
  },

  // top-N: count по убыванию, при равенстве — по алфавиту
  hotTags(entries, limit) {
    const n = typeof limit === "number" && limit > 0 ? limit : 10;
    const all = MindLogTags.allTags(entries);
    all.sort((a, b) => (b.count - a.count) || a.tag.localeCompare(b.tag, "ru"));
    return all.slice(0, n);
  },

  // НОВЫЙ объект записи с добавленным тегом; дубль по ключу игнорируется, пустой тег ничего не меняет
  addTag(entry, tag) {
    if (!entry) return entry;
    const copy = Object.assign({}, entry);
    const tagNorm = MindLogTags.normalizeTag(tag);
    const key = MindLogTags.tagKey(tagNorm);
    const tags = Array.isArray(copy.tags) ? copy.tags.slice() : [];
    if (!key) {
      copy.tags = tags;
      return copy;
    }
    if (tags.some((t) => MindLogTags.tagKey(t) === key)) {
      copy.tags = tags;
      return copy;
    }
    tags.push(tagNorm);
    copy.tags = tags;
    return copy;
  },

  // НОВЫЙ объект записи без тега
  removeTag(entry, tag) {
    if (!entry) return entry;
    const copy = Object.assign({}, entry);
    const key = MindLogTags.tagKey(tag);
    const tags = Array.isArray(copy.tags) ? copy.tags.slice() : [];
    copy.tags = key ? tags.filter((t) => MindLogTags.tagKey(t) !== key) : tags;
    return copy;
  },

  // НОВЫЙ массив: переименовать тег во всех записях; пустой `to` → удалить тег; дубли по ключу схлопываются
  renameTag(entries, from, to) {
    if (!Array.isArray(entries)) return [];
    const fromKey = MindLogTags.tagKey(from);
    const toNorm = MindLogTags.normalizeTag(to);
    const toKey = MindLogTags.tagKey(toNorm);
    if (!fromKey) return entries.slice();
    const out = [];
    for (const entry of entries) {
      if (!entry) {
        out.push(entry);
        continue;
      }
      const copy = Object.assign({}, entry);
      if (!Array.isArray(copy.tags)) {
        copy.tags = [];
        out.push(copy);
        continue;
      }
      const mapped = [];
      const seen = new Set();
      for (const t of copy.tags) {
        const k = MindLogTags.tagKey(t);
        if (k === fromKey) {
          if (!toKey || seen.has(toKey)) continue; // удаление либо уже добавлен
          seen.add(toKey);
          mapped.push(toNorm);
          continue;
        }
        if (!k || seen.has(k)) continue; // схлопываем дубли
        seen.add(k);
        mapped.push(t);
      }
      copy.tags = mapped;
      out.push(copy);
    }
    return out;
  },

  // opts = { query, tags, mode } — query ищется в topic+text и в тегах (без регистра);
  // tags — по ключу, mode === "any" → OR, иначе AND; пустые opts → копия массива
  filterEntries(entries, opts) {
    if (!Array.isArray(entries)) return [];
    const o = opts || {};
    const query = typeof o.query === "string" ? o.query.trim().toLowerCase() : "";
    const qKey = query.replace(/^#+/, "");
    const wantKeys = Array.isArray(o.tags)
      ? o.tags.map(MindLogTags.tagKey).filter(Boolean)
      : [];
    const any = o.mode === "any";
    const out = [];
    for (const entry of entries) {
      if (!entry) continue;
      if (query) {
        const text = ((entry.topic || "") + "\n" + (entry.text || "")).toLowerCase();
        const tags = [];
        if (Array.isArray(entry.tags)) entry.tags.forEach((t) => tags.push(t));
        MindLogTags.entryHashtags(entry).forEach((t) => tags.push(t));
        const inText = text.indexOf(query) >= 0;
        const inTags = qKey
          ? tags.some((t) => MindLogTags.tagKey(t).indexOf(qKey) >= 0)
          : false;
        if (!inText && !inTags) continue;
      }
      if (wantKeys.length) {
        const own = new Set();
        if (Array.isArray(entry.tags)) entry.tags.forEach((t) => own.add(MindLogTags.tagKey(t)));
        MindLogTags.entryHashtags(entry).forEach((t) => own.add(MindLogTags.tagKey(t)));
        const hit = any
          ? wantKeys.some((k) => own.has(k))
          : wantKeys.every((k) => own.has(k));
        if (!hit) continue;
      }
      out.push(entry);
    }
    return out;
  },

  // mode: "date" (по ДНЮ записи desc) | "updated" (updated_at||created_at desc) | "pinned" (закреплённые, затем дата)
  // День: entry.date "YYYY-MM-DD"; если его нет — день, вычисленный из created_at (по UTC),
  // чтобы записи с date и без него сравнивались в одной шкале (иначе дата-полночь "перебивает" timestamp).
  sortEntries(entries, mode) {
    if (!Array.isArray(entries)) return [];
    const m = (mode === "updated" || mode === "pinned") ? mode : "date";
    const num = (v) => {
      if (typeof v === "number" && isFinite(v)) return v;
      if (typeof v === "string" && v) {
        const t = Date.parse(v.length === 10 ? v + "T00:00:00Z" : v);
        return isNaN(t) ? 0 : t;
      }
      return 0;
    };
    const dayKey = (e) => {
      const raw = e && typeof e.date === "string" ? e.date.slice(0, 10) : "";
      if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
      const ts = num(e && e.created_at);
      return ts ? new Date(ts).toISOString().slice(0, 10) : "";
    };
    const updTs = (e) => num(e && e.updated_at) || num(e && e.created_at);
    const copy = entries.slice();
    copy.sort((a, b) => {
      if (m === "pinned") {
        const ap = a && a.pinned === true ? 1 : 0;
        const bp = b && b.pinned === true ? 1 : 0;
        if (ap !== bp) return bp - ap;
      }
      if (m === "updated") {
        const ka = updTs(a);
        const kb = updTs(b);
        if (ka !== kb) return kb - ka;
      } else {
        const ka = dayKey(a);
        const kb = dayKey(b);
        if (ka !== kb) return ka < kb ? 1 : -1;
      }
      // тай-брейк по created_at — стабильность порядка
      return num(b && b.created_at) - num(a && a.created_at);
    });
    return copy;
  },

  countPinned(entries) {
    if (!Array.isArray(entries)) return 0;
    let n = 0;
    for (const e of entries) if (e && e.pinned === true) n += 1;
    return n;
  }
};

window.MindLogTags = MindLogTags;
if (typeof globalThis !== "undefined") globalThis.MindLogTags = window.MindLogTags;
