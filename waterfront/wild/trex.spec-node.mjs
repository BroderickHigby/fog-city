import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrex, PADDOCK, PAY, TREX } from './trex-brain.mjs';
import { applyKick, pushContacts, MOST } from './kick.mjs';
import { VOICES, samplesOf, createWildSound } from './sounds.mjs';
import { WILD } from './table.mjs';
import { bodyAfter } from '../../src/sim/car.ts';
import { restingSuspension } from '../suspension.mjs';

const DT = 1 / 60;
/** Drives a car beside the paddock: act(p, t) sets its speed and heading. */
function drive({ seconds, start, act = () => {}, seed = 3, free = true }) {
  const it = createTrex({ seed }), all = [], p = { car: true, free, speed: 0, heading: 0, ...start };
  for (let t = 0; t < seconds; t += DT) {
    act(p, t, it.state);
    p.x += Math.sin(p.heading) * p.speed * DT; p.z -= Math.cos(p.heading) * p.speed * DT;
    for (const e of it.step(DT, p)) all.push({ ...e, t, near: Math.hypot(p.x - it.state.x, p.z - it.state.z) });
    assert.ok([it.state.x, it.state.z, it.state.heading, it.state.speed].every(Number.isFinite));
  }
  return { it, all, p, kinds: all.map((e) => e.type) };
}
const near = { x: PADDOCK.x + PADDOCK.rx + 30, z: PADDOCK.z + 20 };

test('it walks round its paddock and stays there while nobody is near', () => {
  const it = createTrex();
  let far = 0;
  for (let t = 0; t < 400; t += DT) { it.step(DT, null); far = Math.max(far, Math.hypot(it.state.x - PADDOCK.x, it.state.z - PADDOCK.z)); }
  assert.equal(it.state.mode, 'graze');
  assert.ok(far < PADDOCK.rx + 15, 'went ' + far + ' m from the middle');
});
test('a car that may not be chased (a race, a rider on board) is left alone', () => {
  const { kinds, it } = drive({ seconds: 30, start: near, free: false });
  assert.deepEqual(kinds, []);
  assert.equal(it.state.mode, 'graze');
});
test('it sees a car, roars, warns before each snap, and a car that stands is thrown', () => {
  const { all, kinds } = drive({ seconds: 25, start: near });
  assert.equal(kinds[0], 'spot');
  assert.ok(kinds.includes('roar') && kinds.includes('kick') && kinds.includes('bitten'), kinds.join());
  const wind = all.find((e) => e.type === 'wind'), snap = all.find((e) => e.type === 'snap');
  assert.ok(snap.t - wind.t > 0.8, 'the warning is long enough to act on');
});
test('it catches up with a car at 40 mph and runs beside it, and one at 65 mph gets away and is paid', () => {
  const east = { heading: Math.PI / 2 };
  const first = drive({ seconds: 14, start: { ...near, ...east }, act: (p, t) => { p.speed = Math.min(18, t * 6); } }).all.find((e) => e.type === 'wind');
  assert.ok(first && first.t < 10 && first.near < 14, JSON.stringify(first));
  const { all } = drive({ seconds: 25, start: { ...near, ...east }, act: (p, t) => { p.speed = t < 5 ? 8 : 29; } });
  const away = all.find((e) => e.type === 'away');
  assert.ok(away, all.map((e) => e.type).join());
  assert.ok(away.dollars >= PAY.away && away.dollars <= PAY.most);
});
test('braking in the warning makes the snap miss', () => {
  const { kinds } = drive({ seconds: 16, start: { ...near, heading: Math.PI / 2 }, act: (p, t, s) => { p.speed = s.wind > 0 || s.snap > 0 ? Math.max(4, p.speed - 11 * DT) : Math.min(17, p.speed + 5 * DT); } });
  assert.ok(kinds.includes('dodge'), kinds.join());
});
test('a car into its leg at speed fells it, and it gets up again', () => {
  const it = createTrex(), kinds = [];
  it.step(DT, null);
  const s = it.state, p = { car: true, free: true, speed: 16, heading: s.heading + Math.PI, x: 0, z: 0 };
  const rx = Math.cos(s.heading), rz = Math.sin(s.heading);
  p.x = s.x + Math.sin(s.heading) * 14 + rx * TREX.leg * 1.35; p.z = s.z - Math.cos(s.heading) * 14 + rz * TREX.leg * 1.35;
  for (let t = 0; t < 1.2; t += DT) { p.x += Math.sin(p.heading) * p.speed * DT; p.z -= Math.cos(p.heading) * p.speed * DT; for (const e of it.step(DT, p)) kinds.push(e.type); }
  assert.ok(kinds.includes('fell'), kinds.join());
  assert.equal(s.mode, 'down');
  for (let t = 0; t < TREX.down + 0.2; t += DT) it.step(DT, null);
  assert.notEqual(s.mode, 'down');
});
test('somebody on foot is never kicked', () => {
  const { kinds } = drive({ seconds: 60, start: { ...near, car: false } });
  assert.ok(kinds.includes('roar') && !kinds.includes('kick') && !kinds.includes('bitten'), kinds.join());
});
test('a kick throws the car by at most what it may, and leaves the input alone', () => {
  const car = Object.freeze({ x: 0, y: 1, z: 0, heading: 0.4, speed: 9, lateral: 0, vy: 0, grounded: true }), springs = restingSuspension([0, 0, 0, 0]);
  const r = applyKick(car, springs, { x: 400, z: -300, up: 90, roll: 0 });
  assert.ok(Math.hypot(r.car.speed - 9 * 1, r.car.lateral) <= MOST.along + 1e-6 && r.car.vy <= MOST.up && !r.car.grounded);
  assert.equal(r.suspension, springs);
  assert.ok(applyKick(car, springs, { x: 0, z: 0, up: 3, roll: 2 }).suspension.tumble);
  assert.equal(applyKick(car, springs, null).car, car);
  assert.ok(Number.isFinite(applyKick(car, springs, { x: NaN, z: 1 }).car.speed));
});
test('the voices are whole numbers of sound: loud enough, never over the top, quiet at both ends', () => {
  for (const id of Object.keys(VOICES)) {
    const a = samplesOf(id, 22050);
    let most = 0, sum = 0;
    for (const v of a) { assert.ok(Number.isFinite(v), id); most = Math.max(most, Math.abs(v)); sum += v * v; }
    assert.ok(most > 0.25 && most <= 1, id + ' peak ' + most);
    assert.ok(Math.sqrt(sum / a.length) > 0.03, id + ' rms');
    assert.ok(Math.abs(a.at(-1)) < 0.05 * most + 0.02, id + ' ends at ' + a.at(-1));
  }
  const s = createWildSound(() => null);
  s.want('trex-step', 'nothing'); for (let i = 0; i < 40; i++) s.step();
  assert.deepEqual(s.info(), { ready: ['trex-step'], waiting: 0 });
  assert.equal(s.play('trex-step'), false);
});
test('every row of the table can be drawn and visited', () => {
  for (const w of WILD) { assert.ok(w.name.length <= 18 && w.place.length <= 24); assert.ok(Math.hypot(w.from.x - w.x, w.from.z - w.z) < w.wake); }
});

