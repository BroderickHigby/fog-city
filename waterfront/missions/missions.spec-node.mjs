// The missions' table, and one mission from its start card to its result, without a page: what starts one, what ends one, what it may
// write and pay, and which one comes next. (The missions themselves are played on the real streets in their own specs.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeIntersections } from '../intersections.mjs';
import { createTraffic } from '../traffic.mjs';
import { prepareStreetDetail, prepareWorld } from '../world.mjs';
import { circleBlocked } from '../../src/sim/world.ts';
import { ICONS } from './icons.mjs';
import { airTime, createSpeaker, LINES, missionLines, REST, SPEAKERS, speaks } from './lines.mjs';
import { attachRowSpots, bestOffer, createRecord, nearestSpot, nextAfter } from './offers.mjs';
import { createRun, RUN } from './run.mjs';
import { createStarts, STARTS } from './starts.mjs';
import { LIMITS, MISSIONS, ringRoom } from './table.mjs';
import { robotNight } from '../story/robot-night.mjs';

const DT = 1 / 60, tick = () => new Promise((done) => setTimeout(done, 0));

// ---------------------------------------------------------------- what is said out loud
test('every spoken line is short and has somebody who says it, and the radio can call out every mission', () => {
  for (const r of MISSIONS) assert.equal(LINES[r.id]?.call?.[0], 'Bay FM', r.id + ' has a call');
  const all = missionLines();
  assert.equal(new Set(all.map((l) => l.who + '|' + l.text)).size, all.length, 'no line twice');
  for (const l of all) {
    assert.ok(l.who in SPEAKERS, l.who); assert.ok(MISSIONS.some((r) => r.id === l.mission), l.mission);
    assert.ok(l.text.split(/\s+/).length <= 12, l.text); assert.match(l.text, /[.!?]$/);
    assert.doesNotMatch(l.text, /[0-9]|\b(km|kilomet|meters?|metres?|kill|shoot|die)\b/i, 'numbers are words, and nobody is hurt');
  }
});
test('one speaks at a time: the first and the last words cut in on anyone, news on small talk, and small talk on nobody', () => {
  let other = false; const heard = [], speaker = createSpeaker((voice, text) => { heard.push(voice + ': ' + text); return true; }, () => 'b', undefined, () => other);
  assert.equal(speaker.say('getaway', 'call'), true); assert.match(heard[0], /^bayfm-b: /);
  assert.equal(speaker.say('getaway', 'beside'), false, 'the host is still speaking'); assert.equal(speaker.say('getaway', 'out'), false);
  assert.equal(speaker.say('getaway', 'in'), true); assert.match(heard[1], /^passenger: Drive! Drive! Drive!$/);
  speaker.step(20);
  assert.equal(speaker.say('getaway', 'beside'), true); assert.equal(speaker.say('getaway', 'out'), true, 'a car that is out comes before one that is beside you');
  assert.equal(speaker.say('getaway', 'stood'), false, 'news waits for nobody, and cuts nobody off either'); assert.equal(speaker.say('getaway', 'won'), true);
  speaker.step(20); other = true;
  assert.equal(speaker.say('getaway', 'beside'), false, 'somebody else has the word: the story, or a voice in the street'); assert.equal(speaker.say('getaway', 'out'), true);
  speaker.step(20); other = false;
  assert.equal(speaker.say('getaway', 'beside'), true); assert.notEqual(heard.at(-1), heard[2], 'they take turns');
  speaker.step(REST.beside - 1); assert.equal(speaker.say('getaway', 'beside'), false, 'not of the same thing again so soon'); speaker.step(1); assert.equal(speaker.say('getaway', 'beside'), true);
  assert.equal(speaker.say('getaway', 'no-such-moment'), false); assert.equal(speaker.say('nothing', 'call'), false);
  assert.equal(heard.length, 8);
  let asked = 0; const mute = createSpeaker(() => { asked++; return false; });
  assert.equal(mute.say('bomb', 'slow'), false); assert.equal(mute.say('bomb', 'slow'), false); assert.equal(asked, 2, 'what was not heard does not keep others from speaking');
});

test('small talk comes a moment after what it is about, and what matters comes at once', () => {
  const heard = [], speaker = createSpeaker((voice, text, after) => heard.push([text, after]));
  speaker.say('robotaxi', 'hit'); speaker.step(0.1);
  assert.equal(speaker.say('robotaxi', 'won'), true); speaker.step(20); speaker.say('bomb', 'gate'); speaker.step(0.1); assert.equal(speaker.say('bomb', 'seventy'), true);
  assert.deepEqual(heard.map(([, after]) => after > 0.1), [true, false, true, false], 'a line that is cut off a tenth of a second later was never heard');
  assert.ok(heard.every(([, after]) => after >= 0 && after < 0.4), 'and nobody is slow to answer');
});

