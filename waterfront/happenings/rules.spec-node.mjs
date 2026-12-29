// The happenings' rules on a small grid city (fast): the gate, the clock, each kind done and missed, the pay once,
// no kind twice in a row, the record. The real city's places are in places.spec-node.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildStreets } from './places.mjs';
import { NEAR_M } from '../loops/offer.mjs';
import { AREAS, KINDS, KIND_IDS, REACH_M, RUSH_M, SLOW_MPS, askText, awayOf, clockText, distanceText, fill, lineText, makeHappening, runXp } from './kinds.mjs';
import { AFTER_TICKS, GAP_TICKS, RETRY_TICKS, RUSH_WAIT, STORE_KEY, createHappenings, freshRecord, gateOf, readRecord } from './rules.mjs';

// A grid town 3 km square: streets every 100 m, the east part (x > 2500) is the bay.
function grid(n = 31, step = 100) {
  const nodes = [], edges = [];
  const id = (i, j) => 'n' + i + '_' + j;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) nodes.push({ id: id(i, j), x: i * step, z: j * step });
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    if (i + 1 < n) edges.push({ id: 'h' + i + '_' + j, a: id(i, j), b: id(i + 1, j), kind: 'residential', oneway: false, name: 'Row ' + j + ' St', points: [[i * step, j * step], [(i + 1) * step, j * step]] });
    if (j + 1 < n) edges.push({ id: 'v' + i + '_' + j, a: id(i, j), b: id(i, j + 1), kind: j % 5 ? 'residential' : 'collector', oneway: i % 7 === 3, name: 'Col ' + i + ' Ave', points: [[i * step, j * step], [i * step, (j + 1) * step]] });
  }
  return { nodes, edges };
}
const streets = buildStreets(grid());
const water = (x) => x > 2500;
const districts = { districts: [{ id: 'grid', name: 'Grid Town', bbox: [-50, -50, 3050, 3050], polygons: [[[[-50, -50], [3050, -50], [3050, 3050], [-50, 3050]]]] }] };
const sights = [{ id: 'tower', name: 'Grid Tower', x: 1500, z: 400, range: 900, corner: { node: 0, x: 1500, z: 400, d: 0 } }];
const challenges = [{ id: 'jump-1', name: 'Grid Jump', x: 1500, z: 800 }];
const HERE = { x: 1500, z: 1500 };
const envOf = (here = HERE, extra = {}) => ({ here, streets, water, districts, sights, photo: true, challenges, weather: 'clear', avoid: [], ...extra });
const maker = (here = HERE, extra = {}) => (kind, rand) => makeHappening(kind, envOf(here, extra), rand);
function memory(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m };
}
const FREE = Object.freeze({ drive: true, free: true, clock: true, rushClock: true, judge: true });
const look = (car, over = {}) => ({ ...FREE, car: { x: HERE.x, z: HERE.z, speed: 0, hits: 0, ...car }, fare: null, ...over });

test('the gate: one starts only in free roam with the HUD shown; the clock stops in a hold, a shift, a menu and a fare', () => {
  const free = { driving: true, free: true, roam: true, hold: false, fare: null, shift: false, menu: false, intro: false, onFoot: false };
  assert.deepEqual(gateOf(free), { drive: true, free: true, clock: true, rushClock: true, judge: true });
  assert.equal(gateOf(free, false).free, false, 'the HUD hidden: nothing starts');
  for (const busy of [{ hold: true }, { shift: true }, { menu: true }, { intro: true }]) {
    const g = gateOf({ ...free, ...busy, free: false });
    assert.deepEqual([g.drive, g.free, g.clock, g.rushClock, g.judge], [false, false, false, false, false], JSON.stringify(busy));
  }
  const aboard = gateOf({ ...free, free: false, roam: false, fare: 'drop' });
  assert.deepEqual([aboard.free, aboard.clock, aboard.rushClock, aboard.drive], [false, false, false, true], 'a rider aboard: no start, no clock, the time to the next one runs');
  const pickup = gateOf({ ...free, free: false, fare: 'pickup' });
  assert.deepEqual([pickup.free, pickup.clock, pickup.rushClock], [false, false, true], 'on the way to a rider: only a rush\'s clock runs');
  const foot = gateOf({ ...free, driving: false, free: false, roam: false, onFoot: true });
  assert.deepEqual([foot.drive, foot.clock, foot.judge], [false, true, false], 'on foot: the clock runs, no place is judged');
});

