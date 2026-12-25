// Runaway robotaxi, played on the real streets from its start card to its end (scripts/qa/waterfront/street-lab/mission.mjs): who goes
// after it stops it, in two to four minutes; who does not loses it and is told before; its streets are clear, it never drives at anybody.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createLab } from '../../scripts/qa/waterfront/street-lab/core.mjs';
import { doubled, playMission, tailing } from '../../scripts/qa/waterfront/street-lab/mission.mjs';
import { circleBlocked } from '../../src/sim/world.ts';
import { DT } from '../journey.mjs';
import { LIMITS, MISSIONS } from '../missions/table.mjs';
import { FLEE, createFits, createFlight } from './flight.mjs';
import { GAME, settle, shout, stageOf } from './rules.mjs';
import { createWay } from './way.mjs';

const row = MISSIONS.find((r) => r.id === 'robotaxi');
const lab = await createLab({ read: (name) => readFile(new URL('../../public/tiles/sf/' + name, import.meta.url)), cars: 12, events: 'off' });
const rng = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const brake = () => () => ({ throttle: 0, steer: 0, brake: 1, actions: 0 });
const words = (r) => r.log.filter((l) => l.type === 'flash').map((l) => l.text);

test('who goes after it and rams it stops it, in two to four minutes, with a token for every hit and more on the way', async () => {
  for (const [spot, seed] of [[0, 1], [1, 1], [2, 2]]) {
    const was = {}; let jump = 0;
    const r = await playMission(lab, row, { spot, seed, mph: 60, seconds: 330, driver: tailing({ mph: 60 }), each(m) {
      const at = m.run.state().info?.at; if (!at) return;
      if (was.at) jump = Math.max(jump, Math.hypot(at[0] - was.at[0], at[1] - was.at[1]));
      was.at = at;
    } });
    const name = row.spots[spot].place + ': ', { info } = r.state;
    assert.ok(r.out?.won, name + 'won'); assert.equal(r.out.title, 'Stopped!');
    assert.ok(r.seconds > 60 && r.seconds < 300, name + r.seconds.toFixed(0) + ' s'); assert.ok(info.hits >= 3, name + info.hits + ' hits');
    assert.ok(info.tokens > 40 && info.picked > 40, name + 'tokens ' + info.picked + ' of ' + info.tokens); assert.ok(r.out.cents >= GAME.cash[0] * 100);
    assert.ok(jump < 2.6, name + 'it never jumps: ' + jump.toFixed(1) + ' m in a frame');
    assert.ok(words(r).includes('Ouch!'), name + 'it is told that a hit counts');
    assert.deepEqual(doubled(r.log), [], name + 'the last hit is the end\'s: one line');
  }
});

test('who stands still loses it soon, and is told before it is gone; far ahead it strolls, so that one crash is not the end', async () => {
  let far = 0, near = 0;
  const r = await playMission(lab, row, { spot: 0, seed: 1, driver: brake, each(m) { const { info: i } = m.run.state(); if (!i) return; if (i.far > FLEE.warnM + 25) far = Math.max(far, i.v); else if (i.far > FLEE.nearM && i.far < FLEE.farM) near = Math.max(near, i.v); } });
  assert.ok(far > 5 && far < FLEE.cruise * FLEE.slow[2] + 1 && far < near * 0.7, `${far.toFixed(1)} m/s far ahead, ${near.toFixed(1)} nearer`);
  assert.equal(r.out?.won, false); assert.equal(r.out.title, 'It got away!'); assert.ok(r.seconds > 12 && r.seconds < 60, r.seconds.toFixed(0) + ' s');
  assert.ok(words(r).includes('It’s getting away!'));
});

test('played again from the part that was lost, it begins with what was left of its battery', async () => {
  const r = await playMission(lab, row, { spot: 1, seed: 2, mph: 60, seconds: 330, driver: tailing({ mph: 60 }), stage: 2, retry: true });
  assert.ok(r.out?.won, 'won'); assert.ok(r.seconds < 0.4 * FLEE.lastS, r.seconds.toFixed(0) + ' s');
  assert.deepEqual(GAME.stages.map((battery) => stageOf(battery)), [0, 1, 2]); assert.equal(stageOf(0), 2);
});

test('its way through the city is clear, whatever street it begins on', () => {
  for (const { x, z, heading, place } of row.spots) for (const seed of [1, 2]) {
    const first = lab.traffic.wayAt(x, z, heading, 16), fits = createFits({ blocked: (a, b, r) => circleBlocked(lab.world, a, b, r), ground: lab.ground });
    const way = createWay(lab.traffic.streets, first, { x, z }, { rand: rng(seed), fits, back: FLEE.backM }), o = {};
    let blocked = 0, last = null;
    for (let s = 0; s < 3000; s += 1.5) {
      way.go(s); way.at(s, o);
      if (circleBlocked(lab.world, o.x, o.z, 1.1)) blocked += 1.5;
      if (last) assert.ok(Math.hypot(o.x - last.x, o.z - last.z) < 2.4, place + ': no gap at ' + s);
      last = { x: o.x, z: o.z };
    }
    assert.ok(blocked <= 12, place + ', seed ' + seed + ': ' + blocked + ' m of 3000 stand in a wall');
  }
});

