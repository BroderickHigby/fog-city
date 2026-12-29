// LC_ALL=C node --test waterfront/foot-moves/hills-and-stairs.spec-node.mjs
// The owner: "you should be able to run up the stairs easier." On the city's own ground: twenty of its stair streets, hills,
// parks and the baths, up and down, at a run and at a sprint, straight and across at 30 degrees. He never stops, never falls
// under 70% of his speed on flat ground, and is carried without a shake.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { PACE, createOnFoot } from '../on-foot.js';
import { PlayerBodies } from '../../src/render/player-body.ts';
import { makeCar } from '../../src/sim/car.ts';
import { DT } from '../../src/sim/contract.ts';
import { circleBlocked, surfaceHeight } from '../../src/sim/world.ts';
import { prepareWorld } from '../world.mjs';

const get = (f) => readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url)), json = (f) => JSON.parse(get(f));
const { world, roads } = prepareWorld(get('world.colliders.bin'), json('roads.json'), json('boundary.json'));
const ground = (x, z, y = Infinity) => surfaceHeight(world, x, z, y);
const STREETS = ['Filbert St', 'Greenwich St', 'Lyon St', 'Vallejo St', 'Lombard St', 'Vulcan Stwy', 'Saturn St', 'Pemberton Pl', 'Moraga St', '16th Ave', 'Iron Aly', 'Harry St', 'Broderick St', 'Baker St', 'California St', 'Taylor St', 'Jones St', 'Kearny St', 'Montgomery St', 'Francisco St', 'Esmeralda Ave', 'Levant St', 'Mendosa Ave', 'Monument Way'];
const high = (x, z) => ground(x, z, 400);
/** The steepest straight 24 m of a street: [low end, high end]. */
function steepest(name) {
  let best = null;
  for (const e of roads.edges) if (e.name === name) for (let i = 1; i < e.points.length; i++) {
    const [a, b] = [e.points[i - 1], e.points[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let s = 0; s + 24 <= l; s += 8) {
      const at = (d) => [a[0] + (b[0] - a[0]) * d / l, a[1] + (b[1] - a[1]) * d / l], p = at(s), q = at(s + 24);
      // (some lines of the street map run on through a house: nobody runs there)
      if (Array.from({ length: 25 }, (_, d) => at(s + d)).some(([x, z]) => circleBlocked(world, x, z, 2.6))) continue;
      const rise = high(...q) - high(...p);
      if (!best || Math.abs(rise) > best.rise) best = { rise: Math.abs(rise), low: rise > 0 ? p : q, high: rise > 0 ? q : p };
    }
  }
  return best;
}
const places = STREETS.map((name) => ({ name, ...steepest(name) })).filter((p) => p.low);
places.push({ name: 'Sutro Baths stairs', low: [-10566, 1786], high: [-10566, 1763] });

test('there are twenty hills and stair streets to run', () => assert.ok(places.length >= 20, String(places.length)));

const taxi = makeCar(9000, 9000, 0, 0);
for (const place of places) for (const [what, sprint, slant] of [['runs', 0, 0], ['sprints', 1, 0], ['runs across', 0, Math.PI / 6], ['sprints across', 1, Math.PI / 6]]) {
  test(`${place.name}: he ${what} up and down at full pace, with no stop and no shake`, (t) => {
    const ys = [];
    t.mock.method(PlayerBodies, 'load', async () => ({ group: new T.Group(), setSupportHeight() {}, begin() {}, end() {}, add() {} }));
    for (const [way, from, to] of [['up', place.low, place.high], ['down', place.high, place.low]]) {
      const walking = createOnFoot(new T.Scene(), world, false, () => [], { prepare() {} }, ground, () => []);
      ys.length = 0;
      const line = Math.atan2(to[0] - from[0], -(to[1] - from[1])), input = { throttle: 1, steer: 0, brake: sprint, actions: 0 }, pace = sprint ? PACE.sprint : PACE.run;
      walking.begin({ x: from[0], z: from[1], y: ground(from[0], from[1], 400), heading: line + slant, speed: pace, sprint: Boolean(sprint), vy: 0, grounded: true, dodge: null });
      const seconds = 22 / (pace * Math.cos(slant));
      let slowest = Infinity, where = null;
      const p0 = { ...walking.player }; let was = p0;
      for (let i = 0; i < seconds / DT; i++) {
        // (across: from one side of the street to the other and back)
        if (slant) { const off = (walking.player.x - from[0]) * Math.cos(line) + (walking.player.z - from[1]) * Math.sin(line); if (off > 2) walking.player.heading = line - slant; else if (off < -2) walking.player.heading = line + slant; }
        walking.step(input, taxi);
        const p = { ...walking.player }; { const v = Math.hypot(p.x - was.x, p.z - was.z) / DT; if (v < slowest) { slowest = v; where = p; } } was = p;
        ys.push(walking.drawn(1).y);
      }
      assert.ok(slowest > pace * .7, `${way}: ${slowest.toFixed(1)} of ${pace} m/s at ${where.x.toFixed(1)}, ${where.y.toFixed(1)}, ${where.z.toFixed(1)}, ground ahead ${[.3, .6, 1].map((d) => (ground(where.x + Math.sin(where.heading) * d, where.z - Math.cos(where.heading) * d, where.y + 3) - where.y).toFixed(2))}`);
      // (the change of his rise from one frame to the next, past the first fifth of a second: a crease of the hill, not a shake)
      let shake = 0; for (let i = 14; i < ys.length; i++) shake = Math.max(shake, Math.abs(ys[i] - 2 * ys[i - 1] + ys[i - 2]));
      // (down the Filbert Steps, steeper than 1 to 1, a sprint is nearly a fall)
      assert.ok(shake < (place.name === 'Filbert St' ? .1 : .025), `${way}: ${shake.toFixed(3)} m of shake`);
      if (process.env.SHOW) console.log(place.name, what, way, slowest.toFixed(1), 'rise', (ys.at(-1) - ys[0]).toFixed(1), 'shake', shake.toFixed(3));
    }
  });
}