test('the first comes after 3 to 6 minutes of driving, never while the gate is shut, and at most one at a time', () => {
  const hap = createHappenings({ storage: memory(), seed: 7 });
  const gap = hap.gap();
  assert.ok(gap >= GAP_TICKS.min && gap <= GAP_TICKS.max, 'gap ' + gap);
  const make = maker();
  // (driving but never free: the time runs down, nothing starts)
  for (let t = 0; t < gap + 600; t += 60) assert.deepEqual(hap.step(60, look({}, { free: false }), make), []);
  assert.equal(hap.gap(), 0);
  assert.equal(hap.live(), null);
  // (held: not even the time runs)
  const hold = createHappenings({ storage: memory(), seed: 7 });
  for (let t = 0; t < 30_000; t += 600) hold.step(600, look({}, { drive: false, free: false, clock: false, rushClock: false, judge: false }), make);
  assert.equal(hold.gap(), gap, 'a hold stops the time to the next one');
  const said = hap.step(1, look({}), make);
  assert.equal(said.length, 1);
  assert.equal(said[0].type, 'start');
  const h = hap.live();
  assert.ok(KINDS[h.kind] && h.title && h.line && h.total >= 120 * 60 && h.total <= 300 * 60, JSON.stringify({ kind: h.kind, total: h.total }));
  assert.ok(!/\{\w+\}/.test(h.title + h.line), 'every {word} is filled: ' + h.line);
  // (one live: no second while it lasts)
  for (let i = 0; i < 20; i++) for (const s of hap.step(600, look({ x: 0, z: 0 }), make)) assert.notEqual(s.type, 'start');
});

test('no place for any kind here: it tries again in 30 s of driving', () => {
  const hap = createHappenings({ storage: memory(), seed: 3 });
  hap.step(GAP_TICKS.max, look({}), () => null);
  assert.equal(hap.live(), null);
  assert.equal(hap.gap(), RETRY_TICKS);
});

test('a happening is never on the water and always 500 to 1,800 m away on a named street', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const here = { x: 1800 + (seed % 7) * 100, z: 300 + (seed % 11) * 200 };
    const hap = createHappenings({ storage: null, seed });
    for (const kind of ['driveby', 'slow', 'convoy', 'rush']) {
      const said = hap.startNow(kind, maker(here));
      if (!said) continue;
      const h = hap.live();
      assert.ok(h.x <= 2500, `${kind} at x ${h.x}: in the bay`);
      const d = Math.hypot(h.x - here.x, h.z - here.z);
      assert.ok(d >= 500 && d <= 1800, `${kind} ${Math.round(d)} m away`);
      assert.match(h.street ?? '', /^(Row|Col) \d+ (St|Ave)$/);
    }
  }
});

