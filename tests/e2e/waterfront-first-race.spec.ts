import { expect, test, type Page } from "@playwright/test";

// The first race a new player meets (waterfront/sticky: Race on the start menu, Ferry Building
// past Pier 39 to Marina Boulevard). It is driven here the way a person drives it: real key presses (W, A, D, S)
// from a crude driver that looks down the road, holds the gas, lifts for corners and steers with
// taps, and goes round (or backs off from) a slower rival in front, as a person would. No autopilot, no test input. The sim is advanced in steps on the test's own clock, so the
// result does not depend on the frame rate of the software renderer.
//
// What it guards (owner, 2026-12-03: "make the race start in the daytime on a clear path and make
// sure that people can actually race it"):
//  - the game opens in golden hour, the sun still up, with no weather in the URL;
//  - the Race button starts the race from the menu;
//  - the turn boards and gates float: nothing but those two meshes is drawn for them (no posts);
//  - the game starts where the menu shows it: the taxi is on the grid before Race is pressed and does not jump;
//  - the other cars are drawn as the full model on the grid;
//  - the course is clear: no parked car, kerb car or street traffic stands in the road ahead at any look, the
//    taxi is never stopped on it and never needs the R reset;
//  - a clumsy keyboard driver finishes in under three and a half minutes;
//  - the finish pays exactly $1,000 and no passenger comes unasked (the game loops' own lines,
//    waterfront/loops: a career rank, a gig, flow tips, streets driven, a relic, a rider's request, a happening,
//    are counted apart).

type RaceInfo = {
  phase: string; raceSeconds: number; hiddenTraffic: number;
  player: { best: number };
  course: { id: string; finish: number };
  waypoints: { boards: number; gates: number; meshes: string[] };
  field: { result: { position: number; order: string[]; reward: number; purse: number } | null; views: { key: string; loaded: boolean; tier: string }[];
    cars: { key: string; x: number; z: number; v: number }[] };
  m3: { respawns: number; help: { offer?: boolean } };
};
type Stop = { x: number; z: number; label: string };
type Info = {
  mode: string; weather: string; car: { x: number; z: number; heading: number; speed: number }; race: RaceInfo;
  controls: { throttle: number; kickdown: boolean }; braking: boolean;
  phase?: string; booking: { pickup: string; drop: string; pickupPoint: Stop; dropPoint: Stop } | null;
  earnings: { cents: number; rides: number; recent: Record<string, number> };
};
type Near = { id: string; x: number; z: number; d: number };
const LOOP_LINE = /^(rank|gig|flow|streets|relic|request|happening|regular|lost|grip|viewer|angel|cold|pitch|discovery|humbled|mixer|bigtip):/;
type Hooks = {
  info(): Info; advance(n: number): number; film(o: object | null): boolean; raceTest(o: object): { x: number; z: number; heading: number };
  vehiclesNear(x: number, z: number, r?: number): { parked: Near[]; traffic: Near[]; kerb: Near[] };
};
const hooks = (w: Window) => (w as unknown as { __waterfront: Hooks }).__waterfront;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** One look at the road: the car, the race, and the course's centre line `near` and `far` m ahead. */
async function look(page: Page, ticks: number) {
  return page.evaluate(async (n) => {
    const w = (window as unknown as { __waterfront: Hooks }).__waterfront;
    if (n > 0) w.advance(n);
    // advance() steps physics, but the on-screen instruction updates on the next draw.
    const sign = document.querySelector<HTMLElement>("#race-turn");
    if (sign && !sign.hidden) await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const i = w.info(), s = i.race.player.best, v = Math.abs(i.car.speed);
    const at = (d: number) => { const p = w.raceTest({ routeAt: [s + d, 0] }); return { x: p.x, z: p.z, heading: p.heading }; };
    // The road ahead, as the game meets it: parked cars, kerb cars and street traffic whose centre is within 6.5 m
    // of the course's centre line 15, 30 and 45 m ahead (the street is 11.4 m wide, and a car's own half width
    // is about 0.9 m; the race's own cars are not street traffic).
    const inRoad: string[] = [];
    for (const d of [15, 30, 45]) {
      if (s + d > i.race.course.finish + 60) continue;
      const p = at(d), near = w.vehiclesNear(p.x, p.z, 6.5);
      // (the hook's kerb cars come by square, so the distance is asked again)
      for (const kind of ['parked', 'traffic', 'kerb'] as const) for (const c of near[kind]) if (c.d < 6.5) inRoad.push(`${kind} ${c.id} at ${(s + d).toFixed(0)} m, ${c.d.toFixed(1)} m off the centre`);
    }
    return {
      inRoad,
      brakeCue: Boolean(sign && !sign.hidden && sign.innerText.includes("Brake")),
      phase: i.race.phase, t: i.race.raceSeconds, s, finish: i.race.course.finish,
      car: { x: i.car.x, z: i.car.z, heading: i.car.heading, speed: i.car.speed },
      near: at(18 + v * 0.7), far: at(70 + v * 1.2),
      respawns: i.race.m3.respawns, stuck: Boolean(i.race.m3.help.offer),
      // (what the taxi last touched, for the failure message: a rival, a street car, a prop)
      contact: (i as unknown as { lastContact?: unknown }).lastContact ?? null,
      // (the other racing cars, which the driver goes round as a person would)
      rivals: i.race.field.cars.map((c) => ({ key: c.key, x: c.x, z: c.z, v: c.v })),
    };
  }, ticks);
}

