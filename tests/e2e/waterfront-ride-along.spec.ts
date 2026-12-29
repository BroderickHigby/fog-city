import { expect, test, type Page } from "@playwright/test";

// Ride Along's own driver takes its first fare from the Marina start, in the shipped game: it meets no
// parked car on the way, and a ride on which nothing is hit is inside its deadline and pays the quote.
// (2026-12-04: it drove into the kerb-parked cars at the pickup on Marina Blvd, met a car parked across
// the lane at the top of Avila St, and with four stop signs on the way was 25 s late: the fare paid $0.
// waterfront/fare-kerb.mjs, street-life/plan.mjs KERB_BEND_M, taximeter.mjs controlSeconds.)
// The sim is run by window.__waterfront.advance, the same fixed step the frame loop runs, so the ride
// is the one a player watches. The rider's model loads in real time, so the moment the cab leaves the
// kerb differs from run to run and the moving traffic with it. Nothing may be touched on the ride: no
// parked car, no traffic car, no wall or prop. (2026-12-04: about one run in three the cab pulled away
// from the stop sign at Scott St and Beach St into the tail of a car standing askew at its own sign
// there; traffic.mjs followingSpeed now holds the cab short of such a car.)
// And no parked car is taken away where the player can see it (owner, 2026-12-04: the first fix cleared
// the stops' cars at the booking, 20 m ahead of the cab): every kerb car standing within 120 m of the cab
// is still standing a second later, from the booking to the receipt. (street-life's standingCars, on
// window.__fcStreetLife on ?perf pages.)

type Info = {
  mode: string; simTick: number; phase?: string; tripId?: string;
  fareQuote?: number; fareValue?: number; fareAllowance?: number; remaining?: number;
  target: { x: number; z: number; s: number } | null;
  car: { x: number; z: number; heading: number; hits: number; personBumps: number };
  earnings: { cents: number; rides: number; recent: Record<string, number> };
  lastReceipt: { amount: number; quote: number; metres: number; depleted: boolean; damage: number; late: number } | null;
  booking: { pickup: string; drop: string } | null;
  routeMetres: number;
  lastContact: { key?: string; x: number; z: number; speed: number; tick: number } | null;
};
type Hooks = { info(): Info; advance(n: number): number };
type KerbCar = { id: string; key?: string; angle?: number; x: number; z: number; there?: boolean };
type StreetLife = { standingCars(box: number[]): KerbCar[]; kerbCarsNear(point: { x: number; z: number }, r: number): { planId: string }[] };
type Ride = {
  met: string[]; parked: number; people: number; seconds: number; quote: number; allowance: number; tripId: string; streets: string; least: number; phases: string[];
  vanished: string[]; watched: number;
  receipt?: Info["lastReceipt"]; error: string | null;
};

