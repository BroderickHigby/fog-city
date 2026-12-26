// The street events as a whole (index.js) on the real streets of the city, in the street lab (scripts/qa/waterfront/street-lab):
// something comes every 30 to 60 seconds, a race takes everything away, a broken kind harms nobody, and money is booked once.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createLab } from '../../scripts/qa/waterfront/street-lab/core.mjs';
import { attachStreetEvents } from './index.js';
import { createMeeting } from './meeting.mjs';

const read = (name) => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
let lab = null, way = 0, warnings = [];
const held = { sources: 0, scene: 0, earned: 0 };
before(async () => {
  lab = await createLab({ read, kinds: [] });
  // (what the events hold of the game, counted where they take it)
  const { add, remove } = lab.knocks, { scene } = lab.traffic;
  lab.knocks.add = (s) => { held.sources++; return add(s); };
  lab.knocks.remove = (s) => { held.sources--; return remove(s); };
  lab.traffic.scene = (points) => { held.scene = points.length; return scene(points); };
  console.warn = (...text) => warnings.push(text.map(String).join(' '));
});

/** A kind that takes one of everything. `breaks`: where it throws. `stay`: it holds the player so long (s). */
function standIn(id, { size = 'small', family = id, along = false, stay = 0, breaks = null, cents = [100, 200] } = {}) {
  const bad = (where) => { if (breaks === where) throw Error(id + ' breaks in ' + where); };
  return { id, size, family, along, weight: 1, needs: {}, start(env, at) {
    bad('start');
    const car = env.car(), robots = env.actors.robots.take(6), coins = env.actors.coins.take(6), boxes = env.actors.boxes.take(10), source = env.knocks.add({ near: () => [] });
    const lent = at ? env.traffic.lend(car, { path: at.route, s: at.s }) : null, meeting = at && createMeeting({ sees: () => env.places.sees(env.car(), at, 3) });
    if (at) env.traffic.scene([at, at]);
    let t = 0, met = null, done = false, gone = false;
    return {
      step(dt, now) {
        t += dt; bad('step');
        if (done) return null;
        let how = at ? meeting.step(dt, at, now) : t > 4 ? 'passed' : null;
        if (how === 'passed') { met ??= t; how = null; }
        if (met !== null && t - met >= stay) { for (const c of cents) { env.pay.add(c); held.earned += c; } how = 'joined'; }
        done = Boolean(how);
        return how;
      },
      draw() { bad('draw'); robots.put(0, car.x, car.y, car.z); },
      end() { if (gone) return; gone = true; robots.free(); coins.free(); boxes.free(); env.knocks.remove(source); env.traffic.scene([]); if (lent && env.traffic.vehicles.includes(lent)) env.traffic.giveBack(lent); bad('end'); },
    };
  } };
}
const attach = (kinds, more = {}, params = '') => (lab.events = attachStreetEvents({ ...lab.ctx, params: new URLSearchParams(params) }, { kinds, reactions: [], ...more }));
const used = () => Object.entries(lab.events.info().actors).filter(([, a]) => a.used).map(([name, a]) => name + ' ' + a.used);
const nothingLeft = (what) => {
  const i = lab.events.info();
  assert.deepEqual([i.live, i.going, i.aside, used(), held.sources, held.scene, lab.traffic.vehicles.filter((v) => v.lent).length], [null, null, null, [], 0, 0, 0], what);
};
/** Along the drive at an even speed, without the car's physics and the traffic: the events alone (ten minutes in a second). */
function glide(seconds, { mph = 32, each = () => {} } = {}) {
  const v = mph * 0.44704;
  for (let i = 0; i < seconds * 30; i++) {
    way = Math.min(lab.drive.length - 1, way + v / 30);
    const p = lab.drive.at(way, lab.drive.lane(way));
    lab.car = { ...lab.car, x: p.x, z: p.z, y: lab.ground(p.x, p.z), heading: p.heading, speed: v, lateral: 0 };
    lab.tick += 2;
    lab.events.frame({ dt: 1 / 30, ticks: 2, t: lab.tick / 60, g: lab.ctx.get(), state: lab.state });
    if (each(lab.events.info()) === false) return true;
  }
  return false;
}
const start = (seed, street = 'Geary Blvd') => { way = 8; lab.lines.length = held.earned = 0; warnings = []; Object.assign(lab.state, { free: true, roam: true, racing: false, hold: false, quiet: false }); do lab.start({ street, seed, metres: 11000 }); while (lab.drive.length < 10000 && (seed += 100)); }; // (some drives end in a street without a way out)
/** Begins that kind as soon as there is a place for it. */
const startSoon = (id) => { for (let i = 0; i < 60; i++) { if (lab.events.startNow(id, 160)) return true; if (warnings.length) return false; glide(1); } return null; };
const until = (what, seconds = 120) => assert.ok(glide(seconds, { each: (i) => !what(i) }), 'it came');

test('ten minutes through the city: something every 30 to 60 seconds, never two at a time, each paid once', () => {
  const kinds = [...'abcdefgh'].map((c, i) => standIn(c, { family: 'f' + (i % 5) })), more = [standIn('x', { along: true }), standIn('y', { along: true }), ...'BCDE'.split('').map((c) => standIn(c, { size: 'big', stay: 20 }))];
  let met = 0, minutes = 0;
  for (const seed of [1, 2, 3]) {
    attach([...kinds, ...more]); start(seed);
    let last = null;
    glide(600, { each: (i) => { if (last && !i.live && i.past.at(-1).how === 'joined') met++; last = i.live; } });
    minutes += 10;
    lab.state.racing = true; glide(0.1);
    nothingLeft('at the end of drive ' + seed);
    assert.ok(lab.lines.every((l) => l.id.startsWith('happening:') && !l.ride && l.cents % 300 === 0), JSON.stringify(lab.lines[0]));
    assert.equal(new Set(lab.lines.map((l) => l.id)).size, lab.lines.length);
    assert.ok(held.earned > 1500); assert.equal(lab.lines.reduce((a, l) => a + l.cents, 0), held.earned);
  }
  assert.deepEqual(warnings, []);
  const every = minutes * 60 / met;
  assert.ok(every >= 25 && every <= 60, `one every ${every.toFixed(0)} s`);
});

