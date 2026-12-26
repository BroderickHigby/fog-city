import { expect, test, type Page } from "@playwright/test";

// Rockets in a race, in the shipped game (waterfront/race/rockets, waterfront/physics): the physics engine
// loads at the grid; a rocket the player fires at the pack blows up a rival, which the wreck physics throws
// and the race puts out; the race still ends with every car placed and the stake settled once. With
// ?rockets=0 the engine is never fetched. The sim is run by window.__waterfront.advance.

type RocketInfo = { launches: number; bursts: number; exploded: number; released: number; settled: number; engine: boolean; loose: string[] };
type Hooks = {
  info(): { mode: string; race: { phase: string; events: { type: string; key?: string }[]; field: { result: { order: string[] } | null } } };
  advance(n: number): number;
  raceTest(options: { autopilot: { race: boolean; seed: string } | null }): unknown;
  rockets: { info(): RocketInfo | null; fire(): void };
};

async function toGrid(page: Page, url: string, course: string) {
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (window as unknown as { __waterfront?: Hooks }).__waterfront?.info().mode === "intro", null, { timeout: 600_000 });
  await page.evaluate(() => (document.getElementById("drive") as HTMLButtonElement).click());
  await page.waitForFunction(() => (window as unknown as { __waterfront: Hooks }).__waterfront.info().mode === "driver", null, { timeout: 600_000 });
  await page.evaluate(() => (window as unknown as { __waterfront: Hooks }).__waterfront.raceTest({ autopilot: { race: true, seed: "field:2" } }));
  await expect.poll(() => page.evaluate((course) => {
    const h = (window as unknown as { __waterfront: Hooks }).__waterfront;
    const start = document.getElementById("race-start") as HTMLButtonElement;
    if (!start.hidden && !start.disabled) {
      start.click();
      [...document.querySelectorAll<HTMLButtonElement>("#race-courses button")].find((x) => x.textContent!.includes(course))?.click();
      return "picked";
    }
    const fare = document.getElementById("fare") as HTMLButtonElement;
    if ((h.info() as { target?: unknown }).target && !fare.disabled) fare.click();
    else h.advance(30);
    return "waiting";
  }, course), { timeout: 120_000, intervals: [500] }).toBe("picked");
}

async function runUntil(page: Page, phase: string, seconds: number) {
  for (let left = seconds * 60; left > 0; left -= 300) {
    // (one call a chunk: the engine's import resolves between calls, as it does between frames)
    const now = await page.evaluate((want) => {
      const h = (window as unknown as { __waterfront: Hooks }).__waterfront;
      for (let i = 0; i < 30 && h.info().race.phase !== want; i++) h.advance(10);
      return h.info().race.phase;
    }, phase);
    if (now === phase) return;
  }
  throw new Error(`the race did not reach ${phase} within ${seconds} s`);
}

test("a rocket blows up a rival, the physics throws it, the race puts it out and still ends with every car placed", async ({ page }) => {
  test.setTimeout(600_000);
  // (on Race Dax's course: the opening race, Ferry Building to Marina Boulevard, runs without rockets)
  await toGrid(page, "/waterfront/?view=ferry&weather=clear&quality=low&perf=1&raceCars=24", "Ferry Building to the Marina");
  await runUntil(page, "racing", 60);
  const rockets = () => page.evaluate(() => (window as unknown as { __waterfront: Hooks }).__waterfront.rockets.info()!);
  // (Real seconds, not race seconds: runUntil ran the grid's clock ahead, and the engine still has to come in
  // between the slow software-drawn frames, behind the rest of the city. It takes 21 s on a 4-core machine and
  // 40 s with the processor 2.5 times slower; GitHub's slowest machines passed 60 s four times on 2026-12-25.)
  await expect.poll(async () => (await rockets()).engine, { message: "the physics engine is loaded by the green light", timeout: 180_000 }).toBe(true);
  // (past the start, where the pack has spread out; then a rocket every 1.5 s at the cars ahead until one explodes)
  await page.evaluate(() => (window as unknown as { __waterfront: Hooks }).__waterfront.advance(60 * 20));
  for (let i = 0; i < 12 && (await rockets()).exploded < 1; i++) {
    await page.evaluate(() => { const h = (window as unknown as { __waterfront: Hooks }).__waterfront; h.rockets.fire(); h.advance(90); });
  }
  const mid = await rockets();
  expect(mid.launches, "the launcher fired").toBeGreaterThan(0);
  expect(mid.exploded, "a rival blew up").toBeGreaterThan(0);
  expect(mid.released, "the physics took the car").toBeGreaterThan(0);
  // (the wreck burns, comes to rest and the race puts it out)
  await page.evaluate(() => (window as unknown as { __waterfront: Hooks }).__waterfront.advance(60 * 14));
  const events = await page.evaluate(() => (window as unknown as { __waterfront: Hooks }).__waterfront.info().race.events);
  expect(events.some((e) => e.type === "loose"), "a car went loose").toBe(true);
  expect(events.some((e) => e.type === "out"), "an exploded car is out of the race").toBe(true);
  await runUntil(page, "banner", 360);
  const result = await page.evaluate(() => (window as unknown as { __waterfront: Hooks }).__waterfront.info().race.field.result);
  expect(result?.order, "every car is placed, the cars that are out included").toHaveLength(24);
});

test("the opening race runs without rockets: no physics engine, no Rocket button", async ({ page }) => {
  test.setTimeout(600_000);
  const fetched: string[] = [];
  page.on("request", (r) => { if (/rapier/i.test(r.url())) fetched.push(r.url()); });
  await toGrid(page, "/waterfront/?view=ferry&weather=clear&quality=low&perf=1&raceCars=24", "Ferry Building to Marina Boulevard");
  await runUntil(page, "racing", 60);
  await page.evaluate(() => { const h = (window as unknown as { __waterfront: Hooks }).__waterfront; h.rockets.fire(); h.advance(60 * 5); });
  const info = await page.evaluate(() => (window as unknown as { __waterfront: Hooks }).__waterfront.rockets.info()!);
  expect(info.launches, "no rocket in the opening race").toBe(0);
  expect(fetched, "the physics engine is not fetched for the opening race").toEqual([]);
  expect(await page.locator('#touch [data-key="rocket"]').isHidden()).toBe(true);
});

test("with ?rockets=0 the physics engine is never fetched", async ({ page }) => {
  test.setTimeout(600_000);
  const fetched: string[] = [];
  page.on("request", (r) => { if (/rapier/i.test(r.url())) fetched.push(r.url()); });
  await toGrid(page, "/waterfront/?view=ferry&weather=clear&quality=low&perf=1&raceCars=24&rockets=0", "Ferry Building to the Marina");
  await runUntil(page, "racing", 60);
  await page.evaluate(() => (window as unknown as { __waterfront: Hooks }).__waterfront.advance(60 * 5));
  expect(await page.evaluate(() => (window as unknown as { __waterfront: Hooks }).__waterfront.rockets.info())).toBeNull();
  expect(fetched).toEqual([]);
  expect(await page.locator('#touch [data-key="rocket"]').isHidden()).toBe(true);
});
