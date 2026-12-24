// The money van: how it flees, where in the road it goes, what a player gets from it, and that nothing of it stays behind.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeRoute } from '../../route.mjs';
import { VAN, fleeSpeed, free, headStart, roomIn, van } from './van.mjs';

const MPH = 0.44704, DT = 1 / 60;

test('it flees slower than the player, who can always catch it, and waits for one who is far behind', () => {
  for (const mph of [15, 25, 35, 50, 70, 90]) {
    const v = mph * MPH, keep = Math.min(VAN.apartMost, Math.max(VAN.apartLeast, v * VAN.apart));
    for (let gap = 5; gap < VAN.far; gap += 5) {
      const flee = fleeSpeed(gap, v);
      assert.ok(flee >= 25 * MPH - 0.2 && flee <= 61 * MPH, `${mph} mph, ${gap} m: ${(flee / MPH).toFixed(0)} mph`);
      if (gap > keep && v > 15) assert.ok(flee < v * 0.91, `${mph} mph, ${gap} m behind: it lets them come nearer`);
    }
    if (v < VAN.fast && v > VAN.slow) assert.ok(fleeSpeed(8, v) >= v, 'on its bumper: as fast as they are');
    for (let gap = 5, last = Infinity; gap < 140; gap += 1) { const flee = fleeSpeed(gap, v); assert.ok(flee <= last + 1e-9, 'the further ahead, the slower'); last = flee; }
    assert.ok(fleeSpeed(100, v) <= 3, 'it waits');
  }
  assert.ok(headStart(90 * MPH) > headStart(35 * MPH) + 60, 'it comes out further ahead of a fast one');
});

test('it stays between the parked cars and goes round who stands or comes there', () => {
  assert.equal(roomIn(11), 2.1); assert.equal(roomIn(30), 3); assert.equal(roomIn(7), 0.4);
  assert.equal(free(1.2, [], 2), 1.2);
  assert.equal(free(4, [], 2), 2, 'never into the parked cars');
  assert.equal(free(1.8, [[-0.7, 4.3]], 2.1), -0.7, 'past a car that stands in its lane');
  assert.equal(free(-1.5, [[-4.3, 0.7]], 2.1), 0.7, 'back to its own side when somebody comes');
  assert.equal(free(0, [[-4.3, 0.7], [-0.7, 4.3]], 2.1), null, 'no way through: it waits behind them');
});

/** A straight street, one van, and counters where the game would draw, sound and pay. */
function bench({ side = false, coins = true } = {}) {
  const line = (points) => makeRoute({ edges: [{ id: 'e', name: 'Test St', width: 12, lanes: 2, oneway: false, points }], districts: [] });
  const road = line([[0, 0], [0, -3000]]), corner = line([[45, -160], [0, -160], [0, -3000]]);
  const used = { blocks: 0 }, log = [], b = { cents: 0, log, used, road, people: [], player: { x: 1.8, y: 0, z: 0, heading: 0, speed: 15, lateral: 0 } };
  const pool = (free = true) => ({ take: () => { if (!free) return null; used.blocks++; let gone = false; return { put() { assert.ok(!gone, 'nothing is put after the end'); }, hide() {}, tint() {}, free() { if (!gone) used.blocks--; gone = true; } }; } });
  const vehicles = [{ id: 'a', model: { id: 'sedan' }, state: { x: 900, y: 0, z: 0, heading: 0, speed: 0 } }];
  const v = { id: 'b', model: { id: 'cargo-van', heightM: 2.06 }, state: { x: 900, y: 0, z: 0, heading: 0, speed: 0 }, cruise: 9, hitTime: 0, path: null, lent: null, push: 0 };
  vehicles.push(v);
  Object.assign(b, { v, vehicles, back: 0 });
  b.env = {
    rand: (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })(), ground: () => 0, blocked: () => false, people: () => b.people, car: () => b.player, time: () => 0,
    places: { sees: () => true, sideStreet: () => (side ? { route: corner, s: 45, corner: 160 } : null) },
    actors: { coins: pool(coins), boxes: pool(), heap: pool(), chute: pool(), confetti: { burst() {} } },
    sound: { play: (cue) => log.push(cue.id) }, pay: { add: (c) => { b.cents += c; b.last = Math.max(b.last ?? 0, c); } }, crowd: { loud() {} },
    traffic: {
      vehicles,
      lend(player, { path, s, speed, cruise, lane, wants }) { const o = vehicles.find((x) => !x.lent && wants(x)); if (!o) return null; o.lent = { cruise: o.cruise, path }; Object.assign(o, { cruise, path: { ...path, lane }, s }); const p = path.at(s, lane(s)); o.state = { x: p.x, y: 0, z: p.z, heading: p.heading, speed }; return o; },
      giveBack(o) { if (!o.lent) return; b.back++; if (o.path.path === o.lent.path.path) o.path = o.lent.path; o.cruise = o.lent.cruise; o.lent = null; },
    },
  };
  b.start = () => (b.run = van.start(b.env, { route: road, s: 150, x: 0, z: -150, heading: 0 }));
  /** One tick: the van drives as the traffic would, the player follows at `mph` where `x(b)` says. */
  b.tick = (mph, x = null) => {
    if (v.lent && !b.frozen) {
      v.state.speed += Math.max(-5 * DT, Math.min(4 * DT, v.cruise - v.state.speed)); v.s += v.state.speed * DT;
      const p = v.path.at(v.s, v.path.lane(v.s)); v.state = { ...v.state, x: p.x, z: p.z, heading: p.heading };
      v.hitTime = Math.max(0, v.hitTime - DT);
    }
    const c = b.player; c.speed = mph * MPH; c.z -= c.speed * DT;
    if (x) c.x += Math.max(-3 * DT, Math.min(3 * DT, x(b) - c.x));
    const how = b.run.step(DT, c);
    b.run.draw(DT, c);
    return how;
  };
  return b;
}
const nearest = (b) => b.run.info().aim?.x ?? 1.8;
function play(b, seconds, mph, x) { for (let t = 0; t < seconds; t += DT) { const how = b.tick(typeof mph === 'function' ? mph(b) : mph, x); if (how) return { how, t }; } return { how: null, t: seconds }; }

