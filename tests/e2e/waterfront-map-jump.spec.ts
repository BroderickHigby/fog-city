import { expect, test } from "@playwright/test";

// Jump there (from earthonline's map teleport, Dec 2026): from the city map the car is put on the street at the waypoint at
// once, under the loading picture. It lands in a clear lane near the waypoint, facing along the street, also with a pickup
// booked, which ends (owner, 2026-12-24: "if I press jump there, it should just allow me to jump"). With no waypoint it
// stays where it is.

type Hooks = {
  info(): { mode: string; phase?: string | null; car: { x: number; z: number; heading: number; speed: number }; lostNumbers: number; waterCrash: { phase: string } };
  placeCar(x: number, z: number, heading: number, speed?: number): boolean;
  advance(n: number): number;
};
type Playground = {
  setWaypoint(t: { x: number; z: number } | { id: string }): { x: number; z: number } | null;
  list(): { id: string; kind: string; start: { x: number; z: number; heading?: number } }[];
  waypoint(): { x: number; z: number } | null;
  jumpToWaypoint(): boolean;
  hopping(): boolean;
  clearWaypoint(): void;
  state(): { phase: string; dismissed: string | null };
  openMap(): void;
  closeMap(): void;
  map(): { open: boolean; pins: number; size: [number, number]; project(x: number, z: number): { x: number; y: number } | null; look(x: number, z: number, k?: number): void };
};
type W = { __waterfront: Hooks; __fogPlayground: Playground };

/** The picture that covers a jump is gone: the game shows again. */
const landed = (page: import("@playwright/test").Page) => page.waitForFunction(() => !(window as unknown as W).__fogPlayground.hopping(), null, { timeout: 120_000 });

/** Open the city map centred on (x, z). The map's first frame fits the whole city, so wait for it before looking. */
async function openMapAt(page: import("@playwright/test").Page, at: { x: number; z: number }) {
  await page.evaluate(() => (window as unknown as W).__fogPlayground.openMap());
  await page.waitForFunction(() => (window as unknown as W).__fogPlayground.map().size[0] > 0, null, { timeout: 120_000 });
  await page.evaluate(({ x, z }) => (window as unknown as W).__fogPlayground.map().look(x, z, 0.6), at);
}