test('nobody hears the same words twice within a minute of a play, and what matters is always heard', () => {
  const ONCE = new Set(['call', 'in', 'won', 'lost', 'near', 'sixty', 'seventy', 'out', 'boat', 'gold', 'hunted']); // (four cars are out in a play: four lines)
  assert.ok(LINES.getaway.out.length - 1 >= 4);
  for (const [id, moments] of Object.entries(LINES)) for (const [moment, [, ...texts]] of Object.entries(moments)) assert.ok(ONCE.has(moment) || texts.length * REST[moment] >= 60, id + ' ' + moment);
  /** So many lines at most: one in five seconds, and the robotaxi's answers one in four. */
  const MOST = { getaway: 32, robotaxi: 40, bomb: 24 };
  /** A play as fast as they come: `often` { moment: from, to } in seconds, `at` { moment: second }. */
  const play = (id, seconds, often, at, seed) => {
    let r = seed; const rand = () => (r = (r * 16807) % 2147483647) / 2147483647, said = []; let t = 0, onAir = 0;
    const speaker = createSpeaker((voice, text) => { said.push({ t, text }); onAir = t + airTime(text); return true; }, () => 'a', undefined, () => t < onAir), next = Object.fromEntries(Object.entries(often).map(([m, [a, b]]) => [m, a + rand() * (b - a)])), news = [];
    for (; t < seconds; t += 0.1) {
      speaker.step(0.1);
      for (const [m, s] of Object.entries(at)) if (Math.abs(t - s) < 0.05) news.push([m, speaker.say(id, m)]);
      for (const [m, [a, b]] of Object.entries(often)) if (t >= next[m]) { speaker.say(id, m); next[m] = t + a + rand() * (b - a); }
    }
    return { said, news };
  };
  for (let seed = 1; seed <= 60; seed++) {
    const plays = {
      getaway: play('getaway', 160, { beside: [1.5, 6], grab: [15, 60], stood: [15, 60] }, { in: 0, out: 40, won: 159 }, seed),
      robotaxi: play('robotaxi', 160, { hit: [1, 8], boxed: [20, 80], warn: [20, 90] }, { near: 3, won: 159 }, seed),
      bomb: play('bomb', 120, { gate: [4, 9], slow: [3, 20] }, { in: 0, sixty: 40, seventy: 80, won: 119 }, seed),
    };
    for (const [id, { said, news }] of Object.entries(plays)) {
      for (const [i, a] of said.entries()) for (const b of said.slice(i + 1)) assert.ok(a.text !== b.text || b.t - a.t >= 59.9, `${id}: "${a.text}" at ${a.t.toFixed(0)} and ${b.t.toFixed(0)} s`);
      for (const [moment, heard] of news) assert.ok(heard || moment === 'near' || moment === 'out', id + ' ' + moment);
      assert.ok(said.length > 8, id + ' is not silent: ' + said.length); assert.ok(said.length <= MOST[id], id + ' is no babble: ' + said.length);
    }
  }
});

test('the next line of each moment is fetched when a mission begins, and the one after it when that was said', () => {
  const asked = [], speaker = createSpeaker(() => true, () => 'a', (voice, texts) => asked.push(...texts.map((text) => voice + ': ' + text)));
  speaker.ready('bomb');
  assert.deepEqual(asked, Object.values(LINES.bomb).map(([who, first]) => (SPEAKERS[who] ?? 'bayfm-a') + ': ' + first));
  assert.equal(speaker.say('bomb', 'gate'), true); assert.equal(asked.at(-1), 'passenger: ' + LINES.bomb.gate[2]);
  const n = asked.length; speaker.ready('no-such-mission'); assert.equal(asked.length, n);
});
test('who speaks in a mission: the story has no light word in that one', () => {
  assert.ok(speaks('getaway') && speaks('robotaxi') && speaks('bomb')); assert.ok(!speaks('no-such-mission') && !speaks(null));
});

// ---------------------------------------------------------------- the table
test('every row is easy to read: a name, a goal of at most eight words, a place', () => {
  assert.ok(MISSIONS.length >= 1);
  assert.equal(new Set(MISSIONS.map((r) => r.id)).size, MISSIONS.length, 'one row each');
  for (const r of MISSIONS) {
    assert.match(r.id, /^[a-z][a-z0-9-]*$/);
    assert.ok(r.name.length <= LIMITS.name, r.name); assert.ok(r.goal.length <= LIMITS.goal, r.goal);
    assert.ok(r.goal.split(/\s+/).length <= LIMITS.words, r.goal);
    assert.ok((r.go ?? '').length <= LIMITS.go); assert.match(r.color, /^#[0-9a-f]{6}$/);
    assert.ok(ICONS[r.icon], 'its sign: ' + r.icon); assert.ok(r.pay > 0 && r.pay <= 1000);
    assert.ok(r.guns === undefined || r.guns === true, 'the ray gun only where the row says so');
    assert.ok(r.spots.length); assert.equal(typeof r.load, 'function');
    for (const s of r.spots) { assert.ok(s.place && s.place.length <= LIMITS.place, s.place); assert.ok([s.x, s.z, s.heading].every(Number.isFinite)); }
    // (feet and miles, never meters; nobody is hurt in any of them)
    assert.doesNotMatch(r.name + ' ' + r.goal, /\b(km|kilomet|meters?|metres?|kill|shoot|die)\b/i);
  }
});

test('every mission starts on a street with room, and no car is parked on its ring', () => {
  const read = (f) => readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url)), json = (f) => JSON.parse(read(f));
  const { route, world, roads } = prepareWorld(read('world.colliders.bin'), json('roads.json'), json('boundary.json'));
  const { furniture, markings } = prepareStreetDetail({ furniture: json('street-furniture.json'), markings: json('street-markings.json'), signs: json('street-signs.json') });
  const traffic = createTraffic(world, route, roads, makeIntersections(roads, json('signals.json'), markings, furniture), { ambientCars: 0 });
  for (const p of attachRowSpots([...MISSIONS, robotNight(() => true)])) {
    const name = p.id + ' ' + p.place;
    assert.ok(!circleBlocked(world, p.x, p.z, 1.6), name + ': clear of walls');
    assert.ok(traffic.wayAt(p.x, p.z, p.heading, 14), name + ': along a street, the way its traffic goes');
    for (let m = 2; m <= 24; m += 2) assert.ok(!circleBlocked(world, p.x + Math.sin(p.heading) * m, p.z - Math.cos(p.heading) * m, 1), name + ': ' + m + ' m ahead is free');
  }
  const kept = ringRoom();
  assert.equal(kept.length, MISSIONS.reduce((n, r) => n + r.spots.length, 0));
  assert.ok(kept.every((k) => k.r >= 6));
});

