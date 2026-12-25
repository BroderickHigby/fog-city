// The race out of nowhere: its pace, its course, its lines and jumps as rules; and whole races on a plain street with a wagon that
// is not there but in numbers: who wins, what it pays, and that nothing is left behind, however it ends.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeRoute } from '../../route.mjs';
import { ARCH, checksOf, createArch } from '../actors/arch.mjs';
import { RIVAL, archOf, hopOver, linesOf, mouthsOf, paceOf, rival } from './rival.mjs';

const DT = 1 / 60;
const street = (points, o = {}) => makeRoute({ edges: [{ id: 'a', name: 'Test St', width: 11, lanes: 2, oneway: false, points, ...o }], districts: [] });
const straight = (length = 900, o) => street([[0, 0], [0, -length]], o); // (due north: metre s is z = -s)

/** Everything a kind may use, with a street of its own and one wagon; `used` counts what is taken. */
function stage({ length = 900, width = 11, oneway = false, rand = () => 0.5, people = [], more = [] } = {}) {
  const route = straight(length, { width, lanes: width > 14 ? 4 : 2, oneway }), used = { blocks: 0, lent: 0, scenes: [], sounds: [], cents: 0, pays: [], bursts: 0 };
  const pool = () => ({ take: (n) => { used.blocks++; let free = false; return { n, put(i) { assert.ok(!free && i < n, 'puts only what it has'); }, hide(i) { assert.ok(!free && i < n); }, tint() { assert.ok(!free); }, free() { if (!free) used.blocks--; free = true; } }; } });
  const wagon = { model: { id: 'surf-wagon', heightM: 2 }, state: null, gone: true, rock: null, hitTime: 0, active: true, cruise: 9 };
  const car = { x: 1.75, y: 0, z: -20, heading: 0, speed: 15 };
  const traffic = {
    vehicles: [wagon, ...more], streets: { into: new Map() },
    lend(player, { path, s, cruise, lane, wants }) { assert.ok(wants(wagon) && !wagon.lent); const p = path.at(s, lane(s)); Object.assign(wagon, { gone: false, lent: true, cruise, state: { x: p.x, y: 0, z: p.z, heading: p.heading, speed: 0, vy: 0, grounded: true, pitch: 0, roll: 0 } }); used.lent++; return wagon; },
    giveBack(v) { assert.equal(v, wagon); if (v.lent) used.lent--; v.lent = null; },
    scene: (points) => { used.scenes = points; },
  };
  const env = {
    rand, ground: () => 0, blocked: () => false, people: (p) => people.filter((o) => Math.hypot(o.x - p.x, o.z - p.z) < 5), car: () => car, traffic, crowd: { loud() {} },
    actors: { boxes: pool(), coins: pool(), flames: pool(), pipes: pool(), confetti: { burst() { used.bursts++; } } },
    sound: { play: (score) => used.sounds.push(score.id) }, pay: { add: (cents) => { used.cents += cents; used.pays.push(cents); } },
    places: { ahead: () => ({ route, s0: 20, joints: [], used: new Set() }), sees: () => true },
  };
  const at = { ...route.at(140), heading: 0, s: 140, route, s0: 20, width, slope: 0, oneway };
  /** The traffic's own part of a tick: the wagon goes where it points. */
  const roll = () => { for (const v of traffic.vehicles) { const c = v.state; if (!c || v.gone) continue; c.x += Math.sin(c.heading) * c.speed * DT; c.z -= Math.cos(c.heading) * c.speed * DT; if (c.vy > 0 || c.y > 0) { c.y = Math.max(0, c.y + c.vy * DT); c.vy = c.y > 0 ? c.vy - 9.81 * DT : 0; c.grounded = c.y <= 0; } } };
  /** Plays a race: `drive(car, t, info)` moves the player's car; returns how it ended. */
  function play(run, drive, seconds = 90) {
    let how = null, left = run.tail;
    for (let t = 0; t < seconds && left > 0; t += DT) {
      roll(); drive(car, t, run.info());
      const said = run.step(DT, car);
      if (said) { assert.equal(how, null, 'it ends once'); how = said; }
      if (how) left -= DT;
      run.draw(DT, car);
    }
    return how;
  }
  /** Straight up the street at `mph`. */
  const hold = (mph) => (c) => { c.speed = mph * 0.44704; c.z -= c.speed * DT; };
  const clean = () => { assert.equal(used.blocks, 0, 'every block is back'); assert.equal(used.lent, 0, 'the wagon is back'); assert.equal(used.scenes.length, 0, 'the traffic is free'); assert.equal(wagon.rock, null); };
  return { env, at, route, wagon, car, used, play, hold, clean, traffic };
}

