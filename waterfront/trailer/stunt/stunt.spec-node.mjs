// LC_ALL=C node --test waterfront/trailer/stunt/stunt.spec-node.mjs
// The stunt layer (trailer notes v3, item A): trailer takes only, and its numbers. Landings over the California crest:
// each car its own run and gap, the nose drops in the air, the wheels hang, the front wheels touch first, the springs go
// to the stops and bounce back less each time, one car hits with its floor (sparks), one lands at an angle and corrects.
// The wreck: the roll rate falls at every hit, 1.5 to 2.5 rolls, at rest on its roof; parts and dust.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { loadRaceCity } from '../../race/field-table.mjs';
import { CAL_CREST } from '../../california-jump/crest.mjs';
import { californiaLine } from '../../california-jump/line.mjs';
import { fieldPlan, FIELD } from '../../california-jump/field.mjs';
import { crestFlight, simulateStunt, stuntField, stuntAt, stuntPose, cameraShake, STUNT_FIELD, STUNT_LAYER } from './stunt.mjs';
import { stuntParticles, STUNT_FX } from './stunt-fx.js';
import { simulateWreck, STUNT_WRECK, WRECK } from '../wreck.mjs';
import { wreckDustEvents, glassGoesAt } from './wreck-stunt.js';
import { debrisPlan, debrisAt, DEBRIS_KINDS } from './wreck-debris.mjs';
import { damageSchedule, climbTimes, STUNT_CLIMB } from './wreck-dress.mjs';

const DEG = 180 / Math.PI;
const city = await loadRaceCity();
const { route, marks } = californiaLine(city.roads);
const lip = marks.powell - CAL_CREST.table[0];
const plan = fieldPlan({ route, ground: city.ground, lip, release: 2.5, until: 10, field: stuntField(FIELD) });
const sims = new Map(plan.map((r) => [r.key, simulateStunt(r, city.ground, r.field.stunt)]));
const flightOf = (key) => crestFlight(sims.get(key).flights, plan.find((r) => r.key === key).tLip);
const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('scope: trailer takes only, behind &stunt=1; without it the field and the wreck are as before', () => {
  // (the two trailer presets read the flag; nothing in normal play imports the layer)
  assert.match(src('../../california-jump/index.js'), /params\.get\('stunt'\) === '1'/);
  assert.match(src('../index.js'), /params\.get\('stunt'\) === '1' && preset\.kind === 'wreck'/);
  assert.doesNotMatch(src('../../main.js'), /trailer\/stunt\//);
  assert.doesNotMatch(src('../../race/index.js'), /trailer\/stunt\//);
  // the plain field keeps its own runs
  const plain = fieldPlan({ route, ground: city.ground, lip, release: 2.5, until: 10 });
  assert.deepEqual(plain.map((r) => [r.key, r.field.v, r.field.delay]), FIELD.map((f) => [f.id, f.v, f.delay]));
  // the plain wreck: hitKeep off, the v1 numbers (2.5 rolls, on its roof, at rest 4.87 s after the clip)
  assert.equal(WRECK.hitKeep, null);
  const w = simulateWreck({ seed: 2812, a0: 760, lane: -2.2 });
  assert.equal(w.face, 'roof');
  assert.ok(Math.abs(w.turns - 2.5) < 0.05, 'turns ' + w.turns);
  assert.ok(Math.abs(w.restAt - w.clipAt - 4.87) < 0.05, 'rest ' + w.restAt);
});

test('the field: every car its own speed, gaps of 0.2 to 0.5 s, and no two cars meet', () => {
  assert.equal(new Set(STUNT_FIELD.map((s) => s.v)).size, STUNT_FIELD.length);
  for (let i = 1; i < STUNT_FIELD.length; i++) {
    const gap = STUNT_FIELD[i].delay - STUNT_FIELD[i - 1].delay;
    assert.ok(gap >= 0.2 - 1e-9 && gap <= 0.5 + 1e-9, STUNT_FIELD[i].id + ' gap ' + gap);
  }
  for (let i = 0; i < plan.length; i++) for (let j = i + 1; j < plan.length; j++) {
    const a = plan[i], b = plan[j];
    for (const p of a.poses) {
      if (p.u < -30 || p.u > 120) continue;
      const q = b.poses[Math.round((p.t - b.poses[0].t) * 120)];
      if (q) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) > 2.2, `${a.key} and ${b.key} at u ${p.u.toFixed(0)}`);
    }
  }
});

