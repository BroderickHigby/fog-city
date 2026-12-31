// Bomb on board, played on the real streets from its start card to its end (scripts/qa/waterfront/street-lab/mission.mjs): who keeps his
// foot down wins at each of its places; who is slow is warned long before it goes off; one slow corner is never the end; a yellow gate
// always stands in the road ahead, pushes the car and gives the fuse back; "Retry" begins with the part that was lost.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { MPH, createLab } from '../../scripts/qa/waterfront/street-lab/core.mjs';
import { bold, doubled, playMission } from '../../scripts/qa/waterfront/street-lab/mission.mjs';
import { LIMITS, MISSIONS } from '../missions/table.mjs';
import { circleBlocked } from '../../src/sim/world.ts';
import { makeRoute } from '../route.mjs';
import { GATES, cornerAfter, createGates, wallBefore } from './gates.mjs';
import { GAME, clock, createFuse, lasts, settle } from './rules.mjs';

const DT = 1 / 60, row = MISSIONS.find((r) => r.id === 'bomb'), whole = GAME.lines.length * GAME.partS;
const lab = await createLab({ read: (name) => readFile(new URL('../../public/tiles/sf/' + name, import.meta.url)), cars: 8, events: 'off' });
const brake = () => () => ({ throttle: 0, steer: 0, brake: 1, actions: 0 });
const times = (r, text) => r.log.filter((l) => l.type === 'flash' && l.text === text).map((l) => l.t);

test('who keeps his foot down wins, wherever it starts: two minutes, a gate every few seconds, cake at the end', async () => {
  // (Van Ness first: the traffic drives on from ride to ride, and after the other two a car crosses Market St right in front of him)
  for (const [spot, seed] of [[2, 1], [0, 1], [1, 2]]) {
    let was = 0; const stops = [], behind = new Set();
    const r = await playMission(lab, row, { spot, seed, mph: 75, straight: true, seconds: 200, driver: bold({ mph: 75 }), each(m) {
      const { car } = lab, g = m.hud.target, far = g ? Math.hypot(g.x - car.x, g.z - car.z) : 0;
      if (was - car.speed > 20 * MPH) stops.push(`${car.x.toFixed(0)}, ${car.z.toFixed(0)}`);
      was = car.speed;
      if (far > 15 && far < 100) for (let k = 3; k < far; k += 3) if (circleBlocked(lab.world, car.x + ((g.x - car.x) * k) / far, car.z + ((g.z - car.z) * k) / far, 1)) { behind.add(`${g.x.toFixed(0)}, ${g.z.toFixed(0)}`); break; }
    } });
    const name = row.spots[spot].place + ': ', { info } = r.state;
    assert.deepEqual(stops, [], name + 'no wall stops him'); assert.deepEqual([...behind], [], name + 'no gate stands behind a wall');
    assert.ok(r.out?.won, name + 'won, not ' + r.out?.title); assert.equal(r.out.title, 'It was cake!');
    assert.ok(r.seconds >= whole - 1 && r.seconds <= whole + 1, name + r.seconds.toFixed(0) + ' s');
    assert.ok(info.gates >= GAME.two, name + info.gates + ' gates'); assert.ok(r.out.stars >= 2, name + r.out.stars + ' stars');
    assert.ok(r.out.cents >= GAME.cash * 100 && r.out.cents <= row.pay * 100, name + r.out.cents);
    assert.deepEqual(r.log.filter((l) => l.type === 'goal').map((l) => l.text), GAME.lines.map((v) => `Stay above ${v}!`), name + 'each part says its speed');
    const said = r.log.filter((l) => l.type === 'said').map((l) => l.text);
    assert.ok(said.includes('Now stay above sixty!') && said.includes('Seventy now! Hold on!'), name + 'and the announcer says it too'); assert.deepEqual(doubled(r.log), [], name + 'one line at a time');
  }
});

