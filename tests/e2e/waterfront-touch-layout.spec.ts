import { expect, test } from "@playwright/test";

test.use({ isMobile: true, hasTouch: true, deviceScaleFactor: 1 });

test("phone menus and driving controls fit the screen and accept touch in both orientations", async ({ page }) => {
  // Use the shipping page and its styles. Only the 3D bootstrap is replaced for this geometry check.
  await page.route("**/waterfront/main.js*", route =>
    route.fulfill({ contentType: "text/javascript", body: "" }));
  for (const [width, height] of [[320, 568], [390, 844], [568, 320], [844, 390]] as const) {
    await test.step(`${width} × ${height}`, async () => {
      await page.setViewportSize({ width, height });
      await page.goto("/waterfront/");
      expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
      // The shipping bootstrap enables these controls after loading finishes.
      const fields = page.locator("#intro select, #intro .entry button");
      await fields.evaluateAll(elements => elements.forEach(el => el.removeAttribute("disabled")));
      for (const field of await fields.all()) {
        await field.scrollIntoViewIfNeeded();
        await expect(field).toBeInViewport({ ratio: 1 });
        await field.tap({ trial: true });
      }

      await page.evaluate(() => {
        document.getElementById("intro")!.hidden = true;
        document.getElementById("hud")!.hidden = false;
        document.body.classList.add("playing");
      });
      const controls = page.locator("#steering, #touch button:visible");
      for (const name of ["Throttle", "Brake", "Reverse", "Boost", "Drift", "Horn"]) {
        await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
      }
      await expect(page.getByRole("slider", { name: "Steering" })).toBeVisible();
      const problems = await controls.evaluateAll((elements, viewport) => {
        const errors: string[] = [];
        const bounds = elements.map(el => ({
          el, label: el.getAttribute("aria-label") ?? el.id, rect: el.getBoundingClientRect(),
        }));
        for (const { el, label, rect } of bounds) {
          // An overflowing mobile page can expand innerWidth beyond the physical device.
          if (rect.left < 0 || rect.top < 0 || rect.right > viewport.width || rect.bottom > viewport.height) {
            errors.push(`${label} extends outside the screen`);
          }
          if (!el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))) {
            errors.push(`${label} cannot be touched at its center`);
          }
        }
        const instruments = [...document.querySelectorAll("#navcard, #meter")].map(el => ({
          el, label: el.id, rect: el.getBoundingClientRect(),
        }));
        for (const [i, item] of bounds.entries()) {
          for (const neighbor of [...bounds.slice(i + 1), ...instruments]) {
            const a = item.rect, b = neighbor.rect;
            if (Math.min(a.right, b.right) > Math.max(a.left, b.left) &&
                Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top)) {
              errors.push(`${item.label} overlaps ${neighbor.label}`);
            }
          }
        }
        return errors;
      }, { width, height });
      expect(problems).toEqual([]);
    });
  }
});