// ---------------------------------------------------------------- a mission, from its start card to its result
/** A run with a screen that remembers, and a mission whose steps the test writes. */
function stage(file, more = {}) {
  const seen = [], told = [], paid = [], dropped = [];
  const put = (what) => (...args) => { seen.push([what, ...args]); };
  const hud = Object.fromEntries(['card', 'go', 'goal', 'live', 'bar', 'signs', 'target', 'flash', 'over', 'result', 'clear'].map((k) => [k, put(k)]));
  const run = createRun({ hud, warn() {}, told: (e) => told.push(e), done: (row, out, from) => { paid.push({ id: row.id, cents: out.cents, from }); return {}; },
    street: { env: () => ({}), along: (a, b) => b, drop: (me) => dropped.push(me.row.id), chase: () => ({ end() { dropped.push('chase'); } }) } });
  const row = { id: 'test', name: 'Test', goal: 'Do it!', pay: 100, color: '#ffffff', icon: 'getaway', spots: [{ x: 0, z: 0, heading: 0, place: 'Here' }], load: async () => file, ...more };
  return { run, row, seen, told, paid, dropped, count: (what) => seen.filter((s) => s[0] === what).length };
}
const still = { x: 0, y: 0, z: 0, heading: 0, speed: 0 };
const go = (run, seconds, car = still) => { for (let i = 0; i < Math.round(seconds / DT); i++) run.step(1, car, car, null, {}); };

test('the start card holds the car, GO lets it go, and the result comes after the end was seen', async () => {
  const steps = []; let ends = 0, m = null;
  const s = stage({ start(hands) { m = hands; return { step: (dt, f) => { steps.push(f.t); if (f.t >= 2 && !f.over) m.finish({ title: 'Done!', stars: 3, cash: 250, line: 'One line' }); }, end() { ends++; } }; } });
  s.run.begin(s.row, 0, { from: 'ring' });
  await tick();
  assert.equal(s.run.live(), 'test'); assert.equal(s.run.holds(), true);
  assert.deepEqual(s.told[0], { type: 'start', id: 'test', from: 'ring', retry: false });
  go(s.run, RUN.cardS - 0.05); assert.equal(s.count('go'), 0); assert.ok(steps.length && steps.every((t) => t < 0), 'it builds its scene under the card');
  go(s.run, 0.1); assert.equal(s.count('go'), 1); assert.equal(s.run.holds(), false, 'the player drives');
  go(s.run, 2.1); assert.equal(s.run.phase(), 'over'); assert.equal(s.count('result'), 0); assert.equal(s.paid.length, 0);
  go(s.run, RUN.tailS + 0.05); assert.equal(s.run.phase(), 'result'); assert.equal(s.run.holds(), true); assert.equal(s.count('result'), 1);
  assert.deepEqual(s.paid, [{ id: 'test', cents: 10000, from: 'ring' }], 'never more than the row says');
  assert.deepEqual([s.told[1].type, s.told[1].stars, s.told[1].cash], ['finish', 3, 100]);
  go(s.run, 1); assert.equal(s.paid.length, 1, 'paid once');
  s.run.close('close'); s.run.close('close');
  assert.equal(ends, 1, 'ended once'); assert.equal(s.run.live(), null); assert.deepEqual(s.dropped, ['test']); assert.equal(s.told.length, 2, 'closing the result is no cancel');
});

test('Stop ends it at once, at any time, and it costs nothing', async () => {
  for (const at of [0.5, 3, 5]) {
    let ended = null, m = null;
    const s = stage({ start(hands) { m = hands; hands.chase(); return { step() {}, end(why) { ended = why; } }; } });
    s.run.begin(s.row); await tick(); go(s.run, at);
    assert.equal(s.run.close('cancel'), true);
    assert.equal(ended, 'cancel'); assert.equal(s.paid.length, 0); assert.equal(s.count('result'), 0); assert.equal(s.run.holds(), false);
    assert.deepEqual(s.dropped, ['chase', 'test'], 'its cars go, and the street is as before');
    assert.equal(s.told.at(-1).type, 'cancel');
    const n = s.seen.length; m.flash('Late'); m.finish({ cash: 50 }); assert.equal(s.seen.length, n, 'one that has ended writes nothing');
  }
});