// Each kind done: what the player does, and what it pays.
function doIt(hap, h) {
  switch (h.kind) {
    case 'driveby': return hap.step(1, look({ x: h.x + REACH_M - 2, z: h.z }), null);
    case 'slow': {
      // (into the zone at its start, then along it at 12 mph to its end)
      const pts = h.zone.points;
      let out = [];
      for (let i = 0; i < pts.length; i++) {
        const [x, z] = pts[i];
        const [nx, nz] = pts[Math.min(pts.length - 1, i + 1)];
        for (let t = 0; t <= 4; t++) {
          out = out.concat(hap.step(10, look({ x: x + (nx - x) * t / 4, z: z + (nz - z) * t / 4, speed: 5.4 })));
          if (out.some((s) => s.type === 'done')) return out;
        }
      }
      return out;
    }
    case 'convoy': return h.stops.flatMap((s) => hap.step(30, look({ x: s.x, z: s.z + 5 })));
    case 'photo': return hap.photo({ x: h.x, z: h.z + 300, yaw: 0 });
    case 'hotspot': return hap.event({ type: 'challenge', id: h.challenge.id, medal: 'bronze', previousMedal: null, isNew: true });
    case 'rush': {
      const a = hap.step(1, look({ x: h.x + 100, z: h.z }, { fare: { phase: 'drop', tripId: 't9' }, rushClock: false, clock: false }));
      // (the clock stands still with the rider aboard)
      const left = hap.live().left;
      hap.step(30_000, look({ x: h.x + 900, z: h.z }, { fare: { phase: 'drop', tripId: 't9' }, rushClock: false, clock: false }));
      assert.equal(hap.live().left, left);
      return a.concat(hap.event({ type: 'fare', cents: 2400, metres: 1200, mode: 'drive', tripId: 't9' }));
    }
  }
  return [];
}

test('each kind can be done: it pays its own line once, with its XP, and its card stays 5 s', () => {
  for (const kind of KIND_IDS) {
    const storage = memory();
    const hap = createHappenings({ storage, seed: 11 });
    assert.ok(hap.startNow(kind, maker()), kind + ' can be made in the grid town');
    const h = hap.live();
    const said = doIt(hap, h);
    const done = said.find((s) => s.type === 'done');
    assert.ok(done, kind + ': ' + JSON.stringify(said.map((s) => s.type)));
    assert.equal(h.state, 'done');
    assert.ok(h.cents >= 1500 && h.cents <= 6000, kind + ' pays ' + h.cents);
    assert.ok(h.xp >= 40 && h.xp <= 250, kind + ' names ' + h.xp + ' XP');
    assert.match(h.id, /^happening:[0-9a-z]+-1$/);
    assert.deepEqual(hap.owed(), [{ id: h.id, cents: h.cents }]);
    assert.equal(hap.info().counts[kind].done, 1);
    // (after the end: the card for 5 s of play, then nothing; nothing more is said)
    assert.deepEqual(hap.step(AFTER_TICKS - 1, look({}), null), []);
    assert.ok(hap.live());
    hap.step(1, look({}), null);
    assert.equal(hap.live(), null);
  }
});

test('each kind can be missed: the clock runs out, nothing is owed', () => {
  for (const kind of KIND_IDS) {
    const hap = createHappenings({ storage: memory(), seed: 5 });
    hap.startNow(kind, maker());
    const h = hap.live();
    let said = [];
    // (held: the clock stands still)
    hap.step(h.total * 3, look({ x: 0, z: 0 }, { clock: false, rushClock: false }), null);
    assert.equal(hap.live().left, h.total, kind + ': the clock stops in a hold');
    for (let t = 0; t < h.total + 60 && !said.length; t += 60) said = hap.step(60, look({ x: 0, z: 0 }), null);
    assert.equal(said[0]?.type, 'miss', kind);
    assert.equal(h.state, 'missed');
    assert.deepEqual(hap.owed(), []);
    assert.equal(hap.info().counts[kind].missed, 1);
    // (too late: a photo, a run or a fare after the end pays nothing)
    assert.deepEqual(hap.photo({ x: h.x, z: h.z + 10, yaw: 0 }), []);
    assert.deepEqual(hap.event({ type: 'challenge', id: 'jump-1' }), []);
  }
});

