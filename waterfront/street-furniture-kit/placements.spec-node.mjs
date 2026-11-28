// node --test waterfront/street-furniture-kit/placements.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { placementsFromCurbs, curbRuns, crossingLandings, onLanding, CROSS_CLEAR, END_CLEAR, MIN_RUN, HALF_LEN, LAYER_KINDS, PATTERN } from './placements.mjs';

// Strips as curbs.mjs makes them: 2.5 m long, kerb along +x at z = 0, the walk on the +z side (nz = 1).
const strip = (edge, x0, x1, width = 6, nz = 1) => {
  const out = [];
  for (let x = x0; x < x1 - 1e-6; x += 2.5) {
    const point = (px) => ({ x: px, z: 0, nx: 0, nz, s: px - x0, y: 3, outerY: 3, width });
    const a = point(x), b = point(Math.min(x + 2.5, x1));
    out.push({ a, b, dx: b.x - a.x, dz: 0, len: b.x - a.x, width, edge });
  }
  return out;
};
// A 205 m block face, a 3 m stub of the far kerb left inside a junction, then a 150 m block face.
const FACES = [[0, 205], [216, 366]];
const street = [...strip('e1', 0, 205), ...strip('e2', 210, 213, 2.35, -1), ...strip('e2', 216, 366)];
const faceOf = (p) => FACES.find(([x0, x1]) => p.x >= x0 && p.x <= x1);

test('strips join into runs and a gap ends a run', () => {
  assert.deepEqual(curbRuns(street).map((r) => Math.round(r.len)), [205, 3, 150]);
});

test('nothing stands on a junction stub and every footprint keeps END_CLEAR from the run ends', () => {
  const placed = placementsFromCurbs(street);
  assert.ok(placed.length >= 10);
  for (const p of placed) {
    const face = faceOf(p);
    assert.ok(face && p.z > 0, `${p.id} ${p.kind} stands on a block face, not on the ${MIN_RUN} m rule's stub`);
    const need = END_CLEAR + HALF_LEN[p.kind];
    assert.ok(p.x - face[0] >= need - 1e-6 && face[1] - p.x >= need - 1e-6, `${p.id} ${p.kind} keeps clear of the corner`);
  }
});

test('a kind that falls on the stub moves to the next empty slot', () => {
  const pattern = PATTERN.map(() => 'litter-bin');
  pattern[9] = 'bike-rack-ring';   // slot 9 = 207 m of running length: on the stub
  pattern[10] = null;
  const placed = placementsFromCurbs(street, { pattern });
  assert.ok(!placed.some((p) => p.id === 'route:9'));
  assert.equal(placed.find((p) => p.id === 'route:10')?.kind, 'bike-rack-ring');
  assert.equal(placed.filter((p) => p.kind === 'bike-rack-ring').length, 1);
});

test('benches turn their back to the road on a wide walk; other props face the road', () => {
  const placed = placementsFromCurbs(street);
  const benches = placed.filter((p) => p.kind.startsWith('bench-'));
  assert.ok(benches.length >= 2);
  // heading is a compass bearing: the front looks along (sin h, -cos h); the walk's back is +z here
  for (const p of benches) assert.ok(-Math.cos(p.heading) > 0.99, 'bench looks off the back of the walk');
  for (const p of placed.filter((p) => !p.kind.startsWith('bench-'))) assert.ok(-Math.cos(p.heading) < -0.99, `${p.kind} faces the road`);
  const narrow = placementsFromCurbs(strip('n', 0, 400, 2.35));
  assert.equal(narrow.filter((p) => p.kind.startsWith('bench-')).length, 0, 'no pattern bench on a 2.35 m strip');
  assert.ok(narrow.length > 0);
});

test('kinds left to the other layer stay out, and the layout is stable', () => {
  const kept = placementsFromCurbs(street, { leave: LAYER_KINDS });
  assert.ok(kept.length > 0);
  assert.ok(!kept.some((p) => LAYER_KINDS.includes(p.kind)));
  assert.deepEqual(placementsFromCurbs(street), placementsFromCurbs(street));
});

// A marked crossing in the middle of the 205 m face, where the strip is not cut: a decoded
// street-markings junction at the street centre (z = -5, carriageway half width 5 m), one leg along
// +x, band from t = -2 to t = 2 m. Its landings are at (92, 1) on the walk and (92, -11) on the far side.
const crossingAt = (x) => [{ x, z: -5, legs: [{ edge: 'e1', ux: 1, uz: 0, ox: 0, oz: 0, half: 5, style: 'c', from: -2, to: 2 }] }];

test('crossing landings: one circle at each end of a marked band, none for an unmarked leg', () => {
  const [far, near] = crossingLandings(crossingAt(92));
  assert.deepEqual([far.x, far.z, near.x, near.z], [92, -11, 92, 1]);
  assert.equal(near.r, 2 + CROSS_CLEAR);
  assert.equal(crossingLandings([{ x: 0, z: 0, legs: [{ ux: 1, uz: 0, ox: 0, oz: 0, half: 5, style: '', from: -2, to: 2 }] }]).length, 0);
});

test('nothing stands on a crossing landing, also where the strip runs on through it', () => {
  const pattern = PATTERN.map(() => 'litter-bin');
  const open = placementsFromCurbs(street, { pattern });
  const crossings = crossingLandings(crossingAt(92));
  assert.ok(open.some((p) => p.id === 'route:4' && onLanding(crossings, p.kind, p.x, p.z)), 'slot 4 (92 m) falls on the landing without the rule');
  const placed = placementsFromCurbs(street, { pattern, crossings });
  assert.ok(!placed.some((p) => p.id === 'route:4'));
  for (const p of placed) assert.ok(!onLanding(crossings, p.kind, p.x, p.z), `${p.id} ${p.kind} keeps CROSS_CLEAR from the band`);
  assert.equal(placed.length, open.length - 1, 'only the slot on the landing goes');
  assert.deepEqual(placementsFromCurbs(street, { pattern, crossings: [] }), open, 'no crossings: the layout is unchanged');
});