test('a race in the middle takes everything away: actors, a lent car, what the car knocks about, the traffic\'s stop', () => {
  attach([standIn('a', { stay: 30 }), standIn('b')]); start(4);
  until((i) => i.live?.id);
  assert.ok(used().length === 3 && held.sources === 1);
  lab.events.env.actors.confetti.burst(lab.car.x, lab.car.y, lab.car.z);
  Object.assign(lab.state, { racing: true, free: false, roam: false });
  glide(0.1);
  nothingLeft('a race');
  glide(30);
  nothingLeft('still');
});

test('an online race too, also from one that is only going', () => {
  attach([standIn('a')]); start(5);
  until((i) => i.going === 'a');
  assert.ok(used().length);
  globalThis.__fogMultiplayer = { racing: () => true };
  try { glide(0.1); nothingLeft('an online race'); } finally { delete globalThis.__fogMultiplayer; }
});

test('one that ends while the next is already on does not lift the other\'s stop in the traffic', () => {
  let begun = 0;
  const scene = (id, points, step, fit) => ({ id, size: 'small', family: id, weight: 1, needs: {}, fit, start(env, at) { let t = 0; env.traffic.scene(Array(points).fill(at)); return { tail: 6, step: (dt) => step(t += dt), draw() {}, end: () => env.traffic.scene([]) }; } });
  attach([scene('gone', 2, (t) => (t > 1 && !begun++ ? 'lost' : null), () => (begun ? 0 : 1)), scene('next', 3, () => null, () => (begun ? 1 : 0))]); start(9);
  until((i) => i.live?.id === 'next');
  assert.equal(held.scene, 5);
  until((i) => !i.going, 10);
  assert.equal(held.scene, 3);
  lab.state.racing = true; glide(0.1);
  nothingLeft('and a race lifts them all');
});

test('?events=off: no module at all; ?events=a: only that one', () => {
  assert.equal(attachStreetEvents({ ...lab.ctx, params: new URLSearchParams('events=off') }), null);
  assert.deepEqual(attach([standIn('a'), standIn('b')], {}, 'events=a').info().kinds, ['a']);
  assert.deepEqual(attach([standIn('a'), standIn('b')], {}, 'events=nonsense').info().kinds, ['a', 'b']);
});

for (const where of ['start', 'step', 'draw', 'end']) test('a kind that breaks in ' + where + ' is taken away, and the rest goes on', () => {
  attach([standIn('bad', { breaks: where }), standIn('good')]); start(6);
  assert.equal(startSoon('bad'), where !== 'start');
  glide(60);
  assert.ok(warnings.length >= 1 && warnings.length <= 3 && warnings.every((w) => w.includes('bad')), warnings.length + ' warnings');
  let how = null;
  warnings = [];
  for (let i = 0; i < 8 && how !== 'joined'; i++) { // (this driver turns off now and then)
    assert.ok(startSoon('good')); assert.equal(lab.events.info().live.id, 'good');
    glide(60, { each: (now) => now.live?.id === 'good' });
    how = lab.events.info().past.findLast((p) => p.id === 'good').how;
  }
  assert.equal(how, 'joined');
  glide(300);
  assert.deepEqual(warnings, [], 'the broken one does not come again');
  lab.state.racing = true; glide(0.1);
  nothingLeft('after it broke in ' + where);
});

test('an answer to what the player did: at once, not again for a while; one whose eye breaks is heard of once', () => {
  let ask = false;
  const r = { id: 'wow', cool: 20, watch: () => ({ step: () => (ask ? { n: 1 } : null) }), start: (env, what) => { let t = 0; assert.equal(what.n, 1); return { step: (dt) => ((t += dt) > 2 ? 'joined' : null), draw() {}, end() {} }; } };
  const bad = { id: 'blind', cool: 1, watch: () => ({ step() { throw Error('no eyes'); } }), start: () => null }, worse = { id: 'none', cool: 1, watch() { throw Error('not at all'); }, start: () => null };
  attach([], { reactions: [r, bad, worse] }); start(7);
  glide(1);
  assert.equal(warnings.length, 2, 'one warning each, not one a tick');
  ask = true;
  let begun = 0, was = null;
  glide(45, { each: (i) => { if (i.aside && !was) begun++; was = i.aside; } });
  assert.equal(begun, 3); // (now, after 20 s and after 40 s)
  lab.state.racing = true; glide(1);
  assert.equal(lab.events.info().aside, null);
});

test('put elsewhere at once (a jump on the map, a rescue): not driven through what stands between', () => {
  const seen = [];
  const k = { id: 'path', size: 'small', family: 'x', weight: 1, along: true, start: () => ({ step(dt, car) { seen.push([car.x, car.z]); return null; }, draw() {}, end() {} }) };
  attach([k]); start(8);
  lab.events.startNow('path'); glide(1);
  const from = seen.at(-1), n = seen.length;
  way += 900; glide(1);
  const there = lab.drive.at(way, lab.drive.lane(way));
  assert.ok(seen.slice(n).every(([x, z]) => Math.hypot(x - there.x, z - there.z) < 40), 'at its new place from the first tick');
  assert.ok(Math.hypot(from[0] - there.x, from[1] - there.z) > 100);
});