/** A chase on one straight street 12 m wide, without the game. */
function straight({ blocked = () => false, slow = undefined, player = { x: 3, z: 0, heading: 0, speed: 0 } } = {}) {
  const edge = { id: 1, widthM: 12, class: 'arterial', oneway: false, name: 'Test St' }, exit = { edge, from: 'a', to: 'b', points: [[0, 400], [0, -4000]] };
  const told = [], flight = createFlight({ streets: { exits: new Map(), into: new Map() }, first: exit, from: { x: 3, z: 0, heading: 0 }, rand: rng(1), tell: (e) => told.push(e.type), hands: { ground: () => 0, blocked, room: () => true, slow } });
  return { flight, told, player, run(seconds, each = null) { for (let t = 0; t < seconds; t += DT) { flight.see(player); flight.tick(null, DT); each?.(t); } } };
}

test('a car across its way: with room beside it, it goes by; without, it is boxed in, which costs it the most, and back it goes', () => {
  for (const narrow of [false, true]) {
    let walls = false;
    const s = straight({ blocked: (x) => walls && Math.abs(x - 2.6) > 2.2 }), { h } = s.flight;
    s.flight.go(); s.run(6); // (it has come past the player and is up the street)
    const before = s.flight.battery(), at = h.z - 60; let least = Infinity;
    walls = narrow;
    Object.assign(s.player, { x: 2.6, z: at, heading: Math.PI / 2 });
    s.run(8, () => { least = Math.min(least, Math.hypot(h.x - s.player.x, h.z - at)); });
    assert.ok(least > 2.6, 'it never drives into a car that stands: ' + least.toFixed(1) + ' m');
    assert.equal(s.told.includes('boxed'), narrow); assert.equal(before - s.flight.battery() > FLEE.boxed, narrow);
    assert.ok(narrow ? h.z > at && Math.cos(h.heading) < 0 : h.z < at, narrow ? 'back it goes' : 'past it');
  }
});

test('whoever keeps at its bumper gets a chase of most of a minute as well; a hit every ten seconds takes its whole share', () => {
  /** Hits so many seconds apart, from behind, `closing` m/s faster than it: how long its battery lasts, and how many hits that takes. */
  const hunt = (every, closing) => {
    const s = straight(), { h } = s.flight; s.flight.go(); s.run(6);
    let t = 0, next = 0;
    for (; s.flight.over() === null && t < 300; t += DT) {
      const hit = t >= next ? { x: h.x, z: h.z + 4 } : null; if (hit) next += every;
      s.flight.see({ x: h.x, z: h.z + 4.6, heading: 0, speed: h.v + closing }); s.flight.tick(hit, DT);
    }
    assert.equal(s.flight.over(), 'empty'); return { t, hits: s.flight.hits() };
  };
  for (const every of [3.5, 4.5, 6]) for (const closing of [4, 12]) { const r = hunt(every, closing); assert.ok(r.t > 45 && r.t < 90, `a hit every ${every} s, ${closing} m/s faster: ${r.t.toFixed(0)} s, ${r.hits} hits`); }
  const slow = hunt(10, 4); assert.ok(slow.hits <= Math.ceil(1 / (FLEE.hit + 10 / FLEE.lastS)) + 1, slow.hits + ' hits');
});

test('people ahead of it: it stops for them', () => {
  const s = straight({ slow: () => 0 }); s.flight.go(); s.run(6);
  assert.ok(s.flight.h.v < 0.5, 'it stands: ' + s.flight.h.v.toFixed(1) + ' m/s');
});

test('what it pays and says: short, polite, nobody is hurt', () => {
  assert.deepEqual([GAME.three - 1, GAME.two - 1, GAME.two + 60].map((seconds) => settle({ how: 'empty', seconds }).stars), [3, 2, 1]);
  assert.equal(settle({ how: 'empty', seconds: 60, stage: 2 }).stars, settle({ how: 'empty', seconds: 60 + 2 * GAME.partS }).stars, 'the parts before count');
  assert.equal(settle({ how: 'away', seconds: 40 }).won, false);
  for (const out of [settle({ how: 'empty', seconds: 90 }), settle({ how: 'away', seconds: 40 })]) { assert.ok(out.title.length <= LIMITS.title); for (const line of out.lines) assert.ok(line.length <= LIMITS.line, line); }
  for (let hits = 1; hits <= 12; hits++) { const [text, whose] = shout({ type: 'hit', hits }); assert.equal(whose, 'taxi'); assert.ok(text.length <= 16, text); assert.doesNotMatch(text, /kill|die|dead|blood/i); }
  assert.deepEqual(shout({ type: 'boxed' }), ['Boxed in!', 'game']); assert.equal(shout({ type: 'empty' }), null);
});
