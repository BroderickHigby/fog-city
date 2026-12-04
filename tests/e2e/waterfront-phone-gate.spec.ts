import { expect, test } from "@playwright/test";

// A phone that opens the game gets the small "email me the link" page instead (waterfront/phone/).
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1";
const IPAD = "Mozilla/5.0 (iPad; CPU OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1";

test.describe("a phone", () => {
  test.use({ userAgent: IPHONE, isMobile: true, hasTouch: true, deviceScaleFactor: 1, viewport: { width: 390, height: 844 } });

  test("is offered the link by email, and the request reaches the board", async ({ page }) => {
    const { startBoard } = await import("../../server/leaderboard/test/helpers.mjs");
    const board = await startBoard();
    try {
      await page.goto(`/waterfront/?boardUrl=${encodeURIComponent(board.base)}`, { waitUntil: "domcontentloaded" });
      await expect(page).toHaveURL(/\/waterfront\/phone\/\?boardUrl=/);
      await expect(page.getByRole("heading", { name: "Built for a computer, for now." })).toBeVisible();
      const send = page.getByRole("button", { name: "Email me the link" });
      const field = page.getByRole("textbox", { name: "Your email" });
      // (nothing wider than the screen, and the button is a full touch target)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect((await send.boundingBox())!.height).toBeGreaterThanOrEqual(44);

      await field.fill("not an address");
      await send.tap();
      await expect(page.locator("#link-status")).toHaveText("That email address does not look right.");
      expect(board.mailer.sent.length).toBe(0);

      await field.fill("rider@example.com");
      await page.getByRole("checkbox", { name: "Also email me when Fog City comes to phones." }).check();
      await send.tap();
      await expect(page.getByRole("heading", { name: "Check your inbox." })).toBeVisible();
      await expect(page.locator("#link-sent-to")).toHaveText("rider@example.com");
      expect(board.mailer.sent.length).toBe(1);
      const mail = board.mailer.sent[0]!;
      expect(mail.to).toBe("rider@example.com");
      expect(mail.text).toContain("https://fogcity.fun/");
      expect(mail.text).toContain("when Fog City comes to phones");
    } finally {
      await board.close();
    }
  });

  test("can skip the page with ?phone=0", async ({ page }) => {
    await page.route("**/waterfront/main.js*", route => route.fulfill({ contentType: "text/javascript", body: "" }));
    await page.goto("/waterfront/?phone=0", { waitUntil: "domcontentloaded" });
    await expect(page.locator("#intro")).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/waterfront/");
  });
});

test.describe("a tablet", () => {
  test.use({ userAgent: IPAD, isMobile: true, hasTouch: true, deviceScaleFactor: 1, viewport: { width: 834, height: 1194 } });

  test("gets the game, and the phone page sends it back there", async ({ page }) => {
    await page.route("**/waterfront/main.js*", route => route.fulfill({ contentType: "text/javascript", body: "" }));
    await page.goto("/waterfront/", { waitUntil: "domcontentloaded" });
    await expect(page.locator("#intro")).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/waterfront/");
    await page.goto("/waterfront/phone/", { waitUntil: "domcontentloaded" });
    await expect(page.locator("#intro")).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/waterfront/");
  });
});
