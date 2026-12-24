import { expect, test } from "@playwright/test";

// A hill run on the skateboard (waterfront/skateboard) in the real game: out of the car and onto the board at the top of
// Hyde Street, down to the water on the game's own streets, among its own cars and people, and back at the wheel.
type Info = { phase: string; s: number; d: number; length: number; clock: number; speed: number; falls: number; score: { points: number; air: number; top: number } };
type Result = { hill: string; points: number; stars: number; cash: number; falls: number; topMph: number; lines: string[] };
type Game = {
  __waterfront: {
    info(): { mode: string; walking?: unknown; car: { x: number; z: number; speed: number } };
    advance(n?: number): number; film(o: { clock: boolean } | null): boolean; placeCar(x: number, z: number, heading: number): boolean;
  };
  __fogSkate: {
    on: boolean; top(id: string): { x: number; z: number; heading: number }; info(): Info | null; stop(): void; drive(): boolean;
    start(o: { hill: string; onDone?(r: Result): void }): Promise<boolean>;
  };
  __skateDone?: Result;
};

test("a hill run on the skateboard: down Hyde Street to the water, and back in the car", async ({ page }) => {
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
  expect(errors).toEqual([]);
});
