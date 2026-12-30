/* Тайна мыслей — IndexedDB (локальное хранилище: токен + записи).
   БД veda_diary: stores «settings» (key-value) и «entries» (записи дневника).
   Записи живут ТОЛЬКО на устройстве (приватность — см. ARCHITECTURE.md §6).

   v0.52: шифрование записей AES-GCM-256, ключ из пина (PBKDF2-SHA256, 120000 итераций).
   v0.53 (ТЗ: код восстановления + шифрованный бэкап) — СХЕМА С DEK:
     • DEK (Data Encryption Key, 32 случайных байта) — единственный ключ, которым
       зашифрованы записи; в IDB (в `ct`) и в файле бэкапа.
     • DEK оборачивается дважды: KEK из ПИНА и KEK из КОДА ВОССТАНОВЛЕНИЯ
       (оба KEK = PBKDF2-SHA256(секрет, своя соль, 120000)). Любая обёртка
       возвращает DEK → доступ к записям при забытом пине.
     • В Settings `lock_crypto`: {v:2, alg, kdf, iterations, keycheck, wrappers:{pin,rec},
       codeHint, created_at, rotated_at}. Сырой DEK на диск НЕ пишется.
     • Дневник «v1» (пин-производный ключ напрямую, v0.52) поддерживается: при
       разблокировке он автоматически переводится на DEK (записи перешифровываются
       одной транзакцией), пин-обёртка строится из уже выведенного ключа.
   Метаданные записей остаются открытыми: id, date, created_at, updated_at, mood,
   hasVoice/hasPhoto/hasDrawing — чтобы лента/календарь/streak/статистика работали.
   Без пина всё работает как раньше (записи открыты). */