test('one press ends it at once; one that is won already goes on to its result, and is paid', async () => {
  let m = null;
  const s = stage({ start(hands) { m = hands; return { step() {} }; } });
  s.run.begin(s.row); await tick(); go(s.run, 1);
  assert.equal(s.run.leave(), true); assert.equal(s.run.live(), null, 'under its start card'); assert.equal(s.told.at(-1).type, 'cancel');
  s.run.begin(s.row); await tick(); go(s.run, 4); s.run.leave(); assert.equal(s.run.live(), null, 'on the way'); assert.equal(s.paid.length, 0); assert.equal(s.count('result'), 0, 'and no card about it');
  s.run.begin(s.row); await tick(); go(s.run, 4); m.finish({ cash: 50, stars: 2 }); s.run.leave(); go(s.run, 0.1);
  assert.equal(s.run.phase(), 'result', 'the end is not waited for'); assert.deepEqual(s.paid.map((p) => p.cents), [5000]);
  s.run.leave(); assert.equal(s.run.live(), null); assert.equal(s.told.at(-1).type, 'finish', 'closing the result takes nothing back');
  assert.equal(s.run.leave(), false, 'nothing is on');
});

test('a car that still rolls comes to a stand before GO; the ten-minute loop\'s mission stops nothing and shows no card', async () => {
  const s = stage({ start: () => ({ step() {} }) }), fast = { ...still, speed: 30 };
  s.run.begin(s.row); await tick(); go(s.run, 4, fast); assert.equal(s.count('go'), 0, 'it waits');
  go(s.run, 1.5); assert.equal(s.count('go'), 1);
  s.run.close();
  let m = null;
  const l = stage({ start(hands, at) { m = hands; assert.equal(at.rolling, true); return { step() {} }; } });
  l.run.begin(l.row, 0, { from: 'loop', rolling: true, pose: { x: 5, z: 6, heading: 1 } }); await tick();
  assert.equal(l.run.holds(), false); go(l.run, RUN.cardS + 0.1, fast); assert.equal(l.count('go'), 1);
  m.finish({ stars: 2, cash: 80 }); go(l.run, RUN.tailS + 0.1);
  assert.equal(l.count('result'), 0); assert.equal(l.run.live(), null);
  assert.deepEqual(l.told.at(-1), { type: 'finish', id: 'test', from: 'loop', stars: 2, cash: 80, cents: 8000, seconds: 0 });
  assert.deepEqual(l.run.again().pose, { x: 5, z: 6, heading: 1, spot: 0, retry: false, stage: 0, rolling: true }, 'Retry: from where it began');
});

test('Retry plays from the part it was lost in; a mission that was won begins anew', async () => {
  let m = null;
  const s = stage({ start(hands) { m = hands; return { step() {} }; } });
  s.run.begin(s.row); await tick(); go(s.run, 3); m.stage(2); m.fail({ title: 'Oh no' }); go(s.run, 2);
  assert.equal(s.told.at(-1).type, 'fail'); assert.equal(s.paid[0].cents, 0); assert.equal(s.run.again().stage, 2);
  s.run.begin(s.row, 0, { stage: 2, retry: true }); await tick(); go(s.run, 3); m.finish({ stars: 1 }); go(s.run, 2);
  assert.equal(s.run.again().stage, 0);
});

test('a mission that throws, has nothing to play or never loads ends without pay, and the game goes on', async () => {
  for (const file of [{ start() { throw Error('no'); } }, { start: () => null }, { start: () => ({ step(dt, f) { if (f.t > 1) throw Error('late'); } }) }, { start: () => ({ step() {}, draw() { throw Error('drawn'); } }) }]) {
    const s = stage(file); s.run.begin(s.row); await tick();
    for (let i = 0; i < 400; i++) { s.run.step(1, still, still); s.run.draw(DT, still); }
    assert.equal(s.run.live(), null); assert.equal(s.paid.length, 0); assert.equal(s.told.at(-1).why, 'broken');
  }
  const lost = stage(null, { load: () => Promise.reject(Error('offline')) }); lost.run.begin(lost.row); await tick(); assert.equal(lost.run.live(), null);
  const slow = stage(null, { load: () => new Promise(() => {}) }); slow.run.begin(slow.row); await tick(); go(slow.run, RUN.cardS + RUN.loadS - 0.5); assert.equal(slow.run.live(), 'test'); go(slow.run, 1); assert.equal(slow.run.live(), null, 'not forever');
});

// ---------------------------------------------------------------- what starts one
const spot = { id: 'a', spot: 0, x: 0, z: 0 }, there = (o = {}) => ({ dt: 0.1, free: true, foot: false, x: 0, z: 0, speed: 2, spots: [spot], pick: () => null, ...o });

test('driving slowly or walking into the ring starts it, once; racing past does not', () => {
  // (they come to it, 5 m a step)
  const drive = (s, from, to, more = {}) => { let o = null; for (let x = from; Math.abs(x - to) > 1e-6; x += Math.sign(to - x) * Math.min(5, Math.abs(to - x))) o = s.step(there({ x, ...more })); return o; };
  const s = createStarts(); let out = null;
  drive(s, 40, 0, { speed: 20 }); for (let i = 0; i < 20; i++) out = s.step(there({ speed: 20 })); assert.equal(out.start, null, 'at 45 mph');
  s.step(there()); out = s.step(there()); assert.equal(out.start, spot); s.used(spot);
  for (let i = 0; i < 50; i++) assert.equal(s.step(there()).start, null, 'not again before the player has left it');
  drive(s, 0, STARTS.rearmM + 1); drive(s, STARTS.rearmM + 1, 0, { speed: 20 }); s.step(there()); assert.equal(s.step(there()).start, spot);
  const f = createStarts(); drive(f, 30, 5, { foot: true }); f.step(there({ foot: true, speed: 0 })); assert.equal(f.step(there({ foot: true, speed: 0 })).start, spot, 'on foot');
  const b = createStarts(); drive(b, 40, 10); for (let i = 0; i < 20; i++) assert.equal(b.step(there({ free: false })).start, null, 'something else is on');
});