test('a player who follows it takes a coin a dollar, a note higher each, and the big one at the end', () => {
  for (const side of [true, false]) {
    const b = bench({ side });
    b.start();
    const { how, t } = play(b, 70, 36, nearest), { picked } = b.run.info();
    assert.equal(how, 'joined');
    assert.ok(t > 15 && t < 45, `it lasts ${t.toFixed(0)} s`);
    assert.ok(picked >= 15 && picked <= VAN.purse + 1, `${picked} coins`);
    assert.ok(b.cents >= 1500 && b.cents <= 4500, `$${b.cents / 100}`);
    assert.ok(b.log.includes('van-toot') && b.log.includes('van-dry') && b.log.includes('coin5'));
    assert.ok(b.log.includes('van-float') && b.log.at(-1) !== 'van-float', 'the big coin came down on its parachute');
    assert.ok(b.last >= VAN.last, `and they had it: ${b.last} cents at the end`);
    assert.equal(b.back, 1, 'the van is everyday traffic again');
    assert.equal(b.v.path, b.v.path.path === b.road.path ? b.road : b.v.path, 'on its own line');
    b.run.end(); b.run.end();
    assert.equal(b.used.blocks, 0); assert.equal(b.back, 1);
  }
});

test('a player who only drives on in the lane gets some of it too, at 20 and at 60 mph', () => {
  for (const mph of [20, 35, 60]) {
    const b = bench();
    b.start();
    const { how } = play(b, 70, (k) => (k.run.info().lead > 9 ? mph : Math.min(mph, k.v.state.speed / MPH)), null);
    assert.equal(how, 'joined', mph + ' mph');
    assert.ok(b.run.info().picked >= 8, `${mph} mph: ${b.run.info().picked} coins`);
    b.run.end();
  }
});

test('a bump from behind: ten coins jump out at once, and the van goes on', () => {
  const b = bench();
  b.start();
  play(b, 12, (k) => (k.run.info().lead > 20 ? 45 : k.v.state.speed / MPH), nearest);
  const before = b.run.info();
  Object.assign(b.player, { x: b.v.state.x, z: b.v.state.z + 4.7 });
  b.v.hitTime = 2.2;
  b.tick(30); b.tick(30);
  const after = b.run.info();
  assert.equal(after.bursts, 1); assert.ok(after.left >= before.left + VAN.burst - 2, `${before.left} coins on the road, then ${after.left}`);
  assert.ok(b.v.hitTime <= 0.3, 'it does not coast on for two seconds');
  assert.ok(b.log.includes('van-jackpot'));
  b.v.hitTime = 2.2; b.tick(30);
  assert.equal(b.run.info().bursts, 1, 'one bump is one burst');
  b.run.end();
});

