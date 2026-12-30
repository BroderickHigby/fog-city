import { expect, test, type Page } from "@playwright/test";

// Few words on the road (owner, 2026-12-24: "Way too much text and stuff going on on this screen"): while the player
// drives, the screen has at most twelve words. Not counted: the names of the street, the next cross street and the
// district, which he asked for, nor his money and the key of the gun, which he wants there all the time (2026-12-25). A note that comes for a few seconds (a gig paid, Dax's offer) may go over it, so the
// middle one of five looks counts. Nor the controls row at the bottom middle (#control-bar, issue 817): the owner asked on
// 2026-12-30 for all the controls there while he drives or walks ("pull a gun or drift", "or like brake"), newer than the limit.
const LIMIT = 12;
const NAMES = "#street, #direction, #place, #district-name, .shift-meter, #gun-hint, #control-bar";

/** The words that can be read on the screen now: { id: words }. */
const words = (page: Page) => page.evaluate((names) => {
  const out: Record<string, string> = {}, walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const text = node.textContent!.trim(), host = node.parentElement!;
    // (.perf-line: the test's own frame counter; a clipped word is for a screen reader)
    if (!text || / fps /.test(text) || host.closest("script, style, option, " + names)) continue;
    if (!host.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    if (getComputedStyle(host).clipPath !== "none") continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const box = range.getBoundingClientRect();
    if (box.width < 2 || box.height < 2 || box.right < 0 || box.bottom < 0 || box.left > innerWidth || box.top > innerHeight) continue;
    const id = host.closest("[id]")?.id ?? host.className;
    out[id] = ((out[id] ?? "") + " " + text).trim();
  }
  return out;
}, NAMES);
const count = (seen: Record<string, string>) => Object.values(seen).join(" ").split(/[\s·|]+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;

/** Two pictures later, with no fade running. The words on the screen are the last picture's, a machine without a graphics chip
 *  needs up to 5 s for the next one, and the names on a phone's sticks then fade out in another second. */
const settled = (page: Page) => page.evaluate(async () => {
  for (let picture = 0; picture < 2; picture++) await new Promise((drawn) => requestAnimationFrame(drawn));
  await Promise.all(document.getAnimations().filter((it) => it instanceof CSSTransition).map((fade) => fade.finished.catch(() => {})));
});

async function drive(page: Page) {
  // The city boots under software WebGL: about 2 minutes alone, over the default 3 beside another worker on CI.
  test.setTimeout(420_000);
  // (the race key, told once for 7 s in a player's first drives, has been told)
  await page.addInitScript(() => localStorage.setItem("fogcity.race.startHint", '{"shown":3,"used":false}'));
  await page.goto("/waterfront/?view=marina&weather=clear&quality=low&perf=1&mp=0", { waitUntil: "domcontentloaded" });
  await page.locator("#drive").click();
  await expect(page.locator("#hud")).toBeVisible({ timeout: 60_000 });
  // (past the first 20 s at the wheel, in which the sticks of a phone say what they do; each look starts at the same
  // place again, so the car never meets the end of the street)
  type Hooks = { advance(ticks: number): void; info(): { car: { x: number; z: number; heading: number } }; placeCar(x: number, z: number, heading: number, offset: number): void };
  const start = await page.evaluate(() => (window as unknown as { __waterfront: Hooks }).__waterfront.info().car);
  // A second and a half of gas from the start, to about 45 mph: a drive through town, with no stunts that pay. (Setting the
  // car down lets go of its pedals, so the key goes down after it.)
  const roll = (times: number) => page.evaluate(({ x, z, heading, times }) => {
    const game = (window as unknown as { __waterfront: Hooks }).__waterfront;
    for (let i = 0; i < times; i++) {
      window.dispatchEvent(new KeyboardEvent("keyup", { key: "w", code: "KeyW" }));
      game.placeCar(x, z, heading, 0);
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "w", code: "KeyW" }));
      game.advance(90);
    }
    // (then the car rolls on without gas: on a slow machine seconds go by until the next look, and with the gas held it would reach the end of the street)
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "w", code: "KeyW" }));
  }, { ...start, times });
  await roll(18);
  // (the 20 s count from the moment the car may drive, and on a slow machine the first of these rolls come before it)
  const sticksTold = () => page.evaluate(() => [...document.querySelectorAll("#touch .stick-legend")]
    .some((word) => word.checkVisibility({ opacityProperty: true, visibilityProperty: true })));
  await expect(async () => {
    await roll(3);
    await page.waitForTimeout(500);
    expect(await sticksTold()).toBe(false);
  }).toPass({ timeout: 90_000 });
  // (told once at the start of a drive: the three gigs of the day, one after the other)
  await expect(async () => {
    await roll(5);
    await page.waitForTimeout(500);
    await expect(page.locator("#gigs-tracker").filter({ visible: true })).toHaveCount(0, { timeout: 1_000 });
  }).toPass({ timeout: 150_000 });
  const looks: Record<string, string>[] = [];
  for (let look = 0; look < 5; look++) {
    await roll(1);
    await settled(page);
    // (not before the drawn speed is this drive's)
    await page.waitForFunction(() => Number(document.getElementById("speed")!.textContent) > 5, null, { timeout: 30_000 }).catch(() => {});
    looks.push(await words(page));
  }
  looks.sort((a, b) => count(a) - count(b));
  const middle = looks[Math.floor(looks.length / 2)]!;
  expect(count(middle), JSON.stringify(looks, null, 1)).toBeLessThanOrEqual(LIMIT);
  // (it did look at a drive: the car rolls)
  expect(Number(middle.speed), JSON.stringify(middle)).toBeGreaterThan(5);
  // One question at a time: a mission that offers itself ("Getaway driver, Play") stays inside the limit too. It comes
  // by itself now and then and stands 14 s; here it is asked for before each look.
  await expect(async () => {
    await page.evaluate(() => (window as unknown as { __fogMissions: { soon(seconds: number): void } }).__fogMissions.soon(0));
    await roll(1);
    await settled(page);
    await expect(page.locator("#mission-offer")).toBeVisible({ timeout: 1_000 });
    const seen = await words(page);
    expect(count(seen), JSON.stringify(seen, null, 1)).toBeLessThanOrEqual(LIMIT);
  }).toPass({ timeout: 90_000 });
}

test("a computer shows at most twelve words on the road", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await drive(page);
});

test.describe("phone", () => {
  test.use({ hasTouch: true, isMobile: true, deviceScaleFactor: 1, viewport: { width: 844, height: 390 } });
  test("a phone shows at most twelve words on the road", async ({ page }) => { await drive(page); });
});