test('whoever drives through a ring too fast, or stops just past it, gets it as an offer: once each time they come by', () => {
  const s = createStarts(), run = (from, to, speed) => { const seen = []; for (let x = from; x > to; x -= speed / 60) seen.push({ x, ...s.step(there({ x, speed, dt: 1 / 60 })) }); return seen; };
  let seen = run(60, -60, 22); // (50 mph)
  assert.ok(seen.every((o) => o.start === null && o.call === null), 'neither a start nor a radio call'); assert.equal(seen.find((o) => o.offer)?.offer, spot);
  assert.ok(seen.find((o) => o.offer).x <= STARTS.passM); assert.equal(seen.at(-1).offer, spot, 'it still stands there further on');
  s.away(); assert.equal(s.step(there({ x: -61, speed: 22 })).offer, null);
  seen = run(60, 8, 22); assert.equal(seen.at(-1).offer, spot, 'the next time it is there again');
  s.away(); for (let i = 0; i < 100; i++) assert.equal(s.step(there({ x: -7, speed: 0 })).offer, null, 'waved off: not again while the player stands there');
  const past = createStarts(); for (let x = -40; x <= -7; x++) past.step(there({ x, speed: 3 })); assert.equal(past.step(there({ x: -7, speed: 0 })).offer, spot, 'stopped just short of it');
  const foot = createStarts(); for (let x = 40; x >= 7; x--) assert.equal(foot.step(there({ x, foot: true, speed: 0 })).offer, null, 'nobody on foot');
});

test('a jump on the map into a ring does not start its mission: the player leaves it and comes back for that', () => {
  const s = createStarts(); s.step(there({ x: 900 }));
  for (let i = 0; i < 100; i++) assert.equal(s.step(there()).start, null, 'put down in it');
  for (let x = 0; x <= STARTS.rearmM + 5; x += 5) assert.equal(s.step(there({ x })).start, null);
  let out = null; for (let x = STARTS.rearmM + 3; x > -STARTS.carM; x -= 4) out = s.step(there({ x })).start ?? out;
  assert.equal(out, spot);
  const first = createStarts(); for (let i = 0; i < 100; i++) assert.equal(first.step(there()).start, null, 'the game began in it');
});

test('a mission that ends in a ring, and another that begins there from afar (Robot night, the last race), leaves that ring shut until the player has left it (issue 573)', () => {
  const s = createStarts(), night = { id: 'night', spot: 0, x: 4000, z: 0 }, spots = [spot, night];
  for (let x = 60; x > 0; x -= 5) s.step(there({ x, spots })); // (they come to the ring, and its mission begins)
  s.used(spot); for (let i = 0; i < 20; i++) s.step(there({ free: false, spots })); // (it is lost on the spot)
  s.used(night); // ("Next: Robot night": it comes to the player, its own ring is far away)
  for (let i = 0; i < 100; i++) assert.equal(s.step(there({ spots })).start, null, 'the car still stands there');
  for (let x = 0; x <= STARTS.rearmM + 5; x += 5) assert.equal(s.step(there({ x, spots })).start, null);
  let out = null; for (let x = STARTS.rearmM + 3; x > -STARTS.carM; x -= 4) out = s.step(there({ x, spots })).start ?? out;
  assert.equal(out, spot, 'and open again for one who comes back');
});

test('at Robot night no ring starts anything: who fights on foot comes back to the car, and that stands in the ring of the mission before (issue 573)', () => {
  const dark = { night: true, rest: true }, walk = (s, from, to, o) => { let out = null; for (let x = from; x !== to; x += Math.sign(to - x)) out = s.step(there({ x, foot: true, speed: 0, ...o })).start ?? out; return out; };
  const s = createStarts(), far = STARTS.rearmM + 10; s.used(spot);
  assert.equal(walk(s, 0, far, dark), null); assert.equal(walk(s, far, 0, dark), null, 'on the way back to the car');
  for (let i = 0; i < 100; i++) assert.equal(s.step(there(dark)).start, null, 'at the wheel again, in the fight');
  for (let i = 0; i < 100; i++) assert.equal(s.step(there()).start, null, 'the light is back: it does not begin by itself');
  walk(s, 0, far); assert.equal(walk(s, far, 0), spot, 'and open again for one who comes back');
  const to = createStarts(); let out = null; for (let x = 40; x >= 0; x -= 2) out = to.step(there({ x, ...dark, goal: spot })).start ?? out;
  assert.equal(out, spot, 'the ring that the player goes to by the map is open at night, too');
});

