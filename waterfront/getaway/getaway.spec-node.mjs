// Getaway driver, played on the real streets from its start card to its end (scripts/qa/waterfront/street-lab/mission.mjs): four cars
// catch up, ram, and can be knocked out; who fights gets away, who does nothing or stands still loses the bag; nothing jumps, nothing
// stays behind.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createLab } from '../../scripts/qa/waterfront/street-lab/core.mjs';
import { createFilm } from '../../scripts/qa/waterfront/street-lab/film.mjs';
import { doubled, playMission } from '../../scripts/qa/waterfront/street-lab/mission.mjs';
import { LIMITS, MISSIONS } from '../missions/table.mjs';
import { GAME, SPIKES, clock, overStrip, settle, shout } from './rules.mjs';
import { start } from './mission.js';
import { createTrack } from '../missions/chase/track.mjs';
import { drive, lift, loose, makeHunter, writeState } from '../missions/chase/hunter.mjs';
import { createPack } from '../missions/chase/pack.mjs';

const row = MISSIONS.find((r) => r.id === 'getaway');
const lab = await createLab({ read: (name) => readFile(new URL('../../public/tiles/sf/' + name, import.meta.url)), cars: 8, events: 'off' });

/** Steers into the car that is beside; else along the street, past whoever is in the way. */
function fighter(car, m) {
  const chase = m.chases[0], h = chase?.pack.turn()?.h;
  if (!h || h.mode !== 'drive' || Math.abs(chase.track.car() - h.s) > 4 || Math.abs(h.d) > 5) return { through: true };
  const s = Math.sin(car.heading), c = Math.cos(car.heading), side = Math.sign((h.x - car.x) * c + (h.z - car.z) * s);
  return { x: car.x + s * 16 + c * side * 4, z: car.z - c * 16 + s * side * 4, through: true };
}
const brake = () => () => ({ throttle: 0, steer: 0, brake: 1, actions: 0 });
const times = (r, type) => r.log.filter((l) => l.type === type).map((l) => l.t);

