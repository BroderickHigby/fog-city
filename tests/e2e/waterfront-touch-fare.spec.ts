import { expect, test } from "@playwright/test";

declare global {
  interface Window {
    __waterfront?: { info(): { driverDoor: { active: boolean } } };
  }
}

test.use({ hasTouch: true, isMobile: true, deviceScaleFactor: 1, viewport: { width: 375, height: 667 } });

test("the first fare offered after getting back into the taxi accepts one tap", async ({ page }) => {
  // The city boots under software WebGL: about 2 minutes alone, over the default 3 beside another worker on CI.
  test.setTimeout(420_000);
  await page.goto("/waterfront/?view=marina&weather=clear&quality=low&perf=1", { waitUntil: "domcontentloaded" });
  await page.locator("#drive").tap();
  const interact = page.locator("#touch-interact");
  await expect(interact).toHaveText("Get out", { timeout: 60_000 });
  await interact.tap();
  await expect(interact).toHaveText("Get in your car", { timeout: 60_000 });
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
  // The fare is on: a shift shows its fare card and hides the plain meter (waterfront/sticky), free
  // driving shows the meter. This waited for the meter alone and failed once shifts arrived.
  await expect(page.locator("#sticky-fare:visible, #trip-meter:visible").first()).toBeVisible({ timeout: 60_000 });
});