test('a ring some car lengths ahead stays open: when a game ends before it, and for one who picks it on the map at night (issue 573)', () => {
  const on = (s, from, o = {}) => { let out = null; for (let x = from; x > -2; x--) out = s.step(there({ x, ...o })).start ?? out; return out; };
  const over = createStarts(); for (let x = 60; x >= 15; x -= 5) over.step(there({ x, free: false }));
  over.used(null); assert.equal(on(over, 15), spot, 'the mission ends 15 m before the ring, and the player drives on into it');
  const dark = { night: true, rest: true }, map = createStarts(); for (let x = 60; x >= 15; x -= 5) map.step(there({ x, ...dark }));
  assert.equal(on(map, 15, { ...dark, goal: spot }), spot, 'picked on the map from 15 m away');
});

test('a ring that its mission began in stays shut until the player has left it by 22 m: also when the mission ends further on, when they picked it on the map, and at Robot night (issue 573)', () => {
  const night = { id: 'night', spot: 0, x: 4000, z: 0 }, spots = [spot, night], dark = { night: true, rest: true };
  const go = (s, from, to, o = {}) => { let out = null; for (let x = from; x !== to; x += Math.sign(to - x)) out = s.step(there({ x, spots, ...o })).start ?? out; return out; };
  for (const goal of [null, spot]) for (const end of [0, 6, 12, 20]) for (const next of [null, night]) {
    const s = createStarts(), say = `picked: ${Boolean(goal)}, over after ${end} m, then ${next ? 'Robot night' : 'nothing'}`, o = { goal, ...(next && dark) };
    assert.equal(go(s, 60, -1, { goal }), spot, say); s.used(spot); go(s, 0, end, { goal, free: false }); s.used(null);
    if (next) s.used(next);
    for (let i = 0; i < 60; i++) assert.equal(s.step(there({ x: end, spots, ...o })).start, null, say);
    assert.equal(go(s, end, -1, o), null, say + ': back in the ring');
    go(s, 0, STARTS.rearmM + 2, o); assert.equal(go(s, STARTS.rearmM + 2, -1), spot, say + ': and open again for one who has left it');
  }
  const put = createStarts(); put.step(there({ x: 900, spots, ...dark, goal: spot }));
  for (let i = 0; i < 60; i++) assert.equal(put.step(there({ spots, ...dark, goal: spot })).start, null, 'put down in it at night');
});

test('a mission that comes back to its own ring and ends there does not begin again by itself', () => {
  const s = createStarts(); s.used(spot);
  for (let x = 0; x <= 60; x += 5) s.step(there({ x, free: false })); for (let x = 60; x >= 0; x -= 5) s.step(there({ x, free: false }));
  s.used(null); for (let i = 0; i < 100; i++) assert.equal(s.step(there()).start, null);
});

test('a ring that a race, or the last card of the story, leaves the player beside begins nothing before they have left it: the last race ends at its own ring (issue 573)', () => {
  // The race begins in the ring and goes round the block: the car comes back to it while the race has the car.
  const round = (end) => { const s = createStarts(); s.used(spot); for (let x = 0; x <= 60; x += 5) s.step(there({ x, free: false })); for (let x = 60; x >= end; x--) s.step(there({ x, free: false })); return s; };
  for (const end of [0, 4, 8]) {
    const s = round(end); s.stands();
    for (let i = 0; i < 100; i++) assert.deepEqual([s.step(there({ x: end })).start, s.step(there({ x: end })).offer], [null, null], `over ${end} m from it`);
    for (let x = end; x >= 0; x--) assert.equal(s.step(there({ x })).start, null, 'nor when the player rolls into it');
    for (let x = 0; x <= STARTS.rearmM + 5; x++) s.step(there({ x }));
    let out = null; for (let x = STARTS.rearmM + 4; x >= 0; x--) out = s.step(there({ x })).start ?? out;
    assert.equal(out, spot, 'and it is open again for one who comes back');
  }
  // (the car that the player has won is put down beside theirs, in the ring: the card counts as up until they sit in it)
  const won = round(11); won.step(there({ x: 11, free: false })); won.step(there({ x: 4.4, free: false })); won.stands();
  for (let i = 0; i < 100; i++) assert.equal(won.step(there({ x: 4.4 })).start, null, 'in the car that was won');
  // (the calls stay as they were: a race asks for the next mission at once)
  const call = createStarts(), far = (o) => there({ x: 500, dt: 0.1, pick: () => ({ ...spot, meters: 500 }), ...o });
  for (let i = 0; i < 20; i++) call.step(far({ free: false })); call.soon(0.5); call.stands();
  let seconds = 0; while (!call.step(far()).call && seconds < 60) seconds += 0.1; assert.ok(seconds < 1, `${seconds.toFixed(1)} s`);
});

// (what index.js asks of the parts above; it needs a page, so its lines are read)
test('the story\'s key waits for every offer that is there, counts only while its line stands under the map, and each end of a mission shuts the ring', () => {
  const code = readFileSync(new URL('./index.js', import.meta.url), 'utf8');
  assert.match(code, /if \(takeOffer\(\) \|\| \(storyTold\(document\.getElementById\('sticky-next'\)\) && nextNow\(\)\)\) event\.stopImmediatePropagation\(\);/);
  assert.match(code, /function nextNow\(\) \{ return [^\n]*!ctx\.hud\?\.waiting\?\.\(\) && playChapter\(\); \}/, 'not only for the one that shows');
  assert.match(code, /if \(wasLive && !live\) starts\.used\(null\);\n\s*wasLive = Boolean\(live\);/);
  assert.match(code, /ask\.night = ctx\.night\?\.on\(\) === true \|\| nightDue > 0;/);
});

