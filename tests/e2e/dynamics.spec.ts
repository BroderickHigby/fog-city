// Vehicle dynamics in the browser, through real controls: on the dev world the player holds W
// from rest, then S to brake. Since SIM_VERSION 19 the game drives the player's car with the
// city-road handling of src/sim/reference-driving.ts (REFERENCE_DRIVE, pinned to its source
// controller by tests/golden/reference-driving-be65d0a.json), not car.ts's v15 EV: it pulls at
// REFERENCE_DRIVE.acceleration (4.5 m/s^2) less rolling resistance and drag, about 4.3 m/s^2 on
// average to 12 m/s (169 ticks in Node; the v15 EV pulled about 6, the old arcade car 9.5), and
// brakes at REFERENCE_DRIVE.brake + rolling, about 0.94 g (the old car stopped at over 2 g).
// Rates are measured against the sim's ticks, so the frame rate of the software renderer does
// not matter. Only key presses reach the game.

import { expect, test, type Page } from "@playwright/test";
import { FAST_QUERY, FAST_VIEWPORT, bootWorld, simState } from "./fixtures.ts";
import type { SimState } from "../../src/sim/index.ts";

async function waitFor(page: Page, pred: (s: SimState) => boolean, timeout = 90_000): Promise<SimState> {
  const deadline = Date.now() + timeout;
  for (;;) {
    const s = await simState(page);
    if (pred(s)) return s;
    if (Date.now() > deadline) throw new Error(`timed out at tick ${s.tick}`);
    await page.waitForTimeout(40);
  }
}

test.describe("vehicle dynamics through real controls", () => {
  test.use({ viewport: FAST_VIEWPORT });

  test("W pulls away at the city car's rate, S brakes at about 1 g", async ({ page }) => {
    const problems = await bootWorld(page, "dev", FAST_QUERY);
    const me = (await page.evaluate(() => (window as unknown as { __fogcity: { simInfo(): { playerIds: string[] } } }).__fogcity.simInfo().playerIds[0]))!;
    const car = (s: SimState) => s.players[me]!.car;

    // From rest: hold W until the car is past 12 m/s (about 2.8 s), and measure the average pull.
    const s0 = await simState(page);
    expect(car(s0).speed).toBe(0);
    await page.keyboard.down("KeyW");
    const moving = await waitFor(page, (s) => car(s).speed > 0);
    const fast = await waitFor(page, (s) => car(s).speed >= 12);
    await page.keyboard.up("KeyW");
    // Both states are polled, so either can come many ticks late on a busy machine. The speed gained
    // between the two ticks does not depend on that (the speed from zero did: 5.3 on a slow CI machine).
    const ticks = fast.tick - moving.tick;
    const pull = (car(fast).speed - car(moving).speed) / (ticks / 60);
    // 4.26 in Node, tick by tick. Below the v15 EV's 5.7 and above a car that drags.
    expect(pull, `${car(moving).speed.toFixed(1)} to ${car(fast).speed.toFixed(1)} m/s in ${ticks} ticks`).toBeGreaterThan(3.8);
    expect(pull).toBeLessThan(5);

    // Brake with S (reverse throttle brakes first) until it stops: about 1 g.
    const v0 = car(await simState(page)).speed;
    await page.keyboard.down("KeyS");
    const braking = await waitFor(page, (s) => car(s).speed < v0 - 0.5);
    const stopped = await waitFor(page, (s) => car(s).speed <= 0);
    await page.keyboard.up("KeyS");
    const decel = car(braking).speed / ((stopped.tick - braking.tick) / 60);
    expect(decel, `from ${car(braking).speed.toFixed(1)} m/s to a stop in ${stopped.tick - braking.tick} ticks`).toBeGreaterThan(7.5);
    expect(decel).toBeLessThan(12.5);

    // Nothing was in the way: the run measured the car alone.
    expect((stopped.ext.impacts as { events?: unknown[] } | undefined)?.events ?? []).toEqual([]);
    expect(car(stopped).hits).toBe(0);
    expect(problems).toEqual([]);
  });
});
