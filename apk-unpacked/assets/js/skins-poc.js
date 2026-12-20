/* v0.54: PoC-набор обложек My Diary (assets/my-skins) — БЕЗ fetch для локальных данных.
 *
 * Почему: в APK страница открыта по file://, где fetch() не работает
 * («Fetch API cannot load file:///… — URL scheme "file" is not supported»), и раньше
 * этот файл падал в необработанное исключение. Теперь каталог приходит глобалом
 * (assets/my-skins/catalog.js → window.__VEDA_MY_SKINS__), собирает его
 * poc-mydiary/tools/stage_webapp_content.py; fetch остаётся только для http(s)-догрузки.
 *
 * Отдельного оверлея у этого файла больше нет: экраны «Темы» и «Магазин стикеров»
 * монтирует js/content-engine.js (v0.54). Здесь — только программный API.
 */
(function () {
  'use strict';
  const KEY = 'veda-skin';

  function isFileProtocol() {
    try { return location.protocol === 'file:'; } catch (e) { return false; }
  }

  /** Локальный каталог: сначала глобал, потом (только http(s)) fetch. Никогда не бросает. */
  async function loadCatalog() {
    const g = (typeof window !== 'undefined') ? window.__VEDA_MY_SKINS__ : null;
    if (g && typeof g === 'object') return g;
    if (isFileProtocol()) return { skins: [], backgrounds: [] };
    try {
      const r = await fetch('assets/my-skins/catalog.json', { cache: 'no-store' });
      if (r.ok) return await r.json();
    } catch (e) { /* офлайн/битый файл — пустой набор */ }
    return { skins: [], backgrounds: [] };
  }

  /** Обложка дневника: тот же механизм, что в движке (--content-cover + data-content-cover),
   *  background-size: cover в hero фиксированной высоты — без растяжения пропорций. */
  function apply(file) {
    try {
      const root = document.documentElement;
      if (!file) {
        root.style.removeProperty('--content-cover');
        root.removeAttribute('data-content-cover');
        localStorage.removeItem(KEY);
        return true;
      }
      const rel = String(file).replace(/^assets\//, '');
      const url = isFileProtocol() ? rel : 'assets/' + rel;
      let abs = url;
      try { abs = new URL(url, location.href).href; } catch (e) { /* оставляем как есть */ }
      root.style.setProperty('--content-cover', 'url("' + abs + '")');
      root.dataset.contentCover = 'my-skin:' + rel;
      localStorage.setItem(KEY, rel);
      return true;
    } catch (e) {
      return false;
    }
  }

  function restore() {
    try {
      const saved = localStorage.getItem(KEY);
      if (saved) apply(saved);
    } catch (e) { /* ignore */ }
  }

  window.VedaMySkins = { loadCatalog, apply, restore, key: KEY };

  async function boot() {
    try {
      window.VedaMySkins.data = await loadCatalog();
      restore();
    } catch (e) { /* раздел не критичен — приложение работает без него */ }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
