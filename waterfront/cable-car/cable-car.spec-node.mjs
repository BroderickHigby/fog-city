import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import roads from '../../public/tiles/sf/roads.json' with { type: 'json' };
import * as site from '../hyde-pier/turnaround-site.mjs';
import { buildCableRoute, poseAt, nearestS, CABLE_SPEED, NODES } from './route.mjs';
import { initialCableState, stepCableCars, spacings, cablePose, tableHeadings, carAt, SERVICE } from './service.mjs';

// A smooth stand-in for the drawn ground: inverse-distance heights of the nearest road nodes.
const grid = new Map();
for (const n of roads.nodes) { const k = Math.floor(n.x / 50) + ',' + Math.floor(n.z / 50); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(n); }
function ground(x, z) {
  let w = 0, h = 0;
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const n of grid.get((Math.floor(x / 50) + i) + ',' + (Math.floor(z / 50) + j)) ?? []) {
    const d = Math.hypot(n.x - x, n.z - z) + 1, k = 1 / d ** 3; w += k; h += n.y * k;
  }
  return w ? h / w : 0;
}
const route = buildCableRoute(roads, ground, site);
const DT = 1 / 60;
const node = new Map(roads.nodes.map((n) => [n.id, n]));

test('the line follows Powell, Jackson, Hyde and back by Hyde, Washington and Powell', () => {
  assert.ok(route.outbound > 3200 && route.outbound < 3600, 'outbound about 3.4 km: ' + route.outbound);
  assert.ok(route.length - route.outbound > 3200 && route.length - route.outbound < 3700);
  // The path passes over each corner node on the way out and the way back.
  const near = (id, from, to) => {
    const n = node.get(id);
    let best = Infinity;
    for (let i = 0; i < route.path.count; i++) if (route.path.s[i] >= from && route.path.s[i] <= to) best = Math.min(best, Math.hypot(route.path.xs[i] - n.x, route.path.zs[i] - n.z));
    return best;
  };
  assert.ok(near(NODES.powellJackson, 0, route.outbound) < 8);
  assert.ok(near(NODES.hydeJackson, 0, route.outbound) < 8);
  assert.ok(near(NODES.hydeWashington, route.outbound, route.length) < 8);
  assert.ok(near(NODES.powellWashington, route.outbound, route.length) < 8);
  assert.ok(near(NODES.hydeWashington, 0, route.outbound) > 60, 'outbound never uses Washington');
  assert.ok(near(NODES.powellJackson, route.outbound, route.length) > 60, 'inbound never uses Jackson');
  // Past the top of the crooked block of Lombard St, both ways.
  const lombard = route.stops.filter((s) => s.cross === 'Lombard St' && s.street === 'Hyde St');
  assert.equal(lombard.length, 2);
  // Curves no tighter than a 9 m radius away from the tables; no gaps in the path.
  for (let s = 12; s < route.length - 12; s += 1) {
    if (Math.abs(s - route.outbound) < 12) continue;
    const a = poseAt(route, s), b = poseAt(route, s + 1);
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 1.05);
    const turn = Math.abs(Math.atan2(Math.sin(b.heading - a.heading), Math.cos(b.heading - a.heading)));
    assert.ok(turn < 1 / 8.5, 'curve at ' + s + ': ' + turn);
  }
  // Both tables at the ends of the line.
  const hyde = route.tables.find((t) => t.id === 'hyde');
  assert.deepEqual([hyde.x, hyde.z], site.turntable);
  assert.ok(nearestS(route, hyde.x, hyde.z).d < 0.5);
});

test('two tracks on Powell and Hyde, one each on Jackson and Washington', () => {
  const P = route.path, outEnd = P.s.findIndex((v) => v >= route.outbound);
  const gapTo = (s) => {
    const p = poseAt(route, s);
    let best = Infinity;
    for (let i = outEnd + 1; i < P.count; i++) best = Math.min(best, Math.hypot(P.xs[i] - p.x, P.zs[i] - p.z));
    return best;
  };
  for (const [street, cross] of [['Hyde St', 'Union St'], ['Hyde St', 'Chestnut St'], ['Powell St', 'Sutter St'], ['Powell St', 'California St']]) {
    const stop = route.stops.find((s) => s.street === street && s.cross === cross && s.s < route.outbound);
    const d = gapTo(stop.s - 5);
    assert.ok(d > 3.2 && d < 3.8, street + ' at ' + cross + ': ' + d);
  }
  // Jackson (outbound) and Washington (inbound) are a block apart.
  const jackson = route.stops.find((s) => s.street === 'Jackson St' && s.cross === 'Jones St');
  assert.ok(gapTo(jackson.s) > 80);
});