test('in the air: 0.9 to 1.3 s, the nose drops 6 to 12 degrees, the wheels hang at full droop', () => {
  const heights = new Set();
  for (const r of plan) {
    const f = flightOf(r.key), sim = sims.get(r.key);
    assert.ok(f, r.key + ' flies');
    assert.ok(f.t1 - f.t0 >= 0.9 && f.t1 - f.t0 <= 1.3, r.key + ' air ' + (f.t1 - f.t0).toFixed(2));
    assert.ok(f.drop >= 6 && f.drop <= 12, r.key + ' drop ' + f.drop);
    const mid = stuntAt(sim, (f.t0 + f.t1) / 2);
    assert.ok(mid.air && mid.wheels.every((w) => w === -STUNT_LAYER.droop), r.key + ' droop');
    heights.add(Math.round(Math.max(...sim.frames.filter((q) => q.t > f.t0 && q.t < f.t1).map((q) => q.y - q.ground)) * 10));
  }
  assert.ok(heights.size >= 4, 'different heights ' + [...heights]);
});

test('landing: front wheels first, the springs to the stops, one or two bounces that get smaller, no second flight', () => {
  let bouncy = 0;
  for (const r of plan) {
    const f = flightOf(r.key), sim = sims.get(r.key);
    const touches = sim.events.filter((e) => e.kind === 'touch' && e.t >= f.t1 - 0.01 && e.t < f.t1 + 0.2);
    const first = (c) => touches.find((e) => c.includes(e.corner))?.t ?? Infinity;
    if (r.key !== 'wes') assert.ok(first([0, 1]) < first([2, 3]), r.key + ' front first');
    assert.ok(sim.landRoad - f.landPitch >= 1.5, r.key + ' nose down to the road ' + f.landPitch + ' / ' + sim.landRoad);
    const after = sim.frames.filter((q) => q.t > f.t1 && q.t < f.t1 + 1.2);
    assert.ok(after.some((q) => Math.max(...q.wheels) >= STUNT_LAYER.bump - 0.005), r.key + ' to the stops');
    // the body's height over the road after the landing: down, up, down ... each swing smaller
    const h = after.map((q) => q.y - q.ground), peaks = [];
    for (let i = 1; i < h.length - 1; i++) if ((h[i] - h[i - 1]) * (h[i + 1] - h[i]) < 0 && Math.abs(h[i]) > 0.015) peaks.push(Math.abs(h[i]));
    for (let i = 2; i < peaks.length; i++) assert.ok(peaks[i] <= peaks[i - 2] + 0.01, r.key + ' bounces grow ' + peaks.map((v) => v.toFixed(2)));
    if (peaks.length >= 2) bouncy++;
    assert.ok(!sim.flights.some((g) => g.t0 > f.t1 && g.t0 < f.t1 + 1 && g.t1 - g.t0 > 0.3), r.key + ' relaunched');
  }
  assert.ok(bouncy >= 4, 'cars with a bounce ' + bouncy);
});

test('one car hits the road with its floor (sparks); one lands at an angle and corrects; dust at every landing', () => {
  // (at the crest: the small hop at Mason St, 4 to 5 s on, is behind the lens)
  const scrapers = plan.filter((r) => sims.get(r.key).events.some((e) => e.kind === 'scrape' && e.t > r.tLip && e.t < r.tLip + 4 && e.speed >= STUNT_FX.sparks.least));
  assert.deepEqual(scrapers.map((r) => r.key), ['moss']);
  const wes = flightOf('wes'), sw = sims.get('wes');
  assert.ok(Math.abs(wes.landRoll) >= 6, 'wes roll ' + wes.landRoll);
  assert.ok(Math.abs(stuntAt(sw, wes.t1).yaw * DEG) >= 6, 'wes lands off its line');
  assert.ok(Math.abs(stuntAt(sw, wes.t1 + 1).yaw * DEG) < 1.5 && Math.abs(stuntAt(sw, wes.t1 + 1).roll * DEG) < 3, 'wes corrects');
  const events = plan.flatMap((r) => sims.get(r.key).events.filter((e) => e.t > r.tLip).map((e) => ({ ...e, heading: 0, v: r.field.v })));
  const { sparks, puffs } = stuntParticles(events);
  assert.ok(sparks.length >= 100, 'sparks ' + sparks.length);
  for (const r of plan) { const f = flightOf(r.key); assert.ok(puffs.some((p) => p.t0 >= f.t1 - 0.02 && p.t0 < f.t1 + 0.3), r.key + ' dust'); }
  // the same records every time (seeded)
  assert.deepEqual(stuntParticles(events).puffs.slice(0, 5), puffs.slice(0, 5));
});

