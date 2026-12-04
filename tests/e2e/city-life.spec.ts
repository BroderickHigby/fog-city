// City life in the browser on real SF (v10): the player gets out of the car at the spawn, in the
// middle lane of The Embarcadero, and walks off to the pavement; traffic goes round the abandoned
// car. The input frames are planned in Node from the browser's own state
// (tests/e2e/gameplay-driver.ts), then replayed in the page through stepFrames; the page must
// reach the identical state, with a robotaxi gone round the car on the way and no contact with anyone.
// "Gone round" is the whole manoeuvre: a pass round the player's car planned (AgentState.pass),
// driven, and ended with the robotaxi back on its lane beyond the car's nose. A pass only planned
// does not count: until v28 one aborted part-way out could stall beside the car for good
// (src/sim/agents.ts FLOW_VERSION). Most traffic here keeps to the outer lanes, so the plan waits
// for the first robotaxi to come up the middle lane and get round (about 220 s on seed 1) instead
// of assuming one does within two minutes.
import { expect, test, type Page } from "@playwright/test";
import { CAR, ROBOTAXI_BODY, canonicalJson, dodgeExtOf, dsin, dcos, type SimState } from "../../src/sim/index.ts";
import { loadWorld } from "../helpers.ts";
import { GameplayDriver } from "./gameplay-driver.ts";
import { bootWorld, gate, simState, type FogWindow } from "./fixtures.ts";
import { e2eGameSystems } from "./game-systems.ts";

/** Robotaxis that set out round the player's car (`started`) and those that got round it (`done`), by id. */
class Rounds {
  readonly started = new Set<number>();
  readonly done = new Set<number>();
  /** Look at one state; the car stands at `parked`. */
  watch(state: SimState, parked: { x: number; z: number; heading: number }): void {
    for (const a of state.ext.agents?.list ?? []) {
      if (a.kind !== "robotaxi") continue;
      if (a.pass?.target === "p:p1") this.started.add(a.id);
      // Back on its lane (no pass) with its tail beyond the car's nose.
      const ahead = (a.x - parked.x) * dsin(parked.heading) - (a.z - parked.z) * dcos(parked.heading);
      if (this.started.has(a.id) && !a.pass && ahead > CAR.halfLength + ROBOTAXI_BODY.halfLength) this.done.add(a.id);
    }
  }
}
/** How long the plan waits for the first robotaxi to get round, simulated seconds. */
const WAIT_S = 600;

test.use({ viewport: { width: 960, height: 540 } });
test("traffic goes round a car abandoned mid-lane on The Embarcadero, identically in the browser", async ({ page }: { page: Page }) => {
  test.setTimeout(1_800_000);
  const problems = await bootWorld(page, "sf", "&radius=300&pr=0.75");
  const hasFrames = await page.evaluate(() => typeof (window as unknown as FogWindow).__fogcity!.stepFrames === "function");
  gate("step-frames", hasFrames, "the page has no stepFrames");
  await page.evaluate(() => {
    const handle = (window as unknown as FogWindow).__fogcity!;
    handle.pause();
    handle.stepN(1);
  });
  const { world } = loadWorld("sf", { roads: true });

  // Plan in Node: get out where the car stands (mid-lane at the spawn), walk to the pavement, wait.
  const driver = new GameplayDriver(world, await simState(page), "p1", e2eGameSystems());
  await page.setViewportSize({ width: 1, height: 1 });
  driver.hold(30);
  const parked = { ...driver.state.players.p1!.car };
  driver.onFoot();
  // 12 m to the car's left, then 10 m back along the road.
  driver.walkTo({ x: parked.x - dcos(parked.heading) * 12 - dsin(parked.heading) * 10, z: parked.z - dsin(parked.heading) * 12 + dcos(parked.heading) * 10 }, 2);
  const planned = new Rounds();
  for (let t = 0; t < WAIT_S * 60 && planned.done.size < 1; t++) {
    driver.hold(1);
    planned.watch(driver.state, parked);
  }
  driver.hold(600);
  const car = driver.state.players.p1!.car;
  expect(Math.hypot(car.x - parked.x, car.z - parked.z)).toBeLessThan(0.01);
  expect([...planned.done], `no robotaxi got round the car in ${WAIT_S} s (set out: ${[...planned.started].join(", ")})`).not.toEqual([]);
  console.info(`Planned ${driver.frames.length} frames; robotaxis went round the car: ${[...planned.done].join(", ")} (set out: ${[...planned.started].join(", ")})`);

  // Replay in the page, watching it every 120 frames (2 s): a pass takes 4.6 s or more (23 m at
  // 5 m/s at most), so each one is seen under way, and the robotaxi is still in sight afterwards.
  // The plan is about 14,000 frames now, so the page keeps the 1 px viewport it had while Node
  // planned until the last 10 s, which it draws at full size for the screenshot: software WebGL
  // at 960x540 took 3.5 of the replay's minutes here against 2.5 this way (2026-12-04), and a
  // run on a loaded machine did not finish the full-size replay inside the 30 minute timeout.
  const inBrowser = new Rounds();
  let actual: SimState | undefined;
  for (let at = 0; at < driver.frames.length; at += 120) {
    if (at + 600 >= driver.frames.length) await page.setViewportSize({ width: 960, height: 540 });
    actual = await page.evaluate((batch) => {
      const handle = (window as unknown as FogWindow).__fogcity!;
      handle.stepFrames!(batch);
      return handle.state();
    }, driver.frames.slice(at, at + 120));
    inBrowser.watch(actual, parked);
    expect(dodgeExtOf(actual).contacts).toBe(0);
  }
  expect([...inBrowser.done]).toEqual(expect.arrayContaining([...planned.done]));
  expect(canonicalJson(actual!)).toBe(canonicalJson(driver.state));
  await page.screenshot({ path: "test-results/city-life-embarcadero.png" });
  expect(problems).toEqual([]);
});