test('whoever stands, turns off or drives by loses nothing, and it is over by itself', () => {
  let b = bench();
  b.start(); // (stands still from the first moment)
  let r = play(b, 90, 0);
  assert.ok(['left', 'lost', 'passed'].includes(r.how), 'stood: ' + r.how); assert.ok(r.t <= VAN.allS + VAN.wait + 1); assert.equal(b.cents, 0); b.run.end();
  b = bench(); b.start(); // (turns off after ten seconds)
  play(b, 10, 30); b.player.heading = Math.PI / 2;
  r = play(b, 60, (k) => { k.player.x += 12 * DT; return 0; });
  assert.ok(['left', 'joined'].includes(r.how), 'turned off: ' + r.how); assert.ok(r.t < 25, `${r.t} s`); b.run.end();
  b = bench(); b.start(); // (goes by it at 90 mph in the other lane)
  b.player.x = -1.8;
  r = play(b, 60, 90);
  assert.ok(['passed', 'joined'].includes(r.how), 'went by: ' + r.how); assert.ok(r.t < 20); b.run.end();
  assert.equal(b.used.blocks, 0);
});

test('no coin is thrown at people', () => {
  const b = bench();
  b.start();
  play(b, 8, 36);
  const { thrown } = b.run.info();
  Object.defineProperty(b, 'people', { get: () => [{ x: b.v.state.x, z: b.v.state.z + 3, r: 0.3 }] });
  play(b, 4, 36);
  assert.equal(b.run.info().thrown, thrown);
  b.run.end();
});

test('taken away in the middle, or its van gone: nothing stays', () => {
  for (const what of ['end', 'gone', 'taken', 'off the map']) {
    const b = bench();
    b.start();
    play(b, 9, 36, nearest);
    if (what === 'gone') b.vehicles.length = 0; else if (what === 'taken') b.v.taken = true; else if (what === 'off the map') { b.frozen = true; b.v.state = { ...b.v.state, x: 4e5 }; }
    if (what !== 'end') { assert.ok(b.tick(36), what + ': it is over'); for (let i = 0; i < 200; i++) assert.equal(b.tick(36), null); }
    b.run.end(); b.run.end();
    assert.equal(b.used.blocks, 0, what);
    if (what === 'end') { assert.equal(b.v.lent, null); assert.equal(b.v.path, b.road, 'the traffic has its own line again'); }
  }
  const b = bench({ coins: false });
  assert.equal(b.start(), null, 'no coins are free: it does not come');
  assert.equal(b.v.lent, null); assert.equal(b.used.blocks, 0);
  const none = bench(); none.vehicles.pop();
  assert.equal(none.start(), null, 'no van is free');
});

test('in the real streets, with their traffic: a chase, a race in the middle, and all is as before', async () => {
  const { createLab } = await import('../../../scripts/qa/waterfront/street-lab/core.mjs');
  const tiles = new URL('../../../public/tiles/sf/', import.meta.url);
  const lab = await createLab({ read: (name) => readFileSync(new URL(name, tiles)), events: 'van', kinds: [van] });
  const used = () => Object.values(lab.events.info().actors).reduce((sum, p) => sum + p.used, 0);
  let paid = 0, joined = 0;
  for (const seed of [21, 28, 63]) {
    lab.state.racing = false; lab.aim = null;
    lab.start({ seed, mph: 35 }); lab.step(3);
    for (let i = 0; i < 30 && !lab.events.startNow('van'); i++) lab.step(1);
    assert.equal(lab.events.info().live?.id, 'van');
    lab.aim = () => { const l = lab.events.info().live; return l?.id === 'van' ? l.aim : null; };
    const before = lab.cents();
    if (seed === 63) { // (a race begins in the middle of it)
      lab.step(12); lab.state.racing = true; lab.step(0.1);
      const { actors, live } = lab.events.info();
      assert.equal(live, null); assert.deepEqual([actors.coins.used, actors.heap.used], [0, 0]);
      assert.ok(lab.traffic.vehicles.every((v) => !v.lent));
      lab.step(3); // (bits of paper flutter down for two seconds: actors/confetti.js)
      assert.equal(used(), 0);
      continue;
    }
    lab.step(60, () => lab.events.info().live !== null);
    if (lab.events.info().past.at(-1).how === 'joined') joined++;
    lab.events.director.force(van, null); // (no second one now)
    lab.step(12, () => lab.events.info().going !== null);
    assert.equal(used(), 0, 'every coin, box and heap is free');
    assert.ok(lab.traffic.vehicles.every((v) => !v.lent));
    paid += lab.cents() - before;
  }
  assert.equal(joined, 2); assert.ok(paid >= 3000 && paid <= 14000, `$${paid / 100} for two chases`);
});
