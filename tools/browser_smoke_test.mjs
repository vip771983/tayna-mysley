import { chromium } from "playwright";
import assert from "node:assert/strict";

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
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
  await page.locator("#btn-save").click();

  await page.waitForFunction(() => {
    const node = document.querySelector("#screen-main");
    return node && !node.classList.contains("hidden");
  });
  await page.getByText("Проверка браузера", { exact: false }).first().waitFor({ timeout: 10000 });

  await page.locator("#btn-nav-cal").click();
  await page.waitForFunction(() => {
    const node = document.querySelector("#screen-calendar");
    return node && !node.classList.contains("hidden");
  }, null, { timeout: 10000 });

  const appliedSkin = await page.evaluate(async () => {
    await window.MindLogContent.applySkin("art_deco_city", { silent: true });
    return document.documentElement.getAttribute("data-content-skin");
  });
  assert.equal(appliedSkin, "art_deco_city", "theme should apply from the bundled catalog");
  await page.waitForTimeout(1200);

  assert.deepEqual(failedRequests, [], `every asset request should succeed: ${failedRequests.join(", ")}`);
  assert.deepEqual(pageErrors, [], "browser runtime should not throw uncaught errors");
  console.log("Browser smoke test passed: launch, editor, mood selection, save, feed, calendar, theme.");
} finally {
  await browser.close();
}
