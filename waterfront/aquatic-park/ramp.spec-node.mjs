// LC_ALL=C node --test waterfront/aquatic-park/ramp.spec-node.mjs
// The way in from the end of Jefferson St (drive notes 2026-11-29): the promenade stood up to 14 cm
// over the street and the lawn at its inland edge, a kerb for the tyres. Its inland edge is drawn as a
// 3.6 m slope (model.js); the tyres now ride that slope (site.mjs shoreContact): a ramp, no edge.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { roadGround } from '../crossings/streets.mjs';
import { CURB_BASE_LIFT } from '../curbs.mjs';
import { shoreContact, shoreSurface, shoreAt, WALK_SLOPE_M } from './site.mjs';

const read = (f) => fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url));
const { world } = prepareWorld(read('world.colliders.bin'), JSON.parse(read('roads.json')), JSON.parse(read('boundary.json')));
const ground = (x, z) => roadGround(world, x, z);
/** The tyre height along a line, every `step` m: [{ x, z, h }] (h: the contact's world height). */
function along(a, b, step = .05, contact = (x, z, g) => shoreContact(x, z, g, CURB_BASE_LIFT)?.h ?? 0) {
  const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step), out = [];
  for (let i = 0; i <= n; i++) { const x = a[0] + (b[0] - a[0]) * i / n, z = a[1] + (b[1] - a[1]) * i / n, g = ground(x, z); out.push({ x, z, h: g + contact(x, z, g) }); }
  return out;
}
const worstStep = (pts) => Math.max(...pts.slice(1).map((p, i) => Math.abs(p.h - pts[i].h)));

test('from the end of Jefferson St onto the promenade: a ramp, no step over 1 cm in 5 cm (it was 12 cm)', () => {
  // the owner's way in: off the end of Jefferson St (route c7460000) across the lawn's edge onto the walk
  const line = along([-2470, -1328], [-2496, -1336]);
  assert.ok(worstStep(line) < .01, 'worst step ' + worstStep(line).toFixed(4));
  const before = along([-2470, -1328], [-2496, -1336], .05, (x, z, g) => { const s = shoreSurface(x, z); return s ? s.y - g - CURB_BASE_LIFT : 0; });
  assert.ok(worstStep(before) > .1, 'the old edge: ' + worstStep(before).toFixed(3));
});

test('the ramp is the drawn slope: the walk keeps its height, the slope meets the street at its foot', () => {
  // (at the east end, by Jefferson St; further west the lawn and the seating have their own surfaces)
  for (const x of [-2470, -2480, -2500, -2520]) {
    const s = shoreAt(x), g0 = ground(x, s.z + s.walk / 2);
    // on the walk: exactly the walk's height, as before
    assert.equal(shoreContact(x, s.z + s.walk / 2, g0, CURB_BASE_LIFT).h, shoreSurface(x, s.z + s.walk / 2).y - g0 - CURB_BASE_LIFT);
    assert.equal(shoreContact(x, s.z + s.walk / 2, g0).ramp, false);
    // past the slope's foot: no ramp (another surface may stand there: the lawn's own, the seating)
    assert.notEqual(shoreContact(x, s.z + s.walk + WALK_SLOPE_M + .2, 0)?.ramp, true);
    // across the slope: from the walk's height down to the street's
    const top = shoreContact(x, s.z + s.walk + .01, 3, CURB_BASE_LIFT), foot = shoreContact(x, s.z + s.walk + WALK_SLOPE_M, 3, CURB_BASE_LIFT);
    assert.ok(top.ramp && Math.abs(top.h - (s.y - 3 - CURB_BASE_LIFT)) < .01 && Math.abs(foot.h) < 1e-9);
  }
});
