import { expect, test, type Page } from "@playwright/test";

// Guns and robots in the shipped game (waterfront/robot-uprising): press 3 (the D-pad on a controller) to pull a gun, the
// people nearby turn into robots and attack, shots break them, and it ends with everyone a person again.
// The sim is run by window.__waterfront.advance.

type Info = { gun: string | null; offered: boolean; on: boolean; robots: number; phases: Record<string, number>; broken: number; health: number; best: number; hits: number };
type Hooks = {
  info(): { mode: string; car: { speed: number } };
  advance(n: number): number;
  guns: { info(): Info | null; key(k: string): boolean; fire(): void; hurt(n: number): void };
};
type W = { __waterfront: Hooks; __fogPlayground: { mapOpen(): boolean } };

const URL_ = "/waterfront/?view=ferry&weather=clear&quality=low&perf=1";
async function drive(page: Page, url: string) {
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (window as unknown as Partial<W>).__waterfront?.info().mode === "intro", null, { timeout: 600_000 });
  await page.evaluate(() => (document.getElementById("drive") as HTMLButtonElement).click());
  await page.waitForFunction(() => (window as unknown as W).__waterfront.info().mode === "driver", null, { timeout: 600_000 });
}
const guns = (page: Page) => page.evaluate(() => (window as unknown as W).__waterfront.guns.info());
/** A key takes effect a frame or two later, and one frame of the whole game takes up to 3 s on a machine without a graphics card. */
const FRAMES = { timeout: 60_000 };
/** Full health again, while the player has a gun out. */
const rested = (page: Page) => page.evaluate(() => { const g = (window as unknown as W).__waterfront.guns, i = g.info()!; if (i.on) g.hurt(i.health - 100); });
const advance = (page: Page, n: number) => page.evaluate((n) => { (window as unknown as W).__waterfront.advance(n); }, n);

test("3 pulls the ray gun, everyone near turns into a robot and attacks, shots break them, and it ends with people", async ({ page }) => {
  test.setTimeout(900_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && /shader|gunplay|THREE/i.test(m.text())) errors.push(m.text()); });
  await drive(page, URL_);
  await expect(page.locator("#gun-hint")).toHaveText("3Pull a gun");
  expect((await guns(page))!.robots, "nobody is a robot before that").toBe(0);

  await page.keyboard.press("3");
  await expect.poll(async () => (await guns(page))!.gun, FRAMES).toBe("ray");
  await expect(page.locator("#gun-box")).toBeVisible(FRAMES);
  await expect(page.locator("#gun-hint"), "until they have put one away, the player is told how").toHaveText("3Put it away", FRAMES);

  // The city map over the game: a gun holds the mouse, and with the mouse held no button of the map can be pressed.
  // So the open map gets the mouse back, and the gun keys do nothing there.
  const overMap = () => page.evaluate(() => ({ open: (window as unknown as W).__fogPlayground.mapOpen(), held: Boolean(document.pointerLockElement) }));
  await page.keyboard.press("m");
  await expect.poll(overMap, FRAMES).toEqual({ open: true, held: false });
  await page.keyboard.press("2");
  await advance(page, 6);
  expect((await guns(page))!.gun, "2 does nothing on the map").toBe("ray");
  await page.keyboard.press("m");
  await expect.poll(async () => (await overMap()).open, FRAMES).toBe(false);

  await advance(page, 300);
  const risen = (await guns(page))!;
  expect(risen.robots, "the people nearby are robots").toBeGreaterThan(3);
  // The page's own frames go on between two looks, and robots strike all the while: on a slow machine the player could
  // lose before the first shot. So each look starts with full health.
  await rested(page);
  await expect.poll(async () => { await advance(page, 60); return (await guns(page))!.health; }, { message: "they reach the car and strike", timeout: 120_000 }).toBeLessThan(100);

  await expect.poll(async () => {
    await rested(page);
    await page.evaluate(() => { const h = (window as unknown as W).__waterfront; for (let i = 0; i < 6; i++) { h.guns.fire(); h.advance(6); } });
    return (await guns(page))!.broken;
  }, { message: "shots break robots", timeout: 120_000 }).toBeGreaterThan(1);

  await page.evaluate(() => { const h = (window as unknown as W).__waterfront; h.guns.hurt(500); h.advance(2); });
  await expect(page.locator("#gun-over")).toContainText("They got you", FRAMES);
  const lost = (await guns(page))!;
  expect(lost.gun, "the gun is away").toBeNull();
  expect(lost.best).toBeGreaterThan(1);
  await advance(page, 60 * 25);
  expect((await guns(page))!.robots, "everyone is a person again").toBe(0);
  await expect(page.locator("#gun-hint"), "on the road the hint goes once a gun has been pulled").toBeHidden();
  expect(errors).toEqual([]);
});

test("a controller: the hint says D-pad, which pulls the gun, changes it and puts it away", async ({ page }) => {
  test.setTimeout(900_000);
  await page.addInitScript(() => {
    const pad = { connected: true, id: "test pad", index: 0, mapping: "standard", timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) };
    Object.assign(window, { __pad: pad });
    navigator.getGamepads = () => [pad] as unknown as (Gamepad | null)[];
  });
  await drive(page, URL_);
  const press = (i: number, on: boolean) => page.evaluate(([i, on]) => { const b = (window as unknown as { __pad: { buttons: { pressed: boolean; value: number }[] } }).__pad.buttons[i as number]!; b.pressed = Boolean(on); b.value = on ? 1 : 0; }, [i, on] as const);
  await expect(page.locator("#gun-hint")).toHaveText("D-pad →Pull a gun");
  await press(15, true); await advance(page, 2); await press(15, false); await advance(page, 2);
  expect((await guns(page))!.gun).toBe("ray");
  await press(15, true); await advance(page, 2); await press(15, false); await advance(page, 2);
  expect((await guns(page))!.gun, "the D-pad changes the gun").toBe("shotgun");
  await press(13, true); await advance(page, 2); await press(13, false); await advance(page, 2);
  expect((await guns(page))!.gun, "down puts it away").toBeNull();
});

test("?guns=0: no hint and no gun", async ({ page }) => {
  test.setTimeout(600_000);
  await drive(page, URL_ + "&guns=0");
  expect(await guns(page)).toBeNull();
  await expect(page.locator("#gun-hud")).toHaveCount(0);
});
