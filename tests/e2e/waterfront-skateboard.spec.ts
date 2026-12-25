import { expect, test } from "@playwright/test";

// The falling body in the real game: a hill run on the skateboard, and a dive out of a moving car (waterfront/bail).
//
// The hill run (waterfront/skateboard): out of the car and onto the board at the top of
// Hyde Street, down to the water on the game's own streets, among its own cars and people, and back at the wheel.
type Info = { phase: string; s: number; d: number; length: number; clock: number; speed: number; falls: number; score: { points: number; air: number; top: number } };
type Result = { hill: string; points: number; stars: number; cash: number; falls: number; topMph: number; lines: string[] };
type Game = {
  __waterfront: {
    info(): { mode: string; onFoot: { x: number; y: number; z: number; speed: number } | null; car: { x: number; z: number; speed: number; lateral: number; grounded: boolean } };
    advance(n?: number): number; film(o: { clock: boolean } | null): boolean; placeCar(x: number, z: number, heading: number, speed?: number): boolean;
  };
  __fogSkate: {
    on: boolean; top(id: string): { x: number; z: number; heading: number }; info(): Info | null; stop(): void; drive(): boolean;
    start(o: { hill: string; onDone?(r: Result): void }): Promise<boolean>;
  };
  __skateDone?: Result;
};