// A small view: under the software renderer a frame is drawn between the driver's looks, and its cost is the test's time.
test.use({ viewport: { width: 480, height: 300 } });

test("the early grid respects a muted link and restores keyboard start after Options", async ({ page }) => {
  // Keep the real grid and radio up while the 3D bootstrap is pending.
  await page.route("**/waterfront/main.js*", route => route.fulfill({
    contentType: "text/javascript", body: "import '/waterfront/menu-starts/grid.js';",
  }));
  await page.addInitScript(() => localStorage.setItem("bayFmOn", "1"));
  const songs: string[] = [];
  page.on("request", request => {
    // Vite imports the URL as a script. Only a fetch or media request downloads the recording.
    if (["media", "fetch"].includes(request.resourceType()) && /\/assets\/(radio\/(suno\/)?)?[^/]+\.mp3/.test(request.url())) {
      songs.push(request.url());
    }
  });
  await page.goto("/waterfront/?mute=1&analytics=off");
  const start = page.locator("#early-race");
  await expect(start).toBeFocused();
  await page.keyboard.press("w");
  await expect(start).toHaveText("Cancel start");
  await expect(page.locator("#radio")).toHaveAttribute("aria-pressed", "false");
  for (const key of ["w", "ArrowUp"]) {
    await page.locator("#start-options").click();
    await page.getByRole("button", { name: "Back to grid" }).click();
    await expect(start).toBeFocused();
    await expect(start).toHaveText("Start race");
    await page.keyboard.press(key);
    await expect(start).toHaveText("Cancel start");
  }
  expect(await page.evaluate(() => localStorage.getItem("bayFmOn"))).toBe("1");
  expect(songs).toEqual([]);
});

