import cityParks from './city-parks/plans.json' with { type: 'json' };
import { MapAtlas, paintAtlasSteps } from '../src/ui/map-atlas.ts';
import { pointInPolygon } from '../src/sim/world.ts';
import coastSites from './landscape/surfaces.json' with { type: 'json' };
import fortMason from './landscape/fort-mason/surfaces.json' with { type: 'json' };
const coast = [...coastSites, ...fortMason];

const SIZE = 768,
  SCALE = 1.12,
  RADIUS = SIZE / (2 * SCALE);
const delta = (a) => Math.atan2(Math.sin(a), Math.cos(a));
// The sheet reaches 343 m from its centre and the dash shows at most 231 m from the car, so a sheet stays whole
// for 112 m of driving. A fresh one is painted behind the shown one, a few milliseconds a frame, from START_M
// on, and swapped in when done: one whole repaint in a single frame was a visible hitch about every ten seconds.
const START_M = 45,
  HARD_M = 100,
  START_TURN = 0.85,
  SLICE_MS = 2,
  CHUNK = 120;

export function createStreetMap({ world, roads, boundary, districts, lawns }, { now = () => performance.now() } = {}) {
  const parks = cityParks.plans.map((plan) => plan.map);
  const makeAtlas = () => new MapAtlas({ tiles: world.tiles, roads, boundary, districts, parks, lawns: lawns?.grass });
  let atlas = makeAtlas();
  const sheets = [0, 1].map(() => {
    const sheet = document.createElement('canvas');
    sheet.width = sheet.height = SIZE;
    return { sheet, ink: sheet.getContext('2d') };
  });
  let front = 0,
    cached = null,
    job = null,
    lastPlace = null,
    repaints = 0,
    longestMs = 0;
  function* steps(ink, position, heading) {
    yield* paintAtlasSteps(ink, atlas, position, RADIUS, SIZE, 1, heading, CHUNK);
    ink.save();
    ink.translate(SIZE / 2, SIZE / 2);
    ink.rotate(-heading);
    ink.scale(SCALE, SCALE);
    ink.translate(-position.x, -position.z);
    for (const site of coast) {
      const [x0, z0, x1, z1] = site.bounds;
      if (
        position.x + RADIUS < x0 ||
        position.x - RADIUS > x1 ||
        position.z + RADIUS < z0 ||
        position.z - RADIUS > z1
      )
        continue;
      for (const area of site.areas) {
        ink.beginPath();
        for (const [i, [x, z]] of area.ring.entries()) {
          if (i) ink.lineTo(x, z);
          else ink.moveTo(x, z);
        }
        ink.closePath();
        ink.fillStyle = { meadow: '#314537', wetland: '#26424c', sand: '#494738' }[area.kind];
        ink.fill();
      }
    }
    ink.restore();
  }
  function advance(budgetMs) {
    const t0 = now();
    for (;;) {
      if (job.steps.next().done) {
        front = 1 - front;
        cached = job.pose;
        job = null;
        repaints++;
        break;
      }
      if (now() - t0 >= budgetMs) break;
    }
    longestMs = Math.max(longestMs, now() - t0);
  }
  function paint(position, heading) {
    const far = cached ? Math.hypot(cached.x - position.x, cached.z - position.z) : Infinity;
    // A sheet begun for a place the car has since left far behind (a respawn, a teleport) is begun again here.
    if (job && far >= HARD_M && Math.hypot(job.pose.x - position.x, job.pose.z - position.z) >= HARD_M) job = null;
    if (!job && (far >= START_M || Math.abs(delta(heading - cached.heading)) >= START_TURN)) {
      const pose = { x: position.x, z: position.z, heading };
      job = { pose, steps: steps(sheets[1 - front].ink, pose, heading) };
    }
    // The first sheet, and one the car has outrun, finish at once.
    if (job) advance(far >= HARD_M ? Infinity : SLICE_MS);
  }
  function draw(ctx, car) {
    paint(car, car.heading);
    ctx.save();
    ctx.translate(cached.x - car.x, cached.z - car.z);
    ctx.rotate(cached.heading);
    ctx.drawImage(sheets[front].sheet, -RADIUS, -RADIUS, RADIUS * 2, RADIUS * 2);
    ctx.restore();
  }
  function streetAt(car) {
    let best = Infinity,
      street = null;
    for (const road of atlas.query([car.x - 65, car.z - 65, car.x + 65, car.z + 65])) {
      if (road.kind !== 'road' || !road.name) continue;
      // Fort Point and Marine Drive pass beneath the elevated US-101 approach.
      if (car.x < -6650 && car.x > -7600 && car.z < -1180 && car.z > -1900
        && car.y < 24 && /(?:hwy|highway|us)[ -]?101|golden gate bridge/i.test(road.name)) continue;
      for (let i = 1; i < road.points.length; i++) {
        const [x, z] = road.points[i - 1],
          [bx, bz] = road.points[i],
          dx = bx - x,
          dz = bz - z;
        const t = Math.max(
          0,
          Math.min(1, ((car.x - x) * dx + (car.z - z) * dz) / (dx * dx + dz * dz || 1)),
        );
        const distance = Math.hypot(x + t * dx - car.x, z + t * dz - car.z);
        if (distance < best && distance < 65) {
          best = distance;
          street = distance < road.width * .5 + 4 ? road.name : 'Near ' + road.name;
        }
      }
    }
    return street;
  }
  function placeAt(car) {
    if (lastPlace && Math.hypot(car.x - lastPlace.x, car.z - lastPlace.z) < 30) return lastPlace.place;
    const district = districts?.districts.find((d) =>
      d.polygons.some(
        ([outer, ...holes]) =>
          pointInPolygon(car.x, car.z, outer) && !holes.some((h) => pointInPolygon(car.x, car.z, h)),
      ),
    );
    lastPlace = { x: car.x, z: car.z, place: district?.name ?? 'San Francisco' };
    return lastPlace.place;
  }
  /** The world's tiles changed (the full world after a start-area world: load-time/start-area.mjs). */
  function refresh() {
    atlas = makeAtlas();
    cached = null;
    job = null; // (a repaint under way was of the old atlas)
  }
  return { draw, streetAt, placeAt, refresh, info: () => ({ features: atlas.features, repaints, longestMs }) };
}
