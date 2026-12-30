import { MapAtlas, paintAtlasSteps } from '../src/ui/map-atlas.ts';
import { pointInPolygon } from '../src/sim/world.ts';
import { placeNames } from './map-names.mjs';
import { localName } from './district-name/rules.mjs';
import { streetAhead, streetHere } from './street-here.mjs';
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

export function createStreetMap({ world, roads, boundary, districts }, { now = () => performance.now() } = {}) {
  let atlas = new MapAtlas({ tiles: world.tiles, roads, boundary, districts });
  const sheets = [0, 1].map(() => {
    const sheet = document.createElement('canvas');
    sheet.width = sheet.height = SIZE;
    return { sheet, ink: sheet.getContext('2d') };
  });
  let front = 0,
    cached = null,
    job = null,
    lastPlace = null,
    lastStreet = null,
    shownNames = [],
    repaints = 0,
    longestMs = 0;
  function* steps(ink, position, heading) {
    yield* paintAtlasSteps(ink, atlas, position, RADIUS, SIZE, 1, heading, CHUNK, false); // (the names stand upright, on top: names())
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
  function paint(position, heading, looks = true) {
    const far = cached ? Math.hypot(cached.x - position.x, cached.z - position.z) : Infinity;
    // A sheet begun for a place the car has since left far behind (a respawn, a teleport) is begun again here.
    if (job && far >= HARD_M && Math.hypot(job.pose.x - position.x, job.pose.z - position.z) >= HARD_M) job = null;
    if (!job && (far >= START_M || Math.abs(delta(heading - cached.heading)) >= START_TURN)) {
      const pose = { x: position.x, z: position.z, heading };
      job = { pose, steps: steps(sheets[1 - front].ink, pose, heading) };
    }
    // The first sheet, and one the car has outrun, finish at once when the player looks at the map.
    if (job) advance(looks && far >= HARD_M ? Infinity : SLICE_MS);
  }
  /** The sheet round `car` while nobody looks (behind the start menu): a slice at a time, the first one too. */
  const prepare = (car) => paint(car, car.heading, false);
  function draw(ctx, car) {
    paint(car, car.heading);
    ctx.save();
    ctx.translate(cached.x - car.x, cached.z - car.z);
    ctx.rotate(cached.heading);
    ctx.drawImage(sheets[front].sheet, -RADIUS, -RADIUS, RADIUS * 2, RADIUS * 2);
    ctx.restore();
  }
  /** The street the car is on (the last one while it is off the road, a block at most) and the next that crosses it. */
  function streets(car, look = true) {
    const roads = atlas.query([car.x - 160, car.z - 160, car.x + 160, car.z + 160], false);
    const name = streetHere(roads, car);
    if (name) lastStreet = { x: car.x, z: car.z, name };
    const here = name ?? (lastStreet && Math.hypot(car.x - lastStreet.x, car.z - lastStreet.z) < 100 ? lastStreet.name : null);
    return { here, ahead: look && name ? streetAhead(roads, car, name) : null };
  }
  /** The main streets near the car by name, upright. ctx in canvas pixels; view: { w, h, scale, cx, cy }; size: px. */
  function names(ctx, car, view, size, skip, most) {
    const reach = Math.hypot(view.w, view.h) / view.scale;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.font = `700 ${size}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = size * .28;
    ctx.strokeStyle = '#0d1a1d';
    ctx.fillStyle = '#fff4d8';
    shownNames = placeNames({ roads: atlas.query([car.x - reach, car.z - reach, car.x + reach, car.z + reach], false), car, view, skip, size, most, before: shownNames, measure: (text) => ctx.measureText(text).width });
    for (const n of shownNames) { ctx.setTransform(1, 0, 0, view.tall ?? 1, n.px, n.py); ctx.strokeText(n.text, 0, 0); ctx.fillText(n.text, 0, 0); }
    ctx.restore();
  }
  /** The city's district here, or null outside them (the bay, a pier). */
  function districtAt(car) {
    if (lastPlace && Math.hypot(car.x - lastPlace.x, car.z - lastPlace.z) < 30) return lastPlace.place;
    const district = districts?.districts.find((d) =>
      d.polygons.some(
        ([outer, ...holes]) =>
          pointInPolygon(car.x, car.z, outer) && !holes.some((h) => pointInPolygon(car.x, car.z, h)),
      ),
    );
    lastPlace = { x: car.x, z: car.z, place: district?.name ?? null };
    return lastPlace.place;
  }
  /** (in the words people here use: the city's own "Financial District/South Beach" is wider than the map card) */
  const placeAt = (car) => localName(districtAt(car)) ?? 'San Francisco';
  /** The world's tiles changed (the full world after a start-area world: load-time/start-area.mjs). In steps (air-perf/steps.mjs):
   *  the map goes on with the old atlas until the new one is whole. */
  function* refresh() {
    atlas = yield* MapAtlas.inSteps({ tiles: world.tiles, roads, boundary, districts });
    cached = null;
    job = null; // (a repaint under way was of the old atlas)
  }
  return { draw, prepare, names, streets, placeAt, districtAt, refresh, info: () => ({ features: atlas.features, repaints, longestMs }) };
}