test("a new player races the first race from the menu to the finish with the keyboard", async ({ page }) => {
  test.setTimeout(25 * 60_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  // No weather, no view: what a first visit gets (perf adds the test hooks, opening=1 keeps the opening with them).
  await page.goto("/waterfront/?opening=1&perf=1&mute=1&quality=low&raceCars=24&analytics=off", { waitUntil: "domcontentloaded" });
  const race = page.locator("#sticky-intro-race");
  await expect(race).toBeEnabled({ timeout: 300_000 });
  await page.waitForFunction(() => (window as unknown as { __waterfront?: Hooks }).__waterfront?.info().mode === "intro", null, { timeout: 300_000 });
  expect((await page.evaluate(() => (window as unknown as { __waterfront: Hooks }).__waterfront.info().weather))).toBe("golden");

  // The menu shows the taxi on the race's own street, by day: the place the game loaded on.
  const menu = await page.evaluate(() => {
    const w = (window as unknown as { __waterfront: Hooks }).__waterfront, i = w.info();
    return { x: i.car.x, z: i.car.z, heading: i.car.heading, earnings: i.earnings, booking: i.booking, kerb: w.vehiclesNear(i.car.x, i.car.z, 12).kerb.length,
      parked: w.vehiclesNear(i.car.x, i.car.z, 20_000).parked.map((v) => v.id),
      curb: (window as unknown as { __fcStreetLife?: { standingCars(box: number[]): unknown[] } }).__fcStreetLife!.standingCars([-20_000, -20_000, 20_000, 20_000]).length };
  });
  // Owner, 2026-12-25: no parked cars, anywhere in the city (waterfront/parked-share.mjs).
  expect(menu.parked, "parked cars in the city").toEqual([]);
  expect(menu.curb, "cars at the curbs of the streets that are loaded").toBe(0);
  expect(menu.earnings).toMatchObject({ cents: 0, rides: 0, recent: {} });
  expect(menu.booking).toBeNull();
  expect(menu.kerb, "kerb cars within 12 m of the taxi on the menu").toBe(0);

  await expect(page.locator(".grid-keys kbd")).toHaveText(["W", "A", "S", "D"]);
  await expect(page.locator("#intro-location")).toHaveValue("ferry");
  await expect(page.locator("#intro-location")).toBeHidden();
  await page.locator("#start-options").click();
  await expect(page.locator("#intro-location")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#intro-location")).toBeHidden();
  // Back from Options the focus is on the Start race button the player sees: the grid's own button, which stays once the
  // city is ready (issue 744, menu-starts/early-race.mjs), or the menu's when there is no grid box.
  const shown = page.locator("#intro :is(#early-race, #sticky-intro-race):visible");
  await expect(shown).toHaveCount(1);
  await expect(shown).toHaveText("Start race");
  await expect(shown).toBeFocused();
  // Sample the switch to driving itself. A locator retry would miss a blank
  // first frame on slow devices. Muted players get the same visual start.
  await page.evaluate(() => {
    const hud = document.getElementById("hud")!;
    const first = new MutationObserver(() => {
      if (hud.hidden) return;
      first.disconnect();
      const count = document.getElementById("race-count")!;
      hud.dataset.firstCue = hud.classList.contains("launching") && !count.hidden ? count.textContent ?? "" : "";
    });
    first.observe(hud, { attributes: true, attributeFilter: ["hidden"] });
  });
  await page.keyboard.press("Enter");
  // From here the race runs only when the test steps it (the drawn frames add no time of their own), so
  // the driver's reactions are the same on a fast machine and a slow one.
  await page.evaluate(() => (window as unknown as { __waterfront: Hooks }).__waterfront.film({ clock: true }));

  await expect(page.locator("#hud")).toHaveAttribute("data-first-cue", "3");
  expect(await page.evaluate(() => (window as unknown as { __waterfront: Hooks }).__waterfront.info().race.phase)).toBe("countdown");
  // The race starts from where the menu showed the taxi: its grid place, with no jump across the city.
  const grid = await page.evaluate(() => {
    const w = (window as unknown as { __waterfront: Hooks }).__waterfront, i = w.info();
    // (how far the taxi stands from the course's centre line: the nearest of its metres behind the start line)
    let offLine = Infinity;
    for (let d = -40; d <= 5; d += 0.5) { const p = w.raceTest({ routeAt: [i.race.player.best + d, 0] }); offLine = Math.min(offLine, Math.hypot(i.car.x - p.x, i.car.z - p.z)); }
    return { x: i.car.x, z: i.car.z, heading: i.car.heading, phase: i.race.phase, course: i.race.course.id, offLine };
  });
  expect(grid.course).toBe("opening");
  expect(Math.hypot(grid.x - menu.x, grid.z - menu.z), "the taxi moved between the menu and the grid").toBeLessThan(1.5);
  expect(Math.abs(wrap(grid.heading - menu.heading))).toBeLessThan(0.1);
  expect(grid.offLine, "the grid place is in the road").toBeLessThan(5);
  // The grid and the countdown. The other cars' models load while the countdown waits (the field is drawn from the
  // first step on; the countdown is not stepped on until every one of them is in).
  let seen = await look(page, 30);
  await expect.poll(async () => page.evaluate(() => {
    const v = (window as unknown as { __waterfront: Hooks }).__waterfront.info().race.field.views;
    return v.length === 6 && v.every((c) => c.loaded);
  }), { message: "the six drawn rivals' models loaded", timeout: 240_000, intervals: [1_000] }).toBe(true);
  for (let k = 0; k < 120 && seen.phase !== "racing"; k++) seen = await look(page, 30);
  expect(seen.phase).toBe("racing");
  const start = await page.evaluate(() => (window as unknown as { __waterfront: Hooks }).__waterfront.info().race);
  expect(start.course.id).toBe("opening");
  // Floating arrows: the boards and the gates, and nothing standing under them.
  expect(start.waypoints.boards).toBeGreaterThan(0);
  expect(start.waypoints.gates).toBeGreaterThan(0);
  expect(start.waypoints.meshes.sort()).toEqual(["race:gates", "race:turn-boards"]);
  // The other cars are on the grid (Dax, and the six drawn here).
  expect(start.field.views).toHaveLength(6);
  // ... each as its full model while they stand around the player at the start, none a far shape or still loading.
  expect(start.raceSeconds).toBeLessThan(1);
  expect(start.field.views.filter((v) => !v.loaded || (v.tier !== "near" && v.tier !== "full")).map((v) => `${v.key}: ${v.loaded ? v.tier : "not loaded"}`)).toEqual([]);

  // The driver. Keys go down and up as a person's would; each look is a fifth of a second of the race, a person's reaction time.
  const held = new Set<string>();
  const set = async (key: string, on: boolean) => {
    if (on === held.has(key)) return;
    if (on) { held.add(key); await page.keyboard.down(key); } else { held.delete(key); await page.keyboard.up(key); }
  };
  const TOP = 30, CORNER = 19; // (m/s: 67 mph on the straights, 43 mph into a bend)
  let slowest = Infinity, stuckLooks = 0, looks = 0;
  const inRoad = new Set<string>(seen.inRoad);
  const trace: string[] = [];
  let backing = 0, slowLooks = 0, brakingForTurn = false, sawBrakeCue = false;
  for (let k = 0; k < 1200 && seen.phase === "racing"; k++) {
    const { car, near, far } = seen;
    // A racing car in front (a rival who spun or braked hard into the corner): a person lifts and goes round it
    // on the side with the more room, rather than pushing it along the road (CI, 2026-12-04: the taxi pinned Juno
    // at the first corner and both stood there).
    const fx = Math.sin(car.heading), fz = -Math.cos(car.heading), rx = Math.cos(car.heading), rz = Math.sin(car.heading);
    let block: { ahead: number; side: number; v: number } | null = null;
    for (const r of seen.rivals) {
      const dx = r.x - car.x, dz = r.z - car.z, ahead = dx * fx + dz * fz, side = dx * rx + dz * rz;
      if (ahead > 0 && ahead < 6 + Math.abs(car.speed) * 0.9 && Math.abs(side) < 2.8 && r.v < Math.abs(car.speed) + 1 && (!block || ahead < block.ahead)) block = { ahead, side, v: r.v };
    }
    const shift = block ? (block.side >= 0 ? -3.2 : 3.2) : 0;
    const tx = near.x + rx * shift, tz = near.z + rz * shift;
    const steer = wrap(Math.atan2(tx - car.x, -(tz - car.z)) - car.heading);
    const bend = Math.abs(wrap(far.heading - car.heading));
    // Follow the same brake sign a visitor sees. Hold the lower speed through
    // the turn instead of accelerating back into the rival at the far curb.
    if (seen.brakeCue) { sawBrakeCue = true; brakingForTurn = true; }
    if (bend <= 0.3) brakingForTurn = false;
    let want = brakingForTurn ? 13 : bend > 0.3 ? CORNER : TOP;
    if (block && block.ahead < 4 + Math.abs(car.speed) * 0.5) want = Math.min(want, block.v + 3);
    // Pressed against something and not moving: back off a car length, steering the other way, then go again.
    slowLooks = seen.t > 3 && Math.abs(car.speed) < 1.5 && held.has("w") ? slowLooks + 1 : 0;
    if (slowLooks >= 2 && backing <= 0) backing = 4;
    if (backing > 0) {
      backing--;
      await set("w", false);
      await set("s", true);
      await set("d", steer < 0);
      await set("a", steer > 0);
    } else {
      await set("d", steer > 0.035);
      await set("a", steer < -0.035);
      await set("w", car.speed < want);
      await set("s", car.speed > want + (brakingForTurn ? 1 : 5));
    }
    seen = await look(page, 12);
    looks++;
    for (const c of seen.inRoad) inRoad.add(c);
    if (seen.t > 6 && seen.phase === "racing") {
      slowest = Math.min(slowest, seen.car.speed);
      // (a knocked-down signal pole or a brush with a wall slows the taxi; standing still is the fault)
      if (Math.abs(seen.car.speed) < 1) stuckLooks++;
    }
    if (k % 25 === 0) trace.push(`${seen.t.toFixed(1)}s ${seen.s.toFixed(0)}m ${seen.car.speed.toFixed(1)}m/s`);
    if (seen.stuck) {
      const at = await page.evaluate(() => { const w = (window as unknown as { __waterfront: Hooks }).__waterfront, c = w.info().car; return w.vehiclesNear(c.x, c.z, 12); });
      trace.push(`stuck at ${seen.car.x.toFixed(1)},${seen.car.z.toFixed(1)} heading ${seen.car.heading.toFixed(2)}; last contact ${JSON.stringify(seen.contact)}; ` +
        `near: ${JSON.stringify(at)}; in the road: ${JSON.stringify([...inRoad])}`);
    }
    expect(seen.stuck, `the taxi stuck on the course (${trace.join(" | ")})`).toBe(false);
  }
  for (const key of [...held]) await set(key, false);

  expect(seen.phase, `the race did not finish (${trace.join(" | ")})`).not.toBe("racing");
  expect(seen.s).toBeGreaterThanOrEqual(seen.finish);
  expect(seen.respawns).toBe(0);
  expect(sawBrakeCue, "a brake cue appeared when approaching a sharp turn at speed").toBe(true);
  // A clear path: at every look (five a second, the whole course) nothing stood in the road ahead.
  expect(looks).toBeGreaterThan(700);
  expect([...inRoad], "cars standing in the course's road").toEqual([]);
  // Still daylight at the finish.
  expect(await page.evaluate(() => (window as unknown as { __waterfront: Hooks }).__waterfront.info().weather)).toBe("golden");
  expect(stuckLooks, `stopped on the course; slowest ${slowest.toFixed(1)} m/s`).toBeLessThanOrEqual(2);
  expect(seen.t).toBeLessThan(210);
  // The finish UI runs on the browser frame clock. Let it hand control back to
  // the taxi without advancing past the passenger or requesting a ride.
  await page.waitForFunction(() => {
    const i = (window as unknown as { __waterfront: Hooks }).__waterfront.info();
    return i.race.phase === "idle" && Object.keys(i.earnings.recent).some((k) => /^race:[^:]+:1:finish$/.test(k));
  }, null, { timeout: 60_000 });
  const { result, earnings, booking, car } = await page.evaluate(() => {
    const i = (window as unknown as { __waterfront: Hooks }).__waterfront.info();
    return { result: i.race.field.result, earnings: i.earnings, booking: i.booking, car: i.car };
  });
  expect(result).toMatchObject({ reward: 100_000, purse: 0 });
  expect(result!.position).toBeGreaterThanOrEqual(1);
  expect(result!.order).toHaveLength(24);
  const raceLines = Object.entries(earnings.recent).filter(([k]) => !LOOP_LINE.test(k));
  const loopCents = Object.entries(earnings.recent).reduce((sum, [k, v]) => sum + (LOOP_LINE.test(k) ? v : 0), 0);
  expect({ cents: earnings.cents - loopCents, rides: earnings.rides }).toEqual({ cents: 100_000, rides: 0 });
  expect(raceLines.map(([k]) => k)).toEqual([expect.stringMatching(/^race:[^:]+:1:finish$/)]);
  expect(raceLines.map(([, v]) => v)).toEqual([100_000]);
  // No passenger comes by itself after a race (owner, 2026-12-24): the player drives on, free, and asks for a fare
  // when they want one. Nothing is booked at the finish, nor in the next ten seconds of driving.
  expect(booking).toBeNull();
  // Down must keep braking when the racing controls hand off to the moving taxi.
  await page.keyboard.down("ArrowDown");
  const slowed = await page.evaluate(() => {
    const w = (window as unknown as { __waterfront: Hooks }).__waterfront;
    w.advance(18);
    const { car, controls, braking } = w.info();
    return { speed: car.speed, controls, braking };
  });
  await page.keyboard.up("ArrowDown");
  expect(slowed.controls.throttle).toBeLessThan(0);
  expect(slowed.controls.kickdown).toBeFalsy(); // (the kickdown is gone: an empty bottle does nothing)
  expect(slowed.braking).toBe(true);
  expect(slowed.speed).toBeLessThan(car.speed);
  const later = await page.evaluate(() => {
    const w = (window as unknown as { __waterfront: Hooks }).__waterfront;
    w.advance(600);
    const { booking, race } = w.info();
    return { booking, race: race.phase };
  });
  expect(later).toEqual({ booking: null, race: "idle" });
  expect(errors).toEqual([]);
});