test('the drawn pose: chassis at the body, roll on the sprung body, wheels by travel; the shake dies away', () => {
  const r = plan[0], f = flightOf(r.key), st = stuntAt(sims.get(r.key), f.t1 + 0.05);
  const { car, susp } = stuntPose({ x: 1, z: 2, heading: 0.3, speed: 30 }, st);
  assert.equal(car.y, st.y); assert.equal(car.pitch, st.pitch); assert.equal(susp.roll, st.roll); assert.equal(susp.offset, 0);
  assert.ok(Math.abs(car.heading - 0.3 - st.yaw) < 1e-12);
  assert.equal(susp.wheels.length, 4);
  const L = [{ t: 1, speed: 9 }];
  assert.equal(cameraShake(L, 0.9).y, 0);
  assert.ok(Math.abs(cameraShake(L, 1.02).y) > 0.05);
  assert.equal(cameraShake(L, 1.9).y, 0);
});

test('the wreck: the roll slows at every hit, 1.5 to 2.5 rolls, on its roof; parts, glass and dust', () => {
  const sim = simulateWreck({ seed: 2812, a0: 760, lane: -2.2, ...STUNT_WRECK });
  assert.ok(sim.turns >= 1.5 - 0.02 && sim.turns <= 2.5 + 0.02, 'turns ' + sim.turns);
  assert.equal(sim.face, 'roof');
  const hits = sim.events.filter((e) => e.kind === 'hit');
  assert.ok(hits.length >= 4, 'hits ' + hits.length);
  for (const e of hits) assert.ok(Math.abs(e.wAfter) <= Math.abs(e.w) * STUNT_WRECK.hitKeep[1] + 1e-9, 'hit at ' + e.t.toFixed(2));
  // (the roll rate between hits falls hit by hit)
  const rates = hits.map((e) => Math.abs(e.wAfter));
  for (let i = 1; i < rates.length; i++) assert.ok(rates[i] < rates[i - 1], 'rate ' + rates.map((v) => v.toFixed(1)));
  // the same every take
  assert.deepEqual(simulateWreck({ seed: 2812, a0: 760, lane: -2.2, ...STUNT_WRECK }).events, sim.events);
  const place = (a, c) => ({ x: a, y: 0, z: c, heading: 0 });
  const dust = wreckDustEvents(sim, place);
  for (const e of hits) assert.ok(dust.some((d) => Math.abs(d.t - e.t) < 1e-9), 'dust at hit ' + e.t);
  assert.ok(dust.length > hits.length, 'dust while it slides');
  const g = glassGoesAt(sim);
  assert.ok(g !== null && g > sim.tripAt && g < sim.restAt, 'glass ' + g);
});

test('the wreck parts (wreck test 2): no bumper beam; small irregular pieces, three times the v1 count; mirrors and a hubcap; the v1 pieces as before', async () => {
  const T = await import('three');
  const { createWreckFx } = await import('../wreck-fx.js');
  const place = (a, c) => ({ x: a, y: 0, z: c, heading: 0 });
  const count = (sim, parts) => { const fx = createWreckFx(new T.Scene(), sim, place, { seed: 2812, parts }); fx.update(12); return Object.fromEntries(fx.group.children.filter((m) => m.isInstancedMesh).map((m) => [m.name.replace('trailer-wreck-debris-', ''), m.count])); };
  const plain = count(simulateWreck({ seed: 2812, a0: 760, lane: -2.2 }), false);
  assert.equal(plain['7'], 0);
  const v1 = Object.values(plain).reduce((a, b) => a + b, 0);
  const stunt = count(simulateWreck({ seed: 2812, a0: 760, lane: -2.2, ...STUNT_WRECK }), true);
  assert.equal(stunt['7'], undefined, 'no bumper beam');
  const all = Object.values(stunt).reduce((a, b) => a + b, 0);
  assert.ok(all >= 3 * v1, `pieces ${all} vs v1 ${v1}`);
  assert.equal(stunt.mirror, 2, 'a mirror off each side');
  assert.equal(stunt.hubcap, 1);
  assert.ok(stunt.glass > all * .35, 'glass: many small bits ' + stunt.glass);
});

