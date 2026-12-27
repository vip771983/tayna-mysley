import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
await page.addInitScript(() => {
  window.addEventListener("mindlog-content-ready", () => {
    window.__mindlogContentReady = true;
  }, { once: true });
});
const pageErrors = [];
page.on("pageerror", error => pageErrors.push(error.message));
const failedRequests = [];
page.on("response", response => {
  if (response.status() >= 400) failedRequests.push(`${response.status()} ${response.url()}`);
});

try {
  await page.goto("http://127.0.0.1:4173/?preview=1", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => {
    const node = document.querySelector("#screen-main");
    return node && !node.classList.contains("hidden");
  }, null, { timeout: 20000 });

  assert.equal(await page.locator("#veda-preview-toolbar").count(), 1, "preview toolbar should be visible");

  // Side-menu QA #1: the Feed item must close the drawer and return to the feed.
  await page.locator("#btn-burger").click();
  await page.locator("#drawer-overlay").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#dr-feed").click();
  await page.locator("#drawer-overlay").waitFor({ state: "hidden", timeout: 10000 });
  await page.waitForFunction(() => {
    const node = document.querySelector("#screen-main");
    return node && !node.classList.contains("hidden");
  }, null, { timeout: 10000 });
  assert.equal(await page.locator("#screen-main").isVisible(), true,
    "drawer Feed item should return to the main feed");

  // Side-menu QA #2: open Calendar, navigate months, and select a day.
  await page.locator("#btn-burger").click();
  await page.locator("#drawer-overlay").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#dr-calendar").click();
  await page.locator("#drawer-overlay").waitFor({ state: "hidden", timeout: 10000 });
  await page.locator("#screen-calendar").waitFor({ state: "visible", timeout: 10000 });
  const calendarTitleBefore = await page.locator("#cal-title").innerText();
  await page.locator("#cal-next").click();
  const calendarTitleAfter = await page.locator("#cal-title").innerText();
  assert.notEqual(calendarTitleAfter, calendarTitleBefore,
    "Calendar next-month control should change the displayed month");
  await page.locator("#cal-grid .cal-day:not(.other)").first().click();
  await page.locator("#cal-day-title").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#btn-cal-write").waitFor({ state: "visible", timeout: 10000 });
  assert.equal(await page.locator("#cal-day-title").isVisible(), true,
    "selecting a calendar day should display its day details");

  // Return through Calendar's own back control; the calendar screen intentionally
  // covers the global burger button while it is active.
  await page.locator("#btn-cal-back").click();
  await page.locator("#screen-main").waitFor({ state: "visible", timeout: 10000 });

  await page.locator("#btn-nav-add").click();
  await page.waitForFunction(() => {
    const node = document.querySelector("#screen-editor");
    return node && !node.classList.contains("hidden");
  });

  // New-entry flow intentionally opens the mood picker. Exercise its real
  // selection path instead of clicking an arbitrary screen coordinate.
  const moodPopup = page.locator("#mood-popup");
  await moodPopup.waitFor({ state: "visible", timeout: 10000 });
  const firstMood = moodPopup.locator(".m-opt").first();
  await firstMood.waitFor({ state: "visible", timeout: 10000 });
  await firstMood.click();
  await moodPopup.waitFor({ state: "hidden", timeout: 10000 });

  await page.locator("#topic-input").fill("Проверка браузера");
  await page.locator("#entry-editor").fill("Тестовая запись: сохранение в IndexedDB работает.");
  // A native notification exception must leave the achievement pending for retry.
  await page.evaluate(() => {
    window.__qaAchievementOriginalBridge = window.VedaBridge;
    window.__qaAchievementCalls = [];
    window.VedaBridge = {
      notifyAchievement: (name, message) => {
        window.__qaAchievementCalls.push({ name, message });
        throw new Error("simulated native notification failure");
      }
    };
  });
  await page.locator("#btn-save").click();

  await page.waitForFunction(() => {
    const node = document.querySelector("#screen-main");
    return node && !node.classList.contains("hidden");
  });
  await page.locator("#toast").filter({ hasText: "Новые достижения: Первый шаг" }).waitFor({ state: "visible", timeout: 10000 });
  const failedAchievementDelivery = await page.evaluate(async () => ({
    calls: window.__qaAchievementCalls,
    notified: await window.VDB.Settings.get("ach_notified")
  }));
  assert.equal(failedAchievementDelivery.calls.length, 1,
    "the newly unlocked achievement should attempt native notification once");
  assert.ok(!Array.isArray(failedAchievementDelivery.notified) || !failedAchievementDelivery.notified.includes(1),
    "a thrown native notification must remain pending instead of being marked as notified");
  await page.evaluate(() => {
    if (window.__qaAchievementOriginalBridge === undefined) delete window.VedaBridge;
    else window.VedaBridge = window.__qaAchievementOriginalBridge;
    delete window.__qaAchievementOriginalBridge;
    delete window.__qaAchievementCalls;
  });
  console.log("PASS: failed native achievement notification remains pending for retry");
  await page.getByText("Проверка браузера", { exact: false }).first().waitFor({ timeout: 10000 });

  // Verify persistence across a full page reload, then edit and delete the
  // same record through the application's normal editor controls.
  const entryId = await page.evaluate(() => window.VedaApp.lastEntryId());
  assert.ok(entryId, "saved entry should have an IndexedDB id");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => {
    const node = document.querySelector("#screen-main");
    return node && !node.classList.contains("hidden");
  }, null, { timeout: 20000 });

  await page.evaluate(id => window.VedaApp.openEditor(id), entryId);
  await page.waitForFunction(() => {
    const node = document.querySelector("#screen-editor");
    return node && !node.classList.contains("hidden");
  }, null, { timeout: 10000 });
  assert.match(await page.locator("#entry-editor").innerText(), /сохранение в IndexedDB работает/,
    "entry content should survive reload");

  await page.locator("#entry-editor").fill("Тестовая запись: редактирование подтверждено.");
  await page.locator("#btn-save").click();
  // Achievement fallback feedback may replace the ordinary "Saved" toast.
  // Confirm the actual IndexedDB write instead of coupling this test to toast timing.
  await page.waitForFunction(async id => {
    const row = await window.VDB.Entries.get(id);
    return !!(row && String(row.text || "").includes("редактирование подтверждено"));
  }, entryId, { timeout: 10000 });
  await page.waitForFunction(() => {
    const node = document.querySelector("#screen-main");
    return node && !node.classList.contains("hidden");
  }, null, { timeout: 10000 });

  await page.evaluate(id => window.VedaApp.openEditor(id), entryId);
  await page.waitForFunction(() => {
    const node = document.querySelector("#screen-editor");
    return node && !node.classList.contains("hidden");
  }, null, { timeout: 10000 });
  assert.match(await page.locator("#entry-editor").innerText(), /редактирование подтверждено/,
    "edited content should be persisted");

  // Regression checks for the five Android QA fixes.
  const promoZ = await page.locator("#pro-code-overlay").evaluate(el => Number(getComputedStyle(el).zIndex));
  assert.ok(promoZ > 3200, "promo code modal must stack above the full-screen PRO overlay");
  assert.equal(await page.locator("#lock-pop-custom-question").count(), 1,
    "PIN recovery setup should expose a custom security question field");
  const voiceOrder = await page.evaluate(() => {
    const voice = document.querySelector("#voice-rec");
    const toolbar = document.querySelector("#media-actions");
    return !!(voice && toolbar && (voice.compareDocumentPosition(toolbar) & Node.DOCUMENT_POSITION_FOLLOWING));
  });
  assert.equal(voiceOrder, true, "voice recording status must be before the editor toolbar");

  // Install a successful native mock after the cold reload; globals from the
  // earlier failure simulation intentionally do not survive page navigation.
  await page.evaluate(() => {
    window.__qaAchievementRetryCalls = [];
    window.VedaBridge = {
      notifyAchievement: (name, message) => {
        window.__qaAchievementRetryCalls.push({ name, message });
      }
    };
  });

  // Exercise backup export and restore in this disposable browser profile.
  // The smoke test has no user profile or production data attached.
  await page.evaluate(() => window.VedaApp.openBackupScreen());
  await page.locator("#backup-popup").waitFor({ state: "visible", timeout: 10000 });
  const [backupDownload] = await Promise.all([
    page.waitForEvent("download", { timeout: 10000 }),
    page.locator("#backup-do-export").click()
  ]);
  const backupPath = await backupDownload.path();
  assert.ok(backupPath, "backup export should produce a downloadable file");
  const backupText = await readFile(backupPath, "utf8");
  const backupJson = JSON.parse(backupText);
  assert.equal(backupJson.kind, "mindlog-backup", "export should use the diary backup format");
  assert.equal(backupJson.entries.length, 1, "export should contain the test entry");
  await page.waitForFunction(async () => {
    const ids = await window.VDB.Settings.get("ach_notified");
    return Array.isArray(ids) && ids.includes(1);
  }, null, { timeout: 10000 });
  assert.equal(await page.evaluate(() => window.__qaAchievementRetryCalls.length), 1,
    "a later successful native delivery should retry and mark the pending achievement");
  console.log("PASS: pending achievement is retried and marked after native delivery succeeds");
  await page.evaluate(() => {
    delete window.VedaBridge;
    delete window.__qaAchievementRetryCalls;
  });

  // Clear only the ephemeral IndexedDB profile, then restore from the file.
  const priorAchievementState = await page.evaluate(async () => ({
    unlocked: await window.VDB.Settings.get("achievements_unlocked"),
    notified: await window.VDB.Settings.get("ach_notified")
  }));
  await page.evaluate(async () => {
    await window.VDB.Entries.clear();
    await window.VDB.Settings.set("achievements_unlocked", []);
    await window.VDB.Settings.set("ach_notified", []);
  });
  assert.equal(await page.evaluate(() => window.VedaApp.entriesCount()), 0,
    "test database should be empty before restore");

  // Empty exports must fail visibly instead of producing a valid-looking backup
  // with entries: []. The previously exported non-empty file remains available.
  await page.locator("#backup-do-export").click();
  await page.waitForFunction(() => /Пустая резервная копия не создана/.test(
    document.querySelector("#backup-status")?.textContent || ""));
  assert.equal(await page.evaluate(() => window.VedaApp.entriesCount()), 0,
    "refusing an empty export must not mutate the database");

  await page.locator("#backup-file").setInputFiles({
    name: "smoke-backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(backupText, "utf8")
  });
  await page.locator('[data-backup-act="replace"]').waitFor({ state: "visible", timeout: 10000 });
  await page.locator('[data-backup-act="replace"]').click();
  await page.getByText(/Восстановлено записей:/).waitFor({ state: "visible", timeout: 10000 });
  assert.equal(await page.evaluate(() => window.VedaApp.entriesCount()), 1,
    "restore should repopulate the test database");
  const importedAchievementState = await page.evaluate(async () => ({
    unlocked: await window.VDB.Settings.get("achievements_unlocked"),
    notified: await window.VDB.Settings.get("ach_notified")
  }));
  assert.ok(Array.isArray(importedAchievementState.unlocked) && importedAchievementState.unlocked.includes(1),
    "successful backup restore should unlock achievement 1 from imported diary records");
  assert.ok(Array.isArray(importedAchievementState.notified) && importedAchievementState.notified.includes(1),
    "successful backup restore should immediately notify the newly earned achievement");

  // Cold reload must preserve both the earned ID and the notification de-duplication state.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__mindlogContentReady === true, null, { timeout: 20000 });
  await page.waitForFunction(() => {
    const node = document.querySelector("#screen-main");
    return node && !node.classList.contains("hidden");
  }, null, { timeout: 15000 });
  const persistedImportAchievements = await page.evaluate(async () => ({
    unlocked: await window.VDB.Settings.get("achievements_unlocked"),
    notified: await window.VDB.Settings.get("ach_notified")
  }));
  assert.ok(Array.isArray(persistedImportAchievements.unlocked) && persistedImportAchievements.unlocked.includes(1),
    "achievement 1 must remain unlocked after a cold page reload");
  assert.ok(Array.isArray(persistedImportAchievements.notified) && persistedImportAchievements.notified.includes(1),
    "notification de-duplication state must survive a cold page reload");
  // Already-earned IDs must not be revoked by editing or deleting their source records.
  await page.evaluate(() => window.VedaApp.openAchievementsScreen());
  await page.locator("#screen-achieve").waitFor({ state: "visible", timeout: 10000 });
  assert.equal(await page.locator('.ach-card.active[data-id="1"]').count(), 1,
    "imported achievement 1 should be visible after reload");
  await page.evaluate(async () => { await window.VDB.Entries.clear(); });
  await page.evaluate(() => window.VedaApp.openAchievementsScreen());
  assert.equal(await page.locator('.ach-card.active[data-id="1"]').count(), 1,
    "deleting the source entry must not revoke an already-earned achievement");
  await page.evaluate(async (entries) => { await window.VDB.Entries.replaceAll(entries); }, backupJson.entries);
  await page.evaluate(async () => {
    const rows = await window.VDB.Entries.all();
    const row = rows[0];
    await window.VDB.Entries.save({ ...row, topic: (row.topic || "") + " · QA edit" });
    await window.VedaApp.openAchievementsScreen();
  });
  assert.equal(await page.locator('.ach-card.active[data-id="1"]').count(), 1,
    "editing the source entry must not revoke an already-earned achievement");
  await page.evaluate(async (args) => {
    await window.VDB.Entries.replaceAll(args.entries);
    await window.VDB.Settings.set("achievements_unlocked", args.old.unlocked);
    await window.VDB.Settings.set("ach_notified", args.old.notified);
    window.VedaApp.openBackupScreen();
  }, { entries: backupJson.entries, old: priorAchievementState });
  await page.locator("#backup-popup").waitFor({ state: "visible", timeout: 10000 });

  // A failed full replacement must roll back atomically and preserve the old entry.
  const atomicReplace = await page.evaluate(async () => {
    const before = await window.VDB.Entries.all();
    let rejected = false;
    try {
      await window.VDB.Entries.replaceAll([
        { id: 7001, text: "replacement candidate" },
        { id: 7002, text: "uncloneable candidate", invalid: () => true }
      ]);
    } catch (e) { rejected = true; }
    const after = await window.VDB.Entries.all();
    return { rejected, before: before.map(x => x.text), after: after.map(x => x.text) };
  });
  assert.equal(atomicReplace.rejected, true, "uncloneable replacement data should be rejected");
  assert.deepEqual(atomicReplace.after, atomicReplace.before,
    "failed replace must preserve all existing entries");

  await page.locator("#backup-close").click();
  await page.locator("#backup-popup").waitFor({ state: "hidden", timeout: 10000 });
  await page.evaluate(id => window.VedaApp.openEditor(id), entryId);
  await page.waitForFunction(() => {
    const node = document.querySelector("#screen-editor");
    return node && !node.classList.contains("hidden");
  }, null, { timeout: 10000 });
  assert.match(await page.locator("#entry-editor").innerText(), /редактирование подтверждено/,
    "restored entry content should match the exported content");

  // Merge adds new records but skips duplicate IDs without overwriting local content.
  await page.evaluate(() => window.VedaApp.openBackupScreen());
  await page.locator("#backup-popup").waitFor({ state: "visible", timeout: 10000 });
  const mergePayload = {
    app: "veda-diary", kind: "mindlog-backup", version: 1,
    entries: [
      { id: entryId, text: "ДУБЛЬ: не должен перезаписать запись", created_at: Date.now() },
      { id: 81001, text: "Импорт с новым явным ID", created_at: Date.now() },
      { id: 81001, text: "Повтор того же ID внутри backup", created_at: Date.now() },
      { text: "Импортированная запись без ID A", created_at: Date.now() },
      { text: "Импортированная запись без ID B", created_at: Date.now() },
      null,
      { id: 81002 }
    ]
  };
  await page.locator("#backup-file").setInputFiles({
    name: "smoke-merge.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(mergePayload), "utf8")
  });
  await page.locator('[data-backup-act="merge"]').waitFor({ state: "visible", timeout: 10000 });
  await page.waitForFunction(() => /Некорректных элементов пропущено: 2/.test(
    document.querySelector("#backup-status")?.textContent || ""));
  await page.locator('[data-backup-act="merge"]').click();
  await page.getByText(/Добавлено записей:/).waitFor({ state: "visible", timeout: 10000 });
  assert.equal(await page.evaluate(() => window.VedaApp.entriesCount()), 4,
    "merge should add one new explicit ID and both records without IDs, skipping two duplicates");
  const mergeState = await page.evaluate(async id => {
    const rows = await window.VDB.Entries.all();
    return {
      original: rows.find(row => Number(row.id) === Number(id))?.text || "",
      explicit: rows.filter(row => Number(row.id) === 81001).map(row => row.text),
      noIdA: rows.some(row => /Импортированная запись без ID A/.test(row.text || "")),
      noIdB: rows.some(row => /Импортированная запись без ID B/.test(row.text || ""))
    };
  }, entryId);
  assert.match(mergeState.original, /редактирование подтверждено/,
    "merge must not overwrite an existing record with a duplicate ID");
  assert.deepEqual(mergeState.explicit, ["Импорт с новым явным ID"],
    "merge must keep only the first occurrence of a new explicit ID in the imported batch");
  assert.equal(mergeState.noIdA, true, "merge should assign an ID to the first record without ID");
  assert.equal(mergeState.noIdB, true, "merge should assign an ID to the second record without ID");
  assert.match(await page.locator("#backup-status").innerText(), /Дубликатов пропущено: 2/,
    "merge should report both duplicate IDs as skipped");
  assert.match(await page.locator("#backup-status").innerText(), /Некорректных элементов пропущено: 2/,
    "merge should report malformed entry items as skipped");

  // A foreign JSON file and malformed JSON must be rejected without changing entries.
  await page.locator('[data-backup-act="done"]').click();
  await page.locator("#backup-popup").waitFor({ state: "hidden", timeout: 10000 });
  await page.evaluate(() => window.VedaApp.openBackupScreen());
  await page.locator("#backup-popup").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#backup-do-import").click();
  await page.locator("#backup-file").setInputFiles({
    name: "foreign.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ unrelated: true }), "utf8")
  });
  await page.waitForFunction(() => /Записи не распознаны/.test(document.querySelector("#backup-status")?.textContent || ""));
  assert.equal(await page.evaluate(() => window.VedaApp.entriesCount()), 4,
    "foreign JSON must not change local entries");
  await page.locator("#backup-do-import").click();
  await page.locator("#backup-file").setInputFiles({
    name: "broken.json", mimeType: "application/json", buffer: Buffer.from("{broken", "utf8")
  });
  await page.waitForFunction(() => /Не удалось прочитать файл/.test(document.querySelector("#backup-status")?.textContent || ""));
  assert.equal(await page.evaluate(() => window.VedaApp.entriesCount()), 4,
    "malformed JSON must not change local entries");

  // Versioned envelopes must reject unknown future versions and foreign app IDs,
  // while legacy raw arrays remain importable for backward compatibility.
  await page.locator("#backup-do-import").click();
  await page.locator("#backup-file").setInputFiles({
    name: "future-version.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({
      app: "veda-diary", kind: "mindlog-backup", version: 2,
      entries: [{ text: "must not import" }]
    }), "utf8")
  });
  await page.waitForFunction(() => /Версия резервной копии 2 не поддерживается/.test(
    document.querySelector("#backup-status")?.textContent || ""));
  assert.equal(await page.evaluate(() => window.VedaApp.entriesCount()), 4,
    "unknown future backup version must not change local entries");

  await page.locator("#backup-do-import").click();
  await page.locator("#backup-file").setInputFiles({
    name: "foreign-app-with-entries.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({
      app: "another-diary", kind: "mindlog-backup", version: 1,
      entries: [{ text: "must not import" }]
    }), "utf8")
  });
  await page.waitForFunction(() => /Файл создан другим приложением/.test(
    document.querySelector("#backup-status")?.textContent || ""));
  assert.equal(await page.evaluate(() => window.VedaApp.entriesCount()), 4,
    "backup from another app must not change local entries");

  await page.locator("#backup-do-import").click();
  await page.locator("#backup-file").setInputFiles({
    name: "legacy-array.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify([{ id: 88001, text: "legacy raw-array record" }]), "utf8")
  });
  await page.locator('[data-backup-act="replace"]').waitFor({ state: "visible", timeout: 10000 });
  assert.equal(await page.evaluate(() => window.VedaApp.entriesCount()), 4,
    "legacy import preview must not modify entries before confirmation");
  await page.locator('[data-backup-act="cancel"]').click();

  await page.evaluate(async records => {
    await window.VDB.Entries.clear();
    await window.VDB.Entries.saveMany(records);
  }, backupJson.entries);
  await page.locator("#backup-close").click();
  await page.locator("#backup-popup").waitFor({ state: "hidden", timeout: 10000 });

  // Backup must preserve media blocks and their inline payloads, not just text.
  const mediaFixture = {
    text: "media backup fixture",
    topic: "проверка медиа",
    blocks: [
      { type: "photo", src: "data:image/png;base64,AAECAwQ=" },
      { type: "voice", src: "data:audio/webm;base64,BwgJCgs=" },
      { type: "drawing", src: "data:image/png;base64,DA0ODw==" }
    ],
    photos: ["data:image/png;base64,AAECAwQ="],
    voice: "data:audio/webm;base64,BwgJCgs=",
    date: "2026-12-23",
    created_at: Date.now()
  };
  await page.evaluate(async record => { await window.VDB.Entries.save(record); }, mediaFixture);
  await page.evaluate(() => window.VedaApp.openBackupScreen());
  await page.locator("#backup-popup").waitFor({ state: "visible", timeout: 10000 });
  const [mediaDownload] = await Promise.all([
    page.waitForEvent("download", { timeout: 10000 }),
    page.locator("#backup-do-export").click()
  ]);
  const mediaBackupText = await readFile(await mediaDownload.path(), "utf8");
  const mediaBackup = JSON.parse(mediaBackupText);
  const exportedMedia = mediaBackup.entries.find(entry => entry.text === "media backup fixture");
  assert.ok(exportedMedia, "backup should include the media fixture entry");
  assert.deepEqual(exportedMedia.blocks, mediaFixture.blocks,
    "backup export should preserve photo, voice and drawing blocks exactly");
  assert.deepEqual(exportedMedia.photos, mediaFixture.photos,
    "backup export should preserve photo payloads");
  assert.equal(exportedMedia.voice, mediaFixture.voice,
    "backup export should preserve voice payload");

  await page.evaluate(() => window.VDB.Entries.clear());
  await page.locator("#backup-file").setInputFiles({
    name: "smoke-media-backup.json", mimeType: "application/json",
    buffer: Buffer.from(mediaBackupText, "utf8")
  });
  await page.locator('[data-backup-act="replace"]').waitFor({ state: "visible", timeout: 10000 });
  await page.locator('[data-backup-act="replace"]').click();
  await page.getByText(/Восстановлено записей:/).waitFor({ state: "visible", timeout: 10000 });
  const restoredMedia = await page.evaluate(async () => {
    const rows = await window.VDB.Entries.all();
    return rows.find(entry => entry.text === "media backup fixture") || null;
  });
  assert.ok(restoredMedia, "media fixture should restore from backup");
  assert.deepEqual(restoredMedia.blocks, mediaFixture.blocks,
    "restore should preserve media block payloads exactly");
  assert.deepEqual(restoredMedia.photos, mediaFixture.photos,
    "restore should preserve photo arrays");
  assert.equal(restoredMedia.voice, mediaFixture.voice,
    "restore should preserve voice payload");
  await page.locator('[data-backup-act="done"]').click();
  await page.locator("#backup-popup").waitFor({ state: "hidden", timeout: 10000 });

  // Remove only the media fixture so the following delete-entry test starts
  // from its original one-record baseline.
  await page.evaluate(async records => {
    await window.VDB.Entries.clear();
    await window.VDB.Entries.saveMany(records);
  }, backupJson.entries);

  page.once("dialog", dialog => dialog.accept());
  await page.locator("#btn-delete").click();
  await page.locator("#toast").filter({ hasText: "Удалено" }).waitFor({ state: "visible", timeout: 10000 });
  await page.waitForFunction(() => {
    const node = document.querySelector("#screen-main");
    return node && !node.classList.contains("hidden");
  }, null, { timeout: 10000 });
  const remaining = await page.evaluate(() => window.VedaApp.entriesCount());
  assert.equal(remaining, 0, "deleted entry should be removed from IndexedDB");

  // Side-menu QA #3: "On this day" must show an empty state, then only
  // past entries with today's month/day, and open the selected diary entry.
  // The preceding deletion flow can leave the account screen as the active
  // navigation origin; return to the feed using that screen's own back control.
  if (await page.locator("#screen-account").isVisible()) {
    await page.locator("#btn-account-back").evaluate((button) => button.click());
    await page.locator("#screen-main").waitFor({ state: "visible", timeout: 10000 });
  }
  await page.locator("#btn-burger").click();
  await page.locator("#drawer-overlay").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#dr-onthisday").click();
  await page.locator("#drawer-overlay").waitFor({ state: "hidden", timeout: 10000 });
  await page.locator("#screen-onthisday").waitFor({ state: "visible", timeout: 10000 });
  assert.match(await page.locator("#otd-list").innerText(), /Пока пусто/,
    "On this day should explain the empty state when there are no matching entries");
  await page.locator("#btn-otd-back").click();
  if (await page.locator("#screen-account").isVisible()) {
    await page.locator("#btn-account-back").evaluate((button) => button.click());
  }
  await page.locator("#screen-main").waitFor({ state: "visible", timeout: 10000 });

  const onThisDayFixtures = await page.evaluate(async () => {
    const today = new Date().toISOString().slice(0, 10);
    const pastDate = String(Number(today.slice(0, 4)) - 1) + today.slice(4);
    const unrelatedDate = pastDate.slice(0, 8) + String((Number(pastDate.slice(8, 10)) % 28) + 1).padStart(2, "0");
    const futureDate = String(Number(today.slice(0, 4)) + 1) + today.slice(4);
    await window.VDB.Entries.save({
      date: pastDate, created_at: Date.now() - 86400000,
      topic: "Запись в этот день", text: "Тестовая запись за прошлый год."
    });
    await window.VDB.Entries.save({
      date: unrelatedDate, created_at: Date.now() - 2 * 86400000,
      topic: "Другая дата", text: "Не должна попасть в список."
    });
    await window.VDB.Entries.save({
      date: futureDate, created_at: Date.now(),
      topic: "Будущая дата", text: "Не должна попасть в список."
    });
    return { today, pastDate, unrelatedDate, futureDate };
  });
  await page.locator("#btn-burger").click();
  await page.locator("#drawer-overlay").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#dr-onthisday").click();
  await page.locator("#drawer-overlay").waitFor({ state: "hidden", timeout: 10000 });
  await page.locator("#screen-onthisday").waitFor({ state: "visible", timeout: 10000 });
  const onThisDayRows = page.locator("#otd-list .otd-row");
  assert.equal(await onThisDayRows.count(), 1,
    "On this day should include only past entries matching today's month and day");
  assert.equal(await onThisDayRows.first().locator(".otd-topic").innerText(), "Запись в этот день",
    "matching past entry should be shown with its topic");
  assert.equal(await page.locator("#otd-list .otd-year").first().innerText(),
    onThisDayFixtures.pastDate.slice(0, 4),
    "matching entry should be grouped under its original year");
  await onThisDayRows.first().click();
  await page.locator("#screen-detail").waitFor({ state: "visible", timeout: 10000 });
  assert.match(await page.locator("#detail-page").innerText(), /Тестовая запись за прошлый год/,
    "selecting an On this day row should open the correct diary entry");
  // Detail's standard back action returns to the feed, not to the
  // On-this-day list; verify that documented navigation contract.
  await page.locator("#btn-detail-back").click();
  await page.locator("#screen-main").waitFor({ state: "visible", timeout: 10000 });
  await page.evaluate(() => window.VDB.Entries.clear());
  assert.equal(await page.evaluate(() => window.VedaApp.entriesCount()), 0,
    "On this day fixtures must be removed from the disposable preview database");

  // Side-menu QA #5: verify statistics totals, active days, mood buckets, and all periods.
  const statsFixtures = await page.evaluate(async () => {
    const now = Date.now();
    const localDate = (offsetDays) => {
      const d = new Date();
      d.setHours(12, 0, 0, 0);
      d.setDate(d.getDate() - offsetDays);
      const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, "0"), day = String(d.getDate()).padStart(2, "0");
      return y + "-" + m + "-" + day;
    };
    const dateOffsets = [0, 0, 10, 40, 200];
    const createdOffsets = [400, 0, 10, 40, 200];
    const moods = ["mood1", "mood2", "mood3", "mood2", "mood4"];
    const fixtures = dateOffsets.map((offset, index) => ({
      date: localDate(offset),
      created_at: now - createdOffsets[index] * 86400000,
      topic: "QA статистика " + (index + 1),
      text: "Тестовая запись для расчёта статистики.",
      mood: moods[index]
    }));
    // Legacy row without explicit diary date: use created_at as fallback.
    fixtures.push({
      created_at: now - 60 * 86400000,
      topic: "QA старая запись без date",
      text: "Проверка fallback по created_at.",
      mood: "🙂"
    });
    await window.VDB.Entries.clear();
    for (const entry of fixtures) await window.VDB.Entries.save(entry);
    return fixtures;
  });
  await page.locator("#btn-burger").click();
  await page.locator("#drawer-overlay").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#dr-stats").click();
  await page.locator("#drawer-overlay").waitFor({ state: "hidden", timeout: 10000 });
  await page.locator("#screen-stats").waitFor({ state: "visible", timeout: 10000 });
  const readStatsSummary = () => page.locator("#stats-summary").innerText();
  await page.waitForFunction(() => /Записей:\s*2/.test(document.querySelector("#stats-summary")?.innerText || ""),
    null, { timeout: 10000 });
  assert.match(await page.locator("#stats-trends-note").innerText(), /последние 7 дней/,
    "trend note should describe the selected 7-day period");
  assert.match(await readStatsSummary(), /Записей:\s*2.*Активных дней:\s*1/,
    "7-day statistics should count two entries on one active day");
  const readMoodCounts = async () => page.locator("#stats-chart .stats-col .stats-count").allInnerTexts();
  let moodCounts = await readMoodCounts();
  assert.equal(Number(moodCounts[0]), 1, "7-day chart should count one mood1 entry");
  assert.equal(Number(moodCounts[1]), 1, "7-day chart should count one mood2 entry");

  await page.locator('#stats-seg [data-days="30"]').click();
  await page.waitForFunction(() => /Записей:\s*3/.test(document.querySelector("#stats-summary")?.innerText || ""),
    null, { timeout: 10000 });
  assert.match(await readStatsSummary(), /Активных дней:\s*2/,
    "30-day statistics should include the entry from ten days ago");
  moodCounts = await readMoodCounts();
  assert.equal(Number(moodCounts[2]), 1, "30-day chart should count one mood3 entry");

  await page.locator('#stats-seg [data-days="90"]').click();
  await page.waitForFunction(() => /Записей:\s*5/.test(document.querySelector("#stats-summary")?.innerText || ""),
    null, { timeout: 10000 });
  assert.match(await readStatsSummary(), /Активных дней:\s*4/,
    "90-day statistics should include the entry from forty and sixty days ago");
  moodCounts = await readMoodCounts();
  assert.equal(Number(moodCounts[1]), 2, "90-day chart should count both mood2 entries");

  await page.locator('#stats-seg [data-days="all"]').click();
  await page.waitForFunction(() => /Записей:\s*6/.test(document.querySelector("#stats-summary")?.innerText || ""),
    null, { timeout: 10000 });
  assert.match(await readStatsSummary(), /Активных дней:\s*5/,
    "all-time statistics should include all six entries across five active days");
  moodCounts = await readMoodCounts();
  assert.equal(Number(moodCounts[3]), 1, "all-time chart should count one mood4 entry");
  assert.equal(Number(moodCounts[9]), 1, "all-time chart should include one legacy emoji mood");
  assert.equal(await page.locator('#stats-mood-timeline').getAttribute("data-days"), "30",
    "all-time mood timeline should show the latest 30 calendar days");
  assert.match(await page.locator("#stats-trends-note").innerText(), /последние 30 дней.*за всё время/,
    "all-time trend note should distinguish the 30-day timeline from all-time frequent mood totals");
  assert.equal(await page.locator('#stats-mood-timeline [data-date="' + await page.evaluate(() => { const d = new Date(); return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"); }) + '"]').getAttribute("data-dominant-mood"), "mood1",
    "daily timeline should expose the dominant mood for the current day");
  assert.equal(await page.locator("#stats-frequent-moods .stats-frequent-item").first().getAttribute("data-mood"), "mood2",
    "frequent moods should be sorted by occurrence count");
  assert.equal(await page.locator("#stats-frequent-moods .stats-frequent-item").first().locator(".stats-frequent-count").innerText(), "2",
    "frequent mood summary should show the correct count");
  await page.locator('#stats-chart [data-mood="mood4"]').click();
  assert.match(await page.locator("#stats-mood-entries").innerText(), /QA статистика 5/,
    "clicking a mood bar should list matching diary entries");
  await page.locator("#stats-mood-clear").click();
  assert.equal(await page.locator("#stats-mood-entries").isVisible(), false,
    "clearing a mood filter should hide its entry list");
  await page.locator('#stats-chart [data-mood="other"]').click();
  assert.match(await page.locator("#stats-mood-entries").innerText(), /QA старая запись без date/,
    "the other-moods bar should include legacy emoji entries");
  await page.locator("#stats-mood-clear").click();
  assert.equal(await page.locator('#stats-seg [data-days="all"]').evaluate(el => el.classList.contains("active")), true,
    "selected all-time statistics period should be marked active");
  console.log("PASS: statistics periods, totals, active days, and mood chart verified");
  const calendarToday = await page.evaluate(() => {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  });
  assert.equal(await page.locator("#stats-calendar-grid [data-date]").count(), await page.evaluate(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  }), "calendar should render every day in the current month");
  assert.equal(await page.locator('#stats-calendar-grid [data-date="' + calendarToday + '"]').getAttribute("data-count"), "2",
    "calendar should show both entries on the current diary date");
  await page.locator('#stats-calendar-grid [data-date="' + calendarToday + '"]').click();
  assert.match(await page.locator("#stats-day-entries").innerText(), /QA статистика 1|QA статистика 2/,
    "selecting a day should list entries assigned to that date");
  await page.locator("#stats-calendar-prev").click();
  assert.notEqual(await page.locator("#stats-calendar-title").innerText(), "",
    "calendar month navigation should render a month label");
  // Exercise every registered custom mood pack plus an unknown legacy emoji.
  const packValues = ["ord-10", "nature-3", "classic-2", "animals-2", "food-2", "space-2", "travel-2", "hearts-2", "drive-2", "🫠"];
  const packDates = await page.evaluate(async (values) => {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    const dates = [];
    for (let i = 0; i < values.length; i++) {
      const day = new Date(d);
      day.setDate(day.getDate() - (i + 1));
      const key = day.getFullYear() + "-" + String(day.getMonth() + 1).padStart(2, "0") + "-" + String(day.getDate()).padStart(2, "0");
      dates.push(key);
      await window.VDB.Entries.save({
        date: key,
        created_at: Date.now() - (i + 1) * 86400000,
        topic: "QA mood pack " + values[i],
        text: "Disposable fixture for mood pack compatibility.",
        mood: values[i]
      });
    }
    return dates;
  }, packValues);
  await page.locator('#stats-seg [data-days="all"]').click();
  await page.waitForFunction(() => !!document.querySelector('#stats-mood-timeline [data-dominant-mood="ord-10"]'),
    null, { timeout: 10000 });
  for (let i = 0; i < packValues.length; i++) {
    const value = packValues[i];
    const day = page.locator('#stats-mood-timeline [data-date="' + packDates[i] + '"]');
    assert.equal(await day.getAttribute("data-dominant-mood"), value,
      "daily timeline should preserve custom mood value " + value);
    if (value === "🫠") {
      assert.equal(await day.locator(".emoji-fallback").count(), 1,
        "unknown legacy emoji should use a safe text fallback");
    } else {
      assert.equal(await day.locator("img").count(), 1,
        "registered mood pack value should render its image: " + value);
    }
  }
  await page.evaluate(() => window.VDB.Entries.clear());
  await page.locator("#btn-stats-back").click();
  await page.locator("#screen-account").waitFor({ state: "visible", timeout: 10000 });
  // Account is a full-screen layer above the global burger; return to feed first.
  await page.locator("#btn-account-back").evaluate((button) => button.click());
  await page.locator("#screen-main").waitFor({ state: "visible", timeout: 10000 });

  // Side-menu QA #6: create, search, open, rename, persist, and delete tags.
  await page.evaluate(async () => {
    await window.VDB.Entries.save({
      date: new Date().toISOString().slice(0, 10), created_at: Date.now(),
      topic: "Запись с тегом", text: "Содержимое для проверки фильтра тегов.",
      tags: ["qa_old"]
    });
    await window.VDB.Entries.save({
      date: new Date().toISOString().slice(0, 10), created_at: Date.now() - 1000,
      topic: "Запись без нужного тега", text: "Другая запись.", tags: ["qa_other"]
    });
  });
  await page.locator("#btn-burger").click();
  await page.locator("#drawer-overlay").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#dr-tags").click();
  await page.locator("#drawer-overlay").waitFor({ state: "hidden", timeout: 10000 });
  await page.locator("#screen-tags").waitFor({ state: "visible", timeout: 10000 });
  await page.locator('#tags-list [data-tag="qa_old"]').waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#tags-search-input").fill("qa_old");
  await page.waitForFunction(() => document.querySelector("#tags-all-title")?.textContent === "Найдено тегов: 1",
    null, { timeout: 10000 });
  await page.waitForFunction(() => document.querySelectorAll("#tags-list [data-tag]").length === 1,
    null, { timeout: 10000 });
  assert.equal(await page.locator("#tags-list [data-tag]").count(), 1,
    "tag search should filter the list by the entered name");
  await page.locator("#tags-list [data-tag='qa_old']").click();
  await page.locator("#screen-tag").waitFor({ state: "visible", timeout: 10000 });
  assert.match(await page.locator("#tag-entries").innerText(), /Запись с тегом/,
    "opening a tag should show entries assigned to it");
  assert.doesNotMatch(await page.locator("#tag-entries").innerText(), /Запись без нужного тега/,
    "tag detail must not show unrelated entries");
  page.once("dialog", dialog => dialog.accept("qa_renamed"));
  await page.locator("#btn-tag-rename").click();
  await page.waitForFunction(() => document.querySelector("#tag-title")?.textContent === "#qa_renamed",
    null, { timeout: 10000 });
  const renamedFixture = await page.evaluate(async () => {
    const rows = await window.VDB.Entries.all();
    return rows.find(e => e.topic === "Запись с тегом")?.tags || [];
  });
  assert.deepEqual(renamedFixture, ["qa_renamed"],
    "renaming a tag must update its linked diary entries");
  await page.locator("#btn-tag-back").click();
  await page.waitForFunction(() => !document.querySelector("#screen-tag")?.classList.contains("nav-in"), null,
    { timeout: 10000 }).catch(() => {});
  await page.locator("#screen-tags").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#tags-search-input").fill("qa_renamed");
  await page.locator('#tags-list [data-tag="qa_renamed"]').waitFor({ state: "visible", timeout: 10000 });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => {
    const node = document.querySelector("#screen-main");
    return node && !node.classList.contains("hidden");
  }, null, { timeout: 20000 });
  await page.locator("#btn-burger").click();
  await page.locator("#drawer-overlay").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#dr-tags").click();
  await page.locator("#drawer-overlay").waitFor({ state: "hidden", timeout: 10000 });
  await page.locator("#screen-tags").waitFor({ state: "visible", timeout: 10000 });
  await page.locator('#tags-list [data-tag="qa_renamed"]').waitFor({ state: "visible", timeout: 10000 });
  await page.locator('#tags-list [data-tag="qa_renamed"]').click();
  await page.locator("#screen-tag").waitFor({ state: "visible", timeout: 10000 });
  page.once("dialog", dialog => dialog.accept());
  await page.locator("#btn-tag-del").click();
  await page.locator("#toast").filter({ hasText: "Тег «qa_renamed» удалён" }).waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#screen-tags").waitFor({ state: "visible", timeout: 10000 });
  const tagsAfterDelete = await page.evaluate(async () => {
    const rows = await window.VDB.Entries.all();
    return rows.find(e => e.topic === "Запись с тегом")?.tags || [];
  });
  assert.deepEqual(tagsAfterDelete, [],
    "deleting a tag must remove it from all associated entries");
  assert.equal(await page.locator('#tags-list [data-tag="qa_renamed"]').count(), 0,
    "deleted tag must disappear from the tag catalog");
  // Deleting a tag closes the detail layer with a 300ms slide-out.
  // Let that transition finish before closing the parent Tags screen; otherwise
  // the navigation animation controller can cancel the in-flight child timer.
  await page.locator("#screen-tag").waitFor({ state: "hidden", timeout: 10000 });
  await page.locator("#btn-tags-back").click();
  await page.locator("#screen-account").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#screen-tags").waitFor({ state: "hidden", timeout: 10000 });
  await page.locator("#btn-account-back").evaluate((button) => button.click());
  await page.locator("#screen-main").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#toast").waitFor({ state: "hidden", timeout: 10000 });
  await page.evaluate(() => window.VDB.Entries.clear());
  await page.evaluate(() => window.VDB.Settings.del("custom_tags"));

  // Side-menu QA #7: verify the complete agreed burger menu tree and its screen routes.
  await page.locator("#btn-burger").click();
  await page.locator("#drawer-overlay").waitFor({ state: "visible", timeout: 10000 });
  const expectedMenuItems = [
    "#dr-feed", "#dr-calendar", "#dr-onthisday", "#dr-tags", "#dr-stats",
    "#dr-theme", "#dr-stickers", "#dr-templates", "#dr-quote", "#dr-achieve",
    "#dr-ai", "#dr-donate", "#dr-share", "#dr-help", "#dr-settings"
  ];
  for (const selector of expectedMenuItems) {
    await page.locator(selector).waitFor({ state: "visible", timeout: 10000 });
  }
  assert.equal(await page.locator(".drawer-group-label").count(), 3,
    "burger menu should contain the three agreed groups");
  assert.deepEqual(await page.locator(".drawer-group-label").allInnerTexts(),
    ["📔 ДНЕВНИК", "🎨 ОФОРМЛЕНИЕ", "✨ ПРОЧЕЕ"],
    "burger menu groups should keep the agreed order and names");
  await page.locator("#dr-templates").click();
  await page.locator("#drawer-overlay").waitFor({ state: "hidden", timeout: 10000 });
  await page.locator("#screen-templates").waitFor({ state: "visible", timeout: 10000 });
  assert.equal(await page.locator("#tpl-list .tpl-card").count(), 8,
    "Templates screen should render all eight available templates");
  assert.equal((await page.locator("#tpl-list .tpl-card").first().locator(".tpl-name").innerText()).trim(),
    "Благодарность", "first template should retain its expected title");
  await page.locator("#btn-tpl-back").click();
  await page.locator("#screen-account").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#btn-account-back").evaluate((button) => button.click());
  await page.locator("#screen-main").waitFor({ state: "visible", timeout: 10000 });

  // Reopen Templates and verify that selecting a card opens a prefilled editor.
  await page.locator("#btn-burger").click();
  await page.locator("#drawer-overlay").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#dr-templates").click();
  await page.locator("#screen-templates").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#tpl-list .tpl-card").first().click();
  await page.locator("#screen-editor").waitFor({ state: "visible", timeout: 10000 });
  assert.match(await page.locator("#entry-editor").innerText(), /За что я благодарен\(а\) сегодня\?/,
    "selecting the Gratitude template should prefill its prompt in the editor");
  await page.locator("#btn-editor-back").click();
  await page.locator("#screen-main").waitFor({ state: "visible", timeout: 10000 });

  // Achievement #12 is explicitly based on opening the Templates catalogue,
  // not selecting a template. Verify the exact 1/3, 2/3, 3/3 boundary.
  const templateOpenAudit = await page.evaluate(async () => {
    const old = {
      count: await window.VDB.Settings.get("facts_templates"),
      unlocked: await window.VDB.Settings.get("achievements_unlocked"),
      notified: await window.VDB.Settings.get("ach_notified")
    };
    await window.VDB.Settings.set("facts_templates", 0);
    await window.VDB.Settings.set("achievements_unlocked", []);
    await window.VDB.Settings.set("ach_notified", []);
    return old;
  });
  const openTemplatesOnce = async () => {
    await page.locator("#btn-burger").click();
    await page.locator("#drawer-overlay").waitFor({ state: "visible", timeout: 10000 });
    await page.locator("#dr-templates").click();
    await page.locator("#screen-templates").waitFor({ state: "visible", timeout: 10000 });
    await page.waitForFunction(async expected => {
      return (Number(await window.VDB.Settings.get("facts_templates")) || 0) === expected;
    }, openTemplatesOnce.expected++, { timeout: 10000 });
    const state = await page.evaluate(async () => ({
      count: Number(await window.VDB.Settings.get("facts_templates")) || 0,
      unlocked: await window.VDB.Settings.get("achievements_unlocked")
    }));
    await page.locator("#btn-tpl-back").click();
    await page.locator("#screen-account").waitFor({ state: "visible", timeout: 10000 });
    await page.locator("#btn-account-back").evaluate(button => button.click());
    await page.locator("#screen-main").waitFor({ state: "visible", timeout: 10000 });
    return state;
  };
  openTemplatesOnce.expected = 1;
  const templateOpen1 = await openTemplatesOnce();
  assert.equal(templateOpen1.count, 1, "first catalogue opening should count exactly once");
  assert.ok(!Array.isArray(templateOpen1.unlocked) || !templateOpen1.unlocked.includes(12),
    "one catalogue opening must not unlock achievement 12");
  const templateOpen2 = await openTemplatesOnce();
  assert.equal(templateOpen2.count, 2, "second catalogue opening should count exactly once");
  assert.ok(!Array.isArray(templateOpen2.unlocked) || !templateOpen2.unlocked.includes(12),
    "two catalogue openings must not unlock achievement 12");
  const templateOpen3 = await openTemplatesOnce();
  assert.equal(templateOpen3.count, 3, "third catalogue opening should count exactly once");
  // The fact counter is persisted before the asynchronous achievement refresh.
  // Wait for the unlock write rather than sampling the intermediate state.
  await page.waitForFunction(async () => {
    const unlocked = await window.VDB.Settings.get("achievements_unlocked");
    return Array.isArray(unlocked) && unlocked.includes(12);
  }, undefined, { timeout: 10000 });
  const templateUnlocked = await page.evaluate(() => window.VDB.Settings.get("achievements_unlocked"));
  assert.ok(Array.isArray(templateUnlocked) && templateUnlocked.includes(12),
    "third catalogue opening should unlock achievement 12");
  await page.evaluate(async old => {
    await window.VDB.Settings.set("facts_templates", old.count);
    await window.VDB.Settings.set("achievements_unlocked", old.unlocked);
    await window.VDB.Settings.set("ach_notified", old.notified);
  }, templateOpenAudit);

  await page.locator("#btn-burger").click();
  await page.locator("#drawer-overlay").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#dr-quote").click();
  await page.locator("#drawer-overlay").waitFor({ state: "hidden", timeout: 10000 });
  await page.locator("#screen-quote").waitFor({ state: "visible", timeout: 10000 });
  assert.ok((await page.locator("#quote-text").innerText()).trim().length > 0,
    "Quote of the day menu item should render quote text");
  await page.locator("#btn-quote-back").click();
  await page.locator("#screen-account").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#btn-account-back").evaluate((button) => button.click());
  await page.locator("#screen-main").waitFor({ state: "visible", timeout: 10000 });

  await page.locator("#btn-burger").click();
  await page.locator("#drawer-overlay").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#dr-achieve").click();
  await page.locator("#drawer-overlay").waitFor({ state: "hidden", timeout: 10000 });
  await page.locator("#screen-achieve").waitFor({ state: "visible", timeout: 10000 });
  assert.ok(await page.locator("#achieve-grid .ach-card").count() >= 10,
    "Achievements menu item should render the achievement catalog");
  // Use the real back handler; Chromium can hit-test the scrollable main over
  // this sticky control while the sub-screen is sliding into place.
  await page.locator("#btn-ach-back").evaluate((button) => button.click());
  await page.locator("#screen-account").waitFor({ state: "visible", timeout: 10000 });
  console.log("PASS: burger menu groups, item presence, template list, template selection, quote, and achievements verified");

  // Return from the account layer before opening the next top-level section.
  await page.locator("#btn-account-back").evaluate((button) => button.click());
  await page.locator("#screen-main").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#toast").waitFor({ state: "hidden", timeout: 10000 });

  // Themes: category tabs, catalog grids, Free/Premium badges, preview and apply.
  await page.locator("#btn-burger").click();
  await page.locator("#drawer-overlay").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#dr-theme").click();
  await page.locator("#content-overlay").waitFor({ state: "visible", timeout: 10000 });
  assert.deepEqual(await page.locator("#ct-tabs .ct-tab").allInnerTexts(),
    ["Горячий", "Тёмный", "Светлый", "Цвет"],
    "Themes should expose the four agreed categories in order");

  await page.locator('#ct-tabs .ct-tab[data-tab="hot"]').click();
  await page.waitForFunction(() => document.querySelectorAll("#ct-body .ct-tile[data-skin-id]").length === 48,
    null, { timeout: 10000 });
  await page.locator('#ct-tabs .ct-tab[data-tab="dark"]').click();
  await page.waitForFunction(() => document.querySelectorAll("#ct-body .ct-tile[data-skin-id]").length === 23,
    null, { timeout: 10000 });
  const premiumTheme = page.locator('#ct-body .ct-tile[data-skin-id="art_deco_city"]');
  await premiumTheme.waitFor({ state: "visible", timeout: 10000 });
  assert.equal((await premiumTheme.locator(".ct-badge").innerText()).trim(), "PRO",
    "Art Deco City should be marked as Premium for a Free account");
  assert.equal(await page.evaluate(() => window.MindLogContent.isPro()), false,
    "theme access test should run without enabling paid access");
  await premiumTheme.click();
  await page.locator("#pro-overlay").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#pro-close").click();
  await page.locator("#pro-overlay").waitFor({ state: "hidden", timeout: 10000 });

  await page.locator('#ct-tabs .ct-tab[data-tab="light"]').click();
  await page.waitForFunction(() => document.querySelectorAll("#ct-body .ct-tile[data-skin-id]").length === 26,
    null, { timeout: 10000 });
  await page.locator('#ct-tabs .ct-tab[data-tab="color"]').click();
  await page.waitForFunction(() => document.querySelectorAll("#ct-body .ct-tile[data-bg-id]").length > 0,
    null, { timeout: 10000 });

  // Apply the free Lavender Dawn theme through the actual preview UI.
  await page.locator('#ct-tabs .ct-tab[data-tab="hot"]').click();
  const freeTheme = page.locator('#ct-body .ct-tile[data-skin-id="lavender_dawn"]');
  await freeTheme.waitFor({ state: "visible", timeout: 10000 });
  assert.equal((await freeTheme.locator(".ct-badge").innerText()).trim(), "Свободный",
    "Lavender Dawn should be marked as free");
  assert.ok(await freeTheme.evaluate(node => !!node.style.getPropertyValue("--skin-bg")),
    "theme tile should receive its palette variables");
  await freeTheme.click();
  await page.locator("#ct-preview").waitFor({ state: "visible", timeout: 10000 });
  assert.equal(await page.evaluate(() => window.MindLogContent.previewState().id), "lavender_dawn",
    "selecting a free theme should open its preview without applying it immediately");
  await page.locator("#pv-apply").click();
  await page.waitForFunction(() =>
    document.documentElement.getAttribute("data-content-skin") === "lavender_dawn",
    null, { timeout: 10000 });

  // Verify all five authored Lavender Dawn art slots are actually wired into
  // the active page, not merely present as files in the repository.
  await page.waitForFunction(() => {
    const root = document.documentElement;
    const tile = document.querySelector('#ct-body .ct-tile[data-skin-id="lavender_dawn"] .ct-thumb');
    return root.style.getPropertyValue("--content-cover").includes("lavender_dawn_art.svg") &&
      root.style.getPropertyValue("--content-menu-cover").includes("lavender_dawn_menu.svg") &&
      tile && (tile.getAttribute("src") || "").includes("lavender_dawn_tile.svg");
  }, null, { timeout: 10000 });
  const lavenderSurfaces = await page.evaluate(() => {
    const drawer = document.querySelector(".drawer-hero");
    const calendar = document.querySelector("#screen-calendar .calendar-wrap");
    const editor = document.querySelector("#screen-editor .editor-shell");
    const tile = document.querySelector('#ct-body .ct-tile[data-skin-id="lavender_dawn"] .ct-thumb');
    return {
      cover: document.documentElement.style.getPropertyValue("--content-cover"),
      menu: getComputedStyle(drawer).backgroundImage,
      tile: tile && tile.getAttribute("src"),
      calendar: getComputedStyle(calendar, "::before").backgroundImage,
      editor: getComputedStyle(editor, "::before").backgroundImage,
      tileLoaded: !!tile && tile.complete && tile.naturalWidth > 0
    };
  });
  assert.ok(lavenderSurfaces.cover.includes("lavender_dawn_art.svg"),
    "Lavender Dawn feed artwork should be applied as the main cover");
  assert.ok(lavenderSurfaces.menu.includes("lavender_dawn_menu.svg"),
    "Lavender Dawn should use its dedicated side-menu artwork");
  assert.ok(lavenderSurfaces.tile.includes("lavender_dawn_tile.svg"),
    "Lavender Dawn catalog tile should use its dedicated portrait artwork");
  assert.equal(lavenderSurfaces.tileLoaded, true,
    "Lavender Dawn catalog tile SVG should load successfully");
  assert.ok(lavenderSurfaces.calendar.includes("lavender_dawn_calendar.svg"),
    "Lavender Dawn calendar should use its dedicated illustration");
  assert.ok(lavenderSurfaces.editor.includes("lavender_dawn_editor.svg"),
    "Lavender Dawn editor should use its dedicated illustration");

  const persistedTheme = await page.evaluate(() => {
    const value = JSON.parse(localStorage.getItem("mindlog_skin_boot") || "null");
    return value && value.identify;
  });
  assert.equal(persistedTheme, "lavender_dawn",
    "applying a theme should persist its startup snapshot");
  await page.locator("#ct-close").click();
  await page.locator("#content-overlay").waitFor({ state: "hidden", timeout: 10000 });

  // Applying a theme persists to IndexedDB asynchronously. Wait for the durable
  // settings write before reloading so this assertion tests startup restoration,
  // not a race between navigation and the pending storage transaction.
  await page.waitForFunction(async () => {
    const saved = await window.VDB.Settings.get("content_state_v1");
    return saved && saved.skin === "lavender_dawn";
  }, null, { timeout: 10000 });

  // Verify that the selected theme is restored by the app startup path.
  await page.reload();
  await page.locator("#screen-main").waitFor({ state: "visible", timeout: 15000 });
  await page.waitForFunction(() =>
    document.documentElement.getAttribute("data-content-skin") === "lavender_dawn",
    null, { timeout: 15000 });
  // The head bootstrap restores CSS before the async content engine finishes
  // loading IndexedDB and its theme catalog. Wait for the runtime state itself,
  // not just the early CSS mirror, before asserting startup restoration.
  await page.waitForFunction(() =>
    window.MindLogContent &&
    window.MindLogContent.debug().started &&
    window.MindLogContent.state.skin === "lavender_dawn",
    null, { timeout: 15000 });
  assert.equal(await page.evaluate(() => window.MindLogContent.state.skin), "lavender_dawn",
    "the selected theme should be restored after reload");

  // Responsive Lavender Dawn QA: verify the five local art resources resolve
  // and the app does not introduce horizontal overflow at phone/tablet/desktop widths.
  const originalViewport = page.viewportSize() || { width: 390, height: 844 };
  const responsiveResults = [];
  for (const viewport of [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1280, height: 800 }
  ]) {
    await page.setViewportSize(viewport);
    const result = await page.evaluate(async (surfaces) => {
      const root = document.documentElement;
      const cssUrl = (value) => {
        const match = String(value || "").match(/url\(["']?(.*?)["']?\)/);
        return match ? new URL(match[1], location.href).href : null;
      };
      const assets = {
        cover: cssUrl(surfaces.cover),
        menu: cssUrl(surfaces.menu),
        tile: surfaces.tile,
        calendar: cssUrl(surfaces.calendar),
        editor: cssUrl(surfaces.editor)
      };
      const responses = await Promise.all(Object.entries(assets).map(async ([slot, url]) => {
        if (!url) return { slot, url, status: 0 };
        try {
          const response = await fetch(url, { cache: "no-store" });
          return { slot, url, status: response.status };
        } catch (error) {
          return { slot, url, status: 0, error: String(error) };
        }
      }));
      return {
        width: window.innerWidth,
        scrollWidth: root.scrollWidth,
        assets: responses
      };
    }, lavenderSurfaces);
    assert.ok(result.scrollWidth <= result.width + 1,
      `Lavender Dawn causes horizontal overflow at ${viewport.width}px: ${result.scrollWidth}px`);
    for (const asset of result.assets) {
      assert.ok(asset.url && asset.url.includes(`lavender_dawn_${asset.slot === "cover" ? "art" : asset.slot === "menu" ? "menu" : asset.slot === "tile" ? "tile" : asset.slot}.svg`),
        `Lavender Dawn ${asset.slot} slot should resolve to its dedicated SVG`);
      assert.equal(asset.status, 200,
        `Lavender Dawn ${asset.slot} asset should load successfully at ${viewport.width}px`);
    }
    responsiveResults.push({ width: result.width, assets: result.assets.length });
  }
  await page.setViewportSize(originalViewport);
  console.log("PASS: Lavender Dawn five art assets load at 360/390/768/1280px with no horizontal overflow");

  await page.evaluate(() => window.MindLogContent.resetSkin());
  await page.waitForFunction(() =>
    !document.documentElement.hasAttribute("data-content-skin"),
    null, { timeout: 10000 });
  console.log("PASS: theme categories, catalog counts, Free/Premium gating, preview, apply, and persistence verified");

  // Achievement #11: count an actual catalog theme change once, not opening
  // the catalog or applying the already active skin again.
  const themeAchievement = await page.evaluate(async () => {
    const oldCount = Number(await window.VDB.Settings.get("facts_theme")) || 0;
    const original = window.MindLogContent.state.skin || null;
    const choices = ["darkblue", "pinkcloud", "sakura", "forest"].filter((id) => id !== original).slice(0, 2);
    if (choices.length !== 2) throw new Error("not enough distinct theme fixtures");
    await window.VDB.Settings.set("facts_theme", 0);
    const waitForCount = async (target) => {
      for (let attempt = 0; attempt < 100; attempt++) {
        if ((Number(await window.VDB.Settings.get("facts_theme")) || 0) === target) return;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      throw new Error("theme achievement counter did not reach " + target);
    };
    const first = window.MindLogContent.applySkin(choices[0]);
    const second = window.MindLogContent.applySkin(choices[1]);
    if (!first || !second) throw new Error("theme fixture not found in catalog");
    await waitForCount(2);
    const afterTwo = Number(await window.VDB.Settings.get("facts_theme")) || 0;
    window.MindLogContent.applySkin(choices[1]);
    await new Promise((resolve) => setTimeout(resolve, 100));
    const afterSame = Number(await window.VDB.Settings.get("facts_theme")) || 0;
    if (original) {
      window.MindLogContent.applySkin(original);
      await waitForCount(3);
    }
    await window.VDB.Settings.set("facts_theme", oldCount);
    return { afterTwo, afterSame, oldCount };
  });
  assert.equal(themeAchievement.afterTwo, 2, "two distinct applied themes should count as two theme changes");
  assert.equal(themeAchievement.afterSame, 2, "reapplying the same theme should not count twice");

  // Side-menu QA #8: sticker mall, pack detail, download state, and persistence.
  const previousDownloadedPacks = await page.evaluate(async () => {
    const value = await window.VDB.Settings.get("downloaded_packs");
    return Array.isArray(value) ? value : null;
  });
  await page.evaluate(() => window.VDB.Settings.set("downloaded_packs", []));
  await page.locator("#btn-burger").click();
  await page.locator("#drawer-overlay").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#dr-stickers").click();
  await page.locator("#drawer-overlay").waitFor({ state: "hidden", timeout: 10000 });
  await page.locator("#sticker-overlay").waitFor({ state: "visible", timeout: 10000 });
  assert.deepEqual(await page.locator("#st-tabs .ct-tab").allInnerTexts(),
    ["Все стикеры", "Мой стикер"],
    "sticker mall should expose the two agreed tabs");
  await page.waitForFunction(() => document.querySelectorAll("#st-body .st-row").length === 6,
    null, { timeout: 15000 });
  assert.deepEqual(await page.locator("#st-body .st-row .st-row-name").allInnerTexts(),
    ["Базовые", "Пиксельные", "Уютный дом", "Зверята", "Путешествия и море", "Природа и времена года"],
    "sticker mall should show the six bundled packs in catalog order");
  await page.waitForFunction(() => {
    const imgs = Array.from(document.querySelectorAll("#st-body .st-row .st-th:first-child"));
    return imgs.length === 6 && imgs.every(img => img.complete && img.naturalWidth > 0);
  }, null, { timeout: 15000 });

  const basePack = page.locator('#st-body .st-row[data-pack-id="emotion"]');
  assert.equal((await basePack.locator(".st-row-badge").innerText()).trim(), "Свободный",
    "the bundled Emotion pack should be available without PRO");
  await basePack.click();
  await page.locator(".st-page-title").waitFor({ state: "visible", timeout: 10000 });
  assert.equal((await page.locator(".st-page-title").innerText()).trim(), "Базовые",
    "opening a pack should show its detail page");
  assert.equal(await page.locator("#st-body .st-page-grid .st-page-cell").count(), 36,
    "the Basic pack detail page should show all 36 stickers");
  await page.locator("#st-body .st-page-grid .st-page-cell").first().click();
  await page.locator("#content-toast").filter({ hasText: "Стикер вставляется в записи" }).waitFor({ state: "visible", timeout: 10000 });
  assert.equal(await page.locator("#screen-editor").isVisible(), false,
    "tapping a sticker in the mall must not insert it directly into an entry");
  await page.locator("#st-page-back").click();
  await page.waitForFunction(() => document.querySelectorAll("#st-body .st-row").length === 6,
    null, { timeout: 10000 });

  await page.locator('#st-tabs .ct-tab[data-tab="mine"]').click();
  await page.locator("#st-go-mall").waitFor({ state: "visible", timeout: 10000 });
  assert.match(await page.locator("#st-body").innerText(), /Пока ничего не скачано/,
    "My Sticker should show the empty state before a pack is added");
  await page.locator("#st-go-mall").click();
  await page.waitForFunction(() => document.querySelectorAll("#st-body .st-row").length === 6,
    null, { timeout: 10000 });

  await page.locator('#st-body .st-row[data-pack-id="emotion"] .st-dl').click();
  await page.locator("#content-toast").filter({ hasText: "Пак «Базовые» загружен" }).waitFor({ state: "visible", timeout: 15000 });
  await page.waitForFunction(() =>
    document.querySelector('#st-body .st-row[data-pack-id="emotion"] .st-row-badge')?.textContent.trim() === "Готово",
    null, { timeout: 10000 });
  assert.deepEqual(await page.evaluate(() => window.VDB.Settings.get("downloaded_packs")),
    ["emotion"], "adding a sticker pack should persist its id in Settings");

  await page.locator('#st-tabs .ct-tab[data-tab="mine"]').click();
  await page.locator('#st-body .st-row[data-pack-id="emotion"]').waitFor({ state: "visible", timeout: 10000 });
  assert.equal((await page.locator('#st-body .st-row[data-pack-id="emotion"] .st-row-badge').innerText()).trim(),
    "Готово", "downloaded pack should appear in My Sticker");

  // Confirm that the added pack survives a cold app restart.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__mindlogContentReady === true, null, { timeout: 20000 });
  await page.locator("#screen-main").waitFor({ state: "visible", timeout: 15000 });
  await page.locator("#btn-burger").click();
  await page.locator("#drawer-overlay").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#dr-stickers").click();
  await page.locator("#sticker-overlay").waitFor({ state: "visible", timeout: 10000 });
  await page.locator('#st-tabs .ct-tab[data-tab="mine"]').click();
  await page.locator('#st-body .st-row[data-pack-id="emotion"]').waitFor({ state: "visible", timeout: 10000 });
  assert.equal((await page.locator('#st-body .st-row[data-pack-id="emotion"] .st-row-badge').innerText()).trim(),
    "Готово", "My Sticker should restore the downloaded pack after reload");

  // Restore the pre-test setting so the smoke test leaves no sticker state behind.
  await page.evaluate(async previous => {
    if (previous) await window.VDB.Settings.set("downloaded_packs", previous);
    else await window.VDB.Settings.del("downloaded_packs");
  }, previousDownloadedPacks);
  await page.locator("#st-close").click();
  await page.locator("#sticker-overlay").waitFor({ state: "hidden", timeout: 10000 });
  console.log("PASS: sticker mall tabs, six bundled packs, pack details, download, My Sticker, and reload persistence verified");

  // Side-menu QA #10: the remaining "Прочее" items and their primary flows.
  // AI assistant: menu opens with the full set of local actions and closes cleanly.
  await page.locator("#btn-burger").click();
  await page.locator("#drawer-overlay").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#dr-ai").click();
  await page.locator("#ai-tools-overlay").waitFor({ state: "visible", timeout: 15000 });
  assert.equal(await page.locator("#ai-actions .ai-act").count(), 14,
    "AI assistant should expose all 14 configured actions");
  assert.ok((await page.locator("#ai-quota-line").innerText()).trim().length > 0,
    "AI assistant should display the current quota/status line");
  await page.locator("#ai-tools-close").click();
  await page.locator("#ai-tools-overlay").waitFor({ state: "hidden", timeout: 10000 });

  // A failed AI chat response must not count as a successful AI use.
  // Reload before this isolated scenario so transient AI.busy/dialog state from
  // earlier UI checks cannot suppress the automatic opening request.
  await page.reload();
  await page.locator("#screen-main").waitFor({ state: "visible", timeout: 10000 });
  const aiFactBefore = await page.evaluate(async () => {
    const old = {
      fact: await window.VDB.Settings.get("facts_ai"),
      warnSeen: await window.VDB.Settings.get("ai_warn_seen"),
      dailyLimit: await window.VDB.Settings.get("ai_free_daily")
    };
    await window.VDB.Settings.set("facts_ai", 0);
    await window.VDB.Settings.set("ai_warn_seen", true);
    // Keep this negative-response test independent from the persisted daily
    // free-message counter; the test must reach the API even after prior runs.
    await window.VDB.Settings.set("ai_free_daily", 999999);
    return old;
  });
  // preview-mode.js intentionally replaces API.aiChat with a local stub, so
  // a network route cannot observe /api/ai/chat in this browser-only test.
  // Inject a rejected API call at the same boundary to verify app error handling.
  await page.evaluate(() => {
    window.__aiChatFailureCalls = 0;
    window.__aiChatOriginal = window.VEDA_API.aiChat;
    window.VEDA_API.aiChat = async function () {
      window.__aiChatFailureCalls += 1;
      throw new Error("QA simulated AI service failure");
    };
  });
  await page.evaluate(() => window.VedaApp.openEditor(null));
  await page.locator("#screen-editor").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#ai-ico-editor-field").click();
  await page.locator("#ai-dialog").waitFor({ state: "visible", timeout: 10000 });
  await page.waitForFunction(() => {
    const chat = document.querySelector("#ai-chat");
    return !!chat && Array.from(chat.querySelectorAll(".bub.ai"))
      .some(node => node.textContent.includes("Не удалось связаться с ИИ"));
  }, undefined, { timeout: 15000 });
  await page.waitForFunction(() => {
    const input = document.querySelector("#ai-text");
    const send = document.querySelector("#ai-send");
    return !!input && !input.disabled && !!send && !send.disabled;
  }, undefined, { timeout: 15000 });
  await page.locator("#ai-text").fill("Проверка обработки ошибки ИИ");
  await page.locator("#ai-send").click();
  await page.waitForFunction(() => {
    const chat = document.querySelector("#ai-chat");
    return !!chat && Array.from(chat.querySelectorAll(".bub.ai"))
      .filter(node => node.textContent.includes("Не удалось связаться с ИИ")).length >= 2;
  }, undefined, { timeout: 15000 });
  const aiFailureState = await page.evaluate(async () => ({
    count: Number(await window.VDB.Settings.get("facts_ai")) || 0,
    errorVisible: Array.from(document.querySelectorAll("#ai-chat .bub.ai"))
      .some(node => node.textContent.includes("Не удалось связаться с ИИ")),
    calls: window.__aiChatFailureCalls
  }));
  assert.equal(aiFailureState.errorVisible, true, "simulated AI service failure should be shown to the user");
  assert.equal(aiFailureState.calls, 2, "startup and explicit AI calls should both reach the injected failure");
  assert.equal(aiFailureState.count, 0, "failed AI response must not increment facts_ai");
  await page.locator("#ai-close").click();
  await page.locator("#ai-dialog").waitFor({ state: "hidden", timeout: 10000 });
  await page.locator("#btn-editor-back").click();
  await page.locator("#screen-main").waitFor({ state: "visible", timeout: 10000 });
  await page.evaluate(async old => {
    await window.VDB.Settings.set("facts_ai", old.fact);
    if (old.warnSeen === null || old.warnSeen === undefined) await window.VDB.Settings.del("ai_warn_seen");
    else await window.VDB.Settings.set("ai_warn_seen", old.warnSeen);
    if (old.dailyLimit === null || old.dailyLimit === undefined) await window.VDB.Settings.del("ai_free_daily");
    else await window.VDB.Settings.set("ai_free_daily", old.dailyLimit);
    if (window.__aiChatOriginal) window.VEDA_API.aiChat = window.__aiChatOriginal;
    delete window.__aiChatOriginal;
  }, aiFactBefore);

  // Cancelling the first lock setup must not persist a lock or earn achievement #8.
  const lockCancelState = await page.evaluate(async () => {
    const old = {
      crypto: await window.VDB.Settings.get("lock_crypto"),
      pin: await window.VDB.Settings.get("lock_pin"),
      fact: await window.VDB.Settings.get("facts_lock"),
      unlocked: await window.VDB.Settings.get("achievements_unlocked"),
      notified: await window.VDB.Settings.get("ach_notified")
    };
    await window.VDB.Settings.set("lock_crypto", null);
    await window.VDB.Settings.set("lock_pin", null);
    await window.VDB.Settings.set("facts_lock", false);
    await window.VDB.Settings.set("achievements_unlocked", []);
    await window.VDB.Settings.set("ach_notified", []);
    return old;
  });
  await page.evaluate(() => window.VedaApp.openLock());
  await page.locator("#lock-popup").waitFor({ state: "visible", timeout: 10000 });
  await page.locator('#lock-popup [data-lock-act="cancel"]').click();
  await page.locator("#lock-popup").waitFor({ state: "hidden", timeout: 10000 });
  const lockCancelled = await page.evaluate(async () => ({
    crypto: await window.VDB.Settings.get("lock_crypto"),
    pin: await window.VDB.Settings.get("lock_pin"),
    fact: await window.VDB.Settings.get("facts_lock"),
    unlocked: await window.VDB.Settings.get("achievements_unlocked")
  }));
  assert.equal(lockCancelled.crypto, null, "cancelled lock setup must not persist lock crypto");
  assert.equal(lockCancelled.pin, null, "cancelled lock setup must not persist a PIN");
  assert.notEqual(lockCancelled.fact, true, "cancelled lock setup must not set the legacy lock fact");
  assert.ok(!Array.isArray(lockCancelled.unlocked) || !lockCancelled.unlocked.includes(8),
    "cancelled lock setup must not unlock achievement 8");
  await page.evaluate(async old => {
    await window.VDB.Settings.set("lock_crypto", old.crypto);
    await window.VDB.Settings.set("lock_pin", old.pin);
    await window.VDB.Settings.set("facts_lock", old.fact);
    await window.VDB.Settings.set("achievements_unlocked", old.unlocked);
    await window.VDB.Settings.set("ach_notified", old.notified);
  }, lockCancelState);

  // Donate: without a configured URL, show the explicit not-yet-configured message.
  const previousAppConfig = await page.evaluate(() => window.VedaAppConfig || null);
  await page.evaluate(() => { window.VedaAppConfig = {}; });
  await page.locator("#btn-burger").click();
  await page.locator("#drawer-overlay").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#dr-donate").click();
  await page.locator("#toast").filter({ hasText: "Ссылка на поддержку появится в следующем обновлении" })
    .waitFor({ state: "visible", timeout: 10000 });
  await page.evaluate(previous => {
    if (previous) window.VedaAppConfig = previous;
    else delete window.VedaAppConfig;
  }, previousAppConfig);

  // Regression: reopen immediately after Donate, while its 300ms close timer is pending.
  // The stale timer must not hide the newly opened drawer after the animation window.
  await page.locator("#btn-burger").click();
  await page.locator("#drawer-overlay").waitFor({ state: "visible", timeout: 10000 });
  await page.waitForTimeout(350);
  assert.equal(await page.locator("#drawer-overlay").isVisible(), true,
    "reopening the drawer must cancel a pending hide timer");

  // Share: intercept the native bridge in this disposable browser profile so no
  // external share sheet or real recipient is involved.
  await page.evaluate(() => {
    window.__qaPreviousBridge = window.VedaBridge;
    window.__qaSharePayload = null;
    window.VedaBridge = {
      shareText: (body, title) => { window.__qaSharePayload = { body, title }; }
    };
  });
  await page.locator("#dr-share").click();
  await page.waitForFunction(() => !!window.__qaSharePayload, null, { timeout: 10000 });
  const sharedPayload = await page.evaluate(() => window.__qaSharePayload);
  assert.equal(sharedPayload.title, "Тайна мыслей — дневник",
    "Share should pass the expected application title to the platform bridge");
  assert.match(sharedPayload.body, /Все записи хранятся только на устройстве/,
    "Share should pass the privacy description");
  await page.evaluate(() => {
    if (window.__qaPreviousBridge === undefined) delete window.VedaBridge;
    else window.VedaBridge = window.__qaPreviousBridge;
    delete window.__qaPreviousBridge;
    delete window.__qaSharePayload;
  });

  // Help center: render sections, open the report form, verify its fields, return.
  await page.locator("#btn-burger").click();
  await page.locator("#drawer-overlay").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#dr-help").click();
  await page.locator("#help-overlay").waitFor({ state: "visible", timeout: 10000 });
  assert.ok(await page.locator("#help-body .help-sec").count() >= 5,
    "Help Center should render its help sections");
  await page.locator("#help-report-send").click();
  await page.locator("#help-form").waitFor({ state: "visible", timeout: 10000 });
  for (const field of ["#hf-did", "#hf-expected", "#hf-happened", "#hf-steps", "#hf-contact"]) {
    await page.locator(field).waitFor({ state: "visible", timeout: 10000 });
  }
  assert.equal(await page.locator("#hf-log").isChecked(), true,
    "bug report should include diagnostic log by default");
  await page.locator("#help-form-cancel").click();
  await page.locator("#help-form").waitFor({ state: "hidden", timeout: 10000 });
  assert.ok(await page.locator("#help-chips .help-chip").count() >= 5,
    "Help Center should return to its section list");
  await page.locator("#btn-help-back").click();
  await page.locator("#help-overlay").waitFor({ state: "hidden", timeout: 10000 });

  // Settings: verify all seven accordions and the About dialog navigation.
  await page.locator("#btn-burger").click();
  await page.locator("#drawer-overlay").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#dr-settings").click();
  await page.locator("#settings-overlay").waitFor({ state: "visible", timeout: 15000 });
  const settingsSections = ["account", "reminders", "look", "security", "data", "pro", "about"];
  assert.deepEqual(await page.locator("#settings-overlay .set-sec").evaluateAll(nodes =>
    nodes.map(node => node.dataset.setSec)), settingsSections,
    "Settings should contain the seven agreed sections in order");
  for (const section of settingsSections) {
    const body = page.locator("#set-body-" + section);
    assert.equal(await body.isVisible(), false,
      "Settings section should start collapsed: " + section);
    await page.locator('[data-set-toggle="' + section + '"]').click();
    await body.waitFor({ state: "visible", timeout: 10000 });
    await page.locator('[data-set-toggle="' + section + '"]').click();
    await body.waitFor({ state: "hidden", timeout: 10000 });
  }
  // Reminder persistence failure must roll back UI state and must not reach native scheduling.
  await page.locator('[data-set-toggle="reminders"]').click();
  await page.locator("#set-body-reminders").waitFor({ state: "visible", timeout: 10000 });
  await page.evaluate(() => {
    window.__qaReminderOriginalSet = window.VDB.Settings.set;
    window.__qaReminderBridgeOriginal = window.VedaBridge;
    window.__qaReminderSyncCalls = [];
    window.VedaBridge = {
      remindersSync: payload => window.__qaReminderSyncCalls.push(payload),
      requestNotificationPermission: () => window.__qaReminderSyncCalls.push("permission"),
      requestExactAlarm: () => window.__qaReminderSyncCalls.push("alarm")
    };
    window.VDB.Settings.set = async (key, value) => {
      if (key === "reminders") throw new Error("simulated IndexedDB write failure");
      return window.__qaReminderOriginalSet.call(window.VDB.Settings, key, value);
    };
  });
  await page.locator('label.switch:has(#rem-on)').click();
  await page.waitForFunction(() => document.querySelector("#rem-on")?.checked === false,
    null, { timeout: 10000 });
  assert.equal(await page.evaluate(() => window.__qaReminderSyncCalls.length), 0,
    "failed reminder persistence must not sync or request native scheduling");
  await page.evaluate(() => {
    window.VDB.Settings.set = window.__qaReminderOriginalSet;
    if (window.__qaReminderBridgeOriginal === undefined) delete window.VedaBridge;
    else window.VedaBridge = window.__qaReminderBridgeOriginal;
    delete window.__qaReminderOriginalSet;
    delete window.__qaReminderBridgeOriginal;
    delete window.__qaReminderSyncCalls;
  });
  await page.locator('[data-set-toggle="reminders"]').click();
  await page.locator("#set-body-reminders").waitFor({ state: "hidden", timeout: 10000 });
  console.log("PASS: reminder persistence failure rolls back UI and suppresses native scheduling");

  // Notification preview privacy must persist and immediately reach the native scheduler.
  await page.locator('[data-set-toggle="security"]').click();
  await page.locator("#set-body-security").waitFor({ state: "visible", timeout: 10000 });
  const hidePreviewBefore = await page.evaluate(() => {
    window.__qaNotifHideOriginalSet = window.VDB.Settings.set;
    window.__qaNotifHideBridgeOriginal = window.VedaBridge;
    window.__qaNotifHideSyncCalls = [];
    window.VedaBridge = {
      remindersSync: payload => window.__qaNotifHideSyncCalls.push(JSON.parse(payload))
    };
    return document.querySelector("#set-notif-hide").checked;
  });
  const hidePreviewRequested = !hidePreviewBefore;
  await page.locator('label.switch:has(#set-notif-hide)').click();
  await page.waitForFunction(async expected =>
    Number(await window.VDB.Settings.get("notif_hide_preview") || 0) === (expected ? 1 : 0),
    hidePreviewRequested, { timeout: 10000 });
  const hidePreviewSuccess = await page.evaluate(() => ({
    checked: document.querySelector("#set-notif-hide").checked,
    calls: window.__qaNotifHideSyncCalls.slice()
  }));
  assert.equal(hidePreviewSuccess.checked, hidePreviewRequested,
    "notification preview privacy toggle should reflect the persisted value");
  assert.equal(hidePreviewSuccess.calls.length, 1,
    "a successful privacy setting change should sync exactly once to native reminders");
  assert.equal(hidePreviewSuccess.calls[0].hidePreview, hidePreviewRequested,
    "native reminder sync payload should contain the new hidePreview value");

  await page.evaluate(() => {
    window.VDB.Settings.set = async (key, value) => {
      if (key === "notif_hide_preview") throw new Error("simulated notification privacy write failure");
      return window.__qaNotifHideOriginalSet.call(window.VDB.Settings, key, value);
    };
  });
  await page.locator('label.switch:has(#set-notif-hide)').click();
  await page.waitForFunction(expected =>
    document.querySelector("#set-notif-hide")?.checked === expected,
    hidePreviewRequested, { timeout: 10000 });
  const hidePreviewFailure = await page.evaluate(async () => ({
    checked: document.querySelector("#set-notif-hide").checked,
    stored: Number(await window.VDB.Settings.get("notif_hide_preview") || 0),
    calls: window.__qaNotifHideSyncCalls.length
  }));
  assert.equal(hidePreviewFailure.checked, hidePreviewRequested,
    "failed privacy setting persistence should roll the checkbox back");
  assert.equal(hidePreviewFailure.stored, hidePreviewRequested ? 1 : 0,
    "failed privacy setting persistence must leave the stored value unchanged");
  assert.equal(hidePreviewFailure.calls, 1,
    "failed privacy setting persistence must not send stale native settings");
  await page.evaluate(() => {
    window.VDB.Settings.set = window.__qaNotifHideOriginalSet;
    if (window.__qaNotifHideBridgeOriginal === undefined) delete window.VedaBridge;
    else window.VedaBridge = window.__qaNotifHideBridgeOriginal;
    delete window.__qaNotifHideOriginalSet;
    delete window.__qaNotifHideBridgeOriginal;
    delete window.__qaNotifHideSyncCalls;
  });
  console.log("PASS: notification preview privacy persists, syncs native settings, and rolls back on write failure");
  await page.locator('[data-set-toggle="security"]').click();
  await page.locator("#set-body-security").waitFor({ state: "hidden", timeout: 10000 });

  // The reminder test action must not silently swallow native bridge failures.
  await page.locator('[data-set-toggle="reminders"]').click();
  await page.locator("#set-body-reminders").waitFor({ state: "visible", timeout: 10000 });
  await page.evaluate(() => {
    window.__qaTestReminderBridgeOriginal = window.VedaBridge;
    window.VedaBridge = { testReminder: () => { throw new Error("simulated native test reminder failure"); } };
  });
  await page.locator("#rem-test").click();
  await page.waitForFunction(() =>
    document.querySelector("#toast")?.textContent === "Не удалось отправить тестовое уведомление",
    null, { timeout: 10000 });
  await page.waitForFunction(() =>
    document.querySelector("#toast")?.classList.contains("hidden"),
    null, { timeout: 10000 });
  await page.evaluate(() => {
    window.VedaBridge.testReminder = () => false;
  });
  await page.locator("#rem-test").click();
  await page.waitForFunction(() =>
    document.querySelector("#toast")?.textContent === "Не удалось отправить тестовое уведомление" &&
    !document.querySelector("#toast")?.classList.contains("hidden"),
    null, { timeout: 10000 });
  await page.evaluate(() => {
    if (window.__qaTestReminderBridgeOriginal === undefined) delete window.VedaBridge;
    else window.VedaBridge = window.__qaTestReminderBridgeOriginal;
    delete window.__qaTestReminderBridgeOriginal;
  });
  await page.locator('[data-set-toggle="reminders"]').click();
  await page.locator("#set-body-reminders").waitFor({ state: "hidden", timeout: 10000 });
  console.log("PASS: failed test reminder bridge requests show an error");

  await page.locator('[data-set-toggle="about"]').click();
  await page.locator("#set-about").click();
  await page.locator("#about-overlay").waitFor({ state: "visible", timeout: 10000 });
  assert.match(await page.locator("#about-overlay").innerText(), /Тайна мыслей — дневник/,
    "About dialog should display the application name");
  await page.locator("#btn-about-close").click();
  await page.locator("#about-overlay").waitFor({ state: "hidden", timeout: 10000 });
  // The About row intentionally closes Settings before opening its own modal.
  // Reopen Settings from the drawer to test its dedicated back button separately.
  await page.locator("#settings-overlay").waitFor({ state: "hidden", timeout: 10000 });
  await page.locator("#btn-burger").click();
  await page.locator("#drawer-overlay").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#dr-settings").click();
  await page.locator("#settings-overlay").waitFor({ state: "visible", timeout: 15000 });
  await page.locator("#btn-settings-back").click();
  await page.locator("#settings-overlay").waitFor({ state: "hidden", timeout: 10000 });
  console.log("PASS: remaining menu items AI, Donate, Share, Help Center, and Settings verified");

  // A stale notification action must not silently open the first diary entry.
  const notificationActionId = await page.evaluate(async () => {
    const id = 900000000 + (Date.now() % 1000000);
    const now = Date.now();
    const date = new Date(now);
    await window.VDB.Entries.save({
      id,
      date: date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0"),
      created_at: now,
      topic: "QA notification action target",
      text: "Disposable notification action fixture",
      mood: null
    });
    window.__qaNotificationActionBridgeOriginal = window.VedaBridge;
    window.VedaBridge = {
      getLaunchAction: () => JSON.stringify({ action: "detail", id: id + 1 })
    };
    await window.VedaApp.openLaunchAction();
    return {
      id,
      detailVisible: !document.querySelector("#screen-detail").classList.contains("hidden"),
      mainVisible: !document.querySelector("#screen-main").classList.contains("hidden")
    };
  });
  assert.equal(notificationActionId.detailVisible, false,
    "a notification referring to a missing entry must not open the detail screen");
  assert.equal(notificationActionId.mainVisible, true,
    "a stale notification action must leave the user on the current screen");
  await page.evaluate(async id => {
    window.VedaBridge.getLaunchAction = () => JSON.stringify({ action: "detail", id });
    await window.VedaApp.openLaunchAction();
  }, notificationActionId.id);
  await page.locator("#screen-detail").waitFor({ state: "visible", timeout: 10000 });
  assert.equal(await page.locator("#detail-page").getAttribute("data-entry-id"), String(notificationActionId.id),
    "a valid notification action should open the requested diary entry");
  await page.locator("#btn-detail-back").click();
  await page.locator("#screen-main").waitFor({ state: "visible", timeout: 10000 });
  await page.evaluate(async id => {
    await window.VDB.Entries.remove(id);
    if (window.__qaNotificationActionBridgeOriginal === undefined) delete window.VedaBridge;
    else window.VedaBridge = window.__qaNotificationActionBridgeOriginal;
    delete window.__qaNotificationActionBridgeOriginal;
  }, notificationActionId.id);
  console.log("PASS: notification tap routing rejects stale entry IDs and opens valid entries");

  await page.locator("#btn-nav-cal").click();
  await page.waitForFunction(() => {
    const node = document.querySelector("#screen-calendar");
    return node && !node.classList.contains("hidden");
  }, null, { timeout: 10000 });
  await page.waitForTimeout(1200);

  // Encrypted backup: create a disposable PIN lock, export ciphertext, reject
  // a wrong PIN without changing data, then decrypt and restore with the right PIN.
  await page.evaluate(async records => {
    await window.VDB.Entries.clear();
    await window.VDB.Entries.saveMany(records);
    const rows = await window.VDB.Entries.all();
    const row = rows[0];
    await window.VDB.Entries.save({
      ...row,
      blocks: [
        { type: "photo", src: "data:image/png;base64,AAECAwQ=" },
        { type: "voice", src: "data:audio/webm;base64,BwgJCgs=" },
        { type: "drawing", src: "data:image/png;base64,DA0ODw==" }
      ],
      photos: ["data:image/png;base64,AAECAwQ="],
      voice: "data:audio/webm;base64,BwgJCgs="
    });
  }, backupJson.entries);
  await page.evaluate(() => window.VedaApp.openLock());
  await page.locator("#lock-popup").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#lock-pop-pin").fill("4826");
  await page.locator('[data-lock-act="create_next"]').click();
  await page.locator("#lock-pop-pin").fill("4826");
  await page.locator('[data-lock-act="create_done"]').click();
  await page.locator("#lock-pop-custom-question").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#lock-pop-custom-question").fill("Как звали моего первого робота?");
  await page.locator("#lock-pop-answer").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#lock-pop-answer").fill("smoke recovery answer");
  await page.locator('[data-lock-act="create_qa_done"]').click();
  await page.locator("#lock-popup").waitFor({ state: "hidden", timeout: 15000 });
  assert.equal(await page.evaluate(() => window.VDB.CryptoBox.has()), true,
    "PIN setup should enable encrypted storage");
  assert.equal(await page.evaluate(() => window.VDB.Settings.get("lock_question")),
    "Как звали моего первого робота?", "custom recovery question should be persisted");

  // Encrypted diary content must not leave the rich-text HTML field in IndexedDB metadata.
  const encryptedRowsAudit = await page.evaluate(async () => {
    const rows = await window.VDB.Entries.rawAll();
    const sensitive = ["text", "blocks", "topic", "photos", "voice", "html"];
    return rows.map(row => ({
      encrypted: row.enc === 1,
      leakedFields: sensitive.filter(field => Object.prototype.hasOwnProperty.call(row, field))
    }));
  });
  assert.ok(encryptedRowsAudit.length > 0, "encrypted diary should contain the smoke entry");
  assert.ok(encryptedRowsAudit.every(row => row.encrypted && row.leakedFields.length === 0),
    "encrypted records must keep every sensitive field, including html, inside AES-GCM ciphertext");

  // Simulate an older encrypted row that still has plaintext html at top level.
  // The unlock migration must move it into the encrypted payload and preserve its value.
  const legacyHtmlMarker = await page.evaluate(async () => {
    const row = (await window.VDB.Entries.rawAll())[0];
    const opened = await window.VDB.Entries.get(row.id);
    const marker = opened.html || "<p>legacy plaintext migration marker</p>";
    delete opened.html; // previous schema did not include html in its AES-GCM payload
    const crypt = await window.VDB.CryptoBox.get();
    const raw = await window.VDB.CryptoBox.unwrapDek(crypt.wrappers.pin, "4826");
    const key = await window.VDB.CryptoBox.dekKeyFromRaw(raw);
    const legacyRow = await window.VDB.CryptoBox.sealRecord(opened, key);
    legacyRow.html = marker; // reproduce the historical plaintext metadata leak
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("veda_diary");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction("entries", "readwrite");
      tx.objectStore("entries").put(legacyRow);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    db.close();
    return marker;
  });

  // A fresh app session must migrate the legacy field through the actual secret-answer recovery UI.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#lock-overlay").waitFor({ state: "visible", timeout: 15000 });
  await page.locator("#lock-forgot").click();
  await page.locator("#recovery-popup").waitFor({ state: "visible", timeout: 10000 });
  await page.locator('[data-rec-row="question"]').click();
  await page.locator("#rec-input").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#rec-input").fill("smoke recovery answer");
  await page.locator('[data-rec-act="restore"]').click();
  await page.locator("#recovery-popup").waitFor({ state: "visible", timeout: 10000 });
  await page.locator('[data-rec-act="later"]').click();
  await page.locator("#recovery-popup").waitFor({ state: "hidden", timeout: 10000 });
  await page.locator("#lock-overlay").waitFor({ state: "hidden", timeout: 15000 });
  const legacyHtmlAudit = await page.evaluate(async () => {
    const rows = await window.VDB.Entries.rawAll();
    const row = rows[0];
    const opened = await window.VDB.Entries.get(row.id);
    return {
      plaintextHtmlRemains: Object.prototype.hasOwnProperty.call(row, "html"),
      restoredHtml: opened.html
    };
  });
  assert.equal(legacyHtmlAudit.plaintextHtmlRemains, false,
    "secret-answer unlock must migrate legacy html out of plaintext IndexedDB fields");
  assert.equal(legacyHtmlAudit.restoredHtml, legacyHtmlMarker,
    "secret-answer migration must preserve the original rich-text HTML");

  await page.evaluate(() => window.VedaApp.openBackupScreen());
  await page.locator("#backup-popup").waitFor({ state: "visible", timeout: 10000 });
  const [encryptedDownload] = await Promise.all([
    page.waitForEvent("download", { timeout: 10000 }),
    page.locator("#backup-do-export").click()
  ]);
  const encryptedPath = await encryptedDownload.path();
  assert.ok(encryptedPath, "encrypted backup export should produce a file");
  const encryptedText = await readFile(encryptedPath, "utf8");
  const encryptedJson = JSON.parse(encryptedText);
  assert.equal(encryptedJson.kind, "mindlog-backup-encrypted",
    "locked diary export must use encrypted backup format");
  assert.equal(encryptedJson.alg, "AES-GCM-256",
    "encrypted backup must declare AES-GCM-256");
  assert.ok(encryptedJson.wrappers?.pin, "encrypted backup must contain a PIN-wrapped key");
  assert.ok(encryptedJson.ct && encryptedJson.iv, "encrypted backup must contain ciphertext and IV");

  // Model an encrypted backup produced by the pre-fix app: the outer backup
  // envelope is valid, while the entry payload still carries rich-text HTML.
  // Import must seal that HTML again when applied to an already encrypted diary.
  const legacyBackupMarker = "<p>legacy encrypted backup rich-text marker</p>";
  const legacyBackupFixtures = await page.evaluate(async ({ backup, marker }) => {
    const raw = await window.VDB.CryptoBox.unwrapDek(backup.wrappers.pin, "4826");
    const key = await window.VDB.CryptoBox.dekKeyFromRaw(raw);
    const payload = await window.VDB.CryptoBox.decryptJsonWithKey(key, backup.iv, backup.ct);
    payload.entries[0].html = marker;
    const replaceEnc = await window.VDB.CryptoBox.encryptJsonWithKey(key, JSON.stringify(payload));
    const replaceBackup = { ...backup, iv: replaceEnc.iv, ct: replaceEnc.ct };

    const mergePayload = JSON.parse(JSON.stringify(payload));
    mergePayload.entries.push({
      id: 987654321,
      created_at: Date.now() + 1,
      updated_at: Date.now() + 1,
      text: "legacy backup merge entry",
      html: "<p>legacy merge-only HTML marker</p>",
      blocks: [],
      photos: [],
      voice: ""
    });
    const mergeEnc = await window.VDB.CryptoBox.encryptJsonWithKey(key, JSON.stringify(mergePayload));
    const mergeBackup = { ...backup, iv: mergeEnc.iv, ct: mergeEnc.ct };
    return {
      replaceText: JSON.stringify(replaceBackup),
      mergeText: JSON.stringify(mergeBackup)
    };
  }, { backup: encryptedJson, marker: legacyBackupMarker });

  const futureEncrypted = { ...encryptedJson, version: 2 };
  await page.locator("#backup-file").setInputFiles({
    name: "future-encrypted-backup.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(futureEncrypted), "utf8")
  });
  await page.waitForFunction(() => /Версия резервной копии 2 не поддерживается/.test(
    document.querySelector("#backup-status")?.textContent || ""));
  assert.equal(await page.evaluate(() => window.VedaApp.entriesCount()), 1,
    "unknown encrypted backup version must be rejected before decryption without changing entries");

  // Restore the encrypted file in a genuinely fresh browser context: no prior
  // IndexedDB, no local PIN, no CryptoBox state, and no data from the exporting profile.
  const cleanContext = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const cleanPage = await cleanContext.newPage();
  const cleanErrors = [];
  const cleanFailedRequests = [];
  cleanPage.on("pageerror", error => cleanErrors.push(error.message));
  cleanPage.on("response", response => {
    if (response.status() >= 400) cleanFailedRequests.push(`${response.status()} ${response.url()}`);
  });
  try {
    await cleanPage.goto("http://127.0.0.1:4173/?preview=1", { waitUntil: "domcontentloaded" });
    await cleanPage.waitForFunction(() => {
      const node = document.querySelector("#screen-main");
      return node && !node.classList.contains("hidden");
    }, null, { timeout: 20000 });
    assert.equal(await cleanPage.evaluate(() => window.VedaApp.entriesCount()), 0,
      "fresh profile must start with an empty diary");
    assert.equal(await cleanPage.evaluate(() => window.VDB.CryptoBox.has()), false,
      "fresh profile must not have a pre-existing PIN or encrypted storage");
    await cleanPage.evaluate(() => window.VedaApp.openBackupScreen());
    await cleanPage.locator("#backup-popup").waitFor({ state: "visible", timeout: 10000 });
    await cleanPage.locator("#backup-file").setInputFiles({
      name: "fresh-profile-encrypted-backup.json", mimeType: "application/json",
      buffer: Buffer.from(encryptedText, "utf8")
    });
    await cleanPage.locator("#backup-pass").waitFor({ state: "visible", timeout: 10000 });
    await cleanPage.locator("#backup-pass").fill("4826");
    await cleanPage.locator('[data-backup-act="decrypt"]').click();
    await cleanPage.locator('[data-backup-act="replace"]').waitFor({ state: "visible", timeout: 15000 });
    await cleanPage.locator('[data-backup-act="replace"]').click();
    await cleanPage.getByText(/Восстановлено записей:/).waitFor({ state: "visible", timeout: 15000 });
    assert.equal(await cleanPage.evaluate(() => window.VedaApp.entriesCount()), 1,
      "fresh profile should restore the encrypted backup");
    const freshRestored = await cleanPage.evaluate(async () => {
      const rows = await window.VDB.Entries.all();
      return rows[0] || null;
    });
    assert.match(freshRestored?.text || "", /редактирование подтверждено/,
      "fresh-profile restore should preserve entry text");
    assert.deepEqual(freshRestored?.blocks, [
      { type: "photo", src: "data:image/png;base64,AAECAwQ=" },
      { type: "voice", src: "data:audio/webm;base64,BwgJCgs=" },
      { type: "drawing", src: "data:image/png;base64,DA0ODw==" }
    ], "fresh-profile encrypted restore should preserve photo, voice and drawing blocks");
    assert.deepEqual(freshRestored?.photos, ["data:image/png;base64,AAECAwQ="],
      "fresh-profile encrypted restore should preserve photo payloads");
    assert.equal(freshRestored?.voice, "data:audio/webm;base64,BwgJCgs=",
      "fresh-profile encrypted restore should preserve voice payload");
    await cleanPage.locator('[data-backup-act="done"]').click();
    await cleanPage.locator("#backup-popup").waitFor({ state: "hidden", timeout: 10000 });
    await cleanPage.reload({ waitUntil: "domcontentloaded" });
    await cleanPage.waitForFunction(() => {
      const node = document.querySelector("#screen-main");
      return node && !node.classList.contains("hidden");
    }, null, { timeout: 20000 });
    assert.equal(await cleanPage.evaluate(() => window.VedaApp.entriesCount()), 1,
      "fresh-profile restored entry should persist after reload");
    const freshAfterReload = await cleanPage.evaluate(async () => {
      const rows = await window.VDB.Entries.all();
      return rows[0] || null;
    });
    assert.deepEqual(freshAfterReload?.blocks, freshRestored.blocks,
      "media blocks should remain intact after fresh-profile reload");
    assert.deepEqual(cleanFailedRequests, [], "fresh-profile restore should load without failed requests");
    assert.deepEqual(cleanErrors, [], "fresh-profile restore should not throw browser errors");
    console.log("PASS: encrypted backup restored in a fresh profile without prior PIN, including media and reload persistence");
  } finally {
    await cleanContext.close();
  }

  // Observe the actual persisted failure transactions while exercising each credential form.
  await page.evaluate(() => {
    const settings = window.VDB.Settings;
    window.__originalBackupRecordFailure = settings.recordLockAttemptFailure.bind(settings);
    window.__backupFailureResults = [];
    settings.recordLockAttemptFailure = async (...args) => {
      const result = await window.__originalBackupRecordFailure(...args);
      window.__backupFailureResults.push(result);
      return result;
    };
  });
  // Encrypted-backup credential checks share the persisted limiter and reject parallel submits.
  await page.evaluate(() => window.VDB.Settings.clearLockAttempts());
  const tamperedJson = { ...encryptedJson,
    ct: encryptedJson.ct.slice(0, -1) + (encryptedJson.ct.endsWith("A") ? "B" : "A")
  };
  await page.locator("#backup-file").setInputFiles({
    name: "smoke-encrypted-tampered.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(tamperedJson), "utf8")
  });
  await page.locator("#backup-pass").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#backup-pass").fill("4826");
  await page.locator('[data-backup-act="decrypt"]').click();
  await page.waitForFunction(() => /Файл повреждён или ключ не тот/.test(
    document.querySelector("#backup-status")?.textContent || ""));
  assert.equal(await page.evaluate(() => window.VedaApp.entriesCount()), 1,
    "tampered encrypted backup must not change local entries");

  await page.locator("#backup-file").setInputFiles({
    name: "smoke-encrypted.json", mimeType: "application/json",
    buffer: Buffer.from(encryptedText, "utf8")
  });
  await page.locator("#backup-pass").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#backup-pass").fill("0000");
  await page.locator('[data-backup-act="decrypt"]').click();
  await page.waitForFunction(() => /Не подошёл пин\/код/.test(
    document.querySelector("#backup-status")?.textContent || ""));
  await page.waitForTimeout(50); // let backupDecrypt's finally release its in-page gate
  assert.equal(await page.evaluate(() => window.VedaApp.entriesCount()), 1,
    "wrong PIN must not modify encrypted diary entries");
  assert.equal(await page.evaluate(async () =>
    Number(await window.VDB.Settings.get("lock_attempt_failures"))), 1,
    "wrong encrypted-backup PIN must increment the shared lockout counter");

  // The secret answer is an independent recovery route for an encrypted backup.
  await page.locator("#backup-pass").fill("incorrect recovery answer");
  await page.locator('[data-backup-act="decrypt"]').click();
  await page.waitForFunction(() => /Расшифровываем/.test(
    document.querySelector("#backup-status")?.textContent || ""));
  await page.waitForFunction(() => window.__backupFailureResults.length === 2,
    null, { timeout: 10000 });
  assert.equal(await page.evaluate(() => window.__backupFailureResults[1].failures), 2,
    "second wrong encrypted-backup credential must commit the second failure");
  await page.waitForFunction(async () =>
    Number(await window.VDB.Settings.get("lock_attempt_failures")) === 2,
    null, { timeout: 10000 });
  assert.equal(await page.evaluate(() => window.VedaApp.entriesCount()), 1,
    "wrong recovery answer must not modify encrypted diary entries");
  assert.equal(await page.evaluate(async () =>
    Number(await window.VDB.Settings.get("lock_attempt_failures"))), 2,
    "wrong encrypted-backup secret answer must increment the same counter");
  // The transaction observer runs before backupDecrypt finally releases its in-page gate.
  // Wait for the terminal UI state before submitting the next independent credential.
  await page.waitForFunction(() => (document.querySelector("#backup-status")?.textContent || "").includes("Не подошёл пин/код"));

  await page.locator("#backup-pass").fill("ABCD-EFGH-JKLM-NPQR-STUV");
  await page.locator('[data-backup-act="decrypt"]').click();
  await page.waitForFunction(() => /Расшифровываем/.test(
    document.querySelector("#backup-status")?.textContent || ""));
  await page.waitForFunction(() => window.__backupFailureResults.length === 3,
    null, { timeout: 10000 });
  assert.equal(await page.evaluate(() => window.__backupFailureResults[2].failures), 3,
    "wrong legacy recovery code must commit the third shared failure");
  await page.waitForFunction(() => (document.querySelector("#backup-status")?.textContent || "").includes("Не подошёл пин/код"));
  assert.equal(await page.evaluate(async () =>
    Number(await window.VDB.Settings.get("lock_attempt_failures"))), 3,
    "wrong legacy recovery code must leave the shared counter at three");

  await page.evaluate(async () => {
    await window.VDB.Settings.clearLockAttempts();
    for (let i = 0; i < 5; i++) await window.VDB.Settings.recordLockAttemptFailure(Date.now());
  });
  await page.locator("#backup-pass").fill("4826");
  await page.locator('[data-backup-act="decrypt"]').click();
  await page.waitForFunction(() => /Слишком много попыток/.test(
    document.querySelector("#backup-status")?.textContent || ""));
  assert.equal(await page.evaluate(() => window.VDB.Settings.getLockAttemptState().then(s => s.failures)), 5,
    "encrypted-backup decryption must be blocked by the shared cooldown before credential work");

  await page.evaluate(() => window.VDB.Settings.clearLockAttempts());
  // Start a fresh observation window: earlier wrong-credential and cooldown
  // checks also use the wrapped recorder and must not affect this assertion.
  await page.evaluate(() => { window.__backupFailureResults = []; });
  await page.evaluate(() => {
    const cryptoBox = window.VDB.CryptoBox;
    const original = cryptoBox.unwrapDek.bind(cryptoBox);
    let release, entered;
    window.__backupDecryptGate = new Promise(resolve => { release = resolve; });
    window.__backupDecryptEntered = new Promise(resolve => { entered = resolve; });
    window.__releaseBackupDecrypt = release;
    window.__backupUnwrapCalls = 0;
    window.__originalBackupUnwrap = original;
    cryptoBox.unwrapDek = async (...args) => {
      window.__backupUnwrapCalls++;
      if (window.__backupUnwrapCalls === 1) {
        entered();
        await window.__backupDecryptGate;
      }
      return original(...args);
    };
  });
  await page.locator("#backup-pass").fill("0000");
  await page.locator('[data-backup-act="decrypt"]').click();
  await page.evaluate(() => window.__backupDecryptEntered);
  await page.locator('[data-backup-act="decrypt"]').click();
  await page.evaluate(() => window.__releaseBackupDecrypt());
  // Observe the completed limiter transaction, not a transient IndexedDB read
  // while the first decrypt promise and the ignored second submit are settling.
  await page.waitForFunction(() => window.__backupFailureResults.length === 1,
    null, { timeout: 10000 });
  await page.waitForFunction(() => (document.querySelector("#backup-status")?.textContent || "").includes("Не подошёл пин/код"));
  const parallelBackupState = await page.evaluate(async () => ({
    failures: Number(await window.VDB.Settings.get("lock_attempt_failures")),
    observedFailures: window.__backupFailureResults.map(result => result.failures),
    unwrapCalls: window.__backupUnwrapCalls
  }));
  assert.equal(parallelBackupState.observedFailures[0], 1,
    "parallel encrypted-backup submits must commit exactly one failure transaction");
  assert.equal(parallelBackupState.failures, 1,
    "parallel encrypted-backup submits must leave exactly one persisted credential attempt");
  assert.equal(parallelBackupState.unwrapCalls, 3,
    "the second parallel submit must not start another sequence of PIN/answer/code checks");
  await page.evaluate(() => {
    window.VDB.CryptoBox.unwrapDek = window.__originalBackupUnwrap;
    delete window.__originalBackupUnwrap;
  });

  await page.evaluate(() => {
    window.VDB.Settings.recordLockAttemptFailure = window.__originalBackupRecordFailure;
    delete window.__originalBackupRecordFailure;
  });
  await page.evaluate(() => window.VDB.Settings.clearLockAttempts());
  await page.locator("#backup-file").setInputFiles({
    name: "smoke-encrypted-success-race.json", mimeType: "application/json",
    buffer: Buffer.from(encryptedText, "utf8")
  });
  await page.locator("#backup-pass").fill("4826");
  await page.evaluate(() => {
    const settings = window.VDB.Settings;
    window.__originalBackupCompleteSuccess = settings.completeLockAttemptSuccess.bind(settings);
    settings.completeLockAttemptSuccess = async () => ({
      ok: false, failures: 5, until: Date.now() + 30000
    });
  });
  await page.locator('[data-backup-act="decrypt"]').click();
  await page.waitForFunction(() => /Слишком много попыток/.test(
    document.querySelector("#backup-status")?.textContent || ""));
  assert.equal(await page.locator('[data-backup-act="replace"]').count(), 0,
    "a backup credential verified against a stale limiter revision must not bypass a cross-tab cooldown");
  await page.evaluate(() => {
    window.VDB.Settings.completeLockAttemptSuccess = window.__originalBackupCompleteSuccess;
    delete window.__originalBackupCompleteSuccess;
    return window.VDB.Settings.clearLockAttempts();
  });

  await page.locator("#backup-file").setInputFiles({
    name: "legacy-encrypted-answer-backup.json", mimeType: "application/json",
    buffer: Buffer.from(legacyBackupFixtures.replaceText, "utf8")
  });
  await page.locator("#backup-pass").fill("smoke recovery answer");
  await page.locator('[data-backup-act="decrypt"]').click();
  await page.locator('[data-backup-act="replace"]').waitFor({ state: "visible", timeout: 15000 });
  await page.locator('[data-backup-act="replace"]').click();
  await page.getByText(/Восстановлено записей:/).waitFor({ state: "visible", timeout: 15000 });
  assert.equal(await page.evaluate(() => window.VedaApp.entriesCount()), 1,
    "correct secret answer should decrypt and replace from a legacy encrypted backup");
  const restoredByAnswer = await page.evaluate(async () => {
    const raw = (await window.VDB.Entries.rawAll())[0];
    const opened = await window.VDB.Entries.get(raw.id);
    return {
      text: opened?.text || "",
      html: opened?.html || "",
      plaintextFields: ["text", "blocks", "topic", "photos", "voice", "html"]
        .filter(field => Object.prototype.hasOwnProperty.call(raw, field))
    };
  });
  assert.match(restoredByAnswer.text, /редактирование подтверждено/,
    "secret-answer restore should preserve the encrypted entry content");
  assert.equal(restoredByAnswer.html, legacyBackupMarker,
    "legacy encrypted backup replace should preserve rich-text HTML");
  assert.deepEqual(restoredByAnswer.plaintextFields, [],
    "legacy encrypted backup replace must re-encrypt all sensitive fields in IndexedDB");

  // Merge a second legacy encrypted backup containing one new record. The existing
  // record is skipped by ID; the imported record must also be stored under AES-GCM.
  await page.locator('[data-backup-act="done"]').click();
  await page.locator("#backup-popup").waitFor({ state: "hidden", timeout: 10000 });
  await page.evaluate(() => window.VedaApp.openBackupScreen());
  await page.locator("#backup-popup").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#backup-file").setInputFiles({
    name: "legacy-encrypted-merge-backup.json", mimeType: "application/json",
    buffer: Buffer.from(legacyBackupFixtures.mergeText, "utf8")
  });
  await page.locator("#backup-pass").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#backup-pass").fill("smoke recovery answer");
  await page.locator('[data-backup-act="decrypt"]').click();
  await page.locator('[data-backup-act="merge"]').waitFor({ state: "visible", timeout: 15000 });
  await page.locator('[data-backup-act="merge"]').click();
  await page.getByText(/Добавлено записей:/).waitFor({ state: "visible", timeout: 15000 });
  const mergedLegacyAudit = await page.evaluate(async () => {
    const raw = await window.VDB.Entries.rawAll();
    const opened = await window.VDB.Entries.all();
    return {
      count: raw.length,
      leaked: raw.flatMap(row => ["text", "blocks", "topic", "photos", "voice", "html"]
        .filter(field => Object.prototype.hasOwnProperty.call(row, field))),
      html: opened.find(row => Number(row.id) === 987654321)?.html || ""
    };
  });
  assert.equal(mergedLegacyAudit.count, 2,
    "legacy encrypted backup merge should add the new record and retain the existing one");
  assert.deepEqual(mergedLegacyAudit.leaked, [],
    "legacy encrypted backup merge must not leave sensitive fields in plaintext IndexedDB metadata");
  assert.equal(mergedLegacyAudit.html, "<p>legacy merge-only HTML marker</p>",
    "legacy encrypted backup merge should preserve the imported rich-text HTML");
  await page.locator('[data-backup-act="done"]').click();
  await page.locator("#backup-popup").waitFor({ state: "hidden", timeout: 10000 });

  // Re-open the same encrypted backup to separately verify the PIN path.
  await page.evaluate(() => window.VedaApp.openBackupScreen());
  await page.locator("#backup-popup").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#backup-file").setInputFiles({
    name: "smoke-encrypted-pin.json", mimeType: "application/json",
    buffer: Buffer.from(encryptedText, "utf8")
  });
  await page.locator("#backup-pass").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#backup-pass").fill("4826");
  await page.locator('[data-backup-act="decrypt"]').click();
  await page.locator('[data-backup-act="replace"]').waitFor({ state: "visible", timeout: 15000 });
  await page.evaluate(() => window.VDB.Entries.clear());
  assert.equal(await page.evaluate(() => window.VedaApp.entriesCount()), 0,
    "encrypted restore test database should be empty before applying decrypted data");
  await page.locator('[data-backup-act="replace"]').click();
  await page.getByText(/Восстановлено записей:/).waitFor({ state: "visible", timeout: 15000 });
  assert.equal(await page.evaluate(() => window.VedaApp.entriesCount()), 1,
    "correct PIN should decrypt and restore the backup");
  const restoredEncryptedText = await page.evaluate(async () => {
    const rows = await window.VDB.Entries.all();
    return rows[0]?.text || "";
  });
  assert.match(restoredEncryptedText, /редактирование подтверждено/,
    "encrypted restore should preserve the original entry content");
  await page.locator('[data-backup-act="done"]').click();
  await page.locator("#backup-popup").waitFor({ state: "hidden", timeout: 10000 });

  // Verify the actual lock screen across a cold page reload: wrong PIN is
  // rejected, the correct PIN unlocks the encrypted diary and preserves data.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#lock-overlay").waitFor({ state: "visible", timeout: 20000 });
  await page.locator("#lock-pin").fill("0000");
  await page.locator("#lock-submit").click();
  await page.locator("#lock-error").waitFor({ state: "visible", timeout: 15000 });
  assert.equal(await page.locator("#lock-overlay").evaluate(el => !el.classList.contains("hidden")), true,
    "wrong PIN must keep the diary locked");
  await page.locator("#lock-pin").fill("4826");
  await page.locator("#lock-submit").click();
  await page.locator("#lock-overlay").waitFor({ state: "hidden", timeout: 15000 });
  await page.waitForFunction(() => {
    const node = document.querySelector("#screen-main");
    return node && !node.classList.contains("hidden");
  }, null, { timeout: 15000 });
  await page.evaluate(id => window.VedaApp.openEditor(id), entryId);
  await page.waitForFunction(() => {
    const node = document.querySelector("#screen-editor");
    return node && !node.classList.contains("hidden");
  }, null, { timeout: 10000 });
  assert.match(await page.locator("#entry-editor").innerText(), /редактирование подтверждено/,
    "correct PIN must unlock and preserve encrypted entry content");

  // Rotate the PIN through the actual lock-manager flow. The DEK and records
  // must remain unchanged, while the old PIN wrapper must stop working.
  await page.evaluate(() => window.VedaApp.openLock());
  await page.locator("#lock-popup").waitFor({ state: "visible", timeout: 10000 });
  await page.locator('#lock-pop-actions [data-lock-act="change"]').click();
  await page.locator("#lock-pop-pin").fill("4826");
  await page.locator('#lock-pop-actions [data-lock-act="change_cur"]').click();
  await page.locator('#lock-pop-actions [data-lock-act="change_next"]').waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#lock-pop-pin").fill("7391");
  await page.locator('#lock-pop-actions [data-lock-act="change_next"]').click();
  await page.locator('#lock-pop-actions [data-lock-act="change_done"]').waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#lock-pop-pin").fill("7391");
  await page.locator('#lock-pop-actions [data-lock-act="change_done"]').click();
  await page.locator("#lock-pop-answer").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#lock-pop-answer").fill("smoke recovery answer");
  await page.locator('#lock-pop-actions [data-lock-act="change_qa_done"]').click();
  await page.locator("#lock-popup").waitFor({ state: "hidden", timeout: 15000 });
  const rotatedPinAudit = await page.evaluate(async () => {
    const crypt = await window.VDB.CryptoBox.get();
    const oldRaw = await window.VDB.CryptoBox.unwrapDek(crypt.wrappers.pin, "4826");
    const newRaw = await window.VDB.CryptoBox.unwrapDek(crypt.wrappers.pin, "7391");
    const rows = await window.VDB.Entries.rawAll();
    const opened = await window.VDB.Entries.all();
    return {
      oldPinRejected: oldRaw === null,
      newPinAccepted: !!newRaw && await window.VDB.CryptoBox.checkKey(
        await window.VDB.CryptoBox.dekKeyFromRaw(newRaw), crypt.keycheck),
      rowCount: rows.length,
      leaked: rows.flatMap(row => ["text", "blocks", "topic", "photos", "voice", "html"]
        .filter(field => Object.prototype.hasOwnProperty.call(row, field))),
      contentPreserved: opened.some(row => /редактирование подтверждено/.test(row.text || ""))
    };
  });
  assert.equal(rotatedPinAudit.oldPinRejected, true,
    "PIN rotation must invalidate the previous PIN wrapper");
  assert.equal(rotatedPinAudit.newPinAccepted, true,
    "PIN rotation must create a working new PIN wrapper for the unchanged DEK");
  assert.ok(rotatedPinAudit.rowCount > 0 && rotatedPinAudit.contentPreserved,
    "PIN rotation must preserve encrypted diary records");
  assert.deepEqual(rotatedPinAudit.leaked, [],
    "PIN rotation must not expose sensitive fields in IndexedDB metadata");

  // A cold start must reject the old PIN and accept the new one.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#lock-overlay").waitFor({ state: "visible", timeout: 20000 });
  await page.locator("#lock-pin").fill("4826");
  await page.locator("#lock-submit").click();
  await page.locator("#lock-error").waitFor({ state: "visible", timeout: 15000 });
  assert.equal(await page.locator("#lock-overlay").evaluate(el => !el.classList.contains("hidden")), true,
    "old PIN must not unlock after PIN rotation");
  await page.locator("#lock-pin").fill("7391");
  await page.locator("#lock-submit").click();
  await page.locator("#lock-overlay").waitFor({ state: "hidden", timeout: 15000 });

  // Recreate a genuine v0.52 direct-key record set, then cold-start. The next
  // successful PIN unlock must atomically migrate records and lock metadata to v0.53 DEK wrapping.
  const directFixture = await page.evaluate(async () => {
    const crypt = await window.VDB.CryptoBox.get();
    const raw = await window.VDB.CryptoBox.unwrapDek(crypt.wrappers.pin, "7391");
    const oldKey = await window.VDB.CryptoBox.dekKeyFromRaw(raw);
    const saltBytes = crypto.getRandomValues(new Uint8Array(16));
    const salt = btoa(String.fromCharCode(...saltBytes));
    const iterations = window.VDB.CryptoBox.PBKDF2_ITERATIONS;
    const directKey = await window.VDB.CryptoBox.deriveKey("7391", salt, iterations);
    const records = await window.VDB.Entries.buildRekeyed(oldKey, directKey);
    const directCrypt = {
      v: 1, alg: "AES-GCM-256", kdf: "PBKDF2-SHA256",
      iterations, salt, keycheck: await window.VDB.CryptoBox.makeKeycheck(directKey)
    };
    await window.VDB.Entries.commit(records, [["lock_crypto", directCrypt]]);
    return { count: records.length };
  });
  assert.ok(directFixture.count > 0, "legacy direct-key fixture must contain encrypted entries");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#lock-overlay").waitFor({ state: "visible", timeout: 20000 });
  await page.locator("#lock-pin").fill("7391");
  await page.locator("#lock-submit").click();
  await page.locator("#lock-overlay").waitFor({ state: "hidden", timeout: 15000 });
  const directUpgradeAudit = await page.evaluate(async () => {
    const crypt = await window.VDB.CryptoBox.get();
    const rows = await window.VDB.Entries.rawAll();
    const opened = await window.VDB.Entries.all();
    const raw = crypt?.wrappers?.pin
      ? await window.VDB.CryptoBox.unwrapDek(crypt.wrappers.pin, "7391") : null;
    return {
      scheme: window.VDB.CryptoBox.scheme(crypt),
      pinWrapperWorks: !!raw && await window.VDB.CryptoBox.checkKey(
        await window.VDB.CryptoBox.dekKeyFromRaw(raw), crypt.keycheck),
      rowCount: rows.length,
      leaked: rows.flatMap(row => ["text", "blocks", "topic", "photos", "voice", "html"]
        .filter(field => Object.prototype.hasOwnProperty.call(row, field))),
      contentPreserved: opened.some(row => /редактирование подтверждено/.test(row.text || ""))
    };
  });
  assert.equal(directUpgradeAudit.scheme, "wrap",
    "legacy direct-key unlock must upgrade lock metadata to the DEK wrapper scheme");
  assert.equal(directUpgradeAudit.pinWrapperWorks, true,
    "legacy direct-key migration must preserve PIN access");
  assert.ok(directUpgradeAudit.rowCount > 0 && directUpgradeAudit.contentPreserved,
    "legacy direct-key migration must preserve diary contents");
  assert.deepEqual(directUpgradeAudit.leaked, [],
    "legacy direct-key migration must keep sensitive fields encrypted");

  // Biometry is deliberately session-only: it may approve an already-derived key,
  // but must never bypass PIN/key derivation after a cold start.
  await page.addInitScript(() => {
    window.VedaBridge = {
      requestBiometry: (_title, _description, callbackId) => {
        window.__qaBiometryCalls = (window.__qaBiometryCalls || 0) + 1;
        if (typeof window.__vedaBioCb === "function") window.__vedaBioCb(callbackId, true);
      }
    };
  });
  await page.evaluate(() => window.VDB.LockBox.setBiometry(true));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#lock-overlay").waitFor({ state: "visible", timeout: 20000 });
  await page.waitForTimeout(100);
  assert.equal(await page.locator("#lock-bio").evaluate(el => el.classList.contains("hidden")), true,
    "biometry must not be offered as a cold-start unlock without a key in memory");
  assert.equal(await page.evaluate(() => window.__qaBiometryCalls || 0), 0,
    "cold-start lock must not invoke the biometric bridge before PIN derivation");
  await page.locator("#lock-pin").fill("7391");
  await page.locator("#lock-submit").click();
  await page.locator("#lock-overlay").waitFor({ state: "hidden", timeout: 15000 });
  await page.evaluate(() => {
    document.querySelector("#lock-overlay").classList.remove("hidden");
    document.querySelector("#lock-bio").classList.remove("hidden");
  });
  await page.locator("#lock-bio").click();
  await page.locator("#lock-overlay").waitFor({ state: "hidden", timeout: 10000 });
  assert.equal(await page.evaluate(() => window.__qaBiometryCalls || 0), 1,
    "biometry should approve the current session after the PIN has derived the encryption key");

  // Disabling protection must reject a wrong PIN without changing storage, then
  // decrypt records and remove every lock credential atomically after the right PIN.
  await page.evaluate(() => window.VedaApp.openLock());
  await page.locator("#lock-popup").waitFor({ state: "visible", timeout: 10000 });
  await page.locator('#lock-popup [data-lock-act="disable"]').click();
  await page.locator("#lock-pop-pin").fill("0000");
  await page.locator('#lock-popup [data-lock-act="disable_do"]').click();
  await page.locator("#lock-pop-err").waitFor({ state: "visible", timeout: 10000 });
  assert.equal(await page.evaluate(() => window.VDB.CryptoBox.has()), true,
    "wrong PIN must not disable encryption");
  await page.locator("#lock-pop-pin").fill("7391");
  await page.locator('#lock-popup [data-lock-act="disable_do"]').click();
  await page.locator("#lock-popup").waitFor({ state: "hidden", timeout: 15000 });
  const disabledLockAudit = await page.evaluate(async () => {
    const rows = await window.VDB.Entries.rawAll();
    const opened = await window.VDB.Entries.all();
    return {
      crypto: await window.VDB.CryptoBox.has(),
      pin: await window.VDB.LockBox.getPin(),
      biometry: await window.VDB.LockBox.biometryOn(),
      rowCount: rows.length,
      plaintextRows: rows.every(row => !row.enc &&
        ["text", "blocks", "topic", "photos", "voice", "html"].some(field =>
          Object.prototype.hasOwnProperty.call(row, field))),
      contentPreserved: opened.some(row => /редактирование подтверждено/.test(row.text || ""))
    };
  });
  assert.equal(disabledLockAudit.crypto, false,
    "disabling protection must remove the encryption metadata");
  assert.equal(disabledLockAudit.pin, null,
    "disabling protection must remove the stored PIN verifier");
  assert.equal(disabledLockAudit.biometry, false,
    "disabling protection must remove the biometric setting");
  assert.ok(disabledLockAudit.rowCount > 0 && disabledLockAudit.plaintextRows &&
    disabledLockAudit.contentPreserved,
    "disabling protection must decrypt and preserve every diary record");


  // A local placeholder must never grant paid PRO without a confirmed order.
  await page.evaluate(() => window.MindLogContent.openPro());
  await page.locator("#pro-overlay").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#pro-have-code").click();
  await page.locator("#pro-code-overlay").waitFor({ state: "visible", timeout: 10000 });
  assert.ok(await page.locator("#pro-code-overlay").evaluate(el => Number(getComputedStyle(el).zIndex) > 3200),
    "promo code modal must be visible above PRO after tapping Have a code");
  await page.locator("#pro-code-cancel").click();
  await page.locator("#pro-code-overlay").waitFor({ state: "hidden", timeout: 10000 });
  await page.evaluate(() => window.MindLogContent.proBillPurchase("forever"));
  const proAfterUnconfirmedPurchase = await page.evaluate(() => window.MindLogContent.proState().pro);
  assert.equal(proAfterUnconfirmedPurchase, false,
    "an unconfirmed purchase must not unlock PRO");
  await page.getByText(/Оплата внутри приложения пока не подключена/).waitFor({ state: "visible", timeout: 10000 });
  assert.match(await page.locator("#pro-body").innerText(), /Оплата внутри приложения пока не подключена/,
    "the PRO screen should explain the real bot/code purchase path");
  assert.doesNotMatch(await page.locator("#pro-body").innerText(), /Подписка продлевается автоматически.*RuStore/,
    "the PRO screen must not promise unavailable RuStore billing");

  // A legacy local receipt from the old fake checkout must not restore paid PRO.
  await page.evaluate(async () => {
    const future = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    await window.VDB.Settings.set("pro", false);
    await window.VDB.Settings.set("pro_until", future);
    await window.VDB.Settings.set("pro_plan", "annual");
    await window.VDB.Settings.set("pro_trial", false);
    await window.VDB.Settings.set("pro_trial_start", "");
    await window.VDB.Settings.set("pro_forever", true);
    await window.VDB.Settings.set("pro_receipt", {
      plan: "forever", until: null, forever: true, trial: false, trialStart: null
    });
    await window.VDB.Settings.del("pro_source");
    await window.VDB.Settings.del("pro_code_server_ok");
  });
  await page.evaluate(() => window.MindLogContent.proRestore());
  assert.equal(await page.evaluate(() => window.MindLogContent.proState().pro), false,
    "legacy local fake-purchase receipt must not restore PRO");

  // A valid trial receipt remains recoverable without a payment source.
  await page.evaluate(async () => {
    const today = new Date().toISOString().slice(0, 10);
    const future = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    await window.VDB.Settings.set("pro", false);
    await window.VDB.Settings.set("pro_until", future);
    await window.VDB.Settings.set("pro_plan", "annual");
    await window.VDB.Settings.set("pro_trial", true);
    await window.VDB.Settings.set("pro_trial_start", today);
    await window.VDB.Settings.set("pro_forever", false);
    await window.VDB.Settings.set("pro_receipt", {
      plan: "annual", until: future, forever: false, trial: true, trialStart: today
    });
    await window.VDB.Settings.del("pro_source");
  });
  await page.evaluate(() => window.MindLogContent.proRestore());
  assert.equal(await page.evaluate(() => {
    const state = window.MindLogContent.proState();
    return state.pro && state.trial;
  }), true, "valid trial receipt should still restore");

  // Server-confirmed code entitlements remain recoverable.
  await page.evaluate(async () => {
    const future = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    await window.VDB.Settings.set("pro", false);
    await window.VDB.Settings.set("pro_until", future);
    await window.VDB.Settings.set("pro_plan", "annual");
    await window.VDB.Settings.set("pro_trial", false);
    await window.VDB.Settings.set("pro_trial_start", "");
    await window.VDB.Settings.set("pro_forever", false);
    await window.VDB.Settings.set("pro_receipt", {
      plan: "annual", until: future, forever: false, trial: false, trialStart: null
    });
    await window.VDB.Settings.set("pro_source", "code");
    await window.VDB.Settings.set("pro_code_server_ok", true);
  });
  await page.evaluate(() => window.MindLogContent.proRestore());
  assert.equal(await page.evaluate(() => window.MindLogContent.proState().pro), true,
    "server-confirmed code receipt should restore PRO");

  // The hidden developer toggle is memory-only and must not persist a paid entitlement.
  await page.evaluate(() => window.MindLogContent.setPro(false, { silent: true }));
  await page.evaluate(() => window.MindLogContent.proDemoToggle());
  assert.equal(await page.evaluate(() => window.MindLogContent.proState().pro), true,
    "developer toggle should enable a temporary visual preview");
  assert.equal(await page.evaluate(() => window.VDB.Settings.get("pro")), false,
    "developer toggle must not persist a PRO entitlement");
  await page.evaluate(() => window.MindLogContent.proDemoToggle());
  await page.evaluate(async () => {
    for (const key of ["pro", "pro_until", "pro_plan", "pro_trial", "pro_trial_start",
      "pro_forever", "pro_autorenew", "pro_receipt", "pro_source", "pro_code_at",
      "pro_code_server_ok", "pro_end"]) await window.VDB.Settings.del(key);
  });

  // Startup migration must also reject the legacy local fake-purchase flag.
  await page.evaluate(async () => {
    const future = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    await window.VDB.Settings.set("pro", true);
    await window.VDB.Settings.set("pro_until", future);
    await window.VDB.Settings.set("pro_plan", "forever");
    await window.VDB.Settings.set("pro_trial", false);
    await window.VDB.Settings.set("pro_trial_start", "");
    await window.VDB.Settings.set("pro_forever", true);
    await window.VDB.Settings.set("pro_receipt", {
      plan: "forever", until: null, forever: true, trial: false, trialStart: null
    });
    await window.VDB.Settings.del("pro_source");
    await window.VDB.Settings.del("pro_code_server_ok");
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__mindlogContentReady === true, null, { timeout: 20000 });
  await page.waitForFunction(() => {
    const node = document.querySelector("#screen-main");
    return node && !node.classList.contains("hidden");
  }, null, { timeout: 10000 });
  assert.equal(await page.evaluate(() => window.MindLogContent.proState().pro), false,
    "app startup must reject a legacy local fake-purchase flag");

  // A valid trial remains active on startup after the migration guard.
  await page.evaluate(async () => {
    const today = new Date().toISOString().slice(0, 10);
    const future = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    await window.VDB.Settings.set("pro", true);
    await window.VDB.Settings.set("pro_until", future);
    await window.VDB.Settings.set("pro_plan", "annual");
    await window.VDB.Settings.set("pro_trial", true);
    await window.VDB.Settings.set("pro_trial_start", today);
    await window.VDB.Settings.set("pro_forever", false);
    await window.VDB.Settings.set("pro_receipt", {
      plan: "annual", until: future, forever: false, trial: true, trialStart: today
    });
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__mindlogContentReady === true, null, { timeout: 20000 });
  await page.waitForFunction(() => {
    const node = document.querySelector("#screen-main");
    return node && !node.classList.contains("hidden");
  }, null, { timeout: 10000 });
  assert.equal(await page.evaluate(() => {
    const state = window.MindLogContent.proState();
    return state.pro && state.trial;
  }), true, "valid trial must remain active on app startup");
  await page.evaluate(() => window.MindLogContent.setPro(false, { silent: true }));

  // Question of the day: stable per date, local catalog, six categories and persistent favorites.
  const questionChecks = await page.evaluate(async () => {
    const q = window.VedaApp.questionOfDay();
    const same = JSON.stringify(q) === JSON.stringify(window.VedaApp.questionOfDay(window.VedaApp.quoteDayKey()));
    const categories = Object.keys(window.VedaApp.questionCategories());
    const on = await window.VedaApp.questionToggleFav(q.id);
    const stored = window.VedaApp.questionFavorites().includes(q.id);
    const off = await window.VedaApp.questionToggleFav(q.id);
    await window.VedaApp.openQuestionScreen();
    return { q, same, categories, count: window.VedaApp.questionCount(), on, stored, off, screen: window.VedaApp.questionScreenState() };
  });
  assert.equal(questionChecks.same, true, "daily question should remain stable for the same local date");
  assert.equal(questionChecks.count, 36, "local question catalog should contain 36 original prompts");
  assert.equal(questionChecks.categories.length, 6, "question catalog should cover six categories");
  assert.equal(questionChecks.on, true, "question should be added to favorites");
  assert.equal(questionChecks.stored, true, "favorite question should persist in IndexedDB settings");
  assert.equal(questionChecks.off, false, "question should be removable from favorites");
  assert.equal(questionChecks.screen.visible, true, "question screen should open");
  assert.equal(questionChecks.screen.text, questionChecks.q.text, "question screen should show today's question");
  await page.locator('[data-question-category="goals"]').click();
  assert.equal(await page.locator(".question-library-row").count(), 6,
    "category filter should show only questions from the selected category");
  await page.locator('[data-question-category="all"]').click();
  assert.equal(await page.locator(".question-library-row").count(), 36,
    "all category should show the complete local question catalog");
  await page.locator("#question-template-answer").click();
  await page.waitForFunction(() => {
    const node = document.querySelector("#screen-editor");
    return node && !node.classList.contains("hidden");
  }, null, { timeout: 10000 });
  const templateAnswerText = await page.locator("#entry-editor").innerText();
  assert.match(templateAnswerText, new RegExp(questionChecks.q.text),
    "template answer action should include the selected daily question");
  assert.ok(templateAnswerText.length > questionChecks.q.text.length + 20,
    "template answer action should include the mapped existing template prompts");
  assert.match(await page.locator("#topic-input").inputValue(), /^Вопрос дня · /,
    "template answer should retain a descriptive entry topic");

  // Exercise the native auto-backup bridge contract with an isolated fake bridge.
  // This verifies that backup_last_at changes only after an explicit native success
  // callback; it does not claim to validate the actual Android implementation.
  const autoBackupSuccess = await page.evaluate(async () => {
    await window.VDB.Settings.set("backup_auto", true);
    await window.VDB.Settings.set("backup_auto_freq", 1);
    await window.VDB.Settings.set("backup_last_at", 0);
    window.__autoBackupCapture = null;
    window.VedaBridge = {
      exportBackupFile(name, text) {
        window.__autoBackupCapture = { name, text };
        setTimeout(() => window.__vedaExportCb?.(true), 0);
      }
    };
    const ok = await window.VedaApp.autoBackupMaybe();
    return {
      ok,
      lastAt: await window.VDB.Settings.get("backup_last_at"),
      capture: window.__autoBackupCapture
    };
  });
  assert.equal(autoBackupSuccess.ok, true, "native success callback should complete auto-backup");
  assert.ok(Number(autoBackupSuccess.lastAt) > 0,
    "backup_last_at should update after native success callback");
  assert.match(autoBackupSuccess.capture?.name || "", /\.json$/,
    "native bridge should receive a JSON backup filename");
  const autoBackupPayload = JSON.parse(autoBackupSuccess.capture.text);
  assert.ok(Array.isArray(autoBackupPayload.entries),
    "native bridge should receive a valid backup payload");

  const autoBackupFailure = await page.evaluate(async () => {
    await window.VDB.Settings.set("backup_last_at", 0);
    window.VedaBridge = {
      exportBackupFile() {
        setTimeout(() => window.__vedaExportCb?.(false), 0);
      }
    };
    const ok = await window.VedaApp.autoBackupMaybe();
    const lastAt = await window.VDB.Settings.get("backup_last_at");
    delete window.VedaBridge;
    return { ok, lastAt };
  });
  assert.equal(autoBackupFailure.ok, false, "native failure callback should fail auto-backup");
  assert.equal(Number(autoBackupFailure.lastAt), 0,
    "backup_last_at must remain unchanged when native save is not confirmed");
  await page.locator("#btn-editor-back").click();
  await page.locator("#screen-main").waitFor({ state: "visible", timeout: 10000 });

  // Achievements: lock and successful backup facts must use real settings,
  // and a granted achievement must remain granted after source data changes.
  const achievementState = await page.evaluate(async () => {
    const old = {
      lockCrypto: await window.VDB.Settings.get("lock_crypto"),
      lockPin: await window.VDB.Settings.get("lock_pin"),
      backupLastAt: await window.VDB.Settings.get("backup_last_at"),
      factsShare: await window.VDB.Settings.get("facts_share"),
      factsTheme: await window.VDB.Settings.get("facts_theme"),
      factsTemplates: await window.VDB.Settings.get("facts_templates"),
      factsAi: await window.VDB.Settings.get("facts_ai"),
      achNotified: await window.VDB.Settings.get("ach_notified"),
      unlocked: await window.VDB.Settings.get("achievements_unlocked"),
      bridge: window.VedaBridge || null
    };
    await window.VDB.Entries.clear();
    const today = new Date();
    const date = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0");
    await window.VDB.Entries.save({
      date, created_at: Date.now(), topic: "QA media counters", text: "Disposable media fixture",
      mood: null,
      voice: "legacy voice field",
      photos: Array.from({ length: 5 }, (_, i) => "legacy-photo-" + i),
      blocks: [
        ...Array.from({ length: 10 }, () => ({ type: "voice", src: "data:audio/wav;base64," })),
        ...Array.from({ length: 5 }, () => ({ type: "photo", src: "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=" }))
      ]
    });
    // Save disposable records before enabling the lock fixture: locked writes are rejected.
    await window.VDB.Settings.set("lock_crypto", { qa: true });
    await window.VDB.Settings.set("backup_last_at", Date.now());
    await window.VDB.Settings.set("facts_share", 0);
    await window.VDB.Settings.set("facts_theme", 0);
    await window.VDB.Settings.set("facts_templates", 0);
    await window.VDB.Settings.set("facts_ai", 0);
    await window.VDB.Settings.set("achievements_unlocked", []);
    return old;
  });
  await page.locator("#btn-burger").click();
  await page.locator("#drawer-overlay").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#dr-achieve").click();
  await page.locator("#drawer-overlay").waitFor({ state: "hidden", timeout: 10000 });
  await page.locator("#screen-achieve").waitFor({ state: "visible", timeout: 10000 });
  assert.equal(await page.locator('.ach-card.active[data-id="8"]').count(), 1,
    "configured lock should unlock achievement 8");
  assert.equal(await page.locator('.ach-card.active[data-id="9"]').count(), 1,
    "confirmed backup timestamp should unlock achievement 9");
  assert.equal(await page.locator('.ach-card.active[data-id="14"]').count(), 1,
    "ten voice blocks should count as ten voice notes even when the entry has no mood and a legacy voice field");
  assert.equal(await page.locator('.ach-card.active[data-id="15"]').count(), 0,
    "legacy photo array and photo blocks must not double-count the same five photos");
  assert.equal(await page.locator("#achieve-next").getAttribute("data-id"), "15",
    "the closest incomplete achievement should be highlighted");
  assert.equal(await page.locator("#achieve-next-count").innerText(), "5 / 10",
    "next achievement should show its current progress and target");
  assert.equal(await page.locator('.ach-card[data-id="15"] .ach-card-progress span').innerText(), "5 / 10",
    "each locked achievement card should show its own progress");
  const persistedUnlocks = await page.evaluate(async () => {
    await window.VDB.Settings.set("lock_crypto", null);
    await window.VDB.Settings.set("backup_last_at", 0);
    return window.VDB.Settings.get("achievements_unlocked");
  });
  assert.ok(Array.isArray(persistedUnlocks) && persistedUnlocks.includes(8) && persistedUnlocks.includes(9),
    "earned achievements should remain stored after source facts change");
  assert.ok(persistedUnlocks.includes(14),
    "voice-note achievement should be persisted after reaching its threshold");
  const shareNotification = await page.evaluate(async () => {
    await window.VDB.Settings.set("facts_share", 2);
    // Keep only #10 (app recommendation) and #14 (voice notes) eligible:
    // this verifies that multiple simultaneous unlocks are all delivered.
    await window.VDB.Settings.set("ach_notified", Array.from({ length: 15 }, (_, i) => i + 1).filter((id) => id !== 10 && id !== 14));
    window.__qaAchievementNotifications = [];
    window.VedaBridge = {
      shareText: () => true,
      notifyAchievement: (name) => window.__qaAchievementNotifications.push(name)
    };
    const genericShared = await window.VedaShare.text("QA private diary text", "QA diary");
    const genericCount = await window.VDB.Settings.get("facts_share");
    const appShared = await window.VedaShare.app();
    return {
      genericShared, genericCount, appShared,
      count: await window.VDB.Settings.get("facts_share"),
      notices: window.__qaAchievementNotifications
    };
  });
  assert.equal(shareNotification.genericShared, true, "generic text share should complete");
  assert.equal(shareNotification.genericCount, 2,
    "sharing diary/AI/quote text must not count as recommending the app");
  assert.equal(shareNotification.appShared, true, "app recommendation share should complete");
  assert.equal(shareNotification.count, 3, "only a successful app recommendation should increment the achievement counter");
  assert.ok(shareNotification.notices.includes("Щедрый дающий"),
    "reaching the share threshold should notify even when other achievements unlock in the same action");
  assert.ok(shareNotification.notices.includes("Голос души") &&
    shareNotification.notices.includes("Щедрый дающий"),
    "both voice and share achievements should be notified when they unlock in the same action");
  assert.ok(shareNotification.notices.length >= 2,
    "the native bridge should receive each newly earned achievement notification");
  await page.evaluate(async (old) => {
    await window.VDB.Entries.clear();
    await window.VDB.Settings.set("lock_crypto", old.lockCrypto);
    await window.VDB.Settings.set("lock_pin", old.lockPin);
    await window.VDB.Settings.set("backup_last_at", old.backupLastAt);
    await window.VDB.Settings.set("facts_share", old.factsShare);
    await window.VDB.Settings.set("facts_theme", old.factsTheme);
    await window.VDB.Settings.set("facts_templates", old.factsTemplates);
    await window.VDB.Settings.set("facts_ai", old.factsAi);
    await window.VDB.Settings.set("ach_notified", old.achNotified);
    await window.VDB.Settings.set("achievements_unlocked", old.unlocked);
    if (old.bridge) window.VedaBridge = old.bridge;
    else delete window.VedaBridge;
    delete window.__qaAchievementNotifications;
  }, achievementState);

  // Opening the achievement screen with no qualifying data must not
  // grant anything by itself.
  const emptyAchievementState = await page.evaluate(async () => {
    const keys = ["lock_crypto", "lock_pin", "facts_lock", "backup_last_at",
      "facts_export", "facts_share", "facts_theme", "facts_templates", "facts_ai",
      "achievements_unlocked", "ach_notified"];
    const old = {
      entries: await window.VDB.Entries.all(),
      settings: Object.fromEntries(await Promise.all(keys.map(async key =>
        [key, await window.VDB.Settings.get(key)])))
    };
    await window.VDB.Entries.clear();
    for (const key of keys) {
      if (key === "achievements_unlocked" || key === "ach_notified") await window.VDB.Settings.set(key, []);
      else if (key === "backup_last_at" || key === "facts_export" || key === "facts_share" ||
          key === "facts_theme" || key === "facts_templates" || key === "facts_ai") await window.VDB.Settings.set(key, 0);
      else await window.VDB.Settings.set(key, null);
    }
    await window.VedaApp.openAchievementsScreen();
    const result = {
      unlocked: await window.VDB.Settings.get("achievements_unlocked"),
      activeCards: document.querySelectorAll("#achieve-grid .ach-card.active").length
    };
    await window.VDB.Entries.clear();
    await window.VDB.Entries.saveMany(old.entries);
    for (const key of keys) await window.VDB.Settings.set(key, old.settings[key]);
    return result;
  });
  assert.deepEqual(emptyAchievementState.unlocked, [],
    "opening the achievement screen without qualifying facts must not unlock achievements");
  assert.equal(emptyAchievementState.activeCards, 0,
    "no achievement card should become active from screen opening alone");

  // Invalid calendar dates must never inflate unique diary days or unlock
  // the 30/100-day achievements merely because the date field is non-empty.
  const dateBoundaryState = await page.evaluate(async () => {
    const old = {
      entries: await window.VDB.Entries.all(),
      unlocked: await window.VDB.Settings.get("achievements_unlocked"),
      notified: await window.VDB.Settings.get("ach_notified")
    };
    const makeValid = (count) => Array.from({ length: count }, (_, index) => {
      const d = new Date();
      d.setHours(12, 0, 0, 0);
      d.setDate(d.getDate() - index);
      const date = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
      return { id: 92000 + index, date, created_at: d.getTime(), text: "Valid date fixture " + index, mood: null };
    });
    const invalid = { id: 92999, date: "2026-02-31", created_at: 0, text: "Invalid calendar date fixture", mood: null };
    await window.VDB.Entries.clear();
    await window.VDB.Entries.saveMany([...makeValid(29), invalid]);
    await window.VDB.Settings.set("achievements_unlocked", []);
    await window.VDB.Settings.set("ach_notified", []);
    await window.VedaApp.openAchievementsScreen();
    const underThirty = {
      unlocked: await window.VDB.Settings.get("achievements_unlocked"),
      progress: document.querySelector('.ach-card[data-id="3"] .ach-card-progress span')?.textContent || ""
    };
    await window.VDB.Entries.clear();
    await window.VDB.Entries.saveMany([...makeValid(99), invalid]);
    await window.VDB.Settings.set("achievements_unlocked", []);
    await window.VDB.Settings.set("ach_notified", []);
    await window.VedaApp.openAchievementsScreen();
    const underHundred = {
      unlocked: await window.VDB.Settings.get("achievements_unlocked"),
      progress: document.querySelector('.ach-card[data-id="4"] .ach-card-progress span')?.textContent || ""
    };
    await window.VDB.Entries.clear();
    await window.VDB.Entries.saveMany(old.entries);
    await window.VDB.Settings.set("achievements_unlocked", old.unlocked);
    await window.VDB.Settings.set("ach_notified", old.notified);
    return { underThirty, underHundred };
  });
  assert.ok(!Array.isArray(dateBoundaryState.underThirty.unlocked) ||
    !dateBoundaryState.underThirty.unlocked.includes(3),
    "an impossible date must not unlock achievement 3");
  assert.equal(dateBoundaryState.underThirty.progress, "29 / 30",
    "invalid date must not count toward the 30 unique-day threshold");
  assert.ok(!Array.isArray(dateBoundaryState.underHundred.unlocked) ||
    !dateBoundaryState.underHundred.unlocked.includes(4),
    "an impossible date must not unlock achievement 4");
  assert.equal(dateBoundaryState.underHundred.progress, "99 / 100",
    "invalid date must not count toward the 100 unique-day threshold");

  // Unknown mood IDs and unregistered strings must not inflate mood
  // diversity or positive-mood achievements.
  const moodBoundaryState = await page.evaluate(async () => {
    const old = {
      entries: await window.VDB.Entries.all(),
      unlocked: await window.VDB.Settings.get("achievements_unlocked"),
      notified: await window.VDB.Settings.get("ach_notified")
    };
    const moods = ["mood1", "mood2", "mood3", "mood4", "mood10", "not-a-real-mood"];
    await window.VDB.Entries.clear();
    await window.VDB.Entries.saveMany(moods.map((mood, index) => ({
      id: 93000 + index, date: "2026-12-24", created_at: Date.now(),
      text: "Mood validation fixture " + index, mood
    })));
    await window.VDB.Settings.set("achievements_unlocked", []);
    await window.VDB.Settings.set("ach_notified", []);
    await window.VedaApp.openAchievementsScreen();
    const result = {
      unlocked: await window.VDB.Settings.get("achievements_unlocked"),
      diversity: document.querySelector('.ach-card[data-id="5"] .ach-card-progress span')?.textContent || "",
      positive: document.querySelector('.ach-card[data-id="6"] .ach-card-progress span')?.textContent || ""
    };
    await window.VDB.Entries.clear();
    await window.VDB.Entries.saveMany(old.entries);
    await window.VDB.Settings.set("achievements_unlocked", old.unlocked);
    await window.VDB.Settings.set("ach_notified", old.notified);
    return result;
  });
  assert.ok(!Array.isArray(moodBoundaryState.unlocked) || !moodBoundaryState.unlocked.includes(5),
    "unknown mood values must not unlock achievement 5");
  assert.equal(moodBoundaryState.diversity, "4 / 5",
    "only registered mood values should count toward mood diversity");
  assert.ok(!Array.isArray(moodBoundaryState.unlocked) || !moodBoundaryState.unlocked.includes(6),
    "mood10 and unknown strings must not unlock achievement 6");
  assert.equal(moodBoundaryState.positive, "0 / 7",
    "only valid positive moods 5 through 9 or known positive emoji may count");

  // Empty or malformed media blocks must not count as voice notes or photos.
  const mediaBoundaryState = await page.evaluate(async () => {
    const old = {
      entries: await window.VDB.Entries.all(),
      unlocked: await window.VDB.Settings.get("achievements_unlocked"),
      notified: await window.VDB.Settings.get("ach_notified")
    };
    await window.VDB.Entries.clear();
    await window.VDB.Entries.save({
      id: 94001, date: "2026-12-24", created_at: Date.now(),
      text: "Media boundary fixture",
      blocks: [
        ...Array.from({ length: 9 }, () => ({ type: "voice", src: "data:audio/wav;base64,AAE=" })),
        { type: "voice", src: "" },
        ...Array.from({ length: 9 }, () => ({ type: "photo", src: "data:image/png;base64,AAE=" })),
        { type: "photo", src: "" },
        { type: "photo", src: null }
      ]
    });
    await window.VDB.Settings.set("achievements_unlocked", []);
    await window.VDB.Settings.set("ach_notified", []);
    await window.VedaApp.openAchievementsScreen();
    const result = {
      unlocked: await window.VDB.Settings.get("achievements_unlocked"),
      voice: document.querySelector('.ach-card[data-id="14"] .ach-card-progress span')?.textContent || "",
      photos: document.querySelector('.ach-card[data-id="15"] .ach-card-progress span')?.textContent || ""
    };
    await window.VDB.Entries.clear();
    await window.VDB.Entries.saveMany(old.entries);
    await window.VDB.Settings.set("achievements_unlocked", old.unlocked);
    await window.VDB.Settings.set("ach_notified", old.notified);
    return result;
  });
  assert.equal(mediaBoundaryState.voice, "9 / 10",
    "empty voice blocks must not count toward achievement 14");
  assert.equal(mediaBoundaryState.photos, "9 / 10",
    "empty or non-string photo blocks must not count toward achievement 15");
  assert.ok(!Array.isArray(mediaBoundaryState.unlocked) ||
    (!mediaBoundaryState.unlocked.includes(14) && !mediaBoundaryState.unlocked.includes(15)),
    "invalid media blocks must not unlock achievements 14 or 15");

  // Full catalogue threshold audit: every achievement must unlock from its
  // documented source, with no dependency on opening a particular screen first.
  await page.evaluate(async () => {
    await window.VDB.Entries.clear();
    const today = new Date();
    today.setHours(2, 0, 0, 0);
    for (let offset = 99; offset >= 0; offset--) {
      const d = new Date(today);
      d.setDate(d.getDate() - offset);
      const date = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
      const entry = {
        date, created_at: d.getTime(), topic: "QA achievement threshold " + (100 - offset),
        text: "Disposable fixture for achievement catalogue audit",
        mood: "mood" + (5 + ((100 - offset) % 5))
      };
      if (offset === 99) {
        entry.blocks = [
          ...Array.from({ length: 10 }, () => ({ type: "voice", src: "data:audio/wav;base64," })),
          ...Array.from({ length: 10 }, () => ({ type: "photo", src: "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=" }))
        ];
      }
      await window.VDB.Entries.save(entry);
    }
    await window.VDB.Settings.set("lock_crypto", { qa: true });
    await window.VDB.Settings.set("backup_last_at", Date.now());
    await window.VDB.Settings.set("facts_share", 3);
    await window.VDB.Settings.set("facts_theme", 2);
    await window.VDB.Settings.set("facts_templates", 3);
    await window.VDB.Settings.set("facts_ai", 3);
    await window.VDB.Settings.set("achievements_unlocked", []);
    await window.VDB.Settings.set("ach_notified", []);
  });
  // The earlier notification checks leave the app on the achievements screen.
  // Return to the main screen before opening the drawer for the full-catalogue fixture.
  if (await page.locator("#screen-achieve").isVisible()) {
    await page.locator("#btn-ach-back").click();
    await page.locator("#screen-account").waitFor({ state: "visible", timeout: 10000 });
    await page.locator("#screen-achieve").waitFor({ state: "hidden", timeout: 10000 });
    await page.locator("#btn-account-back").evaluate((button) => button.click());
    await page.locator("#screen-main").waitFor({ state: "visible", timeout: 10000 });
  }
  await page.locator("#btn-burger").click();
  await page.locator("#drawer-overlay").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#dr-achieve").click();
  await page.locator("#drawer-overlay").waitFor({ state: "hidden", timeout: 10000 });
  await page.locator("#screen-achieve").waitFor({ state: "visible", timeout: 10000 });
  assert.equal(await page.locator("#achieve-grid .ach-card.active").count(), 15,
    "all 15 achievements should unlock at their documented thresholds");
  for (let id = 1; id <= 15; id++) {
    assert.equal(await page.locator(`#achieve-grid .ach-card.active[data-id="${id}"]`).count(), 1,
      `achievement ${id} should unlock from its documented source data`);
  }

  // Verify that notification IDs survive a reload and suppress duplicates.
  const firstAchievementNotices = await page.evaluate(async () => {
    await window.VDB.Settings.set("ach_notified", []);
    await window.VDB.Settings.set("facts_share", 2);
    window.__qaAchievementNotifications = [];
    window.VedaBridge = {
      shareText: () => true,
      notifyAchievement: (name) => window.__qaAchievementNotifications.push(name)
    };
    const shared = await Promise.all([
      window.VedaShare.app(),
      window.VedaShare.app()
    ]);
    return {
      shared,
      notices: window.__qaAchievementNotifications.slice(),
      notified: await window.VDB.Settings.get("ach_notified")
    };
  });
  assert.deepEqual(firstAchievementNotices.shared, [true, true],
    "both concurrent app recommendations should complete");
  assert.equal(firstAchievementNotices.notices.length, 15,
    "concurrent achievement refreshes should deliver each newly earned achievement only once");
  assert.equal(new Set(firstAchievementNotices.notices).size, 15,
    "concurrent achievement refreshes must not duplicate native notices");
  assert.equal(firstAchievementNotices.notified.length, 15,
    "all 15 notification IDs should be persisted together");

  await page.reload();
  await page.locator("#screen-main").waitFor({ state: "visible", timeout: 10000 });
  const duplicateAchievementNotices = await page.evaluate(async () => {
    window.__qaAchievementNotifications = [];
    window.VedaBridge = {
      shareText: () => true,
      notifyAchievement: (name) => window.__qaAchievementNotifications.push(name)
    };
    await window.VedaShare.app();
    return {
      notices: window.__qaAchievementNotifications.slice(),
      notified: await window.VDB.Settings.get("ach_notified")
    };
  });
  assert.deepEqual(duplicateAchievementNotices.notices, [],
    "persisted notification IDs should suppress duplicate notices after reload");
  assert.equal(duplicateAchievementNotices.notified.length, 15,
    "notification IDs should remain persisted after reload");

  // A dismissed native share sheet is not a completed share and must not
  // increment the app-recommendation achievement counter.
  const cancelledShareState = await page.evaluate(async () => {
    const before = Number(await window.VDB.Settings.get("facts_share")) || 0;
    const oldBridge = window.VedaBridge;
    const oldShare = Object.getOwnPropertyDescriptor(navigator, "share");
    window.VedaBridge = { shareText: () => { throw new Error("native share unavailable"); } };
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async () => { const error = new Error("share dismissed"); error.name = "AbortError"; throw error; }
    });
    let result = true;
    try { result = await window.VedaShare.app(); }
    finally {
      if (oldShare) Object.defineProperty(navigator, "share", oldShare);
      else delete navigator.share;
      window.VedaBridge = oldBridge;
    }
    return { result, before, after: Number(await window.VDB.Settings.get("facts_share")) || 0 };
  });
  assert.equal(cancelledShareState.result, false, "dismissed share sheet should report an incomplete share");
  assert.equal(cancelledShareState.after, cancelledShareState.before,
    "cancelled share must not increment the app-recommendation counter");

  // Deleting/editing source records must not revoke already earned IDs.
  await page.evaluate(async () => {
    await window.VDB.Entries.clear();
    await window.VDB.Settings.set("lock_crypto", null);
    await window.VDB.Settings.set("lock_pin", null);
    await window.VDB.Settings.set("facts_lock", false);
    await window.VDB.Settings.set("backup_last_at", 0);
    await window.VDB.Settings.set("facts_export", 0);
    await window.VDB.Settings.set("facts_share", 0);
    await window.VDB.Settings.set("facts_theme", 0);
    await window.VDB.Settings.set("facts_templates", 0);
    await window.VDB.Settings.set("facts_ai", 0);
  });
  await page.reload();
  await page.locator("#screen-main").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#btn-burger").click();
  await page.locator("#drawer-overlay").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#dr-achieve").click();
  await page.locator("#drawer-overlay").waitFor({ state: "hidden", timeout: 10000 });
  await page.locator("#screen-achieve").waitFor({ state: "visible", timeout: 10000 });
  assert.equal(await page.locator("#achieve-grid .ach-card.active").count(), 15,
    "all earned achievement IDs should remain unlocked after deleting source data and reloading");


  // Isolated security profile: exercise the real 3x3 pattern UI, background
  // auto-lock, and cold recovery without touching the main smoke-test profile.
  const securityPage = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const securityErrors = [];
  securityPage.on("pageerror", error => securityErrors.push(error.message));
  await securityPage.goto("http://127.0.0.1:4173/?preview=1", { waitUntil: "domcontentloaded" });
  await securityPage.waitForFunction(() => {
    const node = document.querySelector("#screen-main");
    return node && !node.classList.contains("hidden");
  }, null, { timeout: 20000 });
  await securityPage.evaluate(async () => {
    await window.VDB.Entries.save({
      id: 99001, date: "2026-12-26", created_at: Date.now(),
      topic: "Pattern lock QA", text: "Disposable pattern-lock fixture"
    });
    await window.VDB.Settings.set("lock_auto_min", 1);
    window.VedaApp.openLock();
  });
  await securityPage.locator("#lock-popup").waitFor({ state: "visible", timeout: 10000 });
  await securityPage.locator("#lock-type-pat").click();
  await securityPage.locator("#lock-pop-pat").waitFor({ state: "visible", timeout: 10000 });
  const drawPattern = async (selector, points) => {
    const result = await securityPage.locator(selector).evaluate((grid, sequence) => {
      const rect = grid.getBoundingClientRect();
      if (!rect.width || !rect.height) return { width: rect.width, height: rect.height, active: 0 };
      const emit = (type, index) => {
        const col = index % 3, row = Math.floor(index / 3);
        grid.dispatchEvent(new PointerEvent(type, {
          bubbles: true, cancelable: true, pointerId: 1, pointerType: "touch",
          clientX: rect.left + (col + 0.5) * rect.width / 3,
          clientY: rect.top + (row + 0.5) * rect.height / 3
        }));
      };
      emit("pointerdown", sequence[0]);
      for (const index of sequence.slice(1)) emit("pointermove", index);
      emit("pointerup", sequence[sequence.length - 1]);
      return { width: rect.width, height: rect.height, active: grid.querySelectorAll(".on").length };
    }, points);
    assert.ok(result.width > 0 && result.height > 0, `pattern grid ${selector} should have a layout box`);
    assert.equal(result.active, points.length, `pattern grid ${selector} should register every point`);
  };
  const expectedPattern = [0, 1, 2, 5];
  await drawPattern("#lock-pat-grid", expectedPattern);
  await securityPage.locator("#lock-pop-title").filter({ hasText: "Повторите пин" }).waitFor({ timeout: 5000 });
  await drawPattern("#lock-pat-grid", expectedPattern);
  await securityPage.locator("#lock-pop-answer").waitFor({ state: "visible", timeout: 10000 });
  await securityPage.locator("#lock-pop-answer").fill("pattern recovery answer");
  await securityPage.locator('#lock-pop-actions [data-lock-act="create_qa_done"]').click();
  await securityPage.locator("#lock-popup").waitFor({ state: "hidden", timeout: 15000 });
  assert.equal(await securityPage.evaluate(() => window.VDB.Settings.get("lock_type")), "pat",
    "pattern lock setup must persist the selected lock type");
  await securityPage.reload({ waitUntil: "domcontentloaded" });
  await securityPage.locator("#lock-overlay").waitFor({ state: "visible", timeout: 20000 });
  await securityPage.locator("#lock-pat-unlock").waitFor({ state: "visible", timeout: 10000 });

  // Five invalid gestures trigger a persistent cooldown shared by PIN and pattern input.
  // Use the real clock and assert the persisted deadline without sleeping through the cooldown.
  const lockoutClock = Date.now();
  for (let attempt = 1; attempt <= 5; attempt++) {
    await securityPage.locator("#lock-error").evaluate(el => el.classList.add("hidden"));
    await drawPattern("#lock-pat-grid-unlock", [0, 1, 2, 4]);
    await securityPage.locator("#lock-error").waitFor({ state: "visible", timeout: 10000 });
    const failures = await securityPage.evaluate(async () =>
      Number(await window.VDB.Settings.get("lock_attempt_failures")));
    assert.equal(failures, attempt, "each invalid graphical pattern must be counted exactly once");
    await securityPage.waitForTimeout(350);
  }
  await securityPage.waitForFunction(async () =>
    Number(await window.VDB.Settings.get("lock_attempt_until")) > Date.now(), null, { timeout: 5000 });
  const attemptUntil = await securityPage.evaluate(async () => Number(await window.VDB.Settings.get("lock_attempt_until")));
  assert.ok(attemptUntil >= lockoutClock + 30000 && attemptUntil <= Date.now() + 30000,
    "the fifth failed PIN/pattern attempt must start a 30-second cooldown");
  await drawPattern("#lock-pat-grid-unlock", expectedPattern);
  await securityPage.locator("#lock-error").filter({ hasText: "Слишком много попыток" }).waitFor({ timeout: 5000 });
  assert.equal(await securityPage.evaluate(async () =>
    Number(await window.VDB.Settings.get("lock_attempt_failures"))), 5,
    "a correct pattern must not bypass the active cooldown");

  // Lockout survives a cold reload; a correct pattern is rejected until cooldown expires.
  await securityPage.reload({ waitUntil: "domcontentloaded" });
  await securityPage.locator("#lock-overlay").waitFor({ state: "visible", timeout: 20000 });
  await securityPage.locator("#lock-pat-unlock").waitFor({ state: "visible", timeout: 10000 });
  await drawPattern("#lock-pat-grid-unlock", expectedPattern);
  await securityPage.locator("#lock-error").filter({ hasText: "Слишком много попыток" }).waitFor({ timeout: 10000 });
  assert.equal(await securityPage.evaluate(() => window.VDB.Entries.hasKey()), false,
    "a correct pattern must not bypass a persisted cooldown");
  await securityPage.evaluate(() => window.VDB.Settings.set("lock_attempt_until", Date.now() - 1));
  await drawPattern("#lock-pat-grid-unlock", expectedPattern);
  await securityPage.locator("#lock-overlay").waitFor({ state: "hidden", timeout: 15000 });
  assert.equal(await securityPage.evaluate(() => window.VDB.Entries.hasKey()), true,
    "correct pattern must work after the cooldown expires");

  // Losing WebView focus must start the same auto-lock timer as backgrounding.
  await securityPage.evaluate(() => {
    window.__qaNow = Date.now();
    Date.now = () => window.__qaNow;
    window.__qaNow += 1000;
    window.dispatchEvent(new Event("blur"));
    window.__qaNow += 61000;
    window.dispatchEvent(new Event("focus"));
  });
  await securityPage.locator("#lock-overlay").waitFor({ state: "visible", timeout: 10000 });
  await securityPage.locator("#lock-pat-unlock").waitFor({ state: "visible", timeout: 10000 });
  assert.equal(await securityPage.evaluate(() => window.VDB.Entries.hasKey()), false,
    "focus loss beyond the configured timeout must clear the in-memory key");

  // If the auto-lock timeout cannot be read after focus loss, fail closed.
  await drawPattern("#lock-pat-grid-unlock", expectedPattern);
  await securityPage.locator("#lock-overlay").waitFor({ state: "hidden", timeout: 15000 });
  await securityPage.evaluate(() => {
    const settings = window.VDB.Settings;
    const original = settings.get.bind(settings);
    window.__originalAutoLockGet = original;
    settings.set("lock_auto_min", 1);
    settings.get = key => key === "lock_auto_min"
      ? Promise.reject(new Error("injected auto-lock setting read failure")) : original(key);
    window.dispatchEvent(new Event("blur"));
    window.dispatchEvent(new Event("focus"));
  });
  await securityPage.locator("#lock-overlay").waitFor({ state: "visible", timeout: 10000 });
  assert.equal(await securityPage.evaluate(() => window.VDB.Entries.hasKey()), false,
    "failure to read auto-lock policy after focus loss must clear the in-memory key");
  await securityPage.evaluate(() => { window.VDB.Settings.get = window.__originalAutoLockGet; });

  // Cold reload must not restore a session key from persistent storage.
  await securityPage.reload({ waitUntil: "domcontentloaded" });
  await securityPage.locator("#lock-overlay").waitFor({ state: "visible", timeout: 20000 });
  await securityPage.locator("#lock-pat-unlock").waitFor({ state: "visible", timeout: 10000 });
  assert.equal(await securityPage.evaluate(() => window.VDB.Entries.hasKey()), false,
    "cold restart must not restore an encryption key from persistent storage");
  await drawPattern("#lock-pat-grid-unlock", expectedPattern);
  await securityPage.locator("#lock-overlay").waitFor({ state: "hidden", timeout: 15000 });
  assert.equal(await securityPage.evaluate(() => window.VDB.Entries.hasKey()), true,
    "correct pattern must restore access after a cold restart");

  // Chromium Page Lifecycle freeze/pagehide events model suspension and process exit.
  await securityPage.evaluate(() => document.dispatchEvent(new Event("freeze")));
  assert.equal(await securityPage.evaluate(() => window.VDB.Entries.hasKey()), false,
    "freeze must synchronously clear the in-memory encryption key");
  await securityPage.evaluate(() => window.dispatchEvent(new Event("pageshow")));
  await securityPage.locator("#lock-overlay").waitFor({ state: "visible", timeout: 10000 });
  await securityPage.locator("#lock-pat-unlock").waitFor({ state: "visible", timeout: 10000 });
  await drawPattern("#lock-pat-grid-unlock", expectedPattern);
  await securityPage.locator("#lock-overlay").waitFor({ state: "hidden", timeout: 15000 });
  await securityPage.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  assert.equal(await securityPage.evaluate(() => window.VDB.Entries.hasKey()), false,
    "pagehide must clear the in-memory encryption key before the page is discarded");
  // Numeric PIN uses the same limiter, but is exercised through its own real UI flow.
  const pinPage = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await pinPage.goto("http://127.0.0.1:4173/?preview=1", { waitUntil: "domcontentloaded" });
  await pinPage.waitForFunction(() => {
    const node = document.querySelector("#screen-main");
    return node && !node.classList.contains("hidden");
  }, null, { timeout: 20000 });
  await pinPage.evaluate(() => window.VedaApp.openLock());
  await pinPage.locator("#lock-popup").waitFor({ state: "visible", timeout: 10000 });
  await pinPage.locator("#lock-pop-pin").fill("4826");
  await pinPage.locator('#lock-pop-actions [data-lock-act="create_next"]').click();
  await pinPage.locator("#lock-pop-pin").fill("4826");
  await pinPage.locator('#lock-pop-actions [data-lock-act="create_done"]').click();
  await pinPage.locator("#lock-pop-custom-question").waitFor({ state: "visible", timeout: 10000 });
  await pinPage.locator("#lock-pop-custom-question").fill("PIN lock QA question");
  await pinPage.locator("#lock-pop-answer").waitFor({ state: "visible", timeout: 10000 });
  await pinPage.locator("#lock-pop-answer").fill("PIN lock QA answer");
  await pinPage.locator('#lock-pop-actions [data-lock-act="create_qa_done"]').click();
  await pinPage.locator("#lock-popup").waitFor({ state: "hidden", timeout: 15000 });
  await pinPage.reload({ waitUntil: "domcontentloaded" });
  await pinPage.locator("#lock-overlay").waitFor({ state: "visible", timeout: 20000 });
  const pinClock = Date.now();
  for (let attempt = 1; attempt <= 5; attempt++) {
    await pinPage.locator("#lock-error").evaluate(el => el.classList.add("hidden"));
    await pinPage.locator("#lock-pin").fill("1111");
    await pinPage.locator("#lock-submit").click();
    await pinPage.locator("#lock-error").waitFor({ state: "visible", timeout: 10000 });
    const failures = await pinPage.evaluate(async () =>
      Number(await window.VDB.Settings.get("lock_attempt_failures")));
    assert.equal(failures, attempt, "each invalid numeric PIN must be counted exactly once");
    await pinPage.waitForTimeout(250);
  }
  await pinPage.waitForFunction(async () =>
    Number(await window.VDB.Settings.get("lock_attempt_until")) > Date.now(), null, { timeout: 5000 });
  const pinAttemptUntil = await pinPage.evaluate(async () =>
    Number(await window.VDB.Settings.get("lock_attempt_until")));
  assert.ok(pinAttemptUntil >= pinClock + 30000 && pinAttemptUntil <= Date.now() + 30000,
    "five invalid numeric PIN submissions must start the same 30-second cooldown");
  await pinPage.locator("#lock-pin").fill("4826");
  await pinPage.locator("#lock-submit").click();
  await pinPage.locator("#lock-error").filter({ hasText: "Слишком много попыток" }).waitFor({ timeout: 5000 });
  assert.equal(await pinPage.evaluate(async () =>
    Number(await window.VDB.Settings.get("lock_attempt_failures"))), 5,
    "a correct numeric PIN must not bypass the active cooldown");

  // Secret-answer recovery must share the same cooldown and increment the same counter.
  await pinPage.locator("#lock-forgot").click();
  await pinPage.locator("#recovery-popup").waitFor({ state: "visible", timeout: 10000 });
  await pinPage.locator('#rec-rows [data-rec-row="question"]').click();
  await pinPage.locator("#rec-input").waitFor({ state: "visible", timeout: 10000 });
  await pinPage.locator("#rec-input").fill("wrong recovery answer");
  await pinPage.locator('#rec-actions [data-rec-act="restore"]').click();
  await pinPage.locator("#rec-err").filter({ hasText: "Слишком много попыток" }).waitFor({ timeout: 5000 });
  assert.equal(await pinPage.evaluate(async () =>
    Number(await window.VDB.Settings.get("lock_attempt_failures"))), 5,
    "secret-answer recovery must be blocked by the active PIN cooldown");

  await pinPage.evaluate(() => window.VDB.Settings.set("lock_attempt_until", Date.now() - 1));
  await pinPage.locator("#rec-input").fill("wrong recovery answer");
  await pinPage.locator('#rec-actions [data-rec-act="restore"]').click();
  await pinPage.locator("#rec-err").filter({ hasText: "Ответ не подходит" }).waitFor({ timeout: 10000 });
  assert.equal(await pinPage.evaluate(async () =>
    Number(await window.VDB.Settings.get("lock_attempt_failures"))), 6,
    "a wrong secret answer must increment the shared persisted failure counter");
  assert.ok(await pinPage.evaluate(async () =>
    Number(await window.VDB.Settings.get("lock_attempt_until")) > Date.now()),
    "a wrong secret answer after cooldown must start a new cooldown");

  await pinPage.locator('#rec-actions [data-rec-act="back_all"]').click();
  await pinPage.locator('#rec-actions [data-rec-act="close"]').click();
  await pinPage.locator("#recovery-popup").waitFor({ state: "hidden", timeout: 10000 });
  await pinPage.evaluate(() => window.VDB.Settings.set("lock_attempt_until", Date.now() - 1));
  await pinPage.locator("#lock-pin").fill("4826");
  await pinPage.locator("#lock-submit").click();
  await pinPage.locator("#lock-overlay").waitFor({ state: "hidden", timeout: 15000 });
  assert.equal(await pinPage.evaluate(() => window.VDB.Entries.hasKey()), true,
    "correct numeric PIN must unlock after the cooldown expires");

  // IndexedDB read failure must latch the limiter closed, even after reads recover.
  await pinPage.reload({ waitUntil: "domcontentloaded" });
  await pinPage.locator("#lock-overlay").waitFor({ state: "visible", timeout: 20000 });
  await pinPage.evaluate(() => {
    const original = window.VDB.Settings.getLockAttemptState.bind(window.VDB.Settings);
    window.__originalLockAttemptState = original;
    window.VDB.Settings.getLockAttemptState = () =>
      Promise.reject(new Error("injected IndexedDB lockout state read failure"));
  });
  await pinPage.locator("#lock-pin").fill("4826");
  await pinPage.locator("#lock-submit").click();
  await pinPage.locator("#lock-error").filter({ hasText: "Не удалось проверить попытку входа" }).waitFor({ timeout: 5000 });
  await pinPage.evaluate(() => { window.VDB.Settings.getLockAttemptState = window.__originalLockAttemptState; });
  await pinPage.locator("#lock-pin").fill("4826");
  await pinPage.locator("#lock-submit").click();
  await pinPage.locator("#lock-error").filter({ hasText: "Не удалось проверить попытку входа" }).waitFor({ timeout: 5000 });
  assert.equal(await pinPage.evaluate(() => window.VDB.Entries.hasKey()), false,
    "a recovered IndexedDB read must not clear the fail-closed limiter latch");

  // IndexedDB write failure after a wrong PIN must also block later correct credentials.
  await pinPage.reload({ waitUntil: "domcontentloaded" });
  await pinPage.locator("#lock-overlay").waitFor({ state: "visible", timeout: 20000 });
  await pinPage.evaluate(() => {
    const original = window.VDB.Settings.recordLockAttemptFailure.bind(window.VDB.Settings);
    window.__originalLockRecordFailure = original;
    window.VDB.Settings.recordLockAttemptFailure = () =>
      Promise.reject(new Error("injected IndexedDB lockout transaction failure"));
  });
  await pinPage.locator("#lock-pin").fill("1111");
  await pinPage.locator("#lock-submit").click();
  await pinPage.locator("#lock-error").filter({ hasText: "Не удалось проверить попытку входа" }).waitFor({ timeout: 5000 });
  await pinPage.evaluate(() => { window.VDB.Settings.recordLockAttemptFailure = window.__originalLockRecordFailure; });
  await pinPage.locator("#lock-pin").fill("4826");
  await pinPage.locator("#lock-submit").click();
  await pinPage.locator("#lock-error").filter({ hasText: "Не удалось проверить попытку входа" }).waitFor({ timeout: 5000 });
  assert.equal(await pinPage.evaluate(() => window.VDB.Entries.hasKey()), false,
    "a recovered IndexedDB write must not permit an unthrottled correct-PIN retry");

  // Concurrent failures must be an atomic read-modify-write, not lost updates.
  const concurrentLockout = await pinPage.evaluate(async () => {
    await window.VDB.Settings.clearLockAttempts();
    const now = Date.now();
    await Promise.all(Array.from({ length: 10 }, () =>
      window.VDB.Settings.recordLockAttemptFailure(now)));
    const failures = Number(await window.VDB.Settings.get("lock_attempt_failures"));
    const until = Number(await window.VDB.Settings.get("lock_attempt_until"));
    await window.VDB.Settings.clearLockAttempts();
    return { failures, until, expectedUntil: now + 60000 };
  });
  assert.equal(concurrentLockout.failures, 10,
    "ten concurrent failed attempts must not overwrite one another");
  assert.equal(concurrentLockout.until, concurrentLockout.expectedUntil,
    "cooldown must be derived atomically from the final concurrent failure count");
  assert.equal(await pinPage.evaluate(async () =>
    Number(await window.VDB.Settings.get("lock_attempt_failures"))), 0,
    "successful reset must clear the counter");
  assert.equal(await pinPage.evaluate(async () =>
    Number(await window.VDB.Settings.get("lock_attempt_until"))), 0,
    "successful reset must clear the cooldown deadline");

  // A secret-answer check must not overlap a PIN check in the same page.
  await pinPage.reload({ waitUntil: "domcontentloaded" });
  await pinPage.locator("#lock-overlay").waitFor({ state: "visible", timeout: 20000 });
  await pinPage.evaluate(() => {
    const settings = window.VDB.Settings;
    const original = settings.getLockAttemptState.bind(settings);
    let releaseRead, markRead;
    window.__lockReadGate = new Promise(resolve => { releaseRead = resolve; });
    window.__lockReadEntered = new Promise(resolve => { markRead = resolve; });
    window.__releaseLockRead = releaseRead;
    settings.getLockAttemptState = () =>
      (markRead(), window.__lockReadGate.then(() => original()));
  });
  await pinPage.locator("#lock-pin").fill("1111");
  await pinPage.locator("#lock-submit").click();
  await pinPage.evaluate(() => window.__lockReadEntered);
  await pinPage.locator("#lock-forgot").click();
  await pinPage.locator("#recovery-popup").waitFor({ state: "visible", timeout: 10000 });
  await pinPage.locator('#rec-rows [data-rec-row="question"]').click();
  await pinPage.locator("#rec-input").waitFor({ state: "visible", timeout: 10000 });
  await pinPage.locator("#rec-input").fill("wrong recovery answer");
  await pinPage.locator('#rec-actions [data-rec-act="restore"]').click();
  await pinPage.locator("#rec-err").filter({ hasText: "Проверка уже выполняется" }).waitFor({ timeout: 5000 });
  await pinPage.evaluate(() => window.__releaseLockRead());
  await pinPage.locator("#lock-error").filter({ hasText: "Неверный пин" }).waitFor({ timeout: 10000 });
  assert.equal(await pinPage.evaluate(async () =>
    Number(await window.VDB.Settings.get("lock_attempt_failures"))), 1,
    "overlapping secret-answer submission must not run a second credential check or increment");
  // The rejected recovery attempt leaves the question step open. Return to
  // the chooser first; only that step exposes the cancel action.
  await pinPage.locator('#rec-actions [data-rec-act="back_all"]').click();
  await pinPage.locator('#rec-actions [data-rec-act="close"]').click();
  await pinPage.locator("#recovery-popup").waitFor({ state: "hidden", timeout: 10000 });

  // If the successful PIN's final limiter transaction fails, its already
  // derived in-memory DEK must be discarded instead of leaving the app open.
  await pinPage.evaluate(() => {
    const settings = window.VDB.Settings;
    const original = settings.completeLockAttemptSuccess.bind(settings);
    window.__originalCompleteLockSuccess = original;
    settings.completeLockAttemptSuccess = () =>
      Promise.reject(new Error("injected final lockout commit failure"));
  });
  await pinPage.locator("#lock-pin").fill("4826");
  await pinPage.locator("#lock-submit").click();
  await pinPage.locator("#lock-error").filter({ hasText: "Не удалось проверить попытку входа" }).waitFor({ timeout: 5000 });
  assert.equal(await pinPage.evaluate(() => window.VDB.Entries.hasKey()), false,
    "a failed final lockout commit must discard the derived encryption key");
  await pinPage.evaluate(() => {
    window.VDB.Settings.completeLockAttemptSuccess = window.__originalCompleteLockSuccess;
  });

  await pinPage.close();

  // Two pages in one browser context share IndexedDB: a stale successful
  // credential check must not clear a failure committed by the other tab.
  const sharedContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const tabA = await sharedContext.newPage();
  const tabB = await sharedContext.newPage();
  await Promise.all([tabA, tabB].map(tab =>
    tab.goto("http://127.0.0.1:4173/?preview=1", { waitUntil: "domcontentloaded" })));
  await Promise.all([tabA, tabB].map(tab => tab.waitForFunction(() =>
    window.VDB && window.VDB.Settings && window.VDB.Settings.getLockAttemptState,
    null, { timeout: 20000 })));
  const staleSuccess = await tabA.evaluate(async () => {
    await window.VDB.Settings.clearLockAttempts();
    const snapshot = await window.VDB.Settings.getLockAttemptState();
    return snapshot.revision;
  });
  await tabB.evaluate(async () => {
    await window.VDB.Settings.recordLockAttemptFailure(Date.now());
  });
  const staleCompletion = await tabA.evaluate(async revision =>
    window.VDB.Settings.completeLockAttemptSuccess(revision, Date.now()), staleSuccess);
  assert.equal(staleCompletion.ok, false,
    "a successful credential check based on a stale cross-tab snapshot must not reset newer failures");
  assert.equal(staleCompletion.failures, 1,
    "the other tab's failed attempt must remain counted after stale success completion");
  const sharedAfterRace = await tabB.evaluate(() => window.VDB.Settings.getLockAttemptState());
  assert.equal(sharedAfterRace.failures, 1,
    "both tabs must observe the same persisted lockout counter");

  // If the other tab reaches the fifth failure while a correct PIN is being
  // verified, the stale success must not erase the active cooldown.
  await tabA.evaluate(async () => {
    await window.VDB.Settings.clearLockAttempts();
    for (let i = 0; i < 4; i++) await window.VDB.Settings.recordLockAttemptFailure(Date.now());
  });
  const preCooldownSnapshot = await tabA.evaluate(() => window.VDB.Settings.getLockAttemptState());
  await tabB.evaluate(() => window.VDB.Settings.recordLockAttemptFailure(Date.now()));
  const cooldownRace = await tabA.evaluate(async revision =>
    window.VDB.Settings.completeLockAttemptSuccess(revision, Date.now()), preCooldownSnapshot.revision);
  assert.equal(cooldownRace.ok, false,
    "a correct credential verified before another tab's fifth failure must not bypass cooldown");
  assert.ok(cooldownRace.until > Date.now(),
    "the cross-tab fifth failure must retain its cooldown deadline");
  assert.equal(cooldownRace.failures, 5,
    "the fifth cross-tab failure must remain in the shared counter");

  // When the successful reset commits first, a later failure must increment
  // from the reset state instead of being overwritten by a stale clear.
  await tabA.evaluate(async () => {
    await window.VDB.Settings.clearLockAttempts();
    await window.VDB.Settings.recordLockAttemptFailure(Date.now());
  });
  const successFirstSnapshot = await tabA.evaluate(() => window.VDB.Settings.getLockAttemptState());
  const successFirst = await tabA.evaluate(async revision =>
    window.VDB.Settings.completeLockAttemptSuccess(revision, Date.now()), successFirstSnapshot.revision);
  assert.equal(successFirst.ok, true, "an unchanged limiter revision should permit successful reset");
  await tabB.evaluate(() => window.VDB.Settings.recordLockAttemptFailure(Date.now()));
  const failureAfterSuccess = await tabA.evaluate(() => window.VDB.Settings.getLockAttemptState());
  assert.equal(failureAfterSuccess.failures, 1,
    "a failure committed after a successful reset must be preserved");
  await sharedContext.close();

  // Pattern entry uses the same fail-closed guard when IndexedDB writes fail.
  await securityPage.reload({ waitUntil: "domcontentloaded" });
  await securityPage.locator("#lock-overlay").waitFor({ state: "visible", timeout: 20000 });
  await securityPage.locator("#lock-pat-unlock").waitFor({ state: "visible", timeout: 10000 });
  await securityPage.evaluate(() => {
    const original = window.VDB.Settings.recordLockAttemptFailure.bind(window.VDB.Settings);
    window.__originalPatternRecordFailure = original;
    window.VDB.Settings.recordLockAttemptFailure = () =>
      Promise.reject(new Error("injected IndexedDB lockout transaction failure"));
  });
  await drawPattern("#lock-pat-grid-unlock", [0, 1, 2, 4]);
  await securityPage.locator("#lock-error").filter({ hasText: "Не удалось проверить попытку входа" }).waitFor({ timeout: 5000 });
  await securityPage.evaluate(() => { window.VDB.Settings.recordLockAttemptFailure = window.__originalPatternRecordFailure; });
  await drawPattern("#lock-pat-grid-unlock", expectedPattern);
  await securityPage.locator("#lock-error").filter({ hasText: "Не удалось проверить попытку входа" }).waitFor({ timeout: 5000 });
  assert.equal(await securityPage.evaluate(() => window.VDB.Entries.hasKey()), false,
    "pattern unlock must remain blocked after IndexedDB write failure");

  assert.deepEqual(securityErrors, [], "pattern and session lifecycle must not throw browser runtime errors");
  await securityPage.close();

  assert.deepEqual(failedRequests, [], `every asset request should succeed: ${failedRequests.join(", ")}`);
  assert.deepEqual(pageErrors, [], "browser runtime should not throw uncaught errors");
  console.log("Browser smoke test passed: launch, mood selection, create, reload persistence, edit, delete, feed, calendar, theme.");
} finally {
  await browser.close();
}
