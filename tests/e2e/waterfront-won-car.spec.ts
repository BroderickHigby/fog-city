import { expect, test, type Page } from "@playwright/test";

// A car won from a rival, parked from the garage ("Park it by your car"), stands in the street by
// the taxi: the game has a record of it that is not taken, so it is drawn, solid and has a door.
// Before, the record was the one of a car the player starts in (taken): the garage said "Parked
// behind your taxi" and nothing was in the street (playthrough progress-rematch-wes, 2026-12-14).

type Near = { id: string; model: string; sports: boolean; d: number };
type Hooks = {
  info(): { mode: string; car: { x: number; z: number; speed: number }; vehicle: string };
  vehiclesNear(x: number, z: number, r?: number): { parked: Near[]; strays: Near[] };
};
type Progress = { grant(kind: string, id: string, source?: string): boolean; open(tab?: string): Promise<unknown>; info(): { store: { owned: { car: string[] } } } };
type Game = { __waterfront: Hooks; fogCityProgress: Progress };

const WON = "parked:won:wes-pickup";
const WON_SPORTS = "parked:won:dax-spider";

/** The garage: the car's tile, then "Park it by your car". Then the car is in the street (its model loads in real time) and the garage has closed. */
async function parkFromGarage(page: Page, car: string, id: string) {
  await page.evaluate(async () => { await (window as unknown as Game).fogCityProgress.open("paint"); });
  await page.waitForFunction((c) => Boolean(document.querySelector(`#pg-garage:not([hidden]) .pg-cars [data-car="${c}"]`)), car, { timeout: 300_000 });
  // (under the software renderer a frame takes seconds: click from the page, not with the pointer)
  await page.evaluate((c) => (document.querySelector(`#pg-garage .pg-cars [data-car="${c}"]`) as HTMLButtonElement).click(), car);
  await page.waitForFunction((c) => Boolean(document.querySelector(`#pg-garage .pg-cars [data-car="${c}"][aria-pressed="true"]`) && document.querySelector('#pg-garage [data-action="park"]')), car, { timeout: 120_000 });
  await page.evaluate(() => (document.querySelector('#pg-garage [data-action="park"]') as HTMLButtonElement).click());
  await page.waitForFunction((won) => {
    const w = (window as unknown as Game).__waterfront, c = w.info().car;
    return w.vehiclesNear(c.x, c.z, 40).strays.some((v) => v.id === won);
  }, id, { timeout: 420_000, polling: 250 });
  await page.waitForFunction(() => (document.getElementById("pg-garage") as HTMLElement).hidden, null, { timeout: 120_000 });
}
/** The won cars in the street near the taxi: the strays, and the parked fleet (none is there). */
const wonCars = (page: Page) =>
  page.evaluate(() => {
    const w = (window as unknown as Game).__waterfront, c = w.info().car, near = w.vehiclesNear(c.x, c.z, 40);
    const won = (list: Near[]) => list.filter((v) => v.id.startsWith("parked:won:")).map((v) => ({ id: v.id, model: v.model, sports: v.sports, d: v.d }));
    return { strays: won(near.strays), parked: won(near.parked), vehicle: w.info().vehicle };
  });

test("a won car parked from the garage stands in the street by the taxi", async ({ page }) => {
  test.setTimeout(1_500_000);
  await page.goto("/waterfront/?view=marina&weather=clear&quality=low&perf=1&events=off", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (window as unknown as Partial<Game>).__waterfront?.info().mode === "intro", null, { timeout: 600_000 });
  // (under the software renderer a frame takes seconds: click from the page, not with the pointer)
  await page.evaluate(() => (document.getElementById("drive") as HTMLButtonElement).click());
  await page.waitForFunction(() => (window as unknown as Game).__waterfront.info().mode === "driver", null, { timeout: 600_000 });

  // ---- The player owns Wes's pickup (a won rematch grants it through this same door).
  const owned = await page.evaluate(() => {
    const p = (window as unknown as Game).fogCityProgress;
    const added = p.grant("car", "wes-pickup", "test");
    return { added, cars: p.info().store.owned.car };
  });
  expect(owned.added).toBe(true);
  expect(owned.cars).toContain("wes-pickup");
  const before = await page.evaluate(() => {
    const w = (window as unknown as Game).__waterfront, c = w.info().car, near = w.vehiclesNear(c.x, c.z, 40);
    return [...near.parked, ...near.strays].filter((v) => v.id.startsWith("parked:won:")).length;
  });
  expect(before, "no won car is in the street yet").toBe(0);

  // ---- The garage: the car's tile, then "Park it by your car".
  await parkFromGarage(page, "wes-pickup", WON);
  const after = await wonCars(page);
  expect(after.strays, "one won car, set down by the taxi").toHaveLength(1);
  expect(after.strays[0]).toMatchObject({ id: WON, model: "short-pickup", sports: false });
  // One car behind or ahead of the taxi (8 m), or one car further (14 m) where that spot had no room.
  expect(after.strays[0]!.d).toBeGreaterThan(7.5);
  expect(after.strays[0]!.d).toBeLessThan(14.5);
  // (it is not a car of the parked fleet: the parked view draws the cars of the start only)
  expect(after.parked).toHaveLength(0);
  expect(after.vehicle, "the player still drives their own car").toBe("foschia-spider");

  // ---- A sports car the same way (Dax's spider): its view is a sports view, with springs and a driver's seat.
  // One won car is out at a time: the spider takes the pickup's place.
  expect(await page.evaluate(() => (window as unknown as Game).fogCityProgress.grant("car", "dax-spider", "test"))).toBe(true);
  await parkFromGarage(page, "dax-spider", WON_SPORTS);
  const sports = await wonCars(page);
  expect(sports.strays, "the spider only: the pickup went back to the garage").toHaveLength(1);
  expect(sports.strays[0]).toMatchObject({ id: WON_SPORTS, model: "riptide-spider", sports: true });
  expect(sports.strays[0]!.d).toBeGreaterThan(7.5);
  expect(sports.strays[0]!.d).toBeLessThan(14.5);
  expect(sports.parked).toHaveLength(0);
  expect(sports.vehicle).toBe("foschia-spider");
});
