// Signal phases at junctions where a street bends (intersections.mjs PHASE_BY_STREET): one phase for each
// street, so a plain crossing never waits through four phases (playthrough hotspot-east, 2026-12-14).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { prepareWorld, prepareStreetDetail } from './world.mjs';
import { makeIntersections, phaseByStreet, PHASE_BY_STREET } from './intersections.mjs';
import { secondsToGreen, SIGNAL_SLOT_S, SIGNAL_YELLOW_S, SIGNAL_ALL_RED_S } from '../src/sim/traffic-signals.ts';
import { TICK_HZ } from '../src/sim/contract.ts';

const read = (f) => fs.readFileSync(new URL('../public/tiles/sf/' + f, import.meta.url));
const file = (n) => JSON.parse(read(n + '.json'));
const { roads } = prepareWorld(read('world.colliders.bin'), file('roads'), file('boundary'));
const { furniture, markings } = prepareStreetDetail({ furniture: file('street-furniture'), markings: file('street-markings'), signs: file('street-signs') });
const { controls } = makeIntersections(roads, file('signals'), markings, furniture);
const edges = new Map(roads.edges.map((e) => [e.id, e]));

test('Channel St / 3rd St has one phase for each street, and no red longer than the other phase', () => {
  const c = controls.get('n34155000');
  assert(c, 'the junction has a signal');
  assert.equal(c.groupCount, 2);
  const groupOf = (name) => new Set([...c.approaches].filter(([id]) => edges.get(id).name === name).map(([, g]) => g));
  assert.equal(groupOf('3rd St').size, 1, '3rd St: one phase for both approaches');
  assert.equal(groupOf('Channel St').size, 1, 'Channel St: one phase for both approaches');
  assert.notDeepEqual([...groupOf('3rd St')], [...groupOf('Channel St')]);
  // (every approach, every second of a cycle: the longest wait for green)
  let longest = 0;
  for (const id of c.approaches.keys()) for (let t = 0; t < 200 * TICK_HZ; t += TICK_HZ) longest = Math.max(longest, secondsToGreen(controls, c.node, id, t));
  assert(longest <= SIGNAL_SLOT_S + SIGNAL_YELLOW_S + SIGNAL_ALL_RED_S, `the longest red is ${longest} s`);
});

test('the junctions that had 4 or 5 phases have one phase for each street, and each street one phase', () => {
  assert.equal(PHASE_BY_STREET.length, 9);
  for (const node of PHASE_BY_STREET) {
    const c = controls.get(node);
    assert(c, node + ' has a signal');
    const byName = new Map();
    for (const [id, g] of c.approaches) { const name = edges.get(id).name; if (!byName.has(name)) byName.set(name, new Set()); byName.get(name).add(g); }
    for (const [name, groups] of byName) assert.equal(groups.size, 1, `${node}: ${name} has ${groups.size} phases`);
    assert.equal(c.groupCount, byName.size, `${node}: one phase for each of ${[...byName.keys()].join(', ')}`);
    assert.equal(new Set([...byName.values()].map((g) => [...g][0])).size, byName.size, `${node}: two streets share a phase`);
  }
});

test('phaseByStreet keeps the order of the phases and joins only approaches of one street', () => {
  const e = new Map([['a', { name: 'A St' }], ['b', { name: 'B St' }], ['c', { name: 'A St' }], ['d', { name: 'B St' }]]);
  const out = phaseByStreet({ node: 'n', groupCount: 4, approaches: new Map([['a', 0], ['b', 1], ['c', 2], ['d', 3]]) }, e);
  assert.equal(out.groupCount, 2);
  assert.deepEqual([...out.approaches], [['a', 0], ['b', 1], ['c', 0], ['d', 1]]);
});
