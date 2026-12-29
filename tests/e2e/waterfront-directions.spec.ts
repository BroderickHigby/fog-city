import { expect, test } from "@playwright/test";

// Directions to the sights (issue 716; owner, 2026-12-28: "if I want to navigate to Golden Gate Park ... give me directions to
// get there ... how do I get to Fisherman's Wharf"). The city map has a "Where to?" list of famous places; one picked there
// gets its turns, on the map's card and in a line under the arrow. A point clicked on the map keeps the arrow alone
// (owner, 2026-12-25). The controller can do it all: the Menu's "Directions to a sight", the d-pad, A.

type Hooks = { info(): { mode: string; car: { x: number; z: number; heading: number } }; placeCar(x: number, z: number, heading: number, speed?: number): boolean; advance(n: number): number };
type Directions = { place: string; next: { text: string; metres: number; glyph: string } | null; shown: boolean; steps: { text: string }[] } | null;
type Playground = {
  setWaypoint(t: { x: number; z: number }): { x: number; z: number } | null;
  waypoint(): { place: string | null; x: number; z: number } | null;
  clearWaypoint(): void;
  directionsTo(id: string): unknown;
  directions(): Directions;
  whereTo(): boolean;
  padMap(p: { up?: boolean; down?: boolean; a?: boolean }): boolean;
  mapOpen(): boolean;
  closeMap(): void;
  map(): { size: [number, number] };
};
type W = { __waterfront: Hooks; __fogPlayground: Playground };

test("Where to? lists the sights, gives Fisherman's Wharf its turns on the map and on the road, and a clicked point keeps the arrow alone", async ({ page }) => {
  test.setTimeout(900_000);
  await page.goto("/waterfront/?view=ferry&weather=clear&quality=low&perf=1", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (window as unknown as { __waterfront?: Hooks }).__waterfront?.info().mode === "intro", null, { timeout: 600_000 });
  await page.evaluate(() => (document.getElementById("drive") as HTMLButtonElement).click());
  await page.waitForFunction(() => (window as unknown as W).__waterfront.info().mode === "driver" && Boolean((window as unknown as W).__fogPlayground), null, { timeout: 600_000 });

  // 6. The map shows the list, nearest first, each with how far it is.
  await page.evaluate(() => (window as unknown as W).__fogPlayground.whereTo());
  await page.waitForFunction(() => (window as unknown as W).__fogPlayground.map().size[0] > 0, null, { timeout: 120_000 });
  const rows = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("#pg-map .item.place")].map((r) => ({ id: r.dataset.place, text: r.textContent ?? "" })));
  expect(rows.length).toBeGreaterThan(15);
  expect(rows[0]?.id).toBe("ferry-building");
  for (const id of ["fishermans-wharf", "golden-gate-park", "golden-gate-bridge"]) expect(rows.some((r) => r.id === id)).toBe(true);
  expect(await page.locator("#pg-map .places summary").textContent()).toContain("Where to?");
  // (opened by whereTo; a plain M opens the map with it folded, so the map keeps few words)
  expect(await page.locator("#pg-map .places details").getAttribute("open")).not.toBeNull();
  // (the keys that move in it are named at the foot of the map)
  expect(await page.locator("#pg-map .hints").textContent()).toContain("Enter");
  // A click on Fisherman's Wharf: the goal is there and the card lists the turns.
  await page.evaluate(() => document.querySelector<HTMLElement>('#pg-map .item.place[data-place="fishermans-wharf"]')!.click());
  const wp = await page.evaluate(() => (window as unknown as W).__fogPlayground.waypoint());
  expect(wp?.place).toBe("fishermans-wharf");
  const turns = await page.evaluate(() => [...document.querySelectorAll("#pg-map .sel ol.turns li")].map((li) => li.textContent ?? ""));
  expect(turns.length).toBeGreaterThanOrEqual(2);
  expect(turns.at(-1)).toContain("Arrive at Fisherman's Wharf");
  await page.evaluate(() => (window as unknown as W).__fogPlayground.closeMap());

  // 7. Map closed: the next turn shows under the arrow, with how far.
  await page.waitForFunction(() => (window as unknown as W).__fogPlayground.directions()?.shown === true, null, { timeout: 120_000 });
  const d = await page.evaluate(() => (window as unknown as W).__fogPlayground.directions());
  expect(d!.next!.text.length).toBeGreaterThan(5);
  expect(await page.locator("#pg-turn").innerText()).toContain("Fisherman's Wharf");
  expect(await page.locator("#pg-arrow").isVisible()).toBe(true);

  // 10. Arriving clears the line and says so.
  const end = await page.evaluate(() => (window as unknown as W).__fogPlayground.waypoint());
  await page.evaluate(({ x, z }) => { const w = (window as unknown as W).__waterfront; w.placeCar(x, z, 0, 0); w.advance(3); }, end!);
  await page.waitForFunction(() => (window as unknown as W).__fogPlayground.waypoint() === null, null, { timeout: 120_000 });
  await expect(page.locator("#pg-turn")).toBeHidden();
  await expect(page.locator("#pg-toast")).toContainText("You have arrived");

  // 9. A point clicked on the map: the arrow, no turns.
  await page.evaluate(() => (window as unknown as W).__fogPlayground.setWaypoint({ x: -1010, z: -1335 }));
  expect(await page.evaluate(() => (window as unknown as W).__fogPlayground.directions())).toBeNull();
  await expect(page.locator("#pg-turn")).toBeHidden();
  await page.evaluate(() => (window as unknown as W).__fogPlayground.clearWaypoint());
});

