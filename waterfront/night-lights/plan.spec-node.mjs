// node --test waterfront/night-lights/plan.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lampProps } from '../../src/sim/props.ts';
import { nodeClearance } from '../../src/render/roads.ts';
import { FLOODLIT, LAMP_CELL, SPACING, cellKey, lampList, lampPlan, nightLevel } from './plan.mjs';

const roads = {
  nodes: [{ id: 'a', x: 0, z: 0, y: 10 }, { id: 'b', x: 0, z: -360, y: 46 }, { id: 'c', x: 100, z: 0, y: 0 }],
  edges: [
    { id: 'e1', a: 'a', b: 'b', kind: 'residential', widthM: 10, points: [[0, 0], [0, -360]] },
    { id: 'e2', a: 'a', b: 'c', kind: 'freeway', widthM: 20, points: [[0, 0], [100, 0]] },
  ],
};

test('the lamps are the sim\'s lamp props: the same posts, on lit streets only, alternate sides at the curb', () => {
  const lamps = lampPlan(roads), props = lampProps(roads.edges, nodeClearance(roads));
  assert.deepEqual(lamps.map((l) => `lamp:${roads.edges[l.edge].id}:${l.i}`), props.map((p) => p.id));
  lamps.forEach((l, k) => assert.ok(Math.hypot(l.x - props[k].x, l.z - props[k].z) < 0.01));
  assert.ok(lamps.length > 8 && lamps.every((l) => l.edge === 0 && Math.abs(l.x) === 5.7));
  for (let i = 1; i < lamps.length; i++) {
    assert.equal(Math.sign(lamps[i].x), -Math.sign(lamps[i - 1].x));
    const gap = lamps[i - 1].z - lamps[i].z;
    assert.ok(gap >= SPACING && gap < SPACING * 1.2, 'gap ' + gap);
  }
  assert.equal(lampPlan(roads), lamps, 'one list for every reader');
});

test('a lamp takes the street height from its end nodes, with the grade along the street', () => {
  const [first] = lampPlan(roads);
  assert.ok(Math.abs(first.y - (10 + 36 * -first.z / 360)) < 0.01);
  assert.ok(Math.abs(first.gz - -0.1) < 1e-4 && first.gx === 0);
  assert.equal(first.cell, cellKey(first.x, first.z));
});

test('the whole city plan stays within budget and every lamp has a finite height', () => {
  const sf = JSON.parse(readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url)));
  const lamps = lampPlan(sf);
  assert.ok(lamps.length > 30000 && lamps.length < 70000, `${lamps.length} lamps`);
  assert.ok(lamps.every((l) => Number.isFinite(l.y)));
  const cells = new Set(lamps.map((l) => l.cell));
  assert.ok(cells.size < 1200);
  // each lamp lies in the cell it names (positions are rounded to the centimetre)
  for (const l of lamps) {
    const [cx, cz] = l.cell.split(',').map(Number);
    assert.ok(l.x >= cx * LAMP_CELL - 0.01 && l.x <= (cx + 1) * LAMP_CELL + 0.01 && l.z >= cz * LAMP_CELL - 0.01 && l.z <= (cz + 1) * LAMP_CELL + 0.01, `${l.x},${l.z} in ${l.cell}`);
  }
  assert.equal(cellKey(LAMP_CELL - 1, -1), '0,-1');
});

test('a lamp becomes an object when somebody asks for it, and stays that object', () => {
  const list = lampList(structuredClone(roads)), l = list.at(3);
  assert.equal(list.at(3), l);
  assert.equal(list.known(3), l);
  assert.equal(list.known(4), undefined, 'nobody asked for this one');
  assert.deepEqual([...list.made()], [l]);
  assert.deepEqual([list.x(3), list.y(3), list.z(3), list.edge(3)], [l.x, l.y, l.z, l.edge]);
  l.post = false;
  assert.equal(list.all()[3], l);
  assert.equal(list.get(l.cell).find((o) => o.n === 3).post, false);
  assert.equal(list.get('99,99'), undefined);
  assert.deepEqual({ ...list.read(4, {}) }, { ...list.at(4) });
});

test('every lamp of the city is found from a point beside it, in the order of the list', () => {
  const sf = JSON.parse(readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url))), list = lampList(sf);
  let cells = 0;
  for (let c = 0; c < list.cells.length; c++) cells += list.inCell(c).length;
  assert.equal(cells, list.count);
  for (let n = 0; n < list.count; n += 7) {
    const x = list.x(n) + (n % 60) - 30, z = list.z(n) - (n % 50) + 25, near = [...list.around(x, z, 40)];
    assert.ok(near.includes(n), 'lamp ' + n);
    assert.ok(near.every((m) => Math.abs(list.x(m) - x) <= 104 && Math.abs(list.z(m) - z) <= 104));
  }
  assert.deepEqual([...list.around(90000, 90000, 200)], []);
});

test('night level: off by day and in clear morning, low in fog, most of the way at dusk, full at night', () => {
  assert.equal(nightLevel(0.04), 0);
  assert.equal(nightLevel(0.08), 0);
  assert.ok(nightLevel(0.6) > 0 && nightLevel(0.6) < 0.2);
  assert.ok(nightLevel(0.86) > 0.7);
  assert.equal(nightLevel(1), 1);
  assert.equal(nightLevel(NaN), 0);
});

