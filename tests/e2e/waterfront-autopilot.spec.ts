import { expect, test, type Page } from "@playwright/test";

// Click-to-drive (owner, 2026-12-04: "clicking the map could make the car drive itself there"). In the real game:
// a waypoint set on the L map, then its card's "Drive me there" hands the cab to Ride Along's self-driving along the
// streets; a press of the accelerator takes the wheel back at once, and left alone the cab pulls up at the waypoint
// and gives the wheel back. A cab that cannot move is put on free road by the game and drives itself on.

type Info = {
  mode: string;
  car: { x: number; z: number; heading: number; speed: number };
  autopilot: { name: string | null; left: number; stop: { x: number; z: number } } | null;
  autopilotEnded: string | null;
  routeMetres: number;
};
type Hooks = { info(): Info; advance(n: number): number; placeCar(x: number, z: number, heading: number): boolean };
type Playground = {
  setWaypoint(t: { x: number; z: number }): { name: string } | null;
  waypoint(): { name: string } | null;
  openMap(): void;
};
const info = (page: Page) => page.evaluate(() => (window as unknown as { __waterfront: Hooks }).__waterfront.info());
const advance = (page: Page, ticks: number) => page.evaluate((n) => (window as unknown as { __waterfront: Hooks }).__waterfront.advance(n), ticks);

/** A waypoint `metres` ahead of the cab, or the point `metres`, set on the map, and the map's own "Drive me there" pressed. */
async function driveAhead(page: Page, metres: number | { x: number; z: number }) {
  const wp = await page.evaluate((m) => {
    const w = window as unknown as { __waterfront: Hooks; __fogPlayground: Playground };
    const { x, z, heading } = w.__waterfront.info().car;
    const set = w.__fogPlayground.setWaypoint(typeof m === "number" ? { x: x + Math.sin(heading) * m, z: z - Math.cos(heading) * m } : m);
    w.__fogPlayground.openMap();
    return set;
  }, metres);
  expect(wp, "a waypoint on a street ahead").not.toBeNull();
  // (the game frame is slow under software GL: click the button in the page, not through Playwright's wait for it)
  await page.waitForFunction(() => Boolean(document.querySelector("#pg-map .sel button.drive")), null, { timeout: 60_000 });
  const label = await page.evaluate(() => {
    const b = document.querySelector("#pg-map .sel button.drive") as HTMLButtonElement;
    b.click();
    return b.textContent;
  });
  expect(label).toBe("Drive me there");
}

test("Drive me there: the cab drives itself to the map's waypoint, the accelerator takes the wheel back, and it pulls up there", async ({ page }) => {
  // The city boots under software WebGL in about 2 minutes.
  test.setTimeout(600_000);
  await page.goto("/waterfront/?view=ferry&weather=clear&quality=low&perf=1", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (window as unknown as { __waterfront?: Hooks }).__waterfront?.info().mode === "intro", null, { timeout: 600_000 });
  await page.evaluate(() => (document.getElementById("drive") as HTMLButtonElement).click());
  await page.waitForFunction(() => (window as unknown as { __waterfront: Hooks }).__waterfront.info().mode === "driver", null, { timeout: 600_000 });
  await page.waitForFunction(() => Boolean((window as unknown as { __fogPlayground?: Playground }).__fogPlayground), null, { timeout: 60_000 });

  // 1. The cab drives itself: Ride Along's driving, the map closed, the cab moving along its way.
  await driveAhead(page, 400);
  let now = await info(page);
  expect(now.mode).toBe("tour");
  expect(now.autopilot).not.toBeNull();
  expect(await page.evaluate(() => Boolean(document.getElementById("pg-map")?.offsetParent))).toBe(false);
  const from = now.routeMetres;
  await advance(page, 300);
  now = await info(page);
  expect(now.mode).toBe("tour");
  expect(now.routeMetres - from, "the cab moved along its way by itself").toBeGreaterThan(5);

  // 2. The accelerator takes the wheel back at once.
  await page.keyboard.down("ArrowUp");
  for (let i = 0; i < 20 && (await info(page)).mode !== "driver"; i++) await advance(page, 6);
  await page.keyboard.up("ArrowUp");
  now = await info(page);
  expect(now.mode).toBe("driver");
  expect(now.autopilot).toBeNull();
  expect(now.autopilotEnded).toBe("taken");

  // 3. Left alone, the cab pulls up at the waypoint and the wheel is the driver's again.
  await advance(page, 120);
  await driveAhead(page, 300);
  expect((await info(page)).mode).toBe("tour");
  for (let i = 0; i < 60 && (await info(page)).mode === "tour"; i++) await advance(page, 600);
  now = await info(page);
  expect(now.mode).toBe("driver");
  expect(now.autopilotEnded).toBe("arrived");
  expect(Math.abs(now.car.speed)).toBeLessThan(0.6);
  // The waypoint is done with once the cab is there.
  await page.waitForFunction(() => (window as unknown as { __fogPlayground: Playground }).__fogPlayground.waypoint() === null, null, { timeout: 30_000 });

  // 4. The cab stands with its nose at the Ferry Building's wall and cannot move. After some seconds the game puts it
  // on free road (recovery.mjs createTourStallMonitor), and it drives itself on: only the player takes the wheel.
  await page.evaluate(() => (window as unknown as { __waterfront: Hooks }).__waterfront.placeCar(-15.5, 6.5, 0.94));
  await advance(page, 60);
  await driveAhead(page, { x: -175, z: -190 });
  let put = 0, was = (await info(page)).car;
  for (let i = 0; i < 1200; i++) {
    await advance(page, 30);
    now = await info(page);
    // (more than the car's own way in half a second: it was put there)
    if (Math.abs(was.speed) < 1 && Math.hypot(now.car.x - was.x, now.car.z - was.z) > 5) put++;
    was = now.car;
    if (now.mode !== "tour") break;
  }
  expect(put, "the game put the cab on free road").toBeGreaterThan(0);
  expect(now.autopilotEnded).toBe("arrived");
});