test('a slow zone: over 15 mph or a bump breaks the pass; leaving the street ends it; the whole stretch under 15 mph is done', () => {
  const hap = createHappenings({ storage: null, seed: 21 });
  hap.startNow('slow', maker());
  const h = hap.live();
  const [x0, z0] = h.zone.points[0];
  assert.equal(hap.step(1, look({ x: x0, z: z0, speed: 9 }))[0]?.type, undefined, 'too fast to start a pass');
  assert.equal(hap.step(1, look({ x: x0, z: z0, speed: 5 }))[0]?.type, 'enter');
  const mid = h.zone.points[1];
  assert.equal(hap.step(1, look({ x: (x0 + mid[0]) / 2, z: (z0 + mid[1]) / 2, speed: SLOW_MPS + 1 }))[0]?.why, 'speed');
  assert.equal(hap.step(1, look({ x: x0, z: z0, speed: 4 }))[0]?.type, 'enter');
  assert.equal(hap.step(1, look({ x: x0, z: z0, speed: 4, hits: 1 }))[0]?.why, 'hit');
  assert.equal(hap.step(1, look({ x: x0, z: z0, speed: 4, hits: 1 }))[0]?.type, 'enter');
  assert.equal(hap.step(1, look({ x: x0 + 300, z: z0 + 300, speed: 4, hits: 1 }))[0]?.type, 'left');
  assert.equal(h.strikes, 2);
  assert.ok(doIt(hap, h).some((s) => s.type === 'done'));
});

test('a convoy counts its stops in order only; a rush picked up far away does not count', () => {
  const hap = createHappenings({ storage: null, seed: 4 });
  hap.startNow('convoy', maker());
  const h = hap.live();
  assert.deepEqual(hap.step(1, look({ x: h.stops[2].x, z: h.stops[2].z })), [], 'the last stop first: nothing');
  assert.equal(hap.step(1, look({ x: h.stops[0].x, z: h.stops[0].z }))[0]?.type, 'stop');
  assert.deepEqual(h.target, { x: h.stops[1].x, z: h.stops[1].z }, 'the waypoint moves on to the next stop');
  const rush = createHappenings({ storage: null, seed: 4 });
  rush.startNow('rush', maker());
  const r = rush.live();
  assert.equal(rush.step(1, look({ x: r.x + RUSH_M + 50, z: r.z }, { fare: { phase: 'drop', tripId: 'a' } }))[0]?.type, 'far');
  assert.equal(r.aboard, null);
  // (the next rider, near the place, counts)
  assert.equal(rush.step(1, look({ x: r.x, z: r.z }, { fare: { phase: 'drop', tripId: 'b' } }))[0]?.type, 'aboard');
  // (that rider gets out with no fare paid: missed after a moment)
  let said = [];
  for (let t = 0; t <= RUSH_WAIT && !said.length; t += 30) said = rush.step(30, look({ x: r.x, z: r.z }), null);
  assert.equal(said[0]?.type, 'miss');
});

test('a hot spot pays the run\'s own XP again (double), kept between 40 and 250', () => {
  assert.equal(runXp({ isNew: false }), 15);
  assert.equal(runXp({ isNew: true, medal: 'silver', previousMedal: 'bronze' }), 40 + 250);
  const hap = createHappenings({ storage: null, seed: 9 });
  hap.startNow('hotspot', maker());
  assert.deepEqual(hap.event({ type: 'challenge', id: 'another' }), [], 'another challenge: nothing');
  const [done] = hap.event({ type: 'challenge', id: 'jump-1', isNew: false });
  assert.equal(done.type, 'done');
  assert.equal(done.h.xp, 40);
  hap.startNow('hotspot', maker());
  assert.equal(hap.event({ type: 'challenge', id: 'jump-1', isNew: true, medal: 'gold' })[0].h.xp, 250);
});

test('a photo op: from too far or the wrong way, nothing; facing it from near enough, done', () => {
  const hap = createHappenings({ storage: null, seed: 2 });
  hap.startNow('photo', maker());
  const h = hap.live();
  assert.equal(hap.photo({ x: h.x, z: h.z + h.r + 50, yaw: 0 })[0].type, 'photo-far');
  assert.equal(hap.photo({ x: h.x, z: h.z + 200, yaw: Math.PI / 2 })[0].type, 'photo-aim');
  assert.equal(hap.photo({ x: h.x - 150, z: h.z + 150, yaw: Math.PI / 4 })[0].type, 'done');
});

