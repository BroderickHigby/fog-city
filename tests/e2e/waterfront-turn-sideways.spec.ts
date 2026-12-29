import { expect, test } from "@playwright/test";

// An iPhone held upright is asked to turn sideways (owner, 2026-12-23: "The game should be landscape on the
// iPhone"); waterfront/index.html #turn-sideways and style.css. The game loads under it; this checks only the screen.
const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1";
const IPAD_UA = "Mozilla/5.0 (iPad; CPU OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1";
const UPRIGHT = { width: 390, height: 844 }, SIDEWAYS = { width: 844, height: 390 };

test.describe("an iPhone", () => {
  test.use({ isMobile: true, hasTouch: true, deviceScaleFactor: 1, userAgent: IPHONE_UA, viewport: UPRIGHT });

  test("held upright is asked to turn sideways, and the screen goes when it turns or the player picks Play upright", async ({ page }) => {
    await page.goto("/waterfront/", { waitUntil: "domcontentloaded" });
    const screen = page.locator("#turn-sideways");
    await expect(screen).toBeVisible();
    await expect(screen.getByRole("heading")).toHaveText("Turn your phone sideways");
    // (it covers the game: a tap in the middle of the screen lands on it, not on a menu button)
    expect(await page.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest("#turn-sideways") !== null)).toBe(true);

    await page.setViewportSize(SIDEWAYS);
    await expect(screen).toBeHidden();
    await page.setViewportSize(UPRIGHT);
    await expect(screen).toBeVisible();

    await page.locator("#turn-sideways-upright").tap();
    await expect(screen).toBeHidden();
    // (the choice lasts for this tab)
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(screen).toBeHidden();
  });

  test("with ?portrait=1 (the portrait touch tests) keeps the upright layout", async ({ page }) => {
    await page.goto("/waterfront/?portrait=1", { waitUntil: "domcontentloaded" });
    await expect(page.locator("#intro")).toBeVisible();
    await expect(page.locator("#turn-sideways")).toBeHidden();
  });
});

test.describe("an iPad", () => {
  test.use({ isMobile: true, hasTouch: true, deviceScaleFactor: 1, userAgent: IPAD_UA, viewport: { width: 768, height: 1024 } });

  test("held upright plays upright", async ({ page }) => {
    await page.goto("/waterfront/", { waitUntil: "domcontentloaded" });
    await expect(page.locator("#intro")).toBeVisible();
    await expect(page.locator("#turn-sideways")).toBeHidden();
  });
});

test("a computer never shows the screen", async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 900 });
  await page.goto("/waterfront/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#intro")).toBeVisible();
  await expect(page.locator("#turn-sideways")).toBeHidden();
});