test('the pace: a length ahead of a racer for the first half, behind them at the end, away from a dawdler', () => {
  const v = 25;
  assert.ok(paceOf({ way: 0.2, gap: 0, speed: v }) > v + 5, 'it pulls ahead');
  assert.equal(paceOf({ way: 0.2, gap: RIVAL.lead, speed: v }), v, 'and stays there');
  assert.ok(paceOf({ way: 0.95, gap: 2, speed: v }) < v - 4, 'its pipes cough: the racer goes by');
  assert.ok(paceOf({ way: 0.95, gap: 0, speed: v, good: true }) > v, 'not on its good day');
  assert.ok(paceOf({ way: 0.95, gap: 0, speed: 40, good: true }) < 40, 'but foot to the floor beats that too');
  assert.ok(paceOf({ way: 0.4, gap: 60, speed: v }) < v, 'it waits for a racer who was held up');
  assert.ok(paceOf({ way: 0.3, gap: 20, speed: 9 }) < 9, 'for the first half it stays near a dawdler too');
  assert.ok(paceOf({ way: 0.6, gap: 20, speed: 9 }) >= RIVAL.own, 'and then it runs away from them');
  assert.ok(paceOf({ way: 0.1, gap: -200, speed: 50 }) <= RIVAL.most);
});

test('the lines: the wagon and the player fit side by side between the parked cars on every street it takes', () => {
  for (const [width, oneway] of [[10.9, false], [11.4, true], [14.7, true], [14.7, false], [18, false]]) {
    const lines = linesOf(width, oneway);
    for (const l of lines) assert.ok(Math.abs(l) + 1 < width / 2 - 2.1 + 0.02 || Math.abs(l) === 1.75, `${l} m on ${width} m`);
    for (const l of lines) assert.ok(lines.some((o) => Math.abs(o - l) >= 3.4), 'there is another one a car away');
  }
});

test('a jump clears the car in the way from bumper to bumper', () => {
  for (const [high, closing] of [[1.5, 34], [2.35, 30], [1.5, 12], [2.1, 20]]) {
    const { vy, when } = hopOver(high, closing), up = (t) => vy * t - 4.905 * t * t;
    for (const m of [-4.4, 0, 4.4]) assert.ok(up(when + m / closing) > high * 0.95, `${high} m at ${closing} m/s: ${up(when + m / closing).toFixed(2)} m up`);
  }
});

