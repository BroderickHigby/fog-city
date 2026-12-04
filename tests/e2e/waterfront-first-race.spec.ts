import { expect, test, type Page } from "@playwright/test";

// The first race a new player meets (waterfront/sticky: Race on the start menu, Beach St by Pier 39
// to the Ferry Building). It is driven here the way a person drives it: real key presses (W, A, D, S)
// from a crude driver that looks down the road, holds the gas, lifts for the corner and steers with
// taps. No autopilot, no test input. The sim is advanced in steps on the test's own clock, so the
// result does not depend on the frame rate of the software renderer.
//
// What it guards (owner, 2026-12-03: "make the race start in the daytime on a clear path and make
// sure that people can actually race it"):
//  - the game opens in daylight with no weather in the URL;
//  - the Race button starts the race from the menu;
//  - the turn boards and gates float: nothing but those two meshes is drawn for them (no posts);
//  - the course is clear: the taxi is never stopped on it and never needs the R reset;
//  - a clumsy keyboard driver finishes in under two minutes.

type RaceInfo = {
  phase: string; raceSeconds: number; hiddenTraffic: number;
  player: { best: number };
  course: { id: string; finish: number };
  waypoints: { boards: number; gates: number; meshes: string[] };
  field: { result: { position: number; order: string[] } | null; views: { key: string; loaded: boolean; tier: string }[] };
  m3: { respawns: number; help: { offer?: boolean } };
};
type Info = { mode: string; weather: string; car: { x: number; z: number; heading: number; speed: number }; race: RaceInfo };
type Hooks = { info(): Info; advance(n: number): number; film(o: object | null): boolean; raceTest(o: object): { x: number; z: number; heading: number } };
const hooks = (w: Window) => (w as unknown as { __waterfront: Hooks }).__waterfront;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** One look at the road: the car, the race, and the course's centre line `near` and `far` m ahead. */
async function look(page: Page, ticks: number) {
  return page.evaluate((n) => {
    const w = (window as unknown as { __waterfront: Hooks }).__waterfront;
    if (n > 0) w.advance(n);
    const i = w.info(), s = i.race.player.best, v = Math.abs(i.car.speed);
    const at = (d: number) => { const p = w.raceTest({ routeAt: [s + d, 0] }); return { x: p.x, z: p.z, heading: p.heading }; };
    return {
      phase: i.race.phase, t: i.race.raceSeconds, s, finish: i.race.course.finish,
      car: { x: i.car.x, z: i.car.z, heading: i.car.heading, speed: i.car.speed },
      near: at(18 + v * 0.7), far: at(70 + v * 1.2),
      respawns: i.race.m3.respawns, stuck: Boolean(i.race.m3.help.offer),
    };
  }, ticks);
}

// A small view: under the software renderer a frame is drawn between the driver's looks, and its cost is the test's time.
test.use({ viewport: { width: 480, height: 300 } });

test("a new player races the first race from the menu to the finish with the keyboard", async ({ page }) => {
  test.setTimeout(25 * 60_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  // No weather, no view: what a first visit gets (perf adds the test hooks, opening=1 keeps the opening with them).
  await page.goto("/waterfront/?opening=1&perf=1&mute=1&quality=low&analytics=off", { waitUntil: "domcontentloaded" });
  const race = page.locator("#sticky-intro-race");
  await expect(race).toBeEnabled({ timeout: 300_000 });
  await page.waitForFunction(() => (window as unknown as { __waterfront?: Hooks }).__waterfront?.info().mode === "intro", null, { timeout: 300_000 });
  expect((await page.evaluate(() => (window as unknown as { __waterfront: Hooks }).__waterfront.info().weather))).toBe("clear");

  await race.evaluate((b: HTMLButtonElement) => b.click());
  // From here the race runs only when the test steps it (the drawn frames add no time of their own), so
  // the driver's reactions are the same on a fast machine and a slow one.
  await page.evaluate(() => (window as unknown as { __waterfront: Hooks }).__waterfront.film({ clock: true }));

  // The grid and the countdown.
  let seen = await look(page, 0);
  for (let k = 0; k < 120 && seen.phase !== "racing"; k++) seen = await look(page, 30);
  expect(seen.phase).toBe("racing");
  const start = await page.evaluate(() => (window as unknown as { __waterfront: Hooks }).__waterfront.info().race);
  expect(start.course.id).toBe("opening");
  // Floating arrows: the boards and the gates, and nothing standing under them.
  expect(start.waypoints.boards).toBeGreaterThan(0);
  expect(start.waypoints.gates).toBeGreaterThan(0);
  expect(start.waypoints.meshes.sort()).toEqual(["race:gates", "race:turn-boards"]);
  // The other cars are on the grid (Dax, and the six drawn here).
  expect(start.field.views).toHaveLength(6);

  // The driver. Keys go down and up as a person's would; each look is a fifth of a second of the race, a person's reaction time.
  const held = new Set<string>();
  const set = async (key: string, on: boolean) => {
    if (on === held.has(key)) return;
    if (on) { held.add(key); await page.keyboard.down(key); } else { held.delete(key); await page.keyboard.up(key); }
  };
  const TOP = 30, CORNER = 19; // (m/s: 67 mph on the straights, 43 mph into a bend)
  let slowest = Infinity, stuckLooks = 0;
  const trace: string[] = [];
  for (let k = 0; k < 1200 && seen.phase === "racing"; k++) {
    const { car, near, far } = seen;
    const steer = wrap(Math.atan2(near.x - car.x, -(near.z - car.z)) - car.heading);
    const bend = Math.abs(wrap(far.heading - car.heading));
    const want = bend > 0.3 ? CORNER : TOP;
    await set("d", steer > 0.035);
    await set("a", steer < -0.035);
    await set("w", car.speed < want);
    await set("s", car.speed > want + 5);
    seen = await look(page, 12);
    if (seen.t > 6 && seen.phase === "racing") {
      slowest = Math.min(slowest, seen.car.speed);
      // (a knocked-down signal pole or a brush with a wall slows the taxi; standing still is the fault)
      if (Math.abs(seen.car.speed) < 1) stuckLooks++;
    }
    if (k % 25 === 0) trace.push(`${seen.t.toFixed(1)}s ${seen.s.toFixed(0)}m ${seen.car.speed.toFixed(1)}m/s`);
    expect(seen.stuck, `the taxi stuck on the course (${trace.join(" | ")})`).toBe(false);
  }
  for (const key of [...held]) await set(key, false);

  expect(seen.phase, `the race did not finish (${trace.join(" | ")})`).not.toBe("racing");
  expect(seen.s).toBeGreaterThanOrEqual(seen.finish);
  expect(seen.respawns).toBe(0);
  expect(stuckLooks, `stopped on the course; slowest ${slowest.toFixed(1)} m/s`).toBeLessThanOrEqual(2);
  expect(seen.t).toBeLessThan(120);
  // The result is on the board (this driver never passes 67 mph, so its place is not the point).
  let result: RaceInfo["field"]["result"] = null;
  for (let k = 0; k < 60 && !result; k++) {
    result = await page.evaluate(() => { const w = (window as unknown as { __waterfront: Hooks }).__waterfront; w.advance(60); return w.info().race.field.result; });
  }
  expect(result).not.toBeNull();
  expect(result!.position).toBeGreaterThanOrEqual(1);
  expect(result!.order).toHaveLength(8);
  expect(errors).toEqual([]);
});