test('who steers into them gets away with money; the first is beside the player within seconds of "Drive!"', async () => {
  // (a chase is chaotic: one parked car more turns a single run round. So nine are played, and what no run may do is asked of each)
  const plays = [], film = createFilm(lab), seen = [];
  for (let spot = 0; spot < 3; spot++) for (const seed of [2, 3, 9]) {
    const was = new Map(); let jump = 0, most = 0, info = null;
    film.cut();
    const r = await playMission(lab, row, { spot, seed, driver: fighter, look: film.look, each(m) {
      const all = m.chases[0].pack.list;
      if (m.run.on()?.t > 0 && m.run.phase() !== 'result') seen.push({ name: row.spots[spot].place + ' ' + seed + ' at ' + m.run.on().t.toFixed(1) + ' s', part: film.cover(all.filter((h) => h.mode === 'drive' && m.chases[0].track.car() - h.s > -4)) });
      most = Math.max(most, all.filter((h) => h.on).length); info = m.run.on()?.run?.info?.() ?? info;
      for (const h of all) { const w = was.get(h); if (w) jump = Math.max(jump, Math.hypot(h.x - w.x, h.z - w.z)); was.set(h, { x: h.x, z: h.z }); }
    } });
    const name = row.spots[spot].place + ' ' + seed + ': ';
    assert.ok(r.out, name + 'it has an end'); assert.ok(r.seconds > 20 && r.seconds <= GAME.mostS + 0.1, name + r.seconds.toFixed(0) + ' s');
    if (r.out.title === 'You lost them!') {
      assert.equal(times(r, '.out').length + times(r, '.lost').length, GAME.cars, name + 'all four are out');
      assert.equal(r.log.filter((l) => l.type === 'signs').at(-1).text, 'out out out out', name + 'and so say the four small signs');
    }
    if (r.out.won) assert.ok(r.out.cents > 0 && r.out.cents <= row.pay * 100, name + r.out.cents);
    assert.deepEqual(doubled(r.log), [], name + 'one line for one thing: the last car is the win\'s');
    assert.ok(most <= GAME.cars, name + 'never more than all four at once'); assert.ok(jump < 2.2, name + 'none of them jumps: ' + jump.toFixed(1) + ' m in a frame');
    plays.push({ name, won: r.out.won, stars: r.out.stars, seconds: r.seconds, rams: times(r, '.ram').length, cuts: times(r, '.pass').length, spikes: times(r, '.spikes').length, flats: info?.flats ?? 0, first: Math.min(times(r, '.horn')[0] ?? Infinity, times(r, '.knock')[0] ?? Infinity) });
    // (the lab goes on without the mission: the cars that drive are everyday cars again, a wreck stays until nobody sees it)
    lab.step(12);
    assert.equal(lab.traffic.vehicles.filter((v) => v.lent?.drive && v.state.speed > 2).length, 0, name + 'nobody hunts on');
  }
  const said = plays.map((p) => p.name + (p.won ? p.stars + ' stars' : 'lost') + ', the first after ' + p.first.toFixed(1) + ' s').join('; '), won = plays.filter((p) => p.won);
  // (issue: much tougher. A driver who rams every one that comes beside still gets away, but it takes two minutes or so, they ram back,
  // cut in front and throw spike strips, and three stars are rare)
  assert.ok(won.length >= 5, 'who fights them can still win: ' + said);
  const mean = (k) => plays.reduce((n, p) => n + p[k], 0) / plays.length;
  assert.ok(mean('seconds') >= 110, 'it takes long to lose them: ' + mean('seconds').toFixed(0) + ' s on average');
  assert.ok(plays.filter((p) => p.stars === 3).length <= 3, 'three stars are rare: ' + said);
  assert.ok(plays.every((p) => p.cuts >= 2), 'in each chase they cut in front: ' + plays.map((p) => p.cuts));
  assert.ok(plays.every((p) => p.spikes >= 1) && mean('flats') >= 1, 'they throw spike strips, and the tires go flat: ' + plays.map((p) => p.spikes + '/' + p.flats));
  assert.ok(mean('rams') >= 3, 'they ram: ' + plays.map((p) => p.rams));
  assert.ok(plays.filter((p) => p.first < 4).length >= 7 && plays.every((p) => p.first < 12), 'the first one is there at once: ' + said);
  // (they changed sides between the camera and the player's car, and one that did took a third of the picture. They do it behind the camera now)
  // (one that has cut in ahead of the player is meant to be seen, big, braking in front of it, and one the player has just knocked spins
  // off where it was struck: neither is counted. Since the issue they take four times the knocks, so they spin about far more often)
  const wide = seen.reduce((a, b) => (b.part > a.part ? b : a)), often = seen.filter((q) => q.part > 0.12).length / seen.length;
  assert.ok(wide.part < 0.3, `a black car takes ${(wide.part * 100).toFixed(0)} % of the picture: ${wide.name}`);
  assert.ok(often < 0.025, `in ${(often * 100).toFixed(1)} % of the time they take more than an eighth of the picture`);
});

test('a win is never for nothing: the ram that puts the last of them out leaves the money where it is', () => {
  // (seen once in 24 chases of the lab: with a few dollars left the player was rammed, and that blow put the last of the four out. It
  // said "You lost them!" and paid $0. Here with a hunt that does what it is told)
  const ends = (rams, last) => {
    const none = () => {}, list = Array.from({ length: GAME.cars }, (_, n) => ({ n, on: n === 0 })), log = [];
    let tell = none, now = none, out = null;
    const run = start({
      env: { rand: () => 0.5, ground: () => 0, shot: none, cast: { rider: none, people: none }, actors: { confetti: { burst: none } } },
      chase(o) { tell = o.tell; return { pack: { list, cars: () => [], held: () => false, caught: () => 0 }, step: () => now(), draw: none }; },
      signs: none, say: none, bar: none, flash: (text) => log.push(text), live: (text) => log.push(text),
      finish: (r) => { out = { won: true, ...r }; }, fail: (r) => { out = { won: false, ...r }; },
    }, { rolling: true });
    let t = 0;
    // (as in the game: the traffic's update moves the hunters and tells what they did, and only then comes the mission's own step)
    const frame = (events, how = null) => { for (const event of events) tell(event); now = () => how; run.step(1 / 60, { t: (t += 1), car: { x: 0, y: 0, z: 0, heading: 0, speed: 20 } }); };
    frame([]);
    for (let n = 0; n < rams; n++) frame([{ type: 'ram' }]);
    const left = log.at(-1);
    list[0].on = !last;
    frame([{ type: 'ram' }, ...(last ? [{ type: 'knock', gone: true }, { type: 'out', how: 'knock' }] : [])], last ? 'free' : null);
    return { left, ...out };
  };
  const most = Math.floor(GAME.bag / GAME.ram), left = GAME.bag - most * GAME.ram;
  assert.ok(left > 0 && left < GAME.ram, 'the next ram takes the last of it: $' + left);
  assert.deepEqual([ends(most, true)].map((r) => [r.left, r.won, r.title, r.cash]), [['$' + left, true, 'You lost them!', left]]);
  assert.deepEqual([ends(most, false)].map((r) => [r.left, r.won, r.title]), [['$' + left, false, 'They got it back!']], 'with one of them still on the road the last of the money is theirs');
  assert.deepEqual([ends(3, true)].map((r) => [r.won, r.cash]), [[true, GAME.bag - 4 * GAME.ram]], 'a last ram that leaves something costs what it costs');
});