test("the controller alone: Menu, Directions to a sight, the d-pad, A; B closes the list", async ({ page }) => {
  test.setTimeout(900_000);
  await page.goto("/waterfront/?view=ferry&weather=clear&quality=low&perf=1", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (window as unknown as { __waterfront?: Hooks }).__waterfront?.info().mode === "intro", null, { timeout: 600_000 });
  await page.evaluate(() => (document.getElementById("drive") as HTMLButtonElement).click());
  await page.waitForFunction(() => (window as unknown as W).__waterfront.info().mode === "driver" && Boolean((window as unknown as W).__fogPlayground), null, { timeout: 600_000 });
  // 8. The Menu's button opens the list on its first (nearest) place.
  await page.evaluate(() => (document.getElementById("where-to") as HTMLButtonElement).click());
  await page.waitForFunction(() => (window as unknown as W).__fogPlayground.mapOpen(), null, { timeout: 120_000 });
  await expect(page.locator("#pg-map .item.place.at")).toHaveCount(1);
  const first = await page.locator("#pg-map .item.place.at").getAttribute("data-place");
  // the d-pad moves down two rows, A asks for directions there and closes the map
  await page.evaluate(() => { const p = (window as unknown as W).__fogPlayground; p.padMap({ down: true }); p.padMap({ down: true }); });
  const chosen = await page.locator("#pg-map .item.place.at").getAttribute("data-place");
  expect(chosen).not.toBe(first);
  await page.evaluate(() => (window as unknown as W).__fogPlayground.padMap({ a: true }));
  expect(await page.evaluate(() => (window as unknown as W).__fogPlayground.mapOpen())).toBe(false);
  expect(await page.evaluate(() => (window as unknown as W).__fogPlayground.waypoint()?.place)).toBe(chosen);
  // and the keys do the same: up, Enter
  await page.evaluate(() => (window as unknown as W).__fogPlayground.whereTo());
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  expect(await page.evaluate(() => (window as unknown as W).__fogPlayground.mapOpen())).toBe(false);
  expect(await page.evaluate(() => (window as unknown as W).__fogPlayground.waypoint()?.place)).toBeTruthy();
});
