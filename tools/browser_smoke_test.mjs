import { chromium } from "playwright";
import assert from "node:assert/strict";

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
const pageErrors = [];
page.on("pageerror", error => pageErrors.push(error.message));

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
  // The «+» button opens the editor and, by design, also pops the mood bubble
  // over the whole screen (v0.34) so the mood can be picked before typing.
  // A real user taps outside the bubble to dismiss it; do the same before
  // touching the form, otherwise the dimmed overlay swallows the save click.
  const moodPopup = page.locator("#mood-popup");
  await moodPopup.waitFor({ state: "visible", timeout: 10000 });
  await page.mouse.click(8, 420);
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

  assert.deepEqual(pageErrors, [], "browser runtime should not throw uncaught errors");
  console.log("Browser smoke test passed: launch, editor, save, feed, calendar.");
} finally {
  await browser.close();
}