test('the course: as far as there is a straight, wide street, never at a corner, never in a wall', () => {
  const at = { route: straight(), s: 140, width: 11 };
  assert.equal(archOf(at).s, 140 + RIVAL.far);
  assert.ok(Math.abs(archOf(at, { joints: [{ s: 530, ways: 4 }, { s: 420, ways: 2 }] }).s - 530) >= 13);
  assert.equal(archOf({ route: straight(140 + RIVAL.near + RIVAL.beyond - 20), s: 140, width: 11 }), null, 'too short a street');
  assert.equal(archOf(at, { blocked: () => true }), null);
  assert.equal(archOf({ route: street([[0, 0], [0, -300], [200, -500], [200, -900]]), s: 140, width: 11 }), null, 'round a corner');
  assert.equal(archOf(at, { ground: (x, z) => -z * 0.08 }).s, 140 + RIVAL.far, 'up an even hill');
  assert.equal(archOf(at, { ground: (x, z) => -z * 0.2 }), null, 'too steep');
  assert.equal(archOf(at, { ground: (x, z) => Math.max(0, 12 - Math.abs(-z - 330) * 0.1) }), null, 'behind a crest nobody sees it');
  assert.ok(archOf(at, { ground: (x, z) => (-z > 470 && x > 5 ? -3 : 0) }).s <= 470, 'both feet on the street');
});

test('the side streets of the course: a point in the lane of whoever would come out, none on the course itself', () => {
  const route = straight(), on = { route, used: new Set(['a']), joints: [{ s: 300, node: 'n', ways: 3 }, { s: 800, node: 'm', ways: 4 }] };
  const into = new Map([['n', [{ edge: { id: 'a' }, points: [[0, 0], [0, -300]] }, { edge: { id: 'b', oneway: false }, points: [[100, -300], [0, -300]] }]], ['m', [{ edge: { id: 'c' }, points: [[50, -800], [0, -800]] }]]]);
  const [p, ...none] = mouthsOf(on, 140, 560, into);
  assert.equal(none.length, 0);
  assert.ok(p.x > 5.5 && p.x < 9 && Math.abs(p.z + 301.75) < 0.01, 'it drives west: its lane is to the north');
});

test('the arch: checkered, over everybody, its legs on the curbs, and only so many boxes', () => {
  for (const width of [10.9, 14.7, 18]) {
    const checks = checksOf(width);
    assert.ok(checks.length <= 110, `${checks.length} boxes`);
    for (const c of checks) assert.ok(c.line || (c.leg ? Math.abs(c.u) - c.w / 2 > width / 2 : c.h - c.t / 2 > 6.5), 'nothing stands in the road');
  }
  const s = stage(), arch = createArch(s.env, { route: s.route, s: 400, width: 11 });
  for (let i = 0; i < 80; i++) { arch.step(DT); arch.draw(); }
  arch.burst(30); arch.fold();
  assert.equal(arch.state, 'burst');
  for (let i = 0; i < 200; i++) { arch.step(DT); arch.draw(); }
  assert.equal(arch.state, 'gone');
  arch.end(); s.clean();
  assert.ok(ARCH.legs * ARCH.cell > 7);
});

test('who holds 50 mph wins by a nose; it pays about $40; nothing is left behind', () => {
  for (const mph of [40, 50, 70, 100]) {
    const s = stage(), run = rival.start(s.env, s.at);
    let by = null;
    const how = s.play(run, (c, t, i) => { s.hold(mph)(c); if (i.first && by === null) by = -i.gap; });
    assert.equal(how, 'joined');
    assert.equal(run.info().place, 1, mph + ' mph');
    assert.ok(by > 0 && by < 7, `${mph} mph: by ${by.toFixed(1)} m`);
    assert.ok(s.used.cents >= 3000 && s.used.cents <= 4000, `${mph} mph: $${s.used.cents / 100}`);
    for (const id of ['toot-toot', 'fire', 'win']) assert.ok(s.used.sounds.includes(id), id);
    run.end(); run.end(); s.clean();
  }
});

test('a player who simply drives on at 28, 35 or 45 mph wins it (issue 559: nobody could at 35)', () => {
  for (const mph of [28, 35, 45]) {
    const s = stage(), run = rival.start(s.env, s.at);
    assert.equal(s.play(run, s.hold(mph)), 'joined', mph + ' mph');
    assert.equal(run.info().place, 1, mph + ' mph');
    run.end(); s.clean();
  }
});

