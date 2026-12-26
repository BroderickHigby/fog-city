import { expect, test } from "@playwright/test";

// Out of a moving car in the real game (waterfront/bail), at the top of Hyde Street, among its own cars and people.
type Game = {
  __waterfront: {
    info(): { mode: string; walkingBody: boolean; onFoot: { x: number; y: number; z: number; speed: number } | null; car: { x: number; z: number; speed: number; lateral: number; grounded: boolean } };
    advance(n?: number): number; film(o: { clock: boolean } | null): boolean; placeCar(x: number, z: number, heading: number, speed?: number): boolean;
  };
};
const TOP = { x: -2282.4, z: -721.2, heading: Math.atan2(-16.4, 103.4) };

test("out of the car at 30 mph and out of a car in the air: on the feet again, and the empty car comes to rest", async ({ page }) => {
  test.setTimeout(1_200_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.setViewportSize({ width: 480, height: 270 });
  await page.goto("/waterfront/?view=north-beach&weather=clear&quality=low&perf=1", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (window as unknown as Partial<Game>).__waterfront?.info().mode === "intro", null, { timeout: 600_000 });
  await page.evaluate(() => (document.getElementById("drive") as HTMLButtonElement).click());
  await page.waitForFunction(() => (window as unknown as Partial<Game>).__waterfront?.info().mode === "driver", null, { timeout: 600_000 });
  // (the sim runs only when the test says so)
  await page.evaluate(() => (window as unknown as Game).__waterfront.film({ clock: true }));
  // F in the first seconds of a visit: nobody leaves the seat before the body that walks is there to be seen.
  const early = await page.evaluate((top) => {
    const w = (window as unknown as Game).__waterfront;
    w.placeCar(top.x, top.z, top.heading, 13.4);
    w.advance(10);
    const there = w.info().walkingBody;
    for (const type of ["keydown", "keyup"]) window.dispatchEvent(new KeyboardEvent(type, { key: "f", bubbles: true }));
    w.advance(1);
    return { there, out: Boolean(w.info().onFoot) };
  }, TOP);
  expect(early.out, "out with a body, or still at the wheel").toBe(early.there);
  await page.waitForFunction(() => (window as unknown as Game).__waterfront.info().walkingBody, null, { timeout: 120_000 });
  await page.evaluate(() => (window as unknown as Game).__waterfront.advance(1));
  expect(await page.evaluate(() => Boolean((window as unknown as Game).__waterfront.info().onFoot)), "out as soon as it is there").toBe(true);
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
  }, TOP);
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
  }, TOP);
  expect(leap).toMatchObject({ air: 16, out: true, speed: 0 });
  expect(leap.far, "on with the car").toBeGreaterThan(20);
  expect(errors).toEqual([]);
});