test('cars keep their spacing, stop at corners and for signals, and run at cable speed', () => {
  let state = initialCableState(route, { cars: 6 });
  const minute = 3600;
  let minGap = Infinity, maxV = 0, dwells = 0, turns = 0;
  // A signal at Powell & California that is red for 30 s of every 60 s.
  const red = route.signals.find((s) => s.node === 'n25002000');
  assert.ok(red, 'Powell & California has a stop line');
  const aspect = (n) => (n === red.node ? (Math.floor(state.tick / minute * 60) % 60 < 30 ? 'red' : 'green') : null);
  const sawRedHold = new Set();
  for (let t = 0; t < 10 * minute; t++) {
    const before = state;
    state = stepCableCars(route, state, { dt: DT, aspect });
    for (const g of spacings(route, state)) minGap = Math.min(minGap, g);
    for (const c of state.cars) {
      maxV = Math.max(maxV, c.v);
      const b = before.cars.find((k) => k.id === c.id);
      if (c.mode === 'dwell' && b.mode !== 'dwell') dwells++;
      if (c.mode === 'table' && b.mode !== 'table') turns++;
      if (c.hold === 'signal' && Math.abs(c.s - red.s) < 1) sawRedHold.add(c.id);
      // No car moves faster than the cable or jumps.
      if (c.mode === 'run' && b.mode === 'run') assert.ok(Math.abs(c.s - b.s) <= CABLE_SPEED * DT + 1e-9);
    }
  }
  assert.ok(minGap >= SERVICE.gap - 1e-6, 'min gap ' + minGap);
  assert.ok(maxV <= CABLE_SPEED + 1e-9 && maxV > CABLE_SPEED - 0.01);
  assert.ok(dwells > 40, 'corner stops ' + dwells);
  assert.ok(turns >= 2, 'turntable arrivals ' + turns);
  assert.ok(sawRedHold.size >= 1, 'a car held at the red signal');
  assert.ok(state.holds.signal > 0);
  // Ten minutes later the spacing is still within 40 % of even.
  const even = route.length / 6;
  for (const g of spacings(route, state)) assert.ok(g > even * 0.6 && g < even * 1.4, 'spacing ' + g);
});

test('the turntable turns a car through a half turn, then it leaves on the other track', () => {
  const headings = tableHeadings(route);
  let state = { tick: 0, cars: [carAt(route, 1, route.outbound)], holds: { signal: 0, car: 0, zone: 0, obstacle: 0 } };
  assert.equal(state.cars[0].mode, 'table');
  const phases = [], start = cablePose(route, state.cars[0], headings).heading;
  let mid = null;
  for (let t = 0; t < 60 * 60 && state.cars[0].mode === 'table'; t++) {
    state = stepCableCars(route, state, { dt: DT });
    const c = state.cars[0];
    if (c.mode === 'table' && phases.at(-1) !== c.table.phase) phases.push(c.table.phase);
    if (c.mode === 'table' && c.table.phase === 'turn' && c.table.turn > 0.5 && !mid) mid = cablePose(route, c, headings);
  }
  assert.deepEqual(phases, ['settle', 'turn', 'board']);
  const c = state.cars[0];
  assert.equal(c.mode, 'run');
  assert.ok(c.s > route.outbound && c.s < route.outbound + 1);
  const end = poseAt(route, c.s + 2).heading;
  const turned = Math.abs(Math.atan2(Math.sin(end - start), Math.cos(end - start)));
  assert.ok(turned > 2.6, 'about a half turn: ' + turned);
  assert.ok(mid && Math.hypot(mid.x - site.turntable[0], mid.z - site.turntable[1]) < 0.01, 'turns in place');
});