test('it goes round a building and never stands in one', () => {
  // (a house across the way it walks, and one beside the road it runs along)
  const boxes = [[PADDOCK.x - 12, PADDOCK.z + 22, PADDOCK.x + 12, PADDOCK.z + 40], [PADDOCK.x + 100, PADDOCK.z - 30, PADDOCK.x + 130, PADDOCK.z + 14]];
  const blocked = (x, z) => boxes.some(([a, b, c, d]) => x > a - 2 && x < c + 2 && z > b - 2 && z < d + 2);
  const it = createTrex({ blocked }), p = { car: true, free: false, speed: 0, heading: Math.PI / 2, x: PADDOCK.x + 110, z: PADDOCK.z + 60 };
  let turned = 0, last = 0, ran = 0;
  for (let t = 0; t < 420; t += DT) {
    if (t > 300) { p.free = true; if (it.state.mode === 'chase') { p.speed = 15; p.x += 15 * DT; } }
    const x = it.state.x, z = it.state.z;
    it.step(DT, p);
    assert.ok(!blocked(it.state.x, it.state.z), 'in a building at ' + t.toFixed(1) + ' s');
    if (t < 300) { const a = Math.atan2(it.state.z - PADDOCK.z, it.state.x - PADDOCK.x); turned += Math.atan2(Math.sin(a - last), Math.cos(a - last)); last = a; } else ran += Math.hypot(it.state.x - x, it.state.z - z);
  }
  assert.ok(Math.abs(turned) > 2 * Math.PI, 'it still gets round the paddock: ' + turned);
  assert.ok(ran > 80, 'ran ' + ran + ' m');
});
test('a car that stands is thrown, not walked over, and pays nothing for being under it', () => {
  const { it, kinds, all } = drive({ seconds: 25, start: { ...near, heading: 0 } });
  assert.ok(kinds.includes('kick'));
  assert.ok(!kinds.includes('under'));
  for (const e of all) if (e.type === 'bitten') assert.ok(e.near > 4.2, 'stood ' + e.near.toFixed(1) + ' m from the car');
  assert.ok(it.state.earned <= PAY.most);
});
test('a foot shoves the car it lands on, never a person or a streetcar', () => {
  const p = { x: 0, z: 0, r: 1, dx: 0, dz: -1, v: 5 }, body = (key, mass, x) => ({ key, mass, x, z: 0, vx: 0, vz: 0 });
  const car = body('a', 1500, 1), out = pushContacts(p, [{ x: 1, z: 0, r: 0.9, body: car }, { x: 1, z: 0.4, r: 0.9, body: car }, { x: 0, z: 0, r: 0.3, person: true, body: body('p', 80, 0) },
    { x: 0, z: 1, r: 1.2, body: body('tram', 20000, 0) }, { x: 9, z: 0, r: 0.9, body: body('far', 1500, 9) }]);
  assert.deepEqual(out.map((k) => k.key), ['a']);
  const after = bodyAfter(car, out[0]);
  assert.ok(Math.abs(Math.hypot(after.vx, after.vz) - 5) < 1e-6 && after.vx > 0 && after.vz < 0);
});

test('it never has the player for good: after two bites it goes home and leaves them alone', () => {
  const { it, kinds, all } = drive({ seconds: 60, start: { ...near, heading: 0 } });
  assert.equal(kinds.filter((k) => k === 'bitten').length, TREX.bites);
  const last = all.filter((e) => e.type === 'bitten').at(-1).t;
  assert.ok(!all.some((e) => e.type === 'spot' && e.t > last && e.t < last + TREX.full));
  assert.ok(['home', 'graze'].includes(it.state.mode));
});
test('it runs where the player sees it: ahead of the middle of the car for most of a chase at 35 mph', () => {
  let ahead = 0, all = 0;
  drive({ seconds: 25, start: { x: PADDOCK.x + 160, z: PADDOCK.z + 60, heading: -Math.PI / 2 }, act: (p, t, s) => { p.speed = 15.6; if (s.mode === 'chase' && Math.hypot(p.x - s.x, p.z - s.z) < 12) { all++; if (p.x - s.x > 0) ahead++; } } });
  assert.ok(all > 200, all + ' steps beside the car');
  assert.ok(ahead / all > 0.5, 'ahead ' + (ahead / all).toFixed(2));
});