test('who drives at 40 mph is told, long before it goes off', async () => {
  const r = await playMission(lab, row, { spot: 0, seed: 1, mph: 40, straight: true, seconds: 90, driver: () => ({ through: true, mph: 40 }) });
  assert.equal(r.out?.won, false); assert.equal(r.out.title, 'Boom!'); assert.equal(r.out.cents, 0);
  const told = times(r, 'Faster!')[0], end = r.log.find((l) => l.type === 'over').t;
  assert.ok(end - told >= 4, `told ${(end - told).toFixed(1)} s before`);
  assert.ok(told > GAME.armS - 1, 'and it begins only once he has had time to get going: ' + told);
  for (const n of ['3', '2', '1']) assert.ok(times(r, n).length === 1 && times(r, n)[0] > told, n + ' is counted');
});

test('who stands still hears it too', async () => {
  const r = await playMission(lab, row, { spot: 1, seed: 1, seconds: 60, driver: brake });
  assert.equal(r.out?.won, false); assert.ok(r.seconds > GAME.armS + 6 && r.seconds < GAME.armS + 9, r.seconds.toFixed(1) + ' s');
});

/** The fuse on its own: `mph(t)` for so long; what it said, and what is left. */
function burn(fuse, seconds, mph, line = 50) { const said = []; for (let t = 0; t < seconds; t += DT) { const e = fuse.step(DT, mph(t), line); if (e) said.push(e); } return said; }
test('the fuse: one slow corner of four seconds, or a crash into a wall, is never the end; two in a row nearly', () => {
  const corner = createFuse(); assert.deepEqual(burn(corner, 1, () => 60), ['armed']);
  const said = burn(corner, 4, () => 28); assert.equal(said[0], 'slow'); assert.ok(!said.includes('boom')); assert.ok(corner.left > 0.3, 'after the corner ' + corner.left.toFixed(2));
  burn(corner, GAME.growS, () => 60); assert.equal(corner.left, 1, 'and it grows back');
  const wall = createFuse(); burn(wall, 1, () => 60);
  assert.ok(!burn(wall, 3.6, (t) => Math.max(0, (t - 1.6) * 25)).includes('boom')); assert.ok(wall.left > 0.2, 'after a wall ' + wall.left.toFixed(2));
  assert.ok(lasts(49, 50) > 8 && lasts(0, 50) >= 7 && lasts(49, 50) > lasts(25, 50));
  const quick = createFuse(); burn(quick, 1, () => 60); assert.deepEqual(burn(quick, 0.2, () => 49), [], 'a blink under the line says nothing');
  const fresh = createFuse(); assert.deepEqual(burn(fresh, GAME.armS - 0.5, () => 0), [], 'nothing burns before he has had time to get going');
  const next = createFuse(); burn(next, 1, () => 52); next.grace(GAME.graceS); assert.deepEqual(burn(next, GAME.graceS - 0.1, () => 52, 55), [], 'a new part begins with a breath');
});

test('a gate stands in the road ahead, first and always; through it the car is pushed and the fuse is whole', async () => {
  const seen = []; let push = 0, before = 0, bare = 0, all = 0;
  const r = await playMission(lab, row, { spot: 1, seed: 4, mph: 60, straight: true, seconds: 60, driver: bold({ mph: 60 }), each(m) {
    const { info } = m.run.state(), t = m.run.on()?.t ?? -1; if (!info || t < 0) return;
    all++; if (!m.hud.target) bare++;
    for (const g of info.list) if (!seen.includes(g.n)) { seen.push(g.n); assert.ok(Math.hypot(g.x - lab.car.x, g.z - lab.car.z) >= 100, 'it rises far ahead'); }
    if (info.gates > before) { before = info.gates; push = Math.max(push, 0); assert.equal(info.fuse, 1); }
    push = Math.max(push, lab.car.speed / MPH);
  } });
  assert.ok(r.log.length); assert.ok(seen.length >= 4 && before >= 3, `${before} of ${seen.length} gates`);
  assert.ok(push > 72 && push < GATES.toMph + 3, 'pushed to ' + push.toFixed(0) + ' mph'); assert.ok(bare / all < 0.2, 'no gate ahead for ' + Math.round((100 * bare) / all) + ' % of the time');
});