test('the radio calls one out to a player who drives about, now and then, and an offer goes by itself', () => {
  const s = createStarts(), far = there({ x: 500, dt: 1, pick: () => ({ ...spot, meters: 500 }) }); let calls = [], offered = 0;
  for (let t = 1; t <= 400; t++) { const o = s.step(far); if (o.call) calls.push(t); if (o.offer) offered++; }
  assert.equal(calls[0], STARTS.firstS); assert.ok(calls.length >= 2 && calls.length <= 4, calls.join(' ')); assert.ok(calls[1] - calls[0] >= STARTS.nextS);
  assert.ok(offered / calls.length <= STARTS.offerS + 1);
  const none = createStarts(); for (let t = 0; t < 300; t++) assert.equal(none.step(there({ x: 9000, dt: 1, pick: () => ({ ...spot, meters: 9000 }) })).call, null, 'none that is far away');
});

test('the quiet minute after a game (issue 491): nothing comes by itself, and what the player goes to is there', () => {
  const calling = (o) => there({ x: 500, dt: 1, pick: () => ({ ...spot, meters: 500 }), ...o }), rest = { rest: true };
  const s = createStarts(); let calls = 0;
  for (let t = 0; t < 200; t++) if (s.step(calling(rest)).call) calls++;
  assert.equal(calls, 0); assert.equal(s.step(calling()).call?.id, spot.id, 'after it');
  assert.equal(s.step(calling(rest)).offer, null, 'an offer from before does not stand over into it');
  // (past a ring too fast: an offer only at the one that the player was on their way to)
  const past = (goal) => { const m = createStarts(); let seen = null; for (let x = 60; x > -20; x -= 0.4) seen = m.step(there({ x, speed: 22, rest: true, goal })).offer ?? seen; return seen; };
  assert.equal(past(null), null); assert.equal(past(spot), spot);
  // (slowly into the ring: that is what the player came for)
  const slow = createStarts(); let out = null; for (let x = 40; x > 0; x -= 0.5) out = slow.step(there({ x, ...rest })).start ?? out; assert.equal(out, spot);
});

test('after a race its next offer comes at once, also in the quiet minute: one, and it goes like any other', () => {
  const at = (o) => there({ x: 500, dt: 0.5, rest: true, pick: () => ({ ...spot, meters: 500 }), ...o }), s = createStarts();
  s.soon(1); assert.equal(s.step(at()).call, null); assert.equal(s.step(at()).call?.id, spot.id);
  let stood = 0; for (let t = 0; t < 400; t++) { const o = s.step(at()); assert.equal(o.call, null, 'no second one'); if (o.offer) stood += 0.5; }
  assert.ok(Math.abs(stood - STARTS.offerS) <= 1, stood + ' s');
  // (one that is up already stays, with all of its seconds)
  const up = createStarts(); while (!up.step(at({ rest: false })).offer); up.soon(0.5); stood = 0; while (up.step(at()).offer) stood += 0.5; assert.ok(Math.abs(stood - STARTS.offerS) <= 1, stood + ' s');
});

test('an offer that cannot be taken now is not on the screen: a passenger who gets in ends it, the city map only covers it', () => {
  const at = (o) => there({ x: 500, dt: 1, pick: () => ({ ...spot, meters: 500 }), ...o }), offered = () => { const s = createStarts(); while (!s.step(at()).offer); return s; };
  const map = offered(); for (let t = 0; t < 4; t++) assert.equal(map.step(at({ free: false })).offer, null, 'under the map');
  assert.equal(map.step(at()).offer?.id, 'a', 'and there again when the map is closed');
  const ride = offered(); for (let t = 0; t < 30; t++) assert.equal(ride.step(at({ free: false })).offer, null, 'with a passenger aboard');
  for (let t = 0; t < 30; t++) assert.equal(ride.step(at({ rest: true })).offer, null, 'nor after the ride');
});

test('an offer that stands behind something does not run out unseen', () => {
  const s = createStarts(), at = (o) => there({ x: 500, dt: 1, pick: () => ({ ...spot, meters: 500 }), ...o });
  while (!s.step(at()).offer);
  for (let t = 0; t < 60; t++) assert.ok(s.step(at({ seen: false })).offer, 'behind a note');
  let stood = 0; while (s.step(at()).offer) stood++; assert.ok(stood >= STARTS.offerS - 2, stood + ' s');
});