test('the wreck debris: 5 to 12 cm (glass smaller), every piece lies flat on the road at the end, the same every take', () => {
  const sim = simulateWreck({ seed: 2812, a0: 760, lane: -2.2, ...STUNT_WRECK });
  const place = (a, c) => ({ x: a, y: 0, z: c, heading: 0 });
  const { pieces, mirrorsAt } = debrisPlan(sim, place, 2812);
  assert.ok(mirrorsAt[0] > sim.tripAt && mirrorsAt[1] > mirrorsAt[0]);
  for (const p of pieces) {
    const K = DEBRIS_KINDS[p.kind];
    if (['trim', 'plastic', 'paint'].includes(K.name)) assert.ok(p.s >= .05 && p.s <= .12, K.name + ' ' + p.s);
    if (K.name === 'glass') assert.ok(p.s <= .05);
    const end = debrisAt(p, 13.5);
    assert.ok(Math.abs(end.y - (p.road + p.h + .005)) < 1e-9, 'lies on the road');
    assert.ok(Math.abs(Math.sin(end.rot[0])) < 1e-9 && Math.abs(Math.sin(end.rot[2])) < 1e-9, 'flat');
    // (in the air it tumbles: the turn changes)
    const a = debrisAt(p, p.t0 + .02), b = debrisAt(p, p.t0 + .05);
    if (a.k === 0 && b.k === 0) assert.notDeepEqual(a.rot, b.rot);
  }
  assert.deepEqual(debrisPlan(sim, place, 2812).pieces, pieces);
});

test('the car damage grows hit by hit and never shrinks; the windscreen cracks at the first side or roof hit', () => {
  const sim = simulateWreck({ seed: 2812, a0: 760, lane: -2.2, ...STUNT_WRECK });
  const glassAt = glassGoesAt(sim);
  const d = damageSchedule(sim, { glassAt });
  assert.deepEqual(d.at(sim.clipAt - .1), { left: 0, right: 0, top: 0, front: 0, dirt: 0, glass: 0 });
  let prev = d.at(0);
  for (let t = 0; t < 13; t += .05) {
    const now = d.at(t);
    for (const k of Object.keys(now)) assert.ok(now[k] >= prev[k] - 1e-12, k + ' at ' + t.toFixed(2));
    prev = now;
  }
  const end = d.at(sim.restAt);
  // (the car lands on its left side, its right side and its roof, then slides on the roof)
  assert.ok(end.left > .3 && end.right > .3 && end.top > .5 && end.dirt > .4 && end.front > .3, JSON.stringify(end));
  assert.equal(d.at(glassAt - .01).glass, 0);
  assert.equal(d.at(glassAt).glass, 1);
  // after one full roll (the car faces the lens) it is already marked
  const one = d.at(4.4);
  assert.ok(one.left > .3 && one.dirt > .2, JSON.stringify(one));
});

test('Dax in the stunt take: moves within 0.5 s of the car stopping, stands within 2.5 s, hands up then the fist', async () => {
  const { climbPlan, climbAt } = await import('../wreck-driver.mjs');
  const sim = simulateWreck({ seed: 2812, a0: 760, lane: -2.2, ...STUNT_WRECK });
  const plan = climbPlan(sim, STUNT_CLIMB);
  const c = climbTimes(sim, plan);
  assert.ok(c.start > 0 && c.start <= .5, 'start ' + c.start.toFixed(2));
  assert.ok(c.stand <= 2.5, 'stand ' + c.stand.toFixed(2));
  const up = climbAt(plan, plan.tStand + STUNT_CLIMB.hands * .5);
  assert.ok(up.hands > .9 && up.fist === 0, 'hands up');
  const fist = climbAt(plan, plan.tStand + STUNT_CLIMB.hands + (STUNT_CLIMB.angry - STUNT_CLIMB.hands) * .5);
  assert.ok(fist.fist > .9 && fist.hands === 0, 'then the fist');
  // (the v1 climb has no hands-up beat)
  assert.equal(climbAt(climbPlan(sim), climbPlan(sim).tStand + .3).hands, 0);
});

