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
import { GAME, clock, settle, shout } from './rules.mjs';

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
    const was = new Map(); let jump = 0, most = 0;
    film.cut();
    const r = await playMission(lab, row, { spot, seed, driver: fighter, look: film.look, each(m) {
      const all = m.chases[0].pack.list;
      if (m.run.on()?.t > 0 && m.run.phase() !== 'result') seen.push({ name: row.spots[spot].place + ' ' + seed + ' at ' + m.run.on().t.toFixed(1) + ' s', part: film.cover(all) });
      most = Math.max(most, all.filter((h) => h.on).length);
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
    assert.ok(most <= 3, name + 'at most three at once'); assert.ok(jump < 2.2, name + 'none of them jumps: ' + jump.toFixed(1) + ' m in a frame');
    plays.push({ name, won: r.out.won, stars: r.out.stars, first: Math.min(times(r, '.horn')[0] ?? Infinity, times(r, '.knock')[0] ?? Infinity) });
    // (the lab goes on without the mission: the cars that drive are everyday cars again, a wreck stays until nobody sees it)
    lab.step(12);
    assert.equal(lab.traffic.vehicles.filter((v) => v.lent?.drive && v.state.speed > 2).length, 0, name + 'nobody hunts on');
  }
  const said = plays.map((p) => p.name + (p.won ? p.stars + ' stars' : 'lost') + ', the first after ' + p.first.toFixed(1) + ' s').join('; '), won = plays.filter((p) => p.won);
  assert.ok(won.length >= 6, 'most of them are won: ' + said);
  assert.ok(won.reduce((n, p) => n + p.stars, 0) / won.length >= 2, 'with two stars or more: ' + said);
  assert.ok(plays.filter((p) => p.first < 4).length >= 7 && plays.every((p) => p.first < 12), 'the first one is there at once: ' + said);
  // (they changed sides between the camera and the player's car, and one that did took a third of the picture. They do it behind the camera now)
  const wide = seen.reduce((a, b) => (b.part > a.part ? b : a)), often = seen.filter((q) => q.part > 0.12).length / seen.length;
  assert.ok(wide.part < 0.3, `a black car takes ${(wide.part * 100).toFixed(0)} % of the picture: ${wide.name}`);
  assert.ok(often < 0.025, `in ${(often * 100).toFixed(1)} % of the time they take more than an eighth of the picture`);
});

test('who does nothing about them loses the bag after a while; who stands still loses it soon', async () => {
  const idle = await playMission(lab, row, { spot: 0, seed: 1, driver: () => ({ through: true }) });
  assert.equal(idle.out?.won, false); assert.equal(idle.out.title, 'They got it back!'); assert.equal(idle.out.cents, 0);
  assert.ok(idle.seconds > 60 && idle.seconds < 170, idle.seconds.toFixed(0) + ' s'); assert.ok(times(idle, '.ram').length >= 12);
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
