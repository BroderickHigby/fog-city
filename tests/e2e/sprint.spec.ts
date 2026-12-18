// Sprinting through real keys (owner playtest: "I'm walking too slowly ... there should be a
// way to run"): W jogs and the first jog after getting out shows how to sprint, Shift+W sprints at about
// 8 m/s, and letting go of Shift drops back to the jog.

import { expect, test } from "@playwright/test";
import { FAST_QUERY, FAST_VIEWPORT, bootWorld, type FogWindow } from "./fixtures.ts";

test.use({ viewport: FAST_VIEWPORT });
test.describe.configure({ timeout: 360_000 });

const foot = (page: import("@playwright/test").Page) =>
  page.evaluate(() => (window as unknown as FogWindow).__fogcity!.state().players.p1!.foot);

test("Shift+W sprints on foot, W alone jogs", async ({ page }) => {
  const problems = await bootWorld(page, "dev", FAST_QUERY);
  await page.keyboard.press("KeyF");
  await page.waitForFunction(() => (window as unknown as FogWindow).__fogcity!.state().players.p1!.mode === "foot", null, { timeout: 60_000 });
  // The hint stays up for 2.5 s of wall time. Polling it from here raced that on a slow runner (a
  // round trip can outlast it), so the page itself notes every hint it shows, once a frame.
  await page.evaluate(() => {
    const w = window as unknown as FogWindow & { __hintsSeen: string[] };
    w.__hintsSeen = [];
    const note = (): void => {
      const hint = w.__fogcity!.hint?.() ?? "";
      if (hint && !w.__hintsSeen.includes(hint)) w.__hintsSeen.push(hint);
      requestAnimationFrame(note);
    };
    requestAnimationFrame(note);
  });
  await page.keyboard.down("KeyW");
  // Jogging off for the first time, the hint says how to sprint.
  await page.waitForFunction(() => (window as unknown as { __hintsSeen: string[] }).__hintsSeen.includes("Hold Shift to sprint"), null, { timeout: 60_000 });
  await expect.poll(async () => (await foot(page))?.speed ?? 0, { timeout: 60_000 }).toBeGreaterThan(3.3);
  expect((await foot(page))?.sprint).toBe(false);
  await page.keyboard.down("ShiftLeft");
  await expect.poll(async () => (await foot(page))?.speed ?? 0, { timeout: 60_000 }).toBeGreaterThan(7.8);
  expect((await foot(page))?.sprint).toBe(true);
  await page.keyboard.up("ShiftLeft");
  await expect.poll(async () => (await foot(page))?.speed ?? 99, { timeout: 60_000 }).toBeLessThan(3.6);
  await page.keyboard.up("KeyW");
  expect(problems).toEqual([]);
});