test("a hill run on the skateboard: down Hyde Street to the water, and back in the car; then out of the car at 30 mph", async ({ page }) => {
  test.setTimeout(1_200_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.setViewportSize({ width: 480, height: 270 });
  await page.goto("/waterfront/?view=north-beach&weather=clear&quality=low&perf=1", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (window as unknown as Partial<Game>).__waterfront?.info().mode === "intro", null, { timeout: 600_000 });
  await page.evaluate(() => (document.getElementById("drive") as HTMLButtonElement).click());
  await page.waitForFunction(() => { const w = window as unknown as Partial<Game>; return w.__waterfront?.info().mode === "driver" && Boolean(w.__fogSkate); }, null, { timeout: 600_000 });
  // (the sim runs only when the test says so)
  const begun = await page.evaluate(async () => {
    const w = window as unknown as Game, top = w.__fogSkate.top("hyde");
    w.__waterfront.film({ clock: true });
    w.__waterfront.placeCar(top.x, top.z, top.heading);
    return w.__fogSkate.start({ hill: "hyde", onDone: (r) => { w.__skateDone = r; } });
  });
  expect(begun).toBe(true);
  const run = await page.evaluate(async () => {
    const w = window as unknown as Game, seen: Info[] = [];
    // (90 s of the ride in half seconds, each followed by a moment for the page)
    for (let i = 0; i < 180 && !w.__skateDone; i++) { w.__waterfront.advance(30); const now = w.__fogSkate.info(); if (now) seen.push(now); await new Promise((r) => setTimeout(r)); }
    return { seen, done: w.__skateDone ?? null };
  });
  const last = run.seen.at(-1)!;
  expect(run.done, "the bottom was reached: " + JSON.stringify(last)).not.toBeNull();
  expect(run.done!.hill).toBe("hyde");
  expect(run.done!.topMph, "no brakes on a steep hill").toBeGreaterThan(28);
  expect(run.done!.stars).toBeGreaterThanOrEqual(1);
  expect(run.done!.cash).toBeGreaterThanOrEqual(20);
  expect(run.done!.lines).toHaveLength(3);
  expect(run.seen.every((i) => Math.abs(i.d) < 16), "on the street all the way").toBe(true);
  // Back at the wheel near the bottom, and nothing of the board stays.
  const top = await page.evaluate(() => (window as unknown as Game).__fogSkate.top("hyde"));
  const after = await page.evaluate(() => { const w = window as unknown as Game; return { drove: w.__fogSkate.drive(), on: w.__fogSkate.on, car: w.__waterfront.info().car }; });
  expect(after).toMatchObject({ drove: true, on: false });
  expect(Math.hypot(after.car.x - top.x, after.car.z - top.z)).toBeGreaterThan(450);
  // F at 30 mph: the driver tumbles after the car and stands again, and the empty car rolls on and comes to rest.
  const dive = await page.evaluate((top) => {
    const w = (window as unknown as Game).__waterfront, seen: { t: number; driver: number; speed: number; car: number; rolling: number }[] = [];
    w.placeCar(top.x, top.z, top.heading, 13.4);
    w.advance(10);
    const from = w.info().car;
    for (const type of ["keydown", "keyup"]) window.dispatchEvent(new KeyboardEvent(type, { key: "f", bubbles: true }));
    for (let i = 1; i <= 100; i++) {
      w.advance(15);
      const { onFoot, car } = w.info();
      if (!onFoot) break;
      seen.push({ t: i / 4, driver: Math.hypot(onFoot.x - from.x, onFoot.z - from.z), speed: onFoot.speed, car: Math.hypot(car.x - from.x, car.z - from.z), rolling: Math.hypot(car.speed, car.lateral) });
    }
    return seen;
  }, top);
  expect(dive, "out of the car, and on foot from then on").toHaveLength(100);
  expect(dive[0]!.speed, "the body keeps the speed of the car").toBeGreaterThan(5);
  expect(dive[1]!.rolling, "the car goes on by itself").toBeGreaterThan(5);
  const end = dive.at(-1)!;
  expect(end.driver).toBeGreaterThan(8);
  expect(end.car, "farther than the driver").toBeGreaterThan(end.driver);
  expect(Math.abs(end.speed) + end.rolling, "both at rest: " + JSON.stringify(end)).toBe(0);
  // F while the car jumps over the first crossing: a leap out, down the street with the car's speed, on the feet again.
  const leap = await page.evaluate((top) => {
    const w = (window as unknown as Game).__waterfront;
    w.placeCar(top.x, top.z, top.heading, 26.8);
    let air = 0;
    for (let i = 0; i < 300 && air < 16; i++) { w.advance(1); air = w.info().car.grounded ? 0 : air + 1; }
    const from = w.info().car;
    for (const type of ["keydown", "keyup"]) window.dispatchEvent(new KeyboardEvent(type, { key: "f", bubbles: true }));
    w.advance(1);
    const out = Boolean(w.info().onFoot);
    w.advance(360);
    const last = w.info().onFoot;
    return { air, out, far: last ? Math.hypot(last.x - from.x, last.z - from.z) : 0, speed: Math.abs(last?.speed ?? 9) };
  }, top);
  expect(leap).toMatchObject({ air: 16, out: true, speed: 0 });
  expect(leap.far, "on with the car").toBeGreaterThan(20);
  // F on the moving board, one second into a run: a tumble, then on foot, and the run is over.
  const off = await page.evaluate(async () => {
    const w = window as unknown as Game;
    const begun = await w.__fogSkate.start({ hill: "hyde" });
    w.__waterfront.advance(60);
    for (const type of ["keydown", "keyup"]) window.dispatchEvent(new KeyboardEvent(type, { key: "f", bubbles: true }));
    let still = 0, hop = 0, last = w.__waterfront.info().onFoot;
    // (step by step: the moment the board is gone must not move the driver)
    for (let i = 0; i < 270; i++) {
      const on = w.__fogSkate.on;
      w.__waterfront.advance(1);
      const now = w.__waterfront.info().onFoot;
      if (on && !w.__fogSkate.on && now && last) hop = Math.hypot(now.x - last.x, now.y - last.y, now.z - last.z);
      if (!w.__fogSkate.on) still++;
      last = now;
    }
    return { begun, on: w.__fogSkate.on, foot: Boolean(last), smooth: hop < 0.2, early: still > 30 };
  });
  expect(off).toEqual({ begun: true, on: false, foot: true, smooth: true, early: true });
  expect(errors).toEqual([]);
});