test('beside a gate is not through it, and a gate that lies behind goes', () => {
  const route = { at: (s, d = 0) => ({ x: d, z: -s, heading: 0 }), nearest: (x, z) => ({ s: -z, d: x, dist: Math.abs(x) }), lane: () => 2, length: 4000 };
  const car = { x: 2, z: 0, heading: 0, speed: 30 };
  const places = { ahead: () => ({ route, s0: -car.z }), spot: (needs, lead) => ({ x: 2, z: car.z - lead, heading: 0 }) };
  for (const [x, through] of [[2, true], [2 + GATES.half - 0.3, true], [2 + GATES.half + 0.6, false]]) {
    const gates = createGates({ places, ground: () => 0 }); let hits = 0; car.x = x; car.z = 0;
    for (let i = 0; i < 60 * 9; i++) { car.z -= car.speed * DT; if (gates.step(DT, car)) hits++; }
    assert.equal(hits > 0, through, x + ' m'); assert.ok(gates.list.every((g) => g.z < car.z + 40), 'none stays behind');
    assert.ok(gates.next()?.z < car.z);
  }
});

test('none stands right before a sharp corner, where its push would throw the car into the houses', () => {
  const street = (points) => makeRoute({ edges: [{ id: 'a', name: 'Main St', width: 20, lanes: 4, oneway: false, points }], districts: [] });
  const round = street([[0, 0], [0, -400], [250, -650], [500, -900]]); // (45 degrees, as South Van Ness Ave at Howard St)
  for (const [s, corner] of [[200, false], [240, false], [285, true], [390, true], [430, false], [600, false]]) assert.equal(cornerAfter(round, s), corner, 'at ' + s + ' m');
  // (the line of a wide street goes over to the middle of each crossing and back: that is no corner)
  const wide = street([[0, 0], [0, -385], [9, -400], [0, -415], [0, -900]]);
  for (const s of [200, 300, 370, 430]) assert.equal(cornerAfter(wide, s), false, 'before a crossing, at ' + s + ' m');
});

test('none stands where the corner of a house is in the straight way to it', () => {
  const bends = makeRoute({ edges: [{ id: 'a', name: 'Main St', width: 20, lanes: 4, oneway: true, points: [[0, 0], [0, -300], [24, -340], [24, -700]] }], districts: [] });
  const house = (x, z, r) => x - r < 10 && x + r > -20 && z - r < -332 && z + r > -345; // (beside the street, where it goes over to the right)
  assert.equal(wallBefore(bends, 390, house), true, 'just past the house'); assert.equal(wallBefore(bends, 260, house), false, 'before it');
  assert.equal(wallBefore(bends, 480, house), false, 'where the street is straight again'); assert.equal(wallBefore(bends, 390, () => false), false, 'and no house, no harm');
});

test('"Retry" begins with the part that was lost, and with its speed', async () => {
  const r = await playMission(lab, row, { spot: 0, seed: 1, mph: 80, straight: true, seconds: 100, stage: 2, retry: true, driver: bold({ mph: 80 }) });
  assert.ok(r.out?.won, 'won'); assert.ok(Math.abs(r.seconds - GAME.partS) < 1.5, r.seconds.toFixed(0) + ' s');
  assert.equal(r.log.filter((l) => l.type === 'goal').at(-1).text, `Stay above ${GAME.lines[2]}!`);
});

test('what it pays and says: short, and nobody is hurt', () => {
  assert.deepEqual([GAME.three, GAME.three - 1, GAME.two - 1].map((gates) => settle({ won: true, gates }).stars), [3, 2, 1]);
  assert.equal(settle({ won: true, gates: 0 }).cash, GAME.cash); assert.equal(settle({ won: true, gates: 99 }).cash, row.pay); assert.equal(clock(119.2), '2:00'); assert.equal(clock(61), '1:01');
  for (const out of [settle({ won: true, gates: 12 }), settle({ won: true, gates: 1 }), settle({ won: false, gates: 0 }), settle({ won: false, gates: 5 })]) {
    assert.ok(out.title.length <= LIMITS.title, out.title); for (const line of out.lines) assert.ok(line.length <= LIMITS.line, line);
    assert.doesNotMatch([out.title, ...out.lines].join(' '), /kill|die|dead|blood|hurt/i);
  }
});
