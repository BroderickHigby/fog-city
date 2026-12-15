// node --test waterfront/night-lights/plan.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FLOODLIT, LAMP_CELL, SPACING, cellKey, lampPlan, nightLevel } from './plan.mjs';

const roads = {
  nodes: [{ id: 'a', x: 0, z: 0, y: 10 }, { id: 'b', x: 0, z: -360, y: 46 }, { id: 'c', x: 100, z: 0, y: 0 }],
  edges: [
    { id: 'e1', a: 'a', b: 'b', kind: 'residential', widthM: 10, points: [[0, 0], [0, -360]] },
    { id: 'e2', a: 'a', b: 'c', kind: 'freeway', widthM: 20, points: [[0, 0], [100, 0]] },
  ],
};

test('lamps run along lit streets only, one every SPACING metres, alternate sides at the kerb', () => {
  const lamps = lampPlan(roads);
  assert.equal(lamps.length, Math.floor((360 - SPACING / 2) / SPACING) + 1);
  for (const l of lamps) assert.equal(Math.abs(l.x), 5.6);
  for (let i = 1; i < lamps.length; i++) {
    assert.equal(Math.sign(lamps[i].x), -Math.sign(lamps[i - 1].x));
    assert.ok(Math.abs(lamps[i].z - lamps[i - 1].z - -SPACING) < 1e-6);
  }
});

test('a lamp takes the street height from its end nodes, with the grade along the street', () => {
  const [first] = lampPlan(roads);
  assert.ok(Math.abs(first.y - (10 + 36 * (SPACING / 2) / 360)) < 0.01);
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

test('lamp sources (dusk-lamps-windows): one kind a street, shares as planned, each colour at the old head level', async () => {
  const { LAMP_SOURCES, lampSource, sourceColors, hexLinear, luminance, HEAD_COLOR } = await import('./plan.mjs');
  assert.ok(Math.abs(LAMP_SOURCES.reduce((n, s) => n + s.share, 0) - 1) < 1e-9);
  for (const s of LAMP_SOURCES) assert.match(s.color, /^#[0-9a-f]{6}$/);
  // a street's lamps share their kind, and the kind is stable
  const lamps = lampPlan(roads);
  assert.ok(lamps.every((l) => l.source === lampSource('e1')));
  assert.equal(lampSource('e1'), lampSource('e1'));
  // across the city's streets the kinds come in about the planned shares
  const sf = JSON.parse(readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url)));
  const counts = LAMP_SOURCES.map(() => 0);
  for (const e of sf.edges) counts[lampSource(e.id)]++;
  counts.forEach((n, i) => assert.ok(Math.abs(n / sf.edges.length - LAMP_SOURCES[i].share) < 0.03, `${LAMP_SOURCES[i].id}: ${n}`));
  // the side pattern does not follow the source (they come from different bits)
  const city = lampPlan(sf);
  assert.ok(city.every((l) => Number.isInteger(l.source) && l.source >= 0 && l.source < LAMP_SOURCES.length));
  // only the hue differs: every source keeps the old head's luminance; 3000 K is warmer than 4000 K, sodium the warmest
  const cols = sourceColors();
  const level = luminance(hexLinear(HEAD_COLOR));
  for (const c of cols) assert.ok(Math.abs(luminance(c) - level) < 1e-6 && c.every((v) => Number.isFinite(v) && v >= 0));
  const warmth = (c) => c[2] / c[0];
  const [led3, led4, sodium] = LAMP_SOURCES.map((s) => cols[LAMP_SOURCES.indexOf(s)]);
  assert.ok(warmth(sodium) < warmth(led3) && warmth(led3) < warmth(led4));
  assert.ok(warmth(led4) < warmth(hexLinear('#ffffff')));
});

test('far lamp heads (dusk-lamps-windows): a hot core in a soft halo that never reaches the sprite edge', async () => {
  const { headGlow, HEAD_HALO } = await import('./plan.mjs');
  // the core keeps the old head's level at its centre (1.3 near, before fog)
  const near = headGlow(0, 1, 300, 0);
  assert.ok(Math.abs(near.core - 1.25 * 1.3 * 1) < 0.2);
  // nothing at or past the sprite edge: no disc, no square in the corners
  for (const ratio of [1, 2, 5]) for (const q of [1, 1.4, 2]) {
    const g = headGlow(q, ratio, 600, 0.0003);
    assert.ok(g.core < 1e-6 && g.halo < 1e-6, `edge q ${q} ratio ${ratio}`);
  }
  // in a sprite wider than the core, the core keeps its pixel size: half way out it is gone, the halo is not
  const mid = headGlow(0.25, 4, 600, 0.0003);
  assert.ok(mid.core < 0.001 && mid.halo > 0.01, JSON.stringify(mid));
  // the halo is always fainter than the core it surrounds
  for (const fog of [0, 0.0003, 0.0072]) for (const d of [200, 600, 2000]) {
    const g = headGlow(0, 1, d, fog);
    assert.ok(g.halo < g.core, `${fog} ${d}`);
  }
  // in clear air only the eye's glare; damp dusk air adds scattered light; thick fog takes the far lamp away again
  const clear = headGlow(0.05, 4, 1500, 0).halo, dusk = headGlow(0.05, 4, 1500, 0.0003).halo;
  assert.ok(dusk > clear * 1.1, `dusk ${dusk} clear ${clear}`);
  assert.ok(headGlow(0.05, 4, 140, 0.0072).halo > headGlow(0.05, 4, 140, 0.0003).halo, 'fog: a near lamp glows more');
  assert.ok(headGlow(0.05, 4, 1500, 0.0072).halo < headGlow(0.05, 4, 140, 0.0072).halo, 'fog: a far lamp is swallowed');
  // the halo is a small fixed angle, and its sprite has a size cap safe on every GPU
  assert.ok(HEAD_HALO.angle > 0.002 && HEAD_HALO.angle < 0.02 && HEAD_HALO.maxPx <= 64);
  for (const [, v] of Object.entries(headGlow(0.3, 3, 800, 0.0003))) assert.ok(Number.isFinite(v) && v >= 0);
});

test('far lamp heads: one draw, a source per head, and the cinema level still finds its strength uniform', async () => {
  const { headMaterial } = await import('./index.js');
  const { HEAD_HALO } = await import('./plan.mjs');
  const shared = { level: { value: 1 }, dark: { value: 1 }, fog: { value: 0 }, pixelScale: { value: 600 } };
  const m = headMaterial(shared);
  assert.equal(m.name, 'night-street-heads');
  assert.ok(m.uniforms.uColor.value.isColor, 'cinema-lights.js scales uColor');
  assert.equal(m.uniforms.uColors.value.length, 3);
  assert.match(m.vertexShader, /attribute float source;/);
  assert.match(m.vertexShader, new RegExp(`min\\(2\\.0 \\* uHalo\\.x \\* uScale \\* \\(1\\.0 - 0\\.5 \\* vFar\\), ${HEAD_HALO.maxPx}\\.0\\)`));
  assert.doesNotMatch(m.fragmentShader, /discard/);
  // still additive, no depth write, fog done in the shader (as before)
  assert.equal(m.depthWrite, false);
  assert.equal(m.fog, false);
});
