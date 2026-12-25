// The scenic way and the crest on real fares: the game's own world and roads (world.mjs prepareWorld), fares
// booked by the game's own dispatch (city-dispatch.mjs) as main.js books them for a player who drives.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { cityStarts, createCityDispatch, neighborhoodStart } from '../city-dispatch.mjs';
import { spawnCab } from '../journey.mjs';
import { roadGround } from '../crossings/streets.mjs';
import { SIGHTS } from './sights.mjs';
import { TUNE, chooseRequest, createJudge, routeFacts, stepJudge, verdict } from './rules.mjs';

const tile = (name) => fs.readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const { roads, world } = prepareWorld(tile('world.colliders.bin'), JSON.parse(tile('roads.json')), JSON.parse(tile('boundary.json')));
const dispatch = createCityDispatch(roads, world);
const ground = (x, z) => roadGround(world, x, z);

/** The first `n` fares from a neighbourhood start, each from the last one's drop (as a shift goes: rides in a row). */
function fares(start, n = 8) {
  const st = neighborhoodStart(roads, start);
  let car = spawnCab(world, st.route, st.s);
  const out = [], drops = [];
  for (let seq = 1; seq <= n; seq++) {
    const trip = dispatch.booking(car, seq, () => true, null, true, drops, seq - 1);
    if (!trip) break;
    out.push(trip);
    drops.push(trip.route.street(trip.fare.drop.s).name);
    car = { ...trip.fare.drop, speed: 0 };
  }
  return out;
}

test('every passable sight has a drivable street inside its radius', () => {
  const drive = roads.edges.filter((e) => !['stairs', 'path'].includes(e.kind) && e.pedestrian !== true);
  const seg = (px, pz, [ax, az], [bx, bz]) => {
    const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz, t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L)) : 0;
    return Math.hypot(px - ax - t * dx, pz - az - t * dz);
  };
  assert.ok(SIGHTS.length >= 20, SIGHTS.length + ' sights');
  for (const s of SIGHTS) {
    let best = Infinity;
    for (const e of drive) for (let i = 1; i < e.points.length; i++) best = Math.min(best, seg(s.x, s.z, e.points[i - 1], e.points[i]));
    assert.ok(best + 15 <= s.radius, s.id + ': the nearest street is ' + best.toFixed(0) + ' m from it, radius ' + s.radius);
  }
});

test('the scenic way on real fares: offered when a sight is a short detour off the route, met only by passing it', () => {
  const found = new Map();
  for (const start of Object.keys(cityStarts)) {
    for (const { route, fare } of fares(start)) {
      const facts = routeFacts(route, fare.pickup.s, fare.drop.s, SIGHTS, ground);
      if (!facts.sight || found.has(facts.sight.id)) continue;
      found.set(facts.sight.id, { route, fare, facts });
    }
  }
  assert.ok(found.size >= 2, 'sights near real fares: ' + [...found.keys()].join(', '));
  for (const [id, { route, fare, facts }] of found) {
    const sight = SIGHTS.find((s) => s.id === id);
    assert.ok(facts.sight.off <= TUNE.detour);
    // A rider of this fare who asks for the scenic way names this sight.
    const ask = chooseRequest({ tripId: 'trip-' + id, dry: TUNE.dryRun, route: { sight: facts.sight, crest: 0 }, allowance: fare.allowance, mood: 'tourist', last: 'spill' });
    assert.equal(ask.kind, 'scenic');
    assert.equal(ask.sight.id, id);
    // Along the route itself: met exactly when the route passes inside the radius.
    const a = Math.min(fare.pickup.s, fare.drop.s), b = Math.max(fare.pickup.s, fare.drop.s);
    const along = createJudge('scenic', { car: { ...route.at(a), heading: 0 }, fare, sight: facts.sight });
    let nearest = null;
    for (let s = a; s <= b; s += 2) {
      const p = route.at(s);
      stepJudge(along, { ...p, heading: p.heading, hits: 0 }, fare, 0, 2);
      const d = Math.hypot(p.x - sight.x, p.z - sight.z);
      if (!nearest || d < nearest.d) nearest = { ...p, d, s };
    }
    assert.equal(verdict(along, fare), facts.sight.off === 0, id + ' along the route (' + facts.sight.off + ' m off)');
    // The detour: from the route's nearest point toward the sight and back, then on to the drop: met.
    const detour = createJudge('scenic', { car: { ...route.at(a), heading: 0 }, fare, sight: facts.sight });
    const steps = Math.ceil(nearest.d / 2);
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      stepJudge(detour, { x: nearest.x + (sight.x - nearest.x) * t, z: nearest.z + (sight.z - nearest.z) * t, heading: 0, hits: 0 }, fare, 0, 2);
    }
    assert.equal(verdict(detour, fare), true, id + ' with the detour');
    assert.ok(nearest.d - sight.radius <= TUNE.detour + 1, id + ': ' + Math.round(nearest.d - sight.radius) + ' m off');
  }
});

test('crests: the hills offer air, the flats do not', () => {
  const crest = (start, n) => Math.max(...fares(start, n).map(({ route, fare }) => routeFacts(route, fare.pickup.s, fare.drop.s, [], ground).crest));
  // (a short ride takes fewer blocks, and the streets of North Beach were made smooth: Bernal Heights still throws a car up)
  assert.ok(crest('district-bernal-heights') >= TUNE.crest, 'Bernal Heights ' + crest('district-bernal-heights'));
  assert.ok(crest('mission', 4) < TUNE.crest, 'the Mission flats ' + crest('mission', 4));
});