test('every floodlit landmark names meshes that exist in the models the game draws', () => {
  const nodes = (file) => {
    const b = readFileSync(new URL('../../public/models/' + file, import.meta.url));
    const j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString());
    return new Set(j.nodes.map((n) => n.name));
  };
  const files = { coit_tower: 'coit-telegraph-hill.glb', ferry_building: 'ferry-building.glb',
    palace_of_fine_arts: 'palace-of-fine-arts.glb', golden_gate_bridge: 'golden-gate-span.glb', bay_bridge_west: 'bay-bridge-west.glb' };
  for (const spec of FLOODLIT) {
    const list = [files[spec.root]].flat(), sets = list.map(nodes);
    for (const names of sets) assert.ok(names.has(spec.root), spec.id + ' root');
    // every model the game may draw for this landmark has at least one of the named meshes
    for (const m of spec.meshes) assert.ok(sets.some((names) => names.has(m)), `${spec.id}: ${m}`);
    assert.match(spec.color, /^#[0-9a-f]{6}$/);
  }
  // City Hall lights itself (light_tower_flood materials): it must not get a second wash
  assert.ok(!FLOODLIT.some((s) => s.root === 'city_hall'));
  assert.ok([...nodes('city-hall.glb')].some((n) => /^light_tower_flood/.test(n)));
});

test('ferry-bridge-look: the Ferry tower is lit stage by stage, the Bay Bridge cables and towers do not blow out', () => {
  const tower = FLOODLIT.find((s) => s.id === 'ferry-tower');
  assert.ok(tower.strength <= 0.6, 'tower strength ' + tower.strength);
  assert.ok(Array.isArray(tower.bands) && tower.bands.length >= 5 && tower.bands.length <= 8);
  assert.equal(tower.bands[0], 0);
  for (let i = 1; i < tower.bands.length; i++) assert.ok(tower.bands[i] > tower.bands[i - 1]);
  // the tower mesh runs 18 m to 75.4 m above the ground: every ledge inside it
  assert.ok(tower.bands.at(-1) < 75.4 - 18);
  assert.ok(tower.bandLow > 0.2 && tower.bandLow < 0.8 && tower.bandLength > 1);
  const cables = FLOODLIT.find((s) => s.id === 'bay-lights'), towers = FLOODLIT.find((s) => s.id === 'bay-bridge-towers');
  assert.ok(cables.strength <= 2 && cables.sparkle && cables.points, 'cables ' + cables.strength);
  assert.ok(towers.strength <= 0.05, 'towers ' + towers.strength);
});

test('a flood with a dusk share is turned down while the sky is light and is full at night (retakes-v1)', async () => {
  const { duskShare } = await import('./plan.mjs');
  assert.equal(duskShare(0.86), 0);   // dusk (the weather's night value): the share applies in full
  assert.equal(duskShare(1), 1);      // night: the flood as before
  assert.equal(duskShare(0.98), 1);
  assert.ok(duskShare(0.93) > 0.4 && duskShare(0.93) < 0.6);
  assert.equal(duskShare(undefined), 0);
  const tower = FLOODLIT.find((f) => f.id === 'ferry-tower'), front = FLOODLIT.find((f) => f.id === 'ferry-front');
  // (dusk-tower) near the tower the dusk share lights the stone (0.09 read charcoal from the plaza); through the lit dusk
  // haze (S28, 650 m off) it stays at most a quarter (the trailer's clipped tower)
  assert.ok(tower.dusk >= 0.3 && tower.dusk <= 0.6, 'the tower flood at dusk near: lit, not its night strength');
  assert.ok(tower.duskFar > 0.05 && tower.duskFar <= 0.25, 'the tower flood at dusk through haze: a quarter of its night strength at most');
  assert.ok(front.dusk <= 0.7);
  assert.equal(tower.strength, 0.52);  // night look of ferry-bridge-look kept
  // the Golden Gate towers (bridge-look): a fifth at dusk, so the paint keeps its colour under a light sky
  for (const f of FLOODLIT) if (f.id.startsWith('golden-gate-')) assert.ok(f.dusk > 0.1 && f.dusk <= 0.3 && f.crown < f.foot, f.id);
  // every other flood has no dusk share: it is unchanged
  for (const f of FLOODLIT) if (!/^(ferry|golden-gate)-/.test(f.id)) assert.equal(f.dusk, undefined, f.id);
});

test('the dusk share goes from near to far with the haze on the way, and keeps the S28 share (dusk-tower)', async () => {
  const { duskFloodShare, DUSK_HAZE } = await import('./plan.mjs');
  const tower = FLOODLIT.find((f) => f.id === 'ferry-tower'), front = FLOODLIT.find((f) => f.id === 'ferry-front');
  assert.equal(duskFloodShare(tower, 0.02), tower.dusk);   // the plaza, 60 m off (fog amount 0.02)
  assert.equal(duskFloodShare(tower, 0.04), tower.dusk);   // the review front camera, 128 m off (0.04)
  assert.equal(duskFloodShare(tower, 0.3), tower.duskFar); // S28 near, 650 m off (0.30)
  assert.equal(duskFloodShare(tower, 0.34), tower.duskFar); // S28 front85, 720 m off (0.34)
  const mid = duskFloodShare(tower, (DUSK_HAZE[0] + DUSK_HAZE[1]) / 2);
  assert.ok(mid < tower.dusk && mid > tower.duskFar);
  // a flood with no duskFar keeps one share at every distance; a flood with no dusk keeps its full strength
  assert.equal(duskFloodShare(front, 0.3), front.dusk);
  assert.equal(duskFloodShare(FLOODLIT.find((f) => f.id === 'coit-tower'), 0.3), 1);
});