test('pay once across a reload; a serial is never used twice; settled lines are never asked again', () => {
  const storage = memory();
  const hap = createHappenings({ storage, seed: 31 });
  hap.startNow('driveby', maker());
  const h = hap.live();
  doIt(hap, h);
  hap.flush();
  const again = createHappenings({ storage, seed: 99 });
  assert.deepEqual(again.owed(), [{ id: h.id, cents: h.cents }], 'the line owed is still owed after a reload, under the same id');
  again.settled(h.id);
  again.flush();
  const third = createHappenings({ storage, seed: 5 });
  assert.deepEqual(third.owed(), []);
  third.startNow('slow', maker());
  assert.notEqual(third.live().id, h.id);
  assert.equal(third.live().n, 2);
  // (the record lost its serial but kept the line: the number is still not used again)
  const raw = JSON.parse(storage.m.get(STORE_KEY));
  raw.serial = 0; raw.owed = [{ id: 'happening:' + raw.key + '-7', cents: 2000 }];
  const fourth = createHappenings({ storage: memory({ [STORE_KEY]: JSON.stringify(raw) }), seed: 1 });
  fourth.startNow('driveby', maker());
  assert.equal(fourth.live().n, 8);
});

test('no kind twice in a row, and every kind comes', () => {
  const hap = createHappenings({ storage: null, seed: 77 });
  const kinds = [];
  for (let i = 0; i < 60; i++) {
    hap.step(GAP_TICKS.max + 1, look({}), maker());
    const h = hap.live();
    assert.ok(h, 'one started ' + i);
    kinds.push(h.kind);
    for (let t = 0; t <= h.total + AFTER_TICKS + 60; t += 600) hap.step(600, look({ x: 0, z: 0 }), null);
    assert.equal(hap.live(), null);
  }
  for (let i = 1; i < kinds.length; i++) assert.notEqual(kinds[i], kinds[i - 1], 'twice in a row at ' + i + ': ' + kinds.slice(0, i + 1).join(' '));
  for (const k of KIND_IDS) assert.ok(kinds.includes(k), k + ' came: ' + kinds.join(' '));
});

test('a broken record starts fresh and never throws', () => {
  for (const raw of ['not json', '{"v":2}', '{"v":1,"key":"BAD KEY"}', 'null', '[]', JSON.stringify({ v: 1, key: 'abc', serial: -4, gap: 'x', last: ['nope', 'slow'], counts: { slow: { done: 'a' } }, owed: [{ id: 'gig:1', cents: 5 }, { id: 'happening:abc-3', cents: 2500 }], log: [{}] })]) {
    const rec = readRecord(raw, 3);
    assert.ok(rec.v === 1 && rec.gap >= 0 && rec.gap <= GAP_TICKS.max, raw);
  }
  const rec = readRecord(JSON.stringify({ v: 1, key: 'abc', serial: 2, owed: [{ id: 'happening:abc-3', cents: 2500 }, { id: 'gig:1', cents: 5 }], last: ['nope', 'slow'] }));
  assert.equal(rec.serial, 3);
  assert.deepEqual(rec.owed, [{ id: 'happening:abc-3', cents: 2500 }]);
  assert.deepEqual(rec.last, ['slow']);
  assert.equal(freshRecord(0).key, '1');
});

