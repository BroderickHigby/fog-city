import { expect, test } from "@playwright/test";

declare global {
  interface Window {
    __waterfront?: { info(): { driverDoor: { active: boolean } } };
  }
}

test.use({ hasTouch: true, isMobile: true, deviceScaleFactor: 1, viewport: { width: 375, height: 667 } });

test("the first fare offered after getting back into the taxi accepts one tap", async ({ page }) => {
  await page.goto("/waterfront/?view=marina&weather=clear&quality=low&perf=1", { waitUntil: "domcontentloaded" });
  await page.locator("#drive").tap();
  const interact = page.locator("#touch-interact");
  await expect(interact).toHaveText("Get out", { timeout: 60_000 });
  await interact.tap();
  await expect(interact).toHaveText("Get in taxi", { timeout: 60_000 });
  const hail = page.locator("#hail");
  await expect(hail).toBeHidden();

  // Read the door on the exact frame the HUD first offers a fare, even on slow renderers.
  const [doorActiveAtOffer] = await Promise.all([
    hail.evaluate(button => new Promise<boolean>(resolve => {
      const observer = new MutationObserver(() => {
        if (button.hasAttribute("hidden")) return;
        observer.disconnect();
        resolve(window.__waterfront!.info().driverDoor.active);
      });
      observer.observe(button, { attributes: true, attributeFilter: ["hidden"] });
    })),
    interact.tap(),
  ]);
  expect(doorActiveAtOffer).toBe(false);
  await hail.tap();
  await expect(page.locator("#trip-meter")).toBeVisible({ timeout: 60_000 });
});
