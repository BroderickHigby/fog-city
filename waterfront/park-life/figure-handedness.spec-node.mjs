// LC_ALL=C node --test waterfront/park-life/figure-handedness.spec-node.mjs
// Every part of a park figure is drawn the right way out (open bug of 2026-12-15: "parks and other crowds
// still have the inside-out figure bug"). Figures draws each part as an instance whose basis is X, Y, Z;
// three.js does not turn the faces round for an instance with a mirrored basis (X x Y against Z), so the
// part is drawn inside out: its far wall, lit from the wrong side. The race fans' own figure fixed its
// limbs (race/fan-figure.js); this is the park figure every crowd draws: parks, baths, plaza, wharf, Lombard.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Figures, lookFor } from './figures.js';
import { bodyDims, solvePose } from './rig.mjs';
import { lie, sit, sitBench, stand, walk, wave } from './moves.mjs';

const det = (X, Y, Z) => X[0] * (Y[1] * Z[2] - Y[2] * Z[1]) - X[1] * (Y[0] * Z[2] - Y[2] * Z[0]) + X[2] * (Y[0] * Z[1] - Y[1] * Z[0]);

function drawn(draw) {
  const figures = new Figures(40), out = [];
  const put = figures.put.bind(figures);
  figures.put = (key, X, Y, Z, P, color) => { out.push({ key, det: det(X, Y, Z) }); return put(key, X, Y, Z, P, color); };
  figures.begin(); draw(figures); figures.end();
  return out;
}

test('people: every limb, shell and ball of a person in every move is right-handed', () => {
  const moves = [['stand', stand], ['walk', walk], ['sit', sit], ['bench', sitBench], ['lie', lie]];
  let parts = 0;
  const bad = new Set();
  for (const [h, build, child] of [[1.72, 0, false], [1.6, 1, false], [1.85, -1, false], [1.2, 0, true]]) {
    const d = bodyDims({ height: h, build, child });
    for (const [name, move] of moves) for (const t of [0, .37, 1.3]) for (const heading of [0, 1.1, -2.4]) {
      let pose = move(d, t);
      if (name === 'stand') pose = wave(d, t, pose);
      const look = lookFor({ seed: 7 + parts, child, skirt: parts % 3 === 0 });
      for (const p of drawn((f) => f.person([3, 1, -2], heading, solvePose(d, pose), d, look))) {
        parts++;
        if (!(p.det > 0)) bad.add(`${name}: ${p.key}`);
      }
    }
  }
  assert.deepEqual([...bad], []);
  assert.ok(parts > 1000, parts + ' parts');
});

test('dogs and ducks: every part right-handed, walking, running and sitting', () => {
  const bad = new Set();
  const look = { coat: 0x8a5a2b, dark: 0x111111, collar: 0xd94a3a, body: 0x6b5a45, chest: 0xeeeeee, tail: 0x333333, head: 0x1f4d4a, bill: 0xf2c14e };
  for (const gait of ['stand', 'walk', 'run', 'sit']) for (const phase of [0, .3, .7]) for (const heading of [0, 2, -1]) {
    for (const p of drawn((f) => f.dog([0, 0, 0], heading, { gait, phase, wag: true }, look, 1.1))) if (!(p.det > 0)) bad.add('dog: ' + p.key);
    for (const p of drawn((f) => f.duck([0, 0, 0], heading, { gait: gait === 'walk' ? 'waddle' : gait, phase, quack: phase > .5 }, look))) if (!(p.det > 0)) bad.add('duck: ' + p.key);
  }
  assert.deepEqual([...bad], []);
});

test('the torso, hips and skirt shells face outwards, their caps down at the bottom and up at the top', () => {
  const figures = new Figures(2);
  for (const key of ['torso', 'hips', 'skirt']) {
    const g = figures.m[key].mesh.geometry, p = g.attributes.position;
    let ys = Infinity, yt = -Infinity;
    for (let i = 0; i < p.count; i++) { ys = Math.min(ys, p.getY(i)); yt = Math.max(yt, p.getY(i)); }
    let wrong = 0, sides = 0;
    for (let t = 0; t < p.count; t += 3) {
      const a = [p.getX(t), p.getY(t), p.getZ(t)], b = [p.getX(t + 1), p.getY(t + 1), p.getZ(t + 1)], c = [p.getX(t + 2), p.getY(t + 2), p.getZ(t + 2)];
      const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      if (Math.hypot(...n) < 1e-12) continue;
      const flat = a[1] === b[1] && b[1] === c[1];
      if (flat && (a[1] === ys || a[1] === yt)) { if (Math.sign(n[1]) !== (a[1] === yt ? 1 : -1)) wrong++; continue; }
      sides++;
      // (a side face points away from the shell's axis)
      const m = [(a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3];
      if (n[0] * m[0] + n[2] * m[1] <= 0) wrong++;
    }
    assert.ok(sides > 20, key);
    assert.equal(wrong, 0, key + ': ' + wrong + ' faces turned in');
  }
});
