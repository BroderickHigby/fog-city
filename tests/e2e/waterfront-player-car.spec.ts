import { expect, test } from "@playwright/test";

// Only one player car is ever drawn (owner, 2026-12-24: "the supercar is loading on top of the taxi").
// With the Foschia Spider chosen, the page never asks for a taxi file, the scene holds one player car from
// the menu on the race's grid into the race, and no rival stands on its place. The small field is the one
// the phone gets, where a rival once stood on the player's place (race/field.mjs openingSlot).

type Hooks = {
  info(): { mode: string; vehicle: string; car: { x: number; z: number }; race: { phase: string } };
};
type Page3D = { __waterfront: Hooks; __scenes: { traverseVisible(f: (o: { name: string; userData: Record<string, unknown>; matrixWorld: { elements: number[] } }) => void): void }[] };

test("the chosen supercar is the only player car, in the menu, on the grid and in the race", async ({ page }) => {
  test.setTimeout(1_500_000);
  const models: string[] = [];
  // (the model files themselves: the dev server also sends a script for each file's address)
  page.on("request", (r) => { const m = /\/assets\/cab\/([\w.-]+\.glb)/.exec(r.url()); if (m && r.resourceType() === "fetch") models.push(m[1]!); });
  // (three.js tells this hook of each scene it makes)
  await page.addInitScript(() => {
    const w = window as unknown as { __THREE_DEVTOOLS__: EventTarget; __scenes: unknown[] };
    w.__scenes = [];
    w.__THREE_DEVTOOLS__ = new EventTarget();
    w.__THREE_DEVTOOLS__.addEventListener("observe", (e) => { const o = (e as CustomEvent).detail; if (o?.isScene) w.__scenes.push(o); });
  });
  /** The drawn cars with a cabin (the taxi, the sports cars) on the player's own place. Rivals stand 3 m away or more. */
  const playerCars = () => page.evaluate(() => {
    const { __scenes: scenes, __waterfront: game } = window as unknown as Page3D, { car, vehicle } = game.info();
    let bodies = 0;
    for (const scene of scenes) scene.traverseVisible((o) => {
      const at = o.matrixWorld.elements;
      if (o.userData.cabin && Math.hypot(at[12]! - car.x, at[14]! - car.z) < 2) bodies++;
    });
    return { bodies, vehicle };
  });

  await page.goto("/waterfront/?cab=foschia-spider&opening=1&raceCars=8&weather=clear&quality=low&perf=1", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (window as unknown as Partial<Page3D>).__waterfront?.info().mode === "intro", null, { timeout: 600_000 });
  expect(await playerCars(), "in the menu").toEqual({ bodies: 1, vehicle: "foschia-spider" });

  // (under the software renderer a frame takes seconds: click from the page, not with the pointer)
  await page.evaluate(() => (document.getElementById("early-race") ?? document.getElementById("drive"))!.click());
  await page.waitForFunction(() => (window as unknown as Page3D).__waterfront.info().mode === "driver", null, { timeout: 600_000 });
  expect(await playerCars(), "in the race").toEqual({ bodies: 1, vehicle: "foschia-spider" });

  expect(models.filter((m) => m.startsWith("foschia-spider"))).toHaveLength(1);
  // (cab.glb, the closed cab, is a rival's: race/field.mjs, Moss Calder)
  expect(models.filter((m) => /^cab-/.test(m)), "the player's taxi is not loaded").toEqual([]);
});
