import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { COURSE, finishMetre, gridPoses, createProgress, advanceProgress, crossed, standings, respawnPose, respawnSpeed, raceClock, wrongWay, HELP, createHelp, stepHelp, upright } from './course.mjs';
import { buildProfile, profileTime, createRail, stepRail, bandPace, DAX_TUNE } from './rival-rail.mjs';
import { carCircles } from '../../src/sim/car.ts';

const read = (f) => fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url));
const { route } = prepareWorld(read('world.colliders.bin'), JSON.parse(read('roads.json')), JSON.parse(read('boundary.json')));

// (22.5 m shorter since the Embarcadero's five median jogs were joined: embarcadero/junctions.mjs MEDIAN_JOGS;
// Fort Mason comes 1 m sooner since Bay Street's line lies in the middle of its street: street-fixes/street-widths.mjs)
test('the course runs 5,930 m from the Ferry Building to the Marina Green district metre', () => {
  const finish = finishMetre(route);
  assert.ok(Math.abs(finish - 5954) < 1, String(finish));
  assert.ok(Math.abs(finish - COURSE.finish) < 1);
  assert.ok(Math.abs(finish - COURSE.start - 5930) < 1);
  const names = Object.fromEntries(route.districts.map((d) => [d.name, Math.round(d.s)]));
  assert.equal(names['North piers'], 2200);
  assert.equal(names['Fort Mason'], 4679);
  assert.equal(COURSE.gates.length, 6);
  assert.ok(COURSE.gates.every((g, i) => i === 0 || g > COURSE.gates[i - 1]));
  assert.ok(COURSE.gates.at(-1) < finish);
  assert.equal(route.street(COURSE.gates[2] + 1).name, 'Bay St');
  assert.equal(route.street(finish).name, 'Marina Blvd');
});

test('the grid puts both cars side by side, on the same carriageway, clear of each other', () => {
  const g = gridPoses(route);
  const gap = Math.hypot(g.player.x - g.dax.x, g.player.z - g.dax.z);
  assert.ok(Math.abs(gap - 2 * COURSE.slot) < 0.05);
  assert.ok(Math.abs(g.player.heading - g.dax.heading) < 1e-6);
  // Both boxes inside the 14.7 m one-way Embarcadero, and not overlapping.
  for (const p of [g.player, g.dax]) assert.ok(Math.abs(route.nearest(p.x, p.z).d) + 1 < route.street(COURSE.start).width / 2);
  const [a, b] = [carCircles(g.player), carCircles(g.dax)];
  for (const c of a) for (const d of b) assert.ok(Math.hypot(c.x - d.x, c.z - d.z) > c.r + d.r);
});

test('progress counts gates in order, only near the route, and ignores a jump', () => {
  let p = createProgress();
  p = advanceProgress(p, { s: 30, dist: 2 });
  assert.equal(p.best, 30);
  // A snap to a far part of the route (or a shortcut) does not count.
  assert.equal(advanceProgress(p, { s: 900, dist: 3 }).best, 30);
  assert.equal(advanceProgress(p, { s: 40, dist: 40 }).best, 30);
  for (let s = 30; s <= 6000; s += 5) p = advanceProgress(p, { s, dist: 1 });
  assert.equal(p.gate, COURSE.gates.length);
  assert.equal(crossed(p, finishMetre(route)), true);
  // Backward travel shows "Wrong way" after 60 m.
  let w = { ...createProgress(), s: 500, best: 500 };
  for (let s = 499; s > 430; s--) w = advanceProgress(w, { s, dist: 1 });
  assert.equal(wrongWay(w), true);
});

test('standings give the place and the gap in seconds of the car behind', () => {
  const st = standings(1000, 960, 30, 20);
  assert.equal(st.leader, 'player');
  assert.equal(st.place, 1);
  assert.equal(st.gapS, 2);
  assert.equal(standings(10, 20, 2, 5).gapS, 10 / 8);
  assert.equal(raceClock(62.44), '1:02.4');
  assert.equal(raceClock(119.96), '2:00.0');
});

test('the race respawn stands 15 m behind the last counted metre, in the lane', () => {
  const p = respawnPose(route, { best: 3000 });
  const near = route.nearest(p.x, p.z);
  assert.ok(Math.abs(near.s - 2985) < 1);
  assert.ok(near.dist < 3);
});