test('who does nothing about them loses the bag after a while; who stands still loses it soon', async () => {
  const idle = await playMission(lab, row, { spot: 0, seed: 1, driver: () => ({ through: true }) });
  assert.equal(idle.out?.won, false); assert.equal(idle.out.title, 'They got it back!'); assert.equal(idle.out.cents, 0);
  assert.ok(idle.seconds > 15 && idle.seconds < 90, idle.seconds.toFixed(0) + ' s'); assert.ok(times(idle, '.ram').length >= 12);
  const stands = await playMission(lab, row, { spot: 1, seed: 4, driver: (car, m) => (m.run.on().t > 5 ? brake() : { through: true }) });
  assert.equal(stands.out?.won, false); assert.equal(stands.out.title, 'Caught!'); assert.ok(stands.seconds > 14 && stands.seconds < 40, stands.seconds.toFixed(0) + ' s');
  const words = stands.log.filter((l) => l.type === 'flash').map((l) => l.text);
  assert.ok(words.indexOf('Go, go, go!') >= 0 && words.indexOf('Go, go, go!') < words.indexOf('-$' + GAME.grab), 'it is told before it costs');
  assert.deepEqual([...doubled(idle.log), ...doubled(stands.log)], [], 'the last of the money is the end\'s');
});

test('right after a race it begins at full speed: nobody stops, the hunters are there', async () => {
  const r = await playMission(lab, row, { spot: 0, seed: 2, rolling: true, mph: 60, seconds: 14, driver: () => ({ through: true }) });
  assert.equal(r.out, null); assert.ok(times(r, 'go').length === 1);
  assert.ok(times(r, '.start').length >= 2, 'two are behind'); assert.ok(times(r, '.horn')[0] < 10, 'beside after ' + times(r, '.horn')[0] + ' s');
});

test('what it pays and says', () => {
  assert.deepEqual([settle({ how: 'free', bag: 500, seconds: 67, out: 4 }).stars, settle({ how: 'free', bag: GAME.three - 1, seconds: 67, out: 4 }).stars, settle({ how: 'range', bag: 200, seconds: 180, out: 2 }).stars], [3, 2, 1]);
  assert.equal(settle({ how: 'free', bag: 475, seconds: 67, out: 4 }).cash, 475); assert.equal(clock(67), '1:07');
  assert.equal(settle({ how: 'empty', by: 'grab', bag: 0 }).title, 'Caught!');
  for (const out of [settle({ how: 'free', bag: 500, seconds: 179, out: 4 }), settle({ how: 'range', bag: 500, seconds: 180, out: 3 }), settle({ how: 'empty', bag: 0 }), settle({ how: 'empty', by: 'grab', bag: 0 })]) {
    assert.ok(out.title.length <= LIMITS.title, out.title);
    for (const line of out.lines ?? [out.line]) assert.ok(line.length <= LIMITS.line, line);
  }
  assert.match(shout({ type: 'horn', side: -1 }), /^\u00ab /); assert.match(shout({ type: 'horn', side: 1 }), / \u00bb$/); assert.equal(shout({ type: 'horn', side: 1 }, { hits: 2 }), null, 'said until it is understood');
  assert.equal(shout({ type: 'out', how: 'knock' }, { out: 2 }), '2 down!'); assert.equal(shout({ type: 'out', how: 'knock' }, { out: 4 }), null);
});

// ---------------------------------------------------------------- the bugs seen on the live site (issue)
/** A way straight north with the player on it at `v` m/s, and a hunter level with it, `d` m to its right. */
function beside(d = 3.5, v = 15) {
  const track = createTrack();
  track.start([[0, 200], [0, 0]]);
  const car = { x: 0, z: 0, heading: 0, speed: v, lateral: 0 };
  track.push(car);
  const h = makeHunter({ s: track.car(), d, x: d, z: 0, v, heading: 0 });
  return { track, car, h };
}
const flatGround = { ground: () => 0 };