test("Jump there puts the cab on the waypoint's street, and does nothing without a waypoint; a double-click on the map does the same", async ({ page }) => {
  test.setTimeout(900_000);
  await page.goto("/waterfront/?view=ferry&weather=clear&quality=low&perf=1", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (window as unknown as { __waterfront?: Hooks }).__waterfront?.info().mode === "intro", null, { timeout: 600_000 });
  // (under the software renderer a frame takes seconds: click from the page, not with the pointer)
  await page.evaluate(() => (document.getElementById("drive") as HTMLButtonElement).click());
  await page.waitForFunction(() => (window as unknown as W).__waterfront.info().mode === "driver" && Boolean((window as unknown as W).__fogPlayground), null, { timeout: 600_000 });

  const before = await page.evaluate(() => (window as unknown as W).__waterfront.info().car);
  // No waypoint: refused, the cab stays put.
  expect(await page.evaluate(() => { const w = window as unknown as W; w.__fogPlayground.clearWaypoint(); return w.__fogPlayground.jumpToWaypoint(); })).toBe(false);

  // A pickup is booked: it must not stop the jump. (On 2026-12-24 it did, for all three buttons of the map.)
  await page.evaluate(() => (document.getElementById("hail") as HTMLButtonElement).click());
  await page.waitForFunction(() => (window as unknown as W).__waterfront.info().phase === "pickup", null, { timeout: 120_000 });

  // Bay St at The Embarcadero, about 2 km from the Ferry Building start.
  const wp = await page.evaluate(() => (window as unknown as W).__fogPlayground.setWaypoint({ x: -1010, z: -1335 }));
  expect(wp).not.toBeNull();
  expect(Math.hypot(wp!.x - before.x, wp!.z - before.z)).toBeGreaterThan(1000);
  expect(await page.evaluate(() => (window as unknown as W).__fogPlayground.jumpToWaypoint())).toBe(true);
  await landed(page);
  const after = await page.evaluate(() => (window as unknown as W).__waterfront.info());
  expect(after.mode).toBe("driver");
  expect(after.phase ?? null).toBeNull();
  expect(Math.hypot(after.car.x - wp!.x, after.car.z - wp!.z)).toBeLessThan(40);
  // A plain waypoint is reached by the jump, so it is cleared.
  expect(await page.evaluate(() => (window as unknown as W).__fogPlayground.waypoint())).toBeNull();

  // A number that gets lost in the car's state costs the speed, not the game (Dec 24, 2026: a blast without a
  // place made the speed "NaN", and the game stopped): the car stands where it was, and W drives it on.
  const lost = await page.evaluate(() => {
    const w = (window as unknown as W).__waterfront;
    // (one step first: the game goes back to the last place that a step or a frame has seen, and on a slow machine
    // no frame has come since the jump)
    w.advance(1);
    const was = w.info().car;
    w.placeCar(was.x, was.z, was.heading, NaN);
    w.advance(5);
    const stood = w.info();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "w" }));
    w.advance(120);
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "w" }));
    const on = w.info().car;
    return { stood: Math.hypot(stood.car.x - was.x, stood.car.z - was.z), speed: stood.car.speed, times: stood.lostNumbers, on: Math.hypot(on.x - was.x, on.z - was.z) };
  });
  expect(lost).toMatchObject({ speed: 0, times: 1 });
  expect(lost.stood).toBeLessThan(1);
  expect(lost.on).toBeGreaterThan(2);

  // A real double-click on a street of the open map goes there too: Jackson St at Front St, about 1.4 km back.
  const target = { x: -507, z: -160 };
  await openMapAt(page, target);
  const at = await page.evaluate(({ x, z }) => (window as unknown as W).__fogPlayground.map().project(x, z), target);
  expect(at).not.toBeNull();
  await page.mouse.dblclick(at!.x, at!.y);
  await page.waitForFunction(({ x, z }) => { const c = (window as unknown as W).__waterfront.info().car; return Math.hypot(c.x - x, c.z - z) < 60; }, target, { timeout: 120_000 });
  expect(await page.evaluate(() => (window as unknown as W).__fogPlayground.map().open)).toBe(false);
  await landed(page);

  // A single click sets a waypoint and a single click on it clears it again; a right-click clears it too.
  // (Bay St again: a waypoint next to the cab would count as reached at once)
  const far = { x: -1010, z: -1335 };
  await openMapAt(page, far);
  // (activity pins hidden, so no click lands on a pin, which would choose that activity instead)
  const legend = () => page.evaluate(() => document.querySelectorAll<HTMLButtonElement>("#pg-map .legend button").forEach((b) => b.click()));
  await legend();
  await page.waitForFunction(() => (window as unknown as W).__fogPlayground.map().pins === 0, null, { timeout: 60_000 });
  const spot = (await page.evaluate(({ x, z }) => (window as unknown as W).__fogPlayground.map().project(x, z), far))!;
  const waypoint = () => page.evaluate(() => (window as unknown as W).__fogPlayground.waypoint());
  await page.mouse.click(spot.x, spot.y);
  await page.waitForFunction(() => Boolean((window as unknown as W).__fogPlayground.waypoint()), null, { timeout: 60_000 });
  const set = (await waypoint())!;
  const onScreen = (await page.evaluate(({ x, z }) => (window as unknown as W).__fogPlayground.map().project(x, z), set))!;
  await page.waitForTimeout(800); // (well past any double-click interval)
  await page.mouse.click(onScreen.x, onScreen.y);
  await page.waitForFunction(() => !(window as unknown as W).__fogPlayground.waypoint(), null, { timeout: 60_000 });
  await page.mouse.click(spot.x, spot.y);
  await page.waitForFunction(() => Boolean((window as unknown as W).__fogPlayground.waypoint()), null, { timeout: 60_000 });
  await page.mouse.click(spot.x + 120, spot.y, { button: "right" });
  await page.waitForFunction(() => !(window as unknown as W).__fogPlayground.waypoint(), null, { timeout: 60_000 });
  await legend();
  await page.evaluate(() => (window as unknown as W).__fogPlayground.closeMap());

  // A place on the map is a place to drive: a challenge that happens to start beside it opens no card. (On 2026-12-25
  // a jump to Ocean Beach ended behind the card of a photo hunt.) Its card comes when the player comes by.
  const beside = await page.evaluate(() => {
    const p = (window as unknown as W).__fogPlayground, c = p.list().find((d) => d.kind === "photo")!, wp = p.setWaypoint({ x: c.start.x, z: c.start.z })!;
    return { id: c.id, start: c.start, wp, jumped: p.jumpToWaypoint() };
  });
  expect(beside.jumped).toBe(true);
  await landed(page);
  await page.waitForTimeout(1500);
  const parked = await page.evaluate(() => { const w = window as unknown as W; return { car: w.__waterfront.info().car, state: w.__fogPlayground.state() }; });
  expect(Math.hypot(parked.car.x - beside.start.x, parked.car.z - beside.start.z)).toBeLessThan(40);
  expect(parked.state).toMatchObject({ phase: "free", dismissed: beside.id });

  // An activity with its own start line (a stunt jump) is joined standing on that line, even when the jump is
  // made in the second after the cab drove into the bay: the crash's pending respawn must not pull it back.
  const jump = await page.evaluate(() => (window as unknown as W).__fogPlayground.list().find((c) => c.kind === "jump" && c.start.heading !== undefined)!);
  // (one page task: the crash is staged, seen in its burst and jumped from before the game can step again)
  const staged = await page.evaluate((id) => {
    const w = (window as unknown as W).__waterfront, p = (window as unknown as W).__fogPlayground;
    w.placeCar(300, 0, Math.PI / 2, 14); // 300 m east of the clock tower, heading east: off the seawall into the bay
    w.advance(40);
    const phase = w.info().waterCrash.phase;
    if (phase !== "burst") return { phase, jumped: false };
    p.setWaypoint({ id });
    return { phase, jumped: p.jumpToWaypoint() };
  }, jump.id);
  expect(staged).toEqual({ phase: "burst", jumped: true });
  // 1.5 s of game time, past the 1.05 s at which a crash respawns the cab
  const onLine = await page.evaluate(() => { const w = (window as unknown as W).__waterfront; w.advance(90); return w.info(); });
  expect(onLine.waterCrash.phase).toBe("driving");
  expect(Math.hypot(onLine.car.x - jump.start.x, onLine.car.z - jump.start.z)).toBeLessThan(3);
});
