import { expect, test } from "@playwright/test";

// No car stands in a junction (owner, 2026-12-04: "there just continues to be traffic in the middle of
// every intersection. We need to fix that immediately"). In the real game the cab stops for a game minute
// beside each of five junctions of the city, the traffic driving through them. Every five seconds the test
// reads the cars within 300 m and fails when:
//  - a parked car (a kerb car of the city, or a route-side parked car) stands on a junction or in a road's
//    lanes: within 6 m of a junction's node, or more than 2 m inside any carriageway but the lane it parks in;
//  - a traffic car has stood on a junction for more than 10 s, unless it waits at its line for a light or
//    a stop sign, for people crossing, or for the player's own car in front of it.

type Car = { id: string; x: number; z: number; speed?: number; wait?: string | null };
type Near = { parked: Car[]; traffic: Car[]; kerb: Car[] };
type Hooks = {
  info(): { mode: string; simTick: number; car: { x: number; z: number } };
  placeCar(x: number, z: number, heading: number, speed?: number): boolean;
  roadEdges(): Edge[];
  advance(n: number): number;
  vehiclesNear(x: number, z: number, r?: number): Near;
};

type Edge = { a: string; b: string; name?: string; kind: string; widthM: number; points: [number, number][] };
/** The junctions and carriageways of the streets as the game has them (it moves some of roads.json's). */
function streetGeometry(roads: { edges: Edge[] }) {
  // A junction: a node where three or more streets meet.
  const degree = new Map<string, number>();
  const at = new Map<string, [number, number]>();
  for (const e of roads.edges) {
    if (!e.name || !["residential", "collector", "arterial"].includes(e.kind) || e.points.length < 2) continue;
    for (const [n, p] of [[e.a, e.points[0]], [e.b, e.points.at(-1)]] as [string, [number, number]][]) {
      degree.set(n, (degree.get(n) ?? 0) + 1);
      at.set(n, p);
    }
  }
  const junctions = [...at].filter(([n]) => (degree.get(n) ?? 0) >= 3).map(([, p]) => p);
  const junctionWithin = (x: number, z: number, r: number) =>
    junctions.find((p) => Math.abs(p[0] - x) < r && Math.abs(p[1] - z) < r && Math.hypot(p[0] - x, p[1] - z) < r);

  // How far inside a carriageway a point is (m), for the road it is deepest in.
  const segments = new Map<string, [number, number, number, number, number][]>();
  for (const e of roads.edges) {
    if (!(e.widthM > 0) || e.kind === "freeway" || e.kind === "ramp") continue;
    for (let i = 0; i + 1 < e.points.length; i++) {
      const [ax, az] = e.points[i]!, [bx, bz] = e.points[i + 1]!;
      for (let x = Math.floor((Math.min(ax, bx) - 20) / 60); x <= Math.floor((Math.max(ax, bx) + 20) / 60); x++)
        for (let z = Math.floor((Math.min(az, bz) - 20) / 60); z <= Math.floor((Math.max(az, bz) + 20) / 60); z++) {
          const k = x + "," + z;
          if (!segments.has(k)) segments.set(k, []);
          segments.get(k)!.push([ax, az, bx, bz, e.widthM / 2]);
        }
    }
  }
  const depthInRoad = (x: number, z: number) => {
    let deep = -Infinity;
    for (const [ax, az, bx, bz, hw] of segments.get(Math.floor(x / 60) + "," + Math.floor(z / 60)) ?? []) {
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
      if (l2 < 0.01) continue;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      deep = Math.max(deep, hw - Math.hypot(ax + dx * t - x, az + dz * t - z));
    }
    return deep;
  };
  return { roads, junctions, junctionWithin, depthInRoad };
}

// The junctions the cab stops beside: Bryant St at The Embarcadero (the owner's screenshot), Jackson St at
// Front St, Bay St at The Embarcadero, Marina Blvd at Scott St, California St at Divisadero St.
const STOPS: [number, number][] = [[520, 933], [-507, -160], [-1010, -1335], [-4133, -1010], [-3527, 1218]];
const SAMPLE_TICKS = 300; // 5 s of game time
const SAMPLES_PER_STOP = 12; // a game minute at each
const STAND_SAMPLES = 3; // seen standing at three samples in a row: more than 10 s
const excused = new Set(["signal", "stop", "people", "player"]);