test('one level with the player does not turn away when the player steers into it: the gap closes and they touch', () => {
  const { track, car, h } = beside();
  let most = 0, least = Infinity;
  for (let i = 0; i < 90; i++) {
    // (the player swerves right, toward it, and straightens again: a lane change in under a second)
    const t = i / 60; car.heading = t < 0.9 ? 0.6 * Math.sin((Math.PI * t) / 0.9) : 0; car.x += Math.sin(car.heading) * car.speed / 60; car.z -= Math.cos(car.heading) * car.speed / 60;
    track.push(car, 1 / 60);
    const x = h.x, z = h.z;
    drive(h, { speed: car.speed, gap: -1.4, d: 3.5, vd: 4, real: true }, track, flatGround, 1 / 60);
    const fs = Math.sin(h.heading), fc = Math.cos(h.heading), aside = Math.abs((h.x - x) * fc + (h.z - z) * fs);
    most = Math.max(most, aside * 60);
    least = Math.min(least, Math.hypot(h.x - car.x, h.z - car.z));
  }
  assert.ok(most <= 4 + 2.5 + 0.01, 'never sideways faster than it can steer: ' + most.toFixed(1) + ' m/s');
  assert.ok(least < 2.2, 'the player reaches it: ' + least.toFixed(2) + ' m apart at the nearest');
});

test('one that rolls over stays above the road: roof and doors never under the asphalt', () => {
  const state = {};
  for (let roll = 0; roll <= Math.PI * 2; roll += 0.05) {
    const h = makeHunter({ y: 4, roll });
    writeState(h, state);
    const sn = Math.sin(roll), cs = Math.cos(roll), lowest = Math.min(...[[-0.95, 0], [0.95, 0], [-0.95, 1.65], [0.95, 1.65]].map(([x, y]) => x * sn + y * cs));
    assert.ok(state.y + lowest >= 4 - 1e-9, 'rolled ' + roll.toFixed(2) + ': lowest corner ' + (state.y + lowest - 4).toFixed(2) + ' m under the road');
  }
  assert.equal(lift(0), 0, 'on its wheels it is not lifted');
});

test('the player is never held fast by one of them: a wreck it leans on is pushed along, one that drives gives way to a slow player', () => {
  const { track, car, h } = beside(0, 0);
  const hands = { ground: () => 0, blocked: () => false, hides: () => false, clear: () => true, slow: () => 50, room: () => true, unseen: () => true, take: () => ({}), street: () => 0 };
  const pack = createPack({ track, hands, rules: { held: false } });
  car.speed = 1; pack.step(car, 1 / 60);
  // a wreck just ahead of the player's nose, the player creeping into it
  Object.assign(h, { mode: 'wreck', on: false, gone: true, x: 0, z: -4, vx: 0, vz: 0 });
  pack.tick(h, { speed: 1, x: 0, z: -2.5 }, 1 / 60);
  for (let i = 0; i < 30; i++) pack.tick(h, null, 1 / 60);
  assert.ok(h.z < -4.2, 'the wreck moved off: ' + h.z.toFixed(2));
  // one that drives, level with a player who barely moves and touches it
  const o = makeHunter({ s: track.car(), d: 2, x: 2, z: 0, v: 0, on: true, n: 1, slot: 0 });
  pack.tick(o, { speed: 0.5, x: 1, z: 0 }, 1 / 60);
  assert.equal(o.mode, 'loose', 'it gives way');
});

test('a spike strip flattens the tires of a car that drives over it, not of one that goes round it', () => {
  const strip = { x: 0, z: -10, heading: 0 };
  assert.ok(overStrip(strip, { x: 0, z: -9 }, { x: 0, z: -11 }), 'straight over it');
  assert.ok(overStrip(strip, { x: 2.5, z: -9.6 }, { x: 2.5, z: -10.2 }), 'over its end');
  assert.ok(!overStrip(strip, { x: SPIKES.wide / 2 + 1.5, z: -9 }, { x: SPIKES.wide / 2 + 1.5, z: -11 }), 'past its end');
  assert.ok(!overStrip(strip, { x: 0, z: -5 }, { x: 0, z: -6 }), 'not there yet');
  assert.equal(shout({ type: 'spikes' }), 'Spikes!'); assert.equal(shout({ type: 'flat' }), 'Flat tires!');
});