test('the texts: clock and distance as a driver reads them, every line short and filled', () => {
  assert.equal(clockText(161 * 60), '2:41');
  assert.equal(clockText(1), '0:01');
  assert.equal(clockText(-5), '0:00');
  assert.equal(distanceText(47), '150 ft');
  assert.equal(distanceText(1234), '0.8 mi');
  for (const k of Object.values(KINDS)) {
    for (const [title, story, todo] of [...k.lines, ...(k.fog ?? [])]) {
      const line = story + ' ' + todo;
      const w = { street: 'Valencia St', district: 'Mission', sight: 'Coit Tower', challenge: 'Filbert Drop', clock: '3:00' };
      assert.ok(fill(title, w).length <= 34, 'title too long for the card: ' + fill(title, w));
      assert.ok(fill(line, w).length <= 140, 'line too long for a note: ' + fill(line, w));
      assert.ok(!/\{\w+\}/.test(fill(title, w) + fill(line, w)), line);
      assert.ok(!/colour|kerb|centre/i.test(line), 'US spelling: ' + line);
    }
  }
});

test("the card: what to do now; a phone's one line says it once the player is there", () => {
  const at = (x, z = 0, speed = 0) => ({ x, z, speed });
  const live = (kind, rest = {}) => ({ kind, title: 'A title', state: 'live', x: 0, z: 0, r: 100, ...rest });
  // a drive-by: get there; the title is enough
  assert.equal(askText(live('driveby'), at(500)), 'Get there');
  assert.equal(lineText(live('driveby'), at(0)), 'A title');
  // a slow zone: the limit before its first block, and in it
  const slow = live('slow', { off: NEAR_M + 1 });
  assert.equal(lineText(slow, at(500)), 'A title');
  assert.equal(lineText({ ...slow, off: NEAR_M }, at(0)), 'Under 15 mph');
  assert.equal(lineText({ ...slow, off: 900, pass: { from: 0 } }, at(0)), 'Under 15 mph');
  assert.equal(awayOf({ ...slow, pass: { from: 0 } }, at(0)), null, 'in the zone the way there is not the point');
  assert.match(askText({ ...slow, pass: { from: 0 } }, at(0, 0, SLOW_MPS + 1)), /slow down$/);
  assert.match(askText({ ...slow, pass: { from: 0 } }, at(0, 0, SLOW_MPS - 1)), /keep it under 15$/);
  // a convoy: which stop is next
  const convoy = live('convoy', { stops: [{ x: 0, z: 0 }, { x: 300, z: 0 }, { x: 600, z: 0 }], next: 0 });
  assert.equal(lineText(convoy, at(0)), 'A title');
  assert.equal(lineText({ ...convoy, next: 1 }, at(0)), 'Stop 2 of 3');
  assert.equal(awayOf({ ...convoy, next: 1 }, at(0)), 300);
  // a photo op and a rush: in range
  assert.equal(lineText(live('photo'), at(101)), 'A title');
  assert.equal(lineText(live('photo'), at(99)), 'Take the photo');
  assert.equal(lineText(live('rush'), at(101)), 'A title');
  assert.equal(lineText(live('rush'), at(99)), 'Pick up a rider here');
  assert.equal(lineText(live('rush', { aboard: 't1' }), at(5000)), 'Bonus at the drop-off');
  // (these two are areas: reached at the edge, a spot at its middle; loops/offer.mjs)
  for (const kind of KIND_IDS) assert.equal(AREAS.has(kind), awayOf(live(kind, { stops: [{ x: 0, z: 0 }], next: 0 }), at(50)) === 0, kind);
  // how it ended: the title, with the pay or the word beside it (card.js)
  for (const kind of KIND_IDS) for (const state of ['done', 'missed']) assert.equal(lineText({ ...live(kind), state }, at(0)), 'A title');
  assert.equal(askText({ ...live('slow'), state: 'done', xp: 110 }, at(0)), 'Made it · 110 XP');
  // a phone's line has room for about 24 letters beside the distance and the clock
  for (const text of ['Under 15 mph', 'Stop 2 of 3', 'Take the photo', 'Pick up a rider here', 'Bonus at the drop-off']) assert.ok(text.length <= 24, text);
});
