// LC_ALL=C node --test waterfront/aquatic-park/lower-walk.spec-node.mjs
// The lower promenade between the foot of the beach steps and the sand (owner, 2026-11-30), the ramp that
// joins it to the upper promenade by the end of Jefferson St, and the "MARITIME MUSEUM" lettering.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LOWER_WALK, STEPS, rampRise, shoreAt, shoreSurface, beachY, lowerWalkY } from './site.mjs';
import { LETTER_ENDS, LETTERING, endPoint, letterLayout } from './lettering.js';
import { museumLocal } from './site.mjs';

const stair = STEPS.count * STEPS.run;

test('a paved walk lies at the foot of the steps from the bathhouse lawn to the east ramp, a kerb above the sand', () => {
  for (let x = LOWER_WALK.west + LOWER_WALK.taper; x <= LOWER_WALK.rampWest; x += 7) {
    const s = shoreAt(x);
    assert.ok(s.lower > 3.5, `${x}: ${s.lower}`);
    const foot = shoreSurface(x, s.z - stair - .2), edge = shoreSurface(x, s.z - stair - s.lower + .05);
    assert.equal(foot.kind, 'pavement'); assert.equal(edge.kind, 'pavement');
    assert.equal(foot.y, lowerWalkY(s)); assert.equal(edge.y, foot.y);
    const sand = shoreSurface(x, s.z - stair - s.lower - .005);
    assert.equal(sand.kind, 'sand');
    const kerb = foot.y - sand.y;
    assert.ok(kerb > .17 && kerb < .2, `${x}: kerb ${kerb}`);
    assert.ok(sand.y > beachY(s, s.z - stair - s.sand + 1 - s.z), 'the sand falls to the water');
  }
  assert.equal(shoreAt(LOWER_WALK.west - 1).lower, 0);
  assert.ok(shoreAt(LOWER_WALK.east).lower < 1e-9, 'the club beach meets bare sand at the last stair');
});

test('the east ramp climbs from the lower walk to the upper promenade with no step', () => {
  for (let x = LOWER_WALK.rampWest; x < LOWER_WALK.rampEast; x += .25) {
    const s = shoreAt(x), a = shoreSurface(x, s.z - stair / 2).y, b = shoreSurface(x + .25, shoreAt(x + .25).z - stair / 2).y;
    assert.ok(Math.abs(b - a) < .02, `${x}`);
  }
  const w = shoreAt(LOWER_WALK.rampWest), e = shoreAt(LOWER_WALK.rampEast);
  assert.ok(Math.abs(shoreSurface(LOWER_WALK.rampWest, w.z - stair / 2).y - lowerWalkY(w)) < 1e-9);
  assert.ok(Math.abs(shoreSurface(LOWER_WALK.rampEast, e.z - stair / 2).y - e.y) < 1e-9);
  assert.equal(rampRise(LOWER_WALK.rampWest - 10), 0);
});

test('MARITIME MUSEUM sits on the white band of both rounded ends, facing out, inside the curve', () => {
  const { glyphs, length } = letterLayout(() => .55);
  assert.equal(glyphs.length, 14);
  assert.ok(length / LETTERING.radius < Math.PI * .6, 'the name stays on the rounded end');
  assert.ok(LETTERING.centre - LETTERING.cap / 2 > 9.1 && LETTERING.centre + LETTERING.cap / 2 < 11.05);
  for (const end of LETTER_ENDS) {
    for (const g of glyphs) {
      const p = endPoint(end, g.mid), [s] = museumLocal(p.x, p.z);
      assert.ok(end.name === 'west' ? s < 9.32 : s > 70.68, `${end.name} ${g.ch}`);
      const q = endPoint(end, g.mid, 1);
      assert.ok(Math.hypot(q.x - p.x, q.z - p.z) > .99, 'the normal points out of the wall');
    }
    // read left to right from outside: the first letter is to the viewer's left
    const first = endPoint(end, glyphs[0].mid), last = endPoint(end, glyphs.at(-1).mid), c = endPoint(end, 0);
    const cross = (first.x - c.x) * c.nz - (first.z - c.z) * c.nx, cross2 = (last.x - c.x) * c.nz - (last.z - c.z) * c.nx;
    assert.ok(cross < 0 && cross2 > 0, end.name);
  }
});