test("Ride Along's first fare from the Marina start touches nothing on the way and pays its quote", async ({ page }: { page: Page }) => {
  test.setTimeout(900_000);
  // (?parked=1: the city has no parked cars, waterfront/parked-share.mjs; a ride among rows of them is the harder one)
  await page.goto("/waterfront/?view=marina&weather=clear&quality=low&perf=1&parked=1&events=off", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (window as unknown as { __waterfront?: Hooks }).__waterfront?.info().mode === "intro", null, { timeout: 600_000 });
  // The kerb cars standing near the cab before Ride Along books its first fare: the booking must not take
  // any of them away either (the first watch below compares against these).
  await page.waitForFunction(() => !!(window as unknown as { __fcStreetLife?: StreetLife }).__fcStreetLife, null, { timeout: 120_000 });
  const before = await page.evaluate(() => {
    const w = (window as unknown as { __waterfront: Hooks; __fcStreetLife: StreetLife; __ride?: unknown });
    const life = w.__fcStreetLife, { x, z } = w.__waterfront.info().car, near: Record<string, KerbCar> = {};
    for (const c of life.standingCars([x - 200, z - 200, x + 200, z + 200])) {
      if (Math.hypot(c.x - x, c.z - z) >= 120) continue;
      near[c.id] = { id: c.id, x: c.x, z: c.z, there: life.kerbCarsNear({ x: c.x, z: c.z }, 1).some((u) => u.planId === c.id) };
    }
    w.__ride = { met: [], parked: 0, last: w.__waterfront.info().lastContact?.tick ?? -1, people: 0, seconds: 0, quote: 0, allowance: 0, tripId: "", streets: "", least: Infinity, phases: [], vanished: [], watched: Object.keys(near).length, near };
    return Object.keys(near).length;
  });
  expect(before, "kerb cars standing near the cab before the booking").toBeGreaterThan(5);
  // (under the software renderer a frame takes seconds: click from the page, not with the pointer)
  await page.evaluate(() => (document.getElementById("tour") as HTMLButtonElement).click());
  await page.waitForFunction(() => (window as unknown as { __waterfront: Hooks }).__waterfront.info().mode === "tour", null, { timeout: 600_000 });

  // Run the game a second at a time until the fare is paid (at most six minutes of the ride), keeping
  // what the cab met on the way. (The receipt stays until the next booking, two seconds on.)
  const ride = await page.waitForFunction(() => {
    const w = (window as unknown as { __waterfront: Hooks; __fcStreetLife?: StreetLife; __ride?: unknown });
    const seen = (w.__ride ??= { met: [], parked: 0, last: -1, people: 0, seconds: 0, quote: 0, allowance: 0, tripId: "", streets: "", least: Infinity, phases: [], vanished: [], watched: 0, near: {} }) as {
      met: string[]; parked: number; last: number; people: number; seconds: number; quote: number; allowance: number; tripId: string; streets: string; least: number; phases: string[];
      vanished: string[]; watched: number; near: Record<string, KerbCar> };
    // The kerb cars standing within 120 m of the cab are all still standing after each second of the ride.
    const watch = (f: Info) => {
      const life = w.__fcStreetLife;
      if (!life) return;
      const { x, z } = f.car, now: Record<string, KerbCar> = {};
      for (const c of life.standingCars([x - 200, z - 200, x + 200, z + 200])) now[c.id] = { id: c.id, x: c.x, z: c.z };
      // (there: the car is one the game draws and the cab can meet, not one kept out of a zone)
      const there = (c: KerbCar) => life.kerbCarsNear({ x: c.x, z: c.z }, 1).some((u) => u.planId === c.id);
      for (const c of Object.values(seen.near)) {
        const still = now[c.id];
        const gone = !still ? "gone" : c.there && !there(still) ? "hidden" : null;
        if (gone && seen.vanished.length < 20) seen.vanished.push(`${c.id} ${gone} at ${c.x.toFixed(1)}, ${c.z.toFixed(1)} (cab ${x.toFixed(1)}, ${z.toFixed(1)}, ${f.phase})`);
      }
      seen.near = {};
      for (const c of Object.values(now)) if (Math.hypot(c.x - x, c.z - z) < 120) seen.near[c.id] = { ...c, there: there(c) };
      seen.watched = Math.max(seen.watched, Object.keys(seen.near).length);
    };
    for (let i = 0; i < 20; i++) {
      w.__waterfront.advance(3);
      const f = w.__waterfront.info();
      if (f.mode !== "tour") return { ...seen, error: "mode " + f.mode };
      if (f.phase && seen.phases.at(-1) !== f.phase) seen.phases.push(f.phase);
      if (f.phase === "pickup" || f.phase === "drop") {
        seen.tripId ||= f.tripId!; seen.quote ||= f.fareQuote!; seen.allowance ||= f.fareAllowance!;
        seen.streets ||= f.booking!.pickup + " to " + f.booking!.drop;
        seen.people = Math.max(seen.people, f.car.personBumps);
      }
      // (every contact, in any phase: also while the rider gets out after the fare is complete)
      const c = f.lastContact;
      if (c && c.tick !== seen.last) {
        seen.last = c.tick;
        if (/^(kerb|parked)/.test(c.key ?? "")) seen.parked++;
        if (seen.met.length < 40) {
          // Runtime collision keys change when tiles stream. Keep the plan IDs and poses with the active stop.
          const { x, z, heading } = f.car;
          const nearby = w.__fcStreetLife?.standingCars([x - 10, z - 10, x + 10, z + 10])
            .filter(k => Math.hypot(k.x - x, k.z - z) < 10)
            .map(({ id, key, x, z, angle }) => ({ id, key, x, z, angle }));
          const context = JSON.stringify({ tick: c.tick, stop: f.target, cab: { x, z, heading }, nearby });
          seen.met.push(`${c.key ?? "a wall or a prop"} at ${c.x.toFixed(1)}, ${c.z.toFixed(1)} (${c.speed.toFixed(1)} m/s, ${f.phase ?? "no fare"}, ${(f.routeMetres ?? 0).toFixed(0)} m along) ${context}`);
        }
      }
      if (f.phase === "drop") { seen.seconds += 0.05; seen.least = Math.min(seen.least, f.remaining!); }
      if (i === 19) watch(f);
      if (f.lastReceipt) return { ...seen, receipt: f.lastReceipt, error: null };
    }
    return seen.seconds > 360 || w.__waterfront.info().simTick > 60 * 900 ? { ...seen, error: "no receipt" } : null;
  }, null, { timeout: 840_000, polling: 250 }).then((h) => h.jsonValue() as Promise<Ride>);

  expect(ride.error, JSON.stringify(ride)).toBeNull();
  expect(ride.phases).toEqual(["pickup", "drop", "complete"]);
  expect(ride.quote).toBeGreaterThan(1250);
  // Nothing touched, at the kerb of a stop or anywhere on the way: no parked car, no traffic, nobody on foot.
  expect(ride.met, `${ride.streets}: the cab met`).toEqual([]);
  expect(ride.people).toBe(0);
  // Nor was a parked car taken away within sight of the cab, at the booking or after.
  expect(ride.watched, "kerb cars watched near the cab").toBeGreaterThan(5);
  expect(ride.vanished, `${ride.streets}: parked cars that vanished near the cab`).toEqual([]);
  expect(ride.receipt!.quote).toBe(ride.quote);
  expect(ride.receipt!.metres).toBeGreaterThan(200);
  expect(ride.least, `${ride.streets}: ${ride.seconds.toFixed(1)} s against ${ride.allowance} s`).toBeGreaterThan(0);
  expect(ride.receipt).toEqual({ amount: ride.quote, quote: ride.quote, metres: expect.any(Number), depleted: false, damage: 0, late: 0 });
  // The fare is in the wallet under its booking.
  await expect.poll(() => page.evaluate((id) => (window as unknown as { __waterfront: Hooks }).__waterfront.info().earnings.recent[id], ride.tripId), { timeout: 60_000 }).toBe(ride.quote);
});
