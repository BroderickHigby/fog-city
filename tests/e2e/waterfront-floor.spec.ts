import { expect, test } from "@playwright/test";

test("half-resolution occlusion leaves an unobstructed floor free of horizontal shadows", async ({ page }) => {
  await page.route("**/waterfront/main.js*", route => route.fulfill({ contentType: "text/javascript", body: "" }));
  await page.goto("/waterfront/");
  const darkest = await page.evaluate(async () => {
    const { darkestRow } = await import(new URL("/tests/e2e/waterfront-floor.scene.js", location.href).href);
    return darkestRow();
  });
  expect(darkest).toBeGreaterThan(245);
});