test('final wreck takes (wreck test 2 notes 1 to 3, 5): pink paint and mirrors, small dark lens bits (8 or fewer), a plain metal hubcap, landing sparks', async () => {
  const { DAX_PINK, LENS_MOST } = await import('./wreck-debris.mjs');
  const DAX_PAINT = src('../../race/index.js').match(/DAX_PAINT = '(#[0-9a-f]{6})'/)[1];
  assert.equal(DAX_PINK, parseInt(DAX_PAINT.slice(1), 16), 'his paint');
  const sim = simulateWreck({ seed: 2812, a0: 760, lane: -2.2, ...STUNT_WRECK });
  const place = (a, c) => ({ x: a, y: 0, z: c, heading: 0 });
  const { pieces } = debrisPlan(sim, place, 2812);
  const K = (n) => DEBRIS_KINDS.find((k) => k.name === n);
  assert.equal(K('paint').color, DAX_PINK); assert.equal(K('mirror').color, DAX_PINK);
  const lens = pieces.filter((p) => DEBRIS_KINDS[p.kind].name === 'lens');
  assert.ok(lens.length > 0 && lens.length <= LENS_MOST && LENS_MOST <= 8, 'lens bits ' + lens.length);
  for (const p of lens) assert.ok(p.s >= .02 && p.s <= .04, 'lens ' + p.s);
  // (dark: the lens colour's brightest channel under 40 % of full)
  const c = K('lens').color; assert.ok(Math.max(c >> 16, (c >> 8) & 255, c & 255) < 0.4 * 255);
  assert.ok(K('hubcap').metal <= .8 && K('hubcap').rough >= .4 && K('hubcap').env < 1, 'hubcap not a mirror ball');
  // sparks: stunt-fx ribbons with the landing numbers (0.2 to 0.4 s, up 2.2 to 5.2 m/s, thrown back), none from wreck-fx
  const { wreckSparks } = await import('./wreck-sparks.mjs');
  const sp = wreckSparks(sim, place, 2812);
  assert.ok(sp.length > 100 && sp.length < 700, 'sparks ' + sp.length);
  for (const s of sp) {
    assert.ok(s.life >= .2 && s.life <= .4 && s.v[1] >= 2.2 && s.v[1] <= 5.2);
    const v = Math.max(0, ...sim.frames.filter((f) => f.t <= s.t0 && f.t >= s.t0 - .05).map((f) => f.v));
    assert.ok(s.v[2] * -1 <= v * .45 + 1e-9, 'thrown back: keeps under half the car speed'); // (heading 0: forward is -z)
  }
  assert.deepEqual(wreckSparks(sim, place, 2812), sp);
  const T = await import('three');
  const { createWreckFx } = await import('../wreck-fx.js');
  const fx = createWreckFx(new T.Scene(), sim, place, { seed: 2812, parts: true });
  assert.equal(fx.info().sparks, 0, 'no 1 px lines with parts');
  const mirror = fx.group.children.find((m) => m.name === 'trailer-wreck-debris-mirror');
  assert.ok(Array.isArray(mirror.material) && mirror.material[1].metalness === 1, 'mirror glass');
  assert.equal(mirror.geometry.groups.length, 2);
  // the camera angles: the Dax camera's fill (only there) and the 85 mm front camera 60 to 80 m past the rest point
  const { PRESETS } = await import('../presets.mjs');
  const A = PRESETS['dax-wreck'].angles;
  assert.ok(A.dax.fill && !A.near.fill && !A.front85.fill);
  assert.ok(A.front85.eye[0] - 878 >= 60 && A.front85.eye[0] - 878 <= 80 && A.front85.eye[2] === 1.2 && Math.abs(A.front85.fov - 14) < 1);
});