test('rail Dax: a beatable profile that slows for the 90 degree corners and finishes the leg', () => {
  const finish = finishMetre(route);
  const profile = buildProfile(route, COURSE.start, finish + 120);
  const time = profileTime(profile);
  // About 3 to 4 minutes at Stock pace (M3 raised it for the race tune: about 3:15 without bursts).
  assert.ok(time > 170 && time < 300, String(time));
  const at = (s) => profile.v[Math.round((s - COURSE.start) / profile.step)];
  assert.ok(Math.max(...profile.v) <= DAX_TUNE.top + 1e-9);
  // (he slows for each 90 degree corner, to well under the player's grip line of about 21.5 m/s)
  for (const corner of [2632, 2842, 4457]) assert.ok(at(corner) < 16, corner + ': ' + at(corner));
  let rail = createRail(COURSE.start, -1.8), t = 0;
  const off = (s) => route.lane(s) - (route.street(s).oneway ? 1.8 : 2.4);
  while (rail.s < finish && t < 600) { rail = stepRail(rail, { profile, dt: 1 / 60, targetOffset: off }); t += 1 / 60; }
  assert.ok(Math.abs(t - time) < 15, t + ' vs ' + time);
});

test('rail Dax follows a player ahead in his line, then moves over to pass', () => {
  const profile = buildProfile(route, COURSE.start, 700);
  let rail = { ...createRail(300, 0), v: 20 };
  const player = { s: 305, d: 0, speed: 5 };
  const off = () => 0;
  rail = stepRail(rail, { profile, dt: 1 / 60, targetOffset: off, player });
  assert.ok(rail.v < 20);
  for (let i = 0; i < 60; i++) rail = stepRail(rail, { profile, dt: 1 / 60, targetOffset: off, player: { ...player, s: rail.s + 5 } });
  assert.ok(rail.pass > 0);
  assert.ok(rail.offset > 0.5);
});

test('the rubber band is light and stops for the last 500 m', () => {
  assert.equal(bandPace(1, 1, 3000), 1);
  assert.ok(bandPace(1, 6, 3000) < 1 && bandPace(1, 6, 3000) >= 0.88);
  assert.ok(bandPace(1, -5, 3000) <= 1.05);
  assert.equal(bandPace(1, 6, 400), 1);
});

test('help (drive notes 2026-11-29, item 1): off the course at once, stuck after HELP.stuck s, and R (or a short wait) puts the car back on the course rolling', () => {
  const dt = 1 / 60;
  let h = createHelp();
  h = stepHelp(h, { speed: 20, dist: COURSE.onRoute + 1 }, dt);
  assert.equal(h.offer, 'off', 'far off the course: the offer shows at once');
  h = createHelp();
  for (let i = 0; i < (HELP.stuck - .1) * 60; i++) h = stepHelp(h, { speed: 0.2, dist: 3 }, dt);
  assert.equal(h.offer, null, 'not before HELP.stuck s');
  for (let i = 0; i < 0.2 * 60; i++) h = stepHelp(h, { speed: 0.2, dist: 3 }, dt);
  assert.equal(h.offer, 'stuck');
  // (owner, 2026-12-03: a crash never ends the race: the car is put back by itself HELP.auto s after the offer)
  assert.ok(!h.auto && h.rejoinIn > HELP.auto - .2 && h.rejoinIn <= HELP.auto, 'the countdown to the put-back: ' + h.rejoinIn);
  for (let i = 0; i < HELP.auto * 60; i++) h = stepHelp(h, { speed: 0.2, dist: 3 }, dt);
  assert.ok(h.auto && h.rejoinIn === 0, 'put back by itself');
  let off = createHelp();
  for (let i = 0; i < (HELP.offAuto + .1) * 60; i++) off = stepHelp(off, { speed: 20, dist: COURSE.onRoute + 1 }, dt);
  assert.ok(off.auto, 'off the course HELP.offAuto s: put back by itself');
  h = stepHelp(h, { speed: 15, dist: 3 }, dt);
  assert.equal(h.offer, null, 'moving again clears it');
  // A car on its side counts as stuck even while it slides.
  h = createHelp();
  for (let i = 0; i < 3.1 * 60; i++) h = stepHelp(h, { speed: 4, dist: 3, upright: upright({ roll: 1.4, pitch: 0 }) }, dt);
  assert.equal(h.offer, 'stuck');
  assert.ok(upright({ roll: HELP.tipped - 0.01, pitch: 0 }) && !upright({ roll: 0, pitch: -HELP.tipped - 0.01 }));
  // The owner's case: progress counted to metre 2,377, the car stuck on the Aquatic Park promenade.
  const p = respawnPose(route, { ...createProgress(), best: 2377 });
  const near = route.nearest(p.x, p.z);
  assert.ok(near.dist < 3 && Math.abs(near.s - 2362) < 1, 'back on the course behind the last counted metre');
  assert.equal(respawnSpeed(0), 12, 'rolling at 12 m/s from a standstill');
});