test('whoever dawdles is second, and coins rain for them all the same', () => {
  const s = stage(), run = rival.start(s.env, s.at);
  assert.equal(s.play(run, s.hold(20)), 'joined');
  assert.equal(run.info().place, 2);
  assert.ok(s.used.cents >= 500 && s.used.cents <= 1000, '$' + s.used.cents / 100);
  run.end(); s.clean();
});

test('ignored: slow past it, turned off before or in the race, turned round, or standing there: it goes on alone and costs nothing', () => {
  const ways = {
    'turned off in the race': (c, t, i) => { c.speed = 14; if (i.phase === 'race' && i.way > 0.1) { c.heading = Math.PI / 2; c.x += 14 * DT; } else c.z -= 14 * DT; },
    'turned off before it': (c) => { c.speed = 14; if (c.z < -60) { c.heading = Math.PI / 2; c.x += 14 * DT; } else c.z -= 14 * DT; },
    'turned round': (c, t, i) => { c.speed = 14; if (i.phase === 'race') { c.heading = Math.PI; c.z += 14 * DT; } else c.z -= 14 * DT; },
    'stands in front of it': (c, t, i) => { const go = i.phase === 'wait' && c.z > -110; c.speed = go ? 12 : 0; if (go) c.z -= 12 * DT; },
    'walking pace': (c) => { c.speed = 4.5; c.z -= 4.5 * DT; },
  };
  for (const [name, drive] of Object.entries(ways)) {
    const s = stage(), run = rival.start(s.env, s.at), how = s.play(run, drive, 120);
    assert.ok(['left', 'passed', 'lost', 'joined'].includes(how), name + ': ' + how);
    assert.ok(s.used.cents <= 800, name);
    run.end(); s.clean();
  }
});

test('ended at any moment, also twice, it leaves nothing behind; and a wagon that vanishes harms nobody', () => {
  for (const at of [0, 1, 6.5, 9, 14, 20, 24, 30]) {
    const s = stage(), run = rival.start(s.env, s.at);
    for (let t = 0; t < at; t += DT) { s.hold(45)(s.car); run.step(DT, s.car); run.draw(DT, s.car); }
    run.end(); run.end(); run.draw(DT, s.car); s.clean();
  }
  for (const gone of ['taken', 'off the map', 'a restart']) for (const when of [3, 10]) {
    const s = stage(), run = rival.start(s.env, s.at);
    const how = s.play(run, (c, t) => { s.hold(45)(c); if (t > when) { if (gone === 'taken') s.wagon.taken = true; else if (gone === 'off the map') s.wagon.state.x = 9e4; else s.traffic.vehicles.length = 0; } });
    assert.ok(how, gone);
    run.end();
    assert.equal(s.used.blocks, 0); assert.equal(s.used.scenes.length, 0);
  }
});

test('it stops short of people in the road, rockets or not, and jumps over a car', () => {
  const person = { x: -1.75, z: -330, r: 0.4 };
  let s = stage({ people: [person] }), run = rival.start(s.env, s.at), least = Infinity;
  s.play(run, (c, t, i) => { s.hold(50)(c); const w = s.wagon.state; least = Math.min(least, Math.hypot(w.x - person.x, w.z - person.z)); }, 40);
  assert.ok(least > 2.5, `${least.toFixed(1)} m from a person`);
  run.end(); s.clean();
  const other = { model: { heightM: 1.6 }, active: true, state: { x: -1.75, y: 0, z: -420, heading: Math.PI, speed: 9, vy: 0, grounded: true } };
  s = stage({ more: [other] }); run = rival.start(s.env, s.at);
  let over = null;
  s.play(run, (c) => { s.hold(50)(c); const w = s.wagon.state; if (Math.abs(w.z - other.state.z) < 2 && Math.abs(w.x - other.state.x) < 2) over = Math.max(over ?? 0, w.y); }, 40);
  assert.ok(over > 1.6, 'over it at ' + over);
  run.end(); s.clean();
});