test('a mission that is called out takes the controller\'s X only once it can have been read (issue 810): a press for a rider in the moment of the call is one for a rider', () => {
  const at = (o) => there({ x: 500, dt: DT, pick: () => ({ ...spot, meters: 500 }), ...o }), called = () => { const s = createStarts({ rules: { firstS: 1 } }); assert.equal(s.ripe(), false, 'nothing to take'); while (!s.step(at()).offer); return s; };
  const until = (s, o) => { let t = 0; while (!s.ripe() && t < 5) { s.step(at(o)); t += DT; } return t; };
  assert.equal(called().ripe(), false, 'in the moment of the call'); const s = called(), t = until(s);
  assert.ok(t >= STARTS.ripeS - 0.01 && t < 1, t + ' s'); assert.equal(s.step(at()).offer?.id, 'a', 'and the offer stands'); assert.ok(s.ripe(), 'from then on'); s.away(); assert.equal(s.ripe(), false, 'nor is there anything left once it is taken');
  // (its time runs only while the player sees it: behind a note, under the city map it is as new as in its first moment)
  for (const hidden of [{ seen: false }, { free: false }]) { const h = called(); for (let i = 0; i < 120; i++) h.step(at(hidden)); assert.equal(h.ripe(), false, JSON.stringify(hidden)); assert.ok(until(h) >= STARTS.ripeS - 0.05); }
  // (the next one is new again)
  const twice = createStarts({ rules: { firstS: 1, nextS: 20 } }); let ready = [], was = null; for (let i = 0; i < 40 / DT; i++) { const o = twice.step(at()); if (o.call) ready.push(twice.ripe()); was = o.offer ?? was; } assert.deepEqual(ready, [false, false]);
  // (whoever drives by a mission's own ring sees its light from afar: that offer takes the press at once)
  const by = createStarts(); let first = null; for (let x = 60; x > -20 && first === null; x -= 0.4) if (by.step(there({ x, speed: 22 })).offer) first = by.ripe(); assert.equal(first, true);
  // (key Y and a tap mean the offer and nothing else: they wait for nothing)
  const code = readFileSync(new URL('./index.js', import.meta.url), 'utf8');
  assert.match(code, /if \(x\) return end \? ending\.press\('close'\) : \(starts\.ripe\(\) && takeOffer\(\)\) \|\| padLeave\(\);/); assert.equal(code.match(/starts\.ripe\(\)/g).length, 1);
});

test('at a marker the same press means the challenge whose line stood there a moment ago (issue 904): the offer says while it is unread', () => {
  const at = (o) => there({ x: 500, dt: DT, pick: () => ({ ...spot, meters: 500 }), ...o }), s = createStarts({ rules: { firstS: 1 } });
  assert.equal(s.unread(), false, 'nothing is called out'); while (!s.step(at()).offer);
  let t = 0; while (s.unread() && t < 5) { assert.equal(s.ripe(), false, 'never both'); s.step(at()); t += DT; }
  assert.ok(t >= STARTS.ripeS - 0.01 && t < 1, t + ' s'); assert.ok(s.ripe(), 'then it has the button'); s.away(); assert.equal(s.unread(), false);
  // (a mission's own ring is seen from afar: its line is never new)
  const by = createStarts(); let first = null; for (let x = 60; x > -20 && first === null; x -= 0.4) if (by.step(there({ x, speed: 22 })).offer) first = by.unread(); assert.equal(first, false);
});

// ---------------------------------------------------------------- which one
const rows = ['a', 'b', 'c'].map((id, i) => ({ id, spots: [{ x: i * 1000, z: 0, heading: 0, place: id }, { x: i * 1000, z: 5000, heading: 0, place: id }] }));
test('nothing stays in front of a mission that begins: the open list of races closes (it took keys 1 to 9, and the controller\'s A)', () => {
  const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8'), at = main.indexOf('  function letGo('), own = readFileSync(new URL('./index.js', import.meta.url), 'utf8');
  assert.match(main.slice(at, main.indexOf('\n  }\n', at)), /^ +race\.leave\(car\); race\.closeList\(\);/m, 'what holds the player ends, and the list with it');
  assert.equal(own.match(/letGo\(loop\);/g)?.length, 2, 'both ways to begin where the car is ask for that first (a change of place does it by itself, playground/index.js)');
});
test('the offer: one not done yet first, then the nearest, never the one just played; Next goes down the table', () => {
  const done = { b: { done: true, stars: 3 } }, of = (id) => done[id] ?? null, at = { x: 1000, z: 10 };
  assert.equal(bestOffer(rows, of, at).row.id, 'a'); assert.equal(bestOffer(rows, () => null, at).row.id, 'b');
  assert.equal(bestOffer(rows, () => null, at, { not: ['b'] }).row.id === 'b', false);
  assert.equal(bestOffer(rows, of, at, { within: 100 })?.row.id ?? null, 'b');
  assert.equal(nearestSpot(rows[0], { x: 0, z: 4000 }).spot, 1);
  assert.equal(nextAfter(rows, of, 'a', at).row.id, 'c', 'b is done'); assert.equal(nextAfter(rows, () => ({ done: true, stars: 1 }), 'a', at).row.id, 'b');
  assert.equal(nextAfter([rows[0]], () => null, 'a', at), null, 'there is no other');
});

test('what is done is kept, the best of it, and a damaged store does no harm', () => {
  const kept = {}, store = { getItem: (k) => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; } };
  const r = createRecord(store);
  assert.deepEqual(r.add('a', { won: false }), { first: false, best: false });
  assert.deepEqual(r.add('a', { won: true, stars: 2, cents: 500 }), { first: true, best: false });
  assert.deepEqual(r.add('a', { won: true, stars: 1, cents: 700 }), { first: false, best: true });
  assert.deepEqual(createRecord(store).of('a'), { done: true, stars: 2, best: 700, plays: 3 }); assert.equal(createRecord(store).count(), 1);
  assert.equal(createRecord({ getItem: () => '{broken' }).of('a'), null); assert.equal(createRecord(null).of('a'), null);
});