(function (global) {
  "use strict";

  const DB_NAME = "veda_diary";
  const DB_VERSION = 1;
  const SETTINGS_STORE = "settings";
  const ENTRIES_STORE = "entries";

  const PBKDF2_ITERATIONS = 120000;
  const KEYCHECK_PLAIN = "mindlog-keycheck-v1";
  const CRYPTO_SETTING = "lock_crypto";
  const SENSITIVE_FIELDS = ["text", "blocks", "topic", "photos", "voice", "html"];
  const ENC_META_FIELDS = ["enc", "v", "iv", "ct"];

  // v0.53: код восстановления — Crockford base32 (без I, L, O, U), 5 групп по 4 = 20 симв. (~100 бит)
  const REC_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  const REC_GROUPS = 5;
  const REC_GROUP_SIZE = 4;

  let _dbPromise = null;

  function open() {
    if (_dbPromise) return _dbPromise;
    _dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(SETTINGS_STORE)) {
          db.createObjectStore(SETTINGS_STORE); // keyPath: ключ (строка)
        }
        if (!db.objectStoreNames.contains(ENTRIES_STORE)) {
          const st = db.createObjectStore(ENTRIES_STORE, { keyPath: "id", autoIncrement: true });
          st.createIndex("created_at", "created_at");
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return _dbPromise;
  }

  function tx(store, mode, fn) {
    return open().then((db) => new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const s = t.objectStore(store);
      const out = fn(s);
      t.oncomplete = () => resolve(out && out.result !== undefined ? out.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    }));
  }

  const Settings = {
    async get(key) {
      const v = await tx(SETTINGS_STORE, "readonly", (s) => s.get(key));
      return v === undefined ? null : v;
    },
    async set(key, value) {
      await tx(SETTINGS_STORE, "readwrite", (s) => s.put(value, key));
    },
    // Snapshot the shared limiter in one readonly transaction. revision changes
    // on every failure/reset, allowing a successful credential check to detect
    // attempts committed by another tab while its crypto verification was running.
    async getLockAttemptState() {
      const db = await open();
      return new Promise((resolve, reject) => {
        const t = db.transaction(SETTINGS_STORE, "readonly");
        const s = t.objectStore(SETTINGS_STORE);
        const result = { failures: 0, until: 0, revision: 0 };
        const keys = ["lock_attempt_failures", "lock_attempt_until", "lock_attempt_revision"];
        keys.forEach((key, index) => {
          const request = s.get(key);
          request.onsuccess = () => {
            const value = Number(request.result) || 0;
            if (index === 0) result.failures = value;
            else if (index === 1) result.until = value;
            else result.revision = value;
          };
          request.onerror = () => { try { t.abort(); } catch (e) { /* transaction already inactive */ } };
        });
        t.oncomplete = () => resolve(result);
        t.onerror = () => reject(t.error || new Error("Lockout state read failed"));
        t.onabort = () => reject(t.error || new Error("Lockout state read aborted"));
      });
    },
    // Atomic read-modify-write for the shared credential lockout. IndexedDB
    // serializes readwrite transactions on this store, including across tabs.
    async recordLockAttemptFailure(now) {
      const timestamp = Number(now) || Date.now();
      const db = await open();
      return new Promise((resolve, reject) => {
        const t = db.transaction(SETTINGS_STORE, "readwrite");
        const s = t.objectStore(SETTINGS_STORE);
        let result = null;
        const request = s.get("lock_attempt_failures");
        const revisionRequest = s.get("lock_attempt_revision");
        let failures = null, revision = null;
        const commit = () => {
          if (failures === null || revision === null) return;
          failures += 1;
          revision += 1;
          let until = 0;
          if (failures >= 5) {
            const tier = Math.floor((failures - 5) / 5);
            const delay = Math.min(15 * 60 * 1000, 30 * 1000 * Math.pow(2, tier));
            until = timestamp + delay;
          }
          s.put(failures, "lock_attempt_failures");
          s.put(until, "lock_attempt_until");
          s.put(revision, "lock_attempt_revision");
          result = { failures, until, revision };
        };
        request.onsuccess = () => { failures = Number(request.result) || 0; commit(); };
        revisionRequest.onsuccess = () => { revision = Number(revisionRequest.result) || 0; commit(); };
        request.onerror = () => { try { t.abort(); } catch (e) { /* transaction already inactive */ } };
        revisionRequest.onerror = () => { try { t.abort(); } catch (e) { /* transaction already inactive */ } };
        t.oncomplete = () => resolve(result);
        t.onerror = () => reject(t.error || new Error("Lockout transaction failed"));
        t.onabort = () => reject(t.error || new Error("Lockout transaction aborted"));
      });
    },
    // Clear only if no other tab has recorded an attempt since the caller's
    // snapshot. A stale successful check must never erase a newer failure.
    async completeLockAttemptSuccess(expectedRevision, now) {
      const timestamp = Number(now) || Date.now();
      const expected = Number(expectedRevision) || 0;
      const db = await open();
      return new Promise((resolve, reject) => {
        const t = db.transaction(SETTINGS_STORE, "readwrite");
        const s = t.objectStore(SETTINGS_STORE);
        let currentRevision = null, until = null, failures = null, result = null;
        const commit = () => {
          if (currentRevision === null || until === null || failures === null) return;
          if (currentRevision !== expected || until > timestamp) {
            result = { ok: false, failures, until, revision: currentRevision };
            return;
          }
          const revision = currentRevision + 1;
          s.put(0, "lock_attempt_failures");
          s.put(0, "lock_attempt_until");
          s.put(revision, "lock_attempt_revision");
          result = { ok: true, failures: 0, until: 0, revision };
        };
        const requests = [
          s.get("lock_attempt_revision"),
          s.get("lock_attempt_until"),
          s.get("lock_attempt_failures"),
        ];
        requests.forEach((request, index) => {
          request.onsuccess = () => {
            const value = Number(request.result) || 0;
            if (index === 0) currentRevision = value;
            else if (index === 1) until = value;
            else failures = value;
            commit();
          };
          request.onerror = () => { try { t.abort(); } catch (e) { /* transaction already inactive */ } };
        });
        t.oncomplete = () => resolve(result);
        t.onerror = () => reject(t.error || new Error("Lockout success transaction failed"));
        t.onabort = () => reject(t.error || new Error("Lockout success transaction aborted"));
      });
    },
    // Test/setup utility; production unlocks use revision-checked completion above.
    async clearLockAttempts() {
      const db = await open();
      return new Promise((resolve, reject) => {
        const t = db.transaction(SETTINGS_STORE, "readwrite");
        const s = t.objectStore(SETTINGS_STORE);
        let revision = 0;
        const request = s.get("lock_attempt_revision");
        request.onsuccess = () => {
          revision = (Number(request.result) || 0) + 1;
          s.put(0, "lock_attempt_failures");
          s.put(0, "lock_attempt_until");
          s.put(revision, "lock_attempt_revision");
        };
        request.onerror = () => { try { t.abort(); } catch (e) { /* transaction already inactive */ } };
        t.oncomplete = () => resolve(revision);
        t.onerror = () => reject(t.error || new Error("Lockout reset failed"));
        t.onabort = () => reject(t.error || new Error("Lockout reset aborted"));
      });
    },
    async del(key) {
      await tx(SETTINGS_STORE, "readwrite", (s) => s.delete(key));
    },
  };

  // ================================================================= КРИПТО
  function cryptoAvailable() {
    return !!(global.crypto && global.crypto.subtle
      && typeof global.crypto.subtle.deriveKey === "function"
      && typeof global.crypto.subtle.encrypt === "function");
  }

  function b64encode(bytes) {
    let s = "";
    const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    for (let i = 0; i < view.length; i += 0x8000) {
      s += String.fromCharCode.apply(null, view.subarray(i, i + 0x8000));
    }
    return btoa(s);
  }

  function b64decode(str) {
    const bin = atob(str);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function randBytes(n) {
    const b = new Uint8Array(n);
    global.crypto.getRandomValues(b);
    return b;
  }

  async function deriveKeyFromPassphrase(secret, saltB64, iterations) {
    if (!cryptoAvailable()) throw new Error("WebCrypto недоступен");
    const enc = new TextEncoder();
    const base = await global.crypto.subtle.importKey(
      "raw", enc.encode(String(secret)), "PBKDF2", false, ["deriveKey"]);
    return global.crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: b64decode(saltB64), iterations: iterations || PBKDF2_ITERATIONS, hash: "SHA-256" },
      base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }

  async function aesEncryptStr(key, plaintext) {
    const iv = randBytes(12);
    const ct = await global.crypto.subtle.encrypt(
      { name: "AES-GCM", iv: iv }, key, new TextEncoder().encode(plaintext));
    return { iv: b64encode(iv), ct: b64encode(new Uint8Array(ct)) };
  }

  async function aesDecryptStr(key, ivB64, ctB64) {
    const pt = await global.crypto.subtle.decrypt(
      { name: "AES-GCM", iv: b64decode(ivB64) }, key, b64decode(ctB64));
    return new TextDecoder().decode(pt);
  }

  async function aesEncryptBytes(key, bytes) {
    const iv = randBytes(12);
    const ct = await global.crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, key, bytes);
    return { iv: b64encode(iv), ct: b64encode(new Uint8Array(ct)) };
  }

  async function aesDecryptBytes(key, ivB64, ctB64) {
    const pt = await global.crypto.subtle.decrypt(
      { name: "AES-GCM", iv: b64decode(ivB64) }, key, b64decode(ctB64));
    return new Uint8Array(pt);
  }

  // ---- v0.53: DEK и обёртки ----
  function makeDekRaw() { return randBytes(32); }

  function dekKeyFromRaw(raw) {
    return global.crypto.subtle.importKey("raw", raw, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }

  function sameBytes(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  // обёртка: ct = AES-GCM(KEK, rawDek); KEK выводится из секрета (пин/код)
  async function wrapDek(secret, dekRaw) {
    const salt = b64encode(randBytes(16));
    const kek = await deriveKeyFromPassphrase(secret, salt, PBKDF2_ITERATIONS);
    const enc = await aesEncryptBytes(kek, dekRaw);
    return { salt: salt, iterations: PBKDF2_ITERATIONS, iv: enc.iv, ct: enc.ct };
  }

  // обёртка уже выведенным ключом (перевод v1 → DEK, где KEK = пин-производный ключ)
  async function wrapDekWithKey(kek, dekRaw, saltB64, iterations) {
    const enc = await aesEncryptBytes(kek, dekRaw);
    return { salt: saltB64, iterations: iterations || PBKDF2_ITERATIONS, iv: enc.iv, ct: enc.ct };
  }

  async function unwrapDekWithKey(kek, wrapper) {
    if (!kek || !wrapper || !wrapper.iv || !wrapper.ct) return null;
    try {
      return await aesDecryptBytes(kek, wrapper.iv, wrapper.ct);
    } catch (e) { return null; } // неверный секрет → AES-GCM не пройдёт аутентификацию
  }

  async function unwrapDek(wrapper, secret) {
    if (!wrapper || !wrapper.salt || !wrapper.iv || !wrapper.ct) return null;
    if (!secret) return null;
    let kek = null;
    try { kek = await deriveKeyFromPassphrase(secret, wrapper.salt, wrapper.iterations); } catch (e) { return null; }
    return unwrapDekWithKey(kek, wrapper);
  }

  // ---- v0.53: код восстановления ----
  function makeRecoveryCode() {
    const n = REC_GROUPS * REC_GROUP_SIZE;
    const bytes = randBytes(n);
    let raw = "";
    for (let i = 0; i < n; i++) raw += REC_ALPHABET[bytes[i] % REC_ALPHABET.length];
    const groups = [];
    for (let i = 0; i < raw.length; i += REC_GROUP_SIZE) groups.push(raw.slice(i, i + REC_GROUP_SIZE));
    return groups.join("-");
  }

  // нормализация ввода: верхний регистр, без разделителей, I/L→1, O→0 (Crockford)
  function normalizeRecoveryCode(input) {
    return String(input || "").toUpperCase().replace(/[^0-9A-Z]/g, "")
      .replace(/[IL]/g, "1").replace(/O/g, "0");
  }

  function recoveryCodeValid(input) {
    const n = normalizeRecoveryCode(input);
    if (n.length !== REC_GROUPS * REC_GROUP_SIZE) return false;
    for (let i = 0; i < n.length; i++) if (REC_ALPHABET.indexOf(n[i]) < 0) return false;
    return true;
  }

  // ---- запись ⇄ защищённая форма ----
  async function sealRecord(rec, key) {
    const payload = {};
    SENSITIVE_FIELDS.forEach((k) => { if (rec[k] !== undefined) payload[k] = rec[k]; });
    const sealed = await aesEncryptStr(key, JSON.stringify(payload));
    const out = {};
    Object.keys(rec).forEach((k) => {
      if (SENSITIVE_FIELDS.indexOf(k) < 0 && ENC_META_FIELDS.indexOf(k) < 0) out[k] = rec[k];
    });
    out.enc = 1;
    out.v = 1;
    out.iv = sealed.iv;
    out.ct = sealed.ct;
    const blocks = Array.isArray(rec.blocks) ? rec.blocks : [];
    out.hasVoice = !!rec.voice || blocks.some((b) => b && b.type === "voice");
    out.hasPhoto = (Array.isArray(rec.photos) && rec.photos.length > 0)
      || blocks.some((b) => b && b.type === "photo");
    out.hasDrawing = blocks.some((b) => b && b.type === "drawing");
    return out;
  }

  async function openRecord(rec, key) {
    if (!rec || !rec.enc) return rec;
    if (!key) {
      const meta = {};
      Object.keys(rec).forEach((k) => { if (ENC_META_FIELDS.indexOf(k) < 0) meta[k] = rec[k]; });
      meta.locked = true;
      return meta;
    }
    const payload = JSON.parse(await aesDecryptStr(key, rec.iv, rec.ct));
    const out = {};
    Object.keys(rec).forEach((k) => { if (ENC_META_FIELDS.indexOf(k) < 0) out[k] = rec[k]; });
    Object.keys(payload).forEach((k) => { out[k] = payload[k]; });
    return out;
  }

  const CryptoBox = {
    PBKDF2_ITERATIONS,
    KEYCHECK_PLAIN,
    cryptoAvailable,
    makeDekRaw,
    dekKeyFromRaw,
    sameBytes,
    wrapDek,
    wrapDekWithKey,
    unwrapDek,
    unwrapDekWithKey,
    makeRecoveryCode,
    normalizeRecoveryCode,
    recoveryCodeValid,
    sealRecord,
    openRecord,

    // «direct» — v0.52 (ключ прямо из пина), «wrap» — v0.53 (DEK + обёртки)
    scheme(rec) {
      if (!rec) return null;
      return rec.wrappers && rec.wrappers.pin ? "wrap" : "direct";
    },
    async get() { return Settings.get(CRYPTO_SETTING); },
    async set(rec) { await Settings.set(CRYPTO_SETTING, rec); },
    async del() { await Settings.del(CRYPTO_SETTING); },
    async has() { return !!(await Settings.get(CRYPTO_SETTING)); },

    async deriveKey(pin, saltB64, iterations) {
      return deriveKeyFromPassphrase(pin, saltB64, iterations || PBKDF2_ITERATIONS);
    },
    // keycheck: зашифрованная известная строка — проверка «ключ верный»
    async makeKeycheck(key) { return aesEncryptStr(key, KEYCHECK_PLAIN); },
    async checkKey(key, keycheck) {
      let kc = keycheck;
      if (!kc) {
        const rec = await Settings.get(CRYPTO_SETTING);
        kc = rec && rec.keycheck;
      }
      if (!kc || !kc.iv || !kc.ct) return false;
      try {
        return (await aesDecryptStr(key, kc.iv, kc.ct)) === KEYCHECK_PLAIN;
      } catch (e) { return false; }
    },
    // «Показать код восстановления» после разблокировки: код лежит зашифрованным DEK'ом
    async sealCodeHint(dekKey, codeNorm) { return aesEncryptStr(dekKey, codeNorm); },
    async readCodeHint(dekKey, hint) {
      if (!dekKey || !hint || !hint.iv || !hint.ct) return null;
      try { return await aesDecryptStr(dekKey, hint.iv, hint.ct); } catch (e) { return null; }
    },
    // бэкап: произвольный JSON ключом
    async encryptJsonWithKey(key, obj) { return aesEncryptStr(key, obj); },
    async decryptJsonWithKey(key, ivB64, ctB64) {
      return JSON.parse(await aesDecryptStr(key, ivB64, ctB64));
    },

    // параметры новой схемы: обёртки пина и кода + keycheck
    async buildLockCrypto(dekKey, dekRaw, pairs, prev) {
      const wrappers = {};
      let recNorm = null;
      for (const p of pairs || []) {
        if (p.kind === "pin") wrappers.pin = await wrapDek(p.secret, dekRaw);
        else if (p.kind === "pinKey") wrappers.pin = await wrapDekWithKey(p.key, dekRaw, p.salt, p.iterations);
        else if (p.kind === "rec") {
          recNorm = p.secret;
          wrappers.rec = await wrapDek(p.secret, dekRaw);
        }
      }
      return {
        v: 2,
        alg: "AES-GCM-256",
        kdf: "PBKDF2-SHA256",
        iterations: PBKDF2_ITERATIONS,
        keycheck: await CryptoBox.makeKeycheck(dekKey),
        wrappers: wrappers,
        codeHint: recNorm ? await CryptoBox.sealCodeHint(dekKey, recNorm) : (prev && prev.codeHint) || null,
        created_at: (prev && prev.created_at) || Date.now(),
        rotated_at: Date.now(),
      };
    },
  };

  // ---- записи ----
  let _key = null;

  async function rawAll() {
    const rows = await tx(ENTRIES_STORE, "readonly", (s) => s.getAll());
    return (rows || []).sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
  }

  async function guardLockedWrite() {
    if (_key) return;
    if (await CryptoBox.has()) {
      throw new Error("Дневник заблокирован: разблокируйте, чтобы сохранять записи");
    }
  }

  const Entries = {
    setKey(key) { _key = key; },
    clearKey() { _key = null; },
    hasKey() { return !!_key; },
    async encryptionOn() { return CryptoBox.has(); },

    async all() {
      const rows = await rawAll();
      const out = [];
      for (const r of rows) out.push(await openRecord(r, _key));
      return out;
    },
    async rawAll() { return rawAll(); },
    async get(id) {
      const rec = await tx(ENTRIES_STORE, "readonly", (s) => s.get(Number(id)));
      return openRecord(rec, _key);
    },
    async save(entry) {
      const now = Date.now();
      const rec = Object.assign({}, entry, { updated_at: now });
      if (!rec.created_at) rec.created_at = now;
      if (rec.id === undefined) delete rec.id;
      await guardLockedWrite();
      const stored = _key ? await sealRecord(rec, _key) : rec;
      await tx(ENTRIES_STORE, "readwrite", (s) => s.put(stored));
      return rec;
    },
    async remove(id) {
      await tx(ENTRIES_STORE, "readwrite", (s) => s.delete(Number(id)));
    },
    async clear() {
      await tx(ENTRIES_STORE, "readwrite", (s) => s.clear());
    },
    async saveMany(records) {
      await guardLockedWrite();
      const stored = [];
      for (const rec of records) {
        stored.push(_key ? await sealRecord(Object.assign({}, rec), _key) : Object.assign({}, rec));
      }
      await tx(ENTRIES_STORE, "readwrite", (s) => { stored.forEach((r) => s.put(r)); });
      return stored.length;
    },
    // Полная замена набора записей одной транзакцией. Сначала готовим и (если нужно)
    // шифруем весь набор в памяти; затем clear + put выполняются атомарно. Если
    // подготовка или запись завершается ошибкой, прежний набор остаётся в IndexedDB.
    async replaceAll(records) {
      await guardLockedWrite();
      const stored = [];
      for (const rec of records || []) {
        stored.push(_key ? await sealRecord(Object.assign({}, rec), _key) : Object.assign({}, rec));
      }
      const db = await open();
      return new Promise((resolve, reject) => {
        const t = db.transaction(ENTRIES_STORE, "readwrite");
        const s = t.objectStore(ENTRIES_STORE);
        let settled = false;
        const fail = (err) => {
          if (settled) return;
          settled = true;
          reject(err || new Error("Не удалось заменить записи"));
        };
        t.oncomplete = () => {
          if (settled) return;
          settled = true;
          resolve(stored.length);
        };
        t.onerror = () => fail(t.error);
        t.onabort = () => fail(t.error);
        try {
          s.clear();
          stored.forEach((r) => s.put(r));
        } catch (e) {
          try { t.abort(); } catch (_) { /* transaction may already be inactive */ }
          fail(e);
        }
      });
    },

    // --- миграция (готовим заранее, пишем одной транзакцией entries+settings) ---
    async buildSealed(key) {
      const rows = await rawAll();
      const sealed = [];
      for (const r of rows) {
        if (r && r.enc) { sealed.push(r); continue; }
        sealed.push(await sealRecord(r, key));
      }
      return sealed;
    },
    async buildOpened(key) {
      const rows = await rawAll();
      const opened = [];
      for (const r of rows) {
        if (!r || !r.enc) { opened.push(r); continue; }
        opened.push(await openRecord(r, key));
      }
      return opened;
    },
    async buildRekeyed(oldKey, newKey) {
      const rows = await rawAll();
      const out = [];
      for (const r of rows) {
        if (!r || !r.enc) { out.push(newKey ? await sealRecord(r, newKey) : r); continue; }
        out.push(await sealRecord(await openRecord(r, oldKey), newKey));
      }
      return out;
    },
    // Older encrypted records may have sensitive fields added after their original
    // encryption (for example rich-text html). Move those legacy plaintext fields
    // into the AES-GCM payload without changing record IDs or public metadata.
    async resealLegacySensitiveFields() {
      if (!_key) throw new Error("Дневник заблокирован");
      const rows = await rawAll();
      const migrated = [];
      for (const row of rows) {
        if (!row || !row.enc) continue;
        const hasPlaintextSensitiveField = SENSITIVE_FIELDS.some((field) =>
          Object.prototype.hasOwnProperty.call(row, field)
        );
        if (!hasPlaintextSensitiveField) continue;
        migrated.push(await sealRecord(await openRecord(row, _key), _key));
      }
      if (migrated.length) await Entries.commit(migrated, null);
      return migrated.length;
    },
    async commit(records, settingsPairs) {
      const db = await open();
      return new Promise((resolve, reject) => {
        const t = db.transaction([ENTRIES_STORE, SETTINGS_STORE], "readwrite");
        const es = t.objectStore(ENTRIES_STORE);
        const ss = t.objectStore(SETTINGS_STORE);
        (records || []).forEach((r) => es.put(r));
        (settingsPairs || []).forEach((pair) => {
          if (pair[1] === undefined) ss.delete(pair[0]);
          else ss.put(pair[1], pair[0]);
        });
        t.oncomplete = () => resolve((records || []).length);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      });
    },
    async encryptAll(key) {
      const sealed = await Entries.buildSealed(key);
      return Entries.commit(sealed, null);
    },
    async decryptAll(key) {
      const opened = await Entries.buildOpened(key);
      return Entries.commit(opened, null);
    },
  };

  // ---- блокировка: хранилище пина (hash+salt) ----
  const LockBox = {
    async getPin() {
      return Settings.get("lock_pin"); // {salt: b64, hash: b64} | null
    },
    async setPin(payload) {
      await Settings.set("lock_pin", payload);
    },
    async clearPin() {
      await Settings.del("lock_pin");
      await Settings.del("lock_biometry");
    },
    async biometryOn() {
      return (await Settings.get("lock_biometry")) === 1;
    },
    async setBiometry(on) {
      if (on) await Settings.set("lock_biometry", 1);
      else await Settings.del("lock_biometry");
    },
  };

  // ---- токен ----
  const Token = {
    async get() {
      try {
        const v = await Settings.get("auth_token");
        if (v) return v;
      } catch (e) { /* IDB недоступен (private mode) — фолбэк */ }
      return global.localStorage ? (global.localStorage.getItem("veda_token") || null) : null;
    },
    async set(token) {
      try {
        await Settings.set("auth_token", token);
      } catch (e) { /* фолбэк ниже */ }
      if (global.localStorage) global.localStorage.setItem("veda_token", token);
    },
    async clear() {
      try {
        await Settings.del("auth_token");
      } catch (e) { /* ignore */ }
      if (global.localStorage) global.localStorage.removeItem("veda_token");
    },
  };

  global.VDB = { Settings, Entries, Token, LockBox, CryptoBox };
})(window);