test('a car stops short of a person or a vehicle on its rails and of the car ahead', () => {
  const s0 = route.stops[3].s + 20;
  const p = poseAt(route, s0 + 25);
  let state = { tick: 0, cars: [carAt(route, 1, s0)], holds: { signal: 0, car: 0, zone: 0, obstacle: 0 } };
  for (let t = 0; t < 40 * 60; t++) state = stepCableCars(route, state, { dt: DT, people: [{ x: p.x, z: p.z }] });
  const front = state.cars[0].s + SERVICE.halfLength;
  assert.ok(front < s0 + 25 - 1.5, 'front stays clear: ' + (s0 + 25 - front));
  assert.equal(state.cars[0].hold, 'obstacle');
  // The player at the grip cannot drive into the car ahead.
  state = { tick: 0, cars: [carAt(route, 1, s0), { ...carAt(route, 2, s0 + 20), v: 0 }], holds: { signal: 0, car: 0, zone: 0, obstacle: 0 } };
  state.cars[1].mode = 'dwell'; state.cars[1].t = 1e9; state.cars[1].served = 99;
  for (let t = 0; t < 30 * 60; t++) state = stepCableCars(route, state, { dt: DT, driven: { id: 1, grip: true, brake: false } });
  assert.ok(state.cars[1].s - state.cars[0].s >= SERVICE.gap - 1e-6);
});

test('over ten minutes of game time with the real signal phases, the cars keep their spacing and stop at red', async () => {
  const { buildRoadGraph } = await import('../../src/sim/roads.ts');
  const { buildTrafficSignals, signalAspect } = await import('../../src/sim/traffic-signals.ts');
  const { default: signals } = await import('../../public/tiles/sf/signals.json', { with: { type: 'json' } });
  const controls = buildTrafficSignals(buildRoadGraph(roads), signals);
  const signalled = route.signals.filter((s) => controls.get(s.node)?.approaches.has(s.edge));
  assert.ok(signalled.length >= 6, 'signal stop lines on the line: ' + signalled.length);
  let state = initialCableState(route, { cars: 6 }), tick = 0, minGap = Infinity;
  const redStops = new Set();
  const aspect = (node, edge) => signalAspect(controls, node, edge, tick);
  for (; tick < 10 * 60 * 60; tick++) {
    state = stepCableCars(route, state, { dt: DT, aspect });
    for (const g of spacings(route, state)) minGap = Math.min(minGap, g);
    for (const c of state.cars) if (c.hold === 'signal' && c.v < 0.05) {
      const sg = signalled.find((s) => Math.abs(s.s - c.s) < 1.5);
      if (sg) { assert.equal(aspect(sg.node, sg.edge) === 'green', false); redStops.add(sg.node); }
    }
  }
  assert.ok(minGap >= SERVICE.gap - 1e-6, 'min gap ' + minGap);
  assert.ok(redStops.size >= 2, 'held at red at ' + redStops.size + ' signals');
  assert.ok(state.holds.signal > 0);
  const even = route.length / 6;
  for (const g of spacings(route, state)) assert.ok(g > even * 0.5 && g < even * 1.5, 'spacing ' + g);
  console.log('# ten minutes: min gap', minGap.toFixed(1), 'signals held at', redStops.size, 'spacing', spacings(route, state).map((g) => g.toFixed(0)).join(' '), 'holds', JSON.stringify(state.holds));
});