test("beside five junctions of the city, a game minute each: no car stands in one", async ({ page }) => {
  test.setTimeout(900_000);
  // (?parked=1: the city has no parked cars, waterfront/parked-share.mjs; the rows it can bring back are watched here)
  await page.goto("/waterfront/?view=ferry&weather=clear&quality=low&perf=1&parked=1&events=off", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (window as unknown as { __waterfront?: Hooks }).__waterfront?.info().mode === "intro", null, { timeout: 600_000 });
  // (under the software renderer a frame takes seconds: click from the page, not with the pointer)
  await page.evaluate(() => (document.getElementById("drive") as HTMLButtonElement).click());
  await page.waitForFunction(() => (window as unknown as { __waterfront: Hooks }).__waterfront.info().mode === "driver", null, { timeout: 600_000 });

  const edges = await page.evaluate(() => (window as unknown as { __waterfront: Hooks }).__waterfront.roadEdges());
  const { roads, junctions, junctionWithin, depthInRoad } = streetGeometry({ edges });
  const problems = new Set<string>();
  let trafficSeen = 0, movingSeen = 0, parkedSeen = 0, stops = 0;
  for (const [sx, sz] of STOPS) {
    // Beside the junction nearest the spot, 35 m up its first street, out of the lane.
    const node = junctions.reduce((best, p) => (Math.hypot(p[0] - sx, p[1] - sz) < Math.hypot(best[0] - sx, best[1] - sz) ? p : best));
    const edge = roads.edges.find((e) => e.name && e.widthM > 0 && [e.points[0]!, e.points.at(-1)!].some((p) => Math.hypot(p[0] - node[0], p[1] - node[1]) < 0.5))!;
    const first = edge.points[0]!;
    const pts = Math.hypot(first[0] - node[0], first[1] - node[1]) < 0.5 ? edge.points : edge.points.slice().reverse();
    const p0 = pts[0]!, p1 = pts[1]!;
    const ux = p1[0] - p0[0], uz = p1[1] - p0[1], l = Math.hypot(ux, uz), side = edge.widthM / 2 + 3;
    const px = node[0] + (ux / l) * 35 + (uz / l) * side, pz = node[1] + (uz / l) * 35 - (ux / l) * side;
    const placed = await page.evaluate(([x, z]) => (window as unknown as { __waterfront: Hooks }).__waterfront.placeCar(x!, z!, 0, 0), [px, pz]);
    if (!placed) continue;
    stops++;
    const standing = new Map<string, { n: number; x: number; z: number }>();
    for (let i = 0; i < SAMPLES_PER_STOP; i++) {
      const s = await page.evaluate((ticks) => {
        const w = (window as unknown as { __waterfront: Hooks }).__waterfront;
        w.advance(ticks);
        const info = w.info();
        return { tick: info.simTick, near: w.vehiclesNear(info.car.x, info.car.z, 300) };
      }, SAMPLE_TICKS);
      for (const c of [...s.near.kerb, ...s.near.parked]) {
        parkedSeen++;
        const j = junctionWithin(c.x, c.z, 6);
        if (j) problems.add(`parked car ${c.id} stands on the junction at ${j[0].toFixed(0)}, ${j[1].toFixed(0)}`);
        const deep = depthInRoad(c.x, c.z);
        if (deep > 2.05) problems.add(`parked car ${c.id} at ${c.x.toFixed(0)}, ${c.z.toFixed(0)} stands ${deep.toFixed(1)} m inside a road's lanes`);
      }
      const seen = new Set<string>();
      for (const c of s.near.traffic) {
        trafficSeen++;
        seen.add(c.id);
        const still = Math.abs(c.speed ?? 0) < 0.3;
        if (!still) movingSeen++;
        const j = still && !excused.has(c.wait ?? "") ? junctionWithin(c.x, c.z, 8) : undefined;
        const was = standing.get(c.id);
        if (!j) { standing.delete(c.id); continue; }
        const n = was && Math.hypot(was.x - c.x, was.z - c.z) < 1 ? was.n + 1 : 1;
        standing.set(c.id, { n, x: c.x, z: c.z });
        if (n === STAND_SAMPLES) problems.add(`${c.id} has stood on the junction at ${j[0].toFixed(0)}, ${j[1].toFixed(0)} for over 10 s (waiting for: ${c.wait ?? "nothing"}), game tick ${s.tick}`);
      }
      for (const id of standing.keys()) if (!seen.has(id)) standing.delete(id);
    }
  }
  expect([...problems], [...problems].join("\n")).toEqual([]);
  // The watch was a real one: the cab stood beside the junctions, among parked cars and moving traffic.
  expect(stops).toBeGreaterThanOrEqual(4);
  expect(parkedSeen).toBeGreaterThan(300);
  expect(trafficSeen).toBeGreaterThan(60);
  expect(movingSeen).toBeGreaterThan(30);
});
