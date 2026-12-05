import { expect, test } from "@playwright/test";

// Jump there (from earthonline's map teleport, Dec 2026): from the L map the cab is put on the street at the
// waypoint at once. In free roam it lands in a clear lane near the waypoint, facing along the street; with no
// waypoint it stays where it is.

type Hooks = { info(): { mode: string; car: { x: number; z: number } } };
type Playground = {
  setWaypoint(t: { x: number; z: number }): { x: number; z: number } | null;
  waypoint(): { x: number; z: number } | null;
  jumpToWaypoint(): boolean;
  clearWaypoint(): void;
};
type W = { __waterfront: Hooks; __fogPlayground: Playground };

test("Jump there puts the cab on the waypoint's street, and does nothing without a waypoint", async ({ page }) => {
  test.setTimeout(900_000);
  await page.goto("/waterfront/?view=ferry&weather=clear&quality=low&perf=1", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (window as unknown as { __waterfront?: Hooks }).__waterfront?.info().mode === "intro", null, { timeout: 600_000 });
  // (under the software renderer a frame takes seconds: click from the page, not with the pointer)
  await page.evaluate(() => (document.getElementById("drive") as HTMLButtonElement).click());
  await page.waitForFunction(() => (window as unknown as W).__waterfront.info().mode === "driver" && Boolean((window as unknown as W).__fogPlayground), null, { timeout: 600_000 });

  const before = await page.evaluate(() => (window as unknown as W).__waterfront.info().car);
  // No waypoint: refused, the cab stays put.
  expect(await page.evaluate(() => { const w = window as unknown as W; w.__fogPlayground.clearWaypoint(); return w.__fogPlayground.jumpToWaypoint(); })).toBe(false);

  // Bay St at The Embarcadero, about 2 km from the Ferry Building start.
  const wp = await page.evaluate(() => (window as unknown as W).__fogPlayground.setWaypoint({ x: -1010, z: -1335 }));
  expect(wp).not.toBeNull();
  expect(Math.hypot(wp!.x - before.x, wp!.z - before.z)).toBeGreaterThan(1000);
  expect(await page.evaluate(() => (window as unknown as W).__fogPlayground.jumpToWaypoint())).toBe(true);
  const after = await page.evaluate(() => (window as unknown as W).__waterfront.info());
  expect(after.mode).toBe("driver");
  expect(Math.hypot(after.car.x - wp!.x, after.car.z - wp!.z)).toBeLessThan(40);
  // A plain waypoint is reached by the jump, so it is cleared.
  expect(await page.evaluate(() => (window as unknown as W).__fogPlayground.waypoint())).toBeNull();
});