test('F, W, S and H on a cable car say what they do; sounds are silent beyond earshot', async () => {
  const { promptFor, TAKE_SPEED } = await import('../any-car/rules.mjs');
  const { bellDistance, earshotGain, EARSHOT } = await import('./audio-rules.mjs');
  // aboard, the bells of the cable cars are at hand; a streetcar's bell on Market Street stays as far away as it is
  assert.deepEqual([bellDistance({}, 900, true), bellDistance({ streetcar: true }, 900, true), bellDistance({}, 900, false), bellDistance({ player: true }, 40, false), bellDistance({}, 3, true)], [6, 900, 900, 6, 3]);
  assert.match(readFileSync(new URL('../streetcar/index.js', import.meta.url), 'utf8'), /return \{ kind: 'bell', streetcar: true,/);
  assert.deepEqual(promptFor({ onFoot: true, target: { kind: 'cable' } }), { label: 'F · Hop on the cable car', action: 'board' });
  assert.equal(promptFor({ onFoot: false, vehicle: 'cable', speed: TAKE_SPEED - 0.1 }).action, 'leave');
  assert.equal(promptFor({ onFoot: false, vehicle: 'cable', speed: CABLE_SPEED }).action, null);
  assert.match(promptFor({ onFoot: false, vehicle: 'cable', speed: CABLE_SPEED }).label, /W takes the grip/);
  assert.match(promptFor({ onFoot: false, vehicle: 'grip', speed: 0 }).label, /F · Step off · W grip · S brake · H bell/);
  for (const kind of Object.keys(EARSHOT)) {
    assert.equal(earshotGain(kind, 0), 1);
    assert.equal(earshotGain(kind, EARSHOT[kind]), 0);
    assert.equal(earshotGain(kind, EARSHOT[kind] + 500), 0);
    assert.equal(earshotGain(kind, Infinity), 0);
    assert.ok(earshotGain(kind, EARSHOT[kind] / 2) > 0 && earshotGain(kind, EARSHOT[kind] / 2) < 1);
  }
});

test('the view instances six cars within the triangle budgets and lets a walker board a stopped car', async () => {
  const T = await import('three');
  const { createCablecars } = await import('./index.js');
  const scene = new T.Scene();
  const cable = createCablecars(scene, { roads, ground, site, quality: 'high', start: '3536,hyde:0.4,5200,6100,1000,2200' });
  const info = cable.info();
  assert.equal(info.cars.length, 6);
  assert.ok(info.carTriangles < 40000 && info.farTriangles < 4000, JSON.stringify([info.carTriangles, info.farTriangles]));
  // Car 1 stands at the North Point stop; a walker beside its running board can board it.
  for (let t = 0; t < 60 * 60 && cable.pose(1).mode !== 'dwell'; t++) cable.update({ dt: DT });
  const p = cable.pose(1);
  assert.ok(p.v < 2);
  const at = { x: p.x - p.tz * 2.3, z: p.z + p.tx * 2.3 };
  const b = cable.boardable(at, 2.5, 2);
  assert.ok(b && b.id === 1 && b.d < 1.2, JSON.stringify(b));
  // A car mid-turn on a table cannot be boarded.
  const h = cable.pose(2);
  assert.equal(cable.boardable({ x: h.x + 3, z: h.z }, 2.5, 2)?.id === 2, false);
  cable.view({ x: p.x, z: p.z }, 1 / 60, { id: 1, grip: false, figure: true });
  const near = cable.info();
  assert.ok(near.near >= 1 && near.people > 8);
  assert.ok(cable.nearby({ x: p.x, z: p.z }).length >= 4);
  cable.ring(1);
  assert.ok(cable.events().some((e) => e.kind === 'bell' && e.id === 1));
});

test('the track band lies face up on the street, one band a track, with fewer triangles than separate strips', async () => {
  const { trackBand, trackBandMaterial, BAND_M } = await import('./track.mjs');
  const n = 50, P = { xs: Array.from({ length: n }, (_, i) => i), zs: Array(n).fill(0), s: Array.from({ length: n }, (_, i) => i) };
  const g = trackBand(P, [[0, 19], [20, n - 1]], (x) => 5 + x * 0.1), at = g.getAttribute('position'), index = g.index;
  assert.equal(index.count / 3, (19 + 29) * 8);
  for (let t = 0; t < index.count; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => index.getX(t + k));
    const ny = (at.getZ(b) - at.getZ(a)) * (at.getX(c) - at.getX(a)) - (at.getX(b) - at.getX(a)) * (at.getZ(c) - at.getZ(a));
    assert.ok(ny > 0, 'triangle ' + t / 3 + ' faces up');
  }
  assert.ok(Math.abs(at.getZ(0)) - BAND_M < 1e-5 && Math.abs(at.getY(5) - 5.1) < 1e-5);
  const { ShaderLib } = await import('three'), shader = { ...ShaderLib.standard, uniforms: {} };
  trackBandMaterial().onBeforeCompile(shader);
  for (const token of ['vAcross = across', 'ccWorn', 'metalnessFactor = 0.6']) assert.ok(shader.vertexShader.includes(token) || shader.fragmentShader.includes(token), token);
});
