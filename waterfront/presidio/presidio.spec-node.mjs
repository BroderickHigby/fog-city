// node --test waterfront/presidio/presidio.spec-node.mjs
// The Mason St correction at the Presidio Marina Gate: one sourced line for the road graph, the
// drawn pavement, the junction detail and static collision, checked on the shipped SF files.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { toLocal } from '../../src/geo/project.ts';
import { decodeColliderPack } from '../../src/sim/pack.ts';
import { buildWorld, blocksBand, circleBlockedBand, groundHeight, heightOnField, meshGroundHeight, nearbyBuildings, pointInPolygon } from '../../src/sim/world.ts';
import { buildRoadGraph } from '../../src/sim/roads.ts';
import { replaceLandmarkWorld } from '../../src/io/landmark-world.ts';
import { propsFromStreetDetail, propIndex, propsNear } from '../../src/sim/props.ts';
import { drapePavement } from '../../src/render/pavement-drape.ts';
import { createTileLoader } from '../../src/render/gltf-loader.ts';
import { buildMarkings } from '../../pipeline/lib/street-markings.ts';
import { buildFurniture } from '../../pipeline/lib/street-furniture.ts';
import { buildStreetSigns } from '../../pipeline/lib/street-signs.ts';
import { encodeJunction } from '../../pipeline/build-street-detail.ts';
import { buildItinerary, makeRoute } from '../route.mjs';
import { makeCurbs } from '../curbs.mjs';
import { spawnCab, advanceCab, tourInput, DT } from '../journey.mjs';
import { stepCurb, wheelSupports, restingSuspension } from '../suspension.mjs';
import { makeIntersections, drivingRule } from '../intersections.mjs';
import { correctPresidioRoads, masonCorrection, extendItinerary, CRISSY_LEG, CRISSY_STOP, DATASF_BEFORE, WITHHELD_EDGES } from './mason.mjs';
import { correctPresidioTile, oldMasonEdge, CORRECTED_EDGES } from './pavement.js';
import { correctPresidioStreetDetail, REPLACED_JUNCTIONS, REMOVED_JUNCTIONS, REPLACED_STOP_SIGNS, REPLACED_CORNERS, REMOVED_CORNERS } from './street-detail.mjs';

const dir = new URL('../../public/tiles/sf/', import.meta.url);
const read = (f) => fs.readFileSync(new URL(f, dir));
const json = (f) => JSON.parse(read(f));
const raw = json('roads.json');
const rawText = JSON.stringify(raw);
const roads = correctPresidioRoads(raw);
const WAREHOUSE = '201006.0000173';
const GATE_S = 6242.47;

// The waterfront's own sim world (world.mjs prepareWorld) and street detail (loadWorld).
const tiles = replaceLandmarkWorld(decodeColliderPack(read('world.colliders.bin')).tiles, 'sf').tiles;
const world = buildWorld(tiles, null, json('boundary.json'));
const shippedDetail = { markings: json('street-markings.json'), furniture: json('street-furniture.json'), signs: json('street-signs.json') };
const detail = correctPresidioStreetDetail(shippedDetail);
world.props = propsFromStreetDetail({ furniture: detail.furniture, trees: json('street-trees.json'), signs: detail.signs });
propIndex(world);
const warehouse = tiles.flatMap((t) => t.buildings).find((b) => b.id === WAREHOUSE);

const route = makeRoute(extendItinerary(buildItinerary(roads), roads));
const rawRoute = makeRoute(extendItinerary(buildItinerary(raw), raw));

function offsetFrom(line, x, z) {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], [bx, bz] = line[i], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    best = Math.min(best, Math.hypot(ax + t * dx - x, az + t * dz - z));
  }
  return best;
}
const sampleLine = (line, step = 1) => {
  const out = [];
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], [bx, bz] = line[i], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let k = 0; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  return out;
};
function blockers(w, x, z) {
  const y = meshGroundHeight(w, x, z);
  return nearbyBuildings(w, x, z, 0.1).filter((b) => pointInPolygon(x, z, b.footprint) && blocksBand(b, y + 0.15, y + 1.65)).map((b) => b.id);
}

// ------------------------------------------------------------------ road graph

test('only the two misplaced Mason St edges, their junction and the Lundeen link change', () => {
  assert.equal(JSON.stringify(raw), rawText, 'input unchanged');
  const before = new Map(raw.edges.map((e) => [e.id, e])), after = new Map(roads.edges.map((e) => [e.id, e]));
  assert.equal(after.size, before.size - 1);
  for (const id of WITHHELD_EDGES) assert(!after.has(id));
  for (const [id, e] of after) {
    if (CORRECTED_EDGES.includes(id)) continue;
    assert.equal(e, before.get(id), id + ' is the same record');
  }
  const nodes = new Map(roads.nodes.map((n) => [n.id, n]));
  for (const id of CORRECTED_EDGES) {
    const e = after.get(id), a = nodes.get(e.a), b = nodes.get(e.b);
    assert.deepEqual(e.points[0], [a.x, a.z], id + ' starts on its node');
    assert.deepEqual(e.points.at(-1), [b.x, b.z], id + ' ends on its node');
    assert.equal(e.widthM, 11.4);
  }
  assert.deepEqual([nodes.get('n51532000').x, nodes.get('n51532000').z], masonCorrection().junction);
  assert.equal(roads.nodes.filter((n, i) => n !== raw.nodes[i]).map((n) => n.id).join(), 'n51532000');
  // The full game's graph builder (intersections.mjs) still reads it.
  assert(buildRoadGraph(roads).edges.length > 0);
});

test('a refreshed street file fails loudly; another world passes through', () => {
  const changed = structuredClone(raw);
  changed.edges.find((e) => e.id === 'c19524000').points[1] = [-4810.7, -1053.74];
  assert.throws(() => correctPresidioRoads(changed), /c19524000/);
  const other = { edges: raw.edges.filter((e) => !(e.id in DATASF_BEFORE)), nodes: [] };
  assert.equal(correctPresidioRoads(other), other);
});

test('the corrected line is the NPS line; the DataSF line was up to 18 m off it', () => {
  // NPS Mason St 37569732, led by the Census Allen St piece (TNM 37569237) that reaches the gate.
  const nps = [[-122.4483342222011, 37.80499894419506], [-122.44847382668443, 37.80497933990368], [-122.44875617795805, 37.804934485867214], [-122.44917931050799, 37.80487076705459], [-122.44960252929623, 37.804810384778676], [-122.45018315178686, 37.80473596689508]]
    .map(([lon, lat]) => { const p = toLocal(lat, lon); return [p.x, p.z]; });
  const line = masonCorrection().line;
  for (const p of line.slice(1, -1)) assert(offsetFrom(nps, ...p) < 0.01, 'interior vertex on the NPS line');
  assert(offsetFrom(nps, ...line[0]) < 1.3, 'the gate node within 1.3 m');
  assert(offsetFrom(nps, ...line.at(-1)) < 0.15, 'n51533000 within 0.15 m');
  const worst = Math.max(...sampleLine(line).map((p) => offsetFrom(nps, ...p)));
  assert(worst < 1.3, `corrected line within 1.3 m of NPS (${worst.toFixed(2)})`);
  const old = Math.max(...[...DATASF_BEFORE.c19523000.points, ...DATASF_BEFORE.c19524000.points].map((p) => offsetFrom(nps, ...p)));
  assert(old > 18, `DataSF junction ${old.toFixed(1)} m off`);
});

test('the ride continues from the Marina Gate to Crissy Field over the checked edges', () => {
  const ids = route.streets.map((s) => s.id);
  assert.deepEqual(ids.slice(-CRISSY_LEG.length), [...CRISSY_LEG]);
  assert.equal(route.districts.at(-1).name, CRISSY_STOP[1]);
  assert(Math.abs(route.districts.at(-2).s - GATE_S) < 0.01);
  const end = route.at(route.length), node = raw.nodes.find((n) => n.id === CRISSY_STOP[0]);
  assert(Math.hypot(end.x - node.x, end.z - node.z) < 0.01);
  assert(route.length > 7070 && route.length < 7090, String(route.length));
});

// ------------------------------------------------------------------ static collision

test('no building stands on the corrected leg; the DataSF leg ran into the warehouse at about metre 6274', () => {
  const hits = [];
  for (let s = GATE_S; s <= route.length; s += 1) {
    for (const off of [-4.5, -2.1, 0, 2.1, 4.5]) {
      const p = route.at(s, off), y = meshGroundHeight(world, p.x, p.z);
      if (blockers(world, p.x, p.z).length || circleBlockedBand(world, p.x, p.z, 0.95, y + 0.15, y + 1.65)) hits.push([Math.round(s), off]);
    }
  }
  assert.deepEqual(hits, []);
  const rawHits = [];
  for (let s = GATE_S; s <= rawRoute.length; s += 1) {
    const p = rawRoute.at(s);
    if (blockers(world, p.x, p.z).includes(WAREHOUSE)) rawHits.push(s);
  }
  assert(rawHits.length > 60 && Math.abs(rawHits[0] - 6274) < 6, `DataSF route enters ${WAREHOUSE} at ${rawHits[0]} for ${rawHits.length} m`);
});

test('the corrected kerbs and sidewalks stay clear of the warehouse wall', () => {
  const fix = masonCorrection(), half = 11.4 / 2;
  let nearest = Infinity;
  for (const [x, z] of sampleLine(fix.line, 0.5)) {
    for (let i = 0; i < warehouse.footprint.length; i++) {
      const a = warehouse.footprint[i], b = warehouse.footprint[(i + 1) % warehouse.footprint.length];
      nearest = Math.min(nearest, offsetFrom([a, b], x, z));
    }
  }
  // The waterfront's kerb and its 2.35 m sidewalk (curbs.mjs) end before the wall.
  assert(nearest > half + 2.35 + 0.5, `centre line ${nearest.toFixed(2)} m from the wall`);
  const curbs = makeCurbs(route, roads, world);
  const leg = curbs.segments.filter((g) => g.a.x < -4805 && g.a.z < -880 && route.nearest(g.a.x, g.a.z).s > GATE_S);
  assert(leg.length > 400);
  for (const g of leg) {
    for (const p of [g.a, g.b, { x: g.a.x + g.a.nx * g.width, z: g.a.z + g.a.nz * g.width }]) assert.deepEqual(blockers(world, p.x, p.z), [], 'curb clear');
  }
});

test('no street prop stands on the corrected roadway', () => {
  for (let s = GATE_S; s <= route.length; s += 2) {
    const p = route.at(s), half = route.street(s).width / 2;
    for (const prop of propsNear(world, p.x, p.z, half + 1)) {
      const at = route.nearest(prop.x, prop.z);
      assert(Math.abs(at.d) > half - 0.2 || at.s < GATE_S - 5, `${prop.id} on the road at metre ${Math.round(at.s)}`);
    }
  }
});

function drive(r, w, rd, det, from) {
  const intersections = makeIntersections(rd, json('signals.json'), det.markings, det.furniture);
  const rules = intersections.forRoute(r), state = {}, curbs = makeCurbs(r, rd, w);
  let car = spawnCab(w, r, from), susp = restingSuspension(wheelSupports(car, curbs.contact)), worst = 0;
  for (let t = 0; t < 60 * 240; t++) {
    const pos = r.nearest(car.x, car.z), stop = drivingRule(rules, state, intersections.controls, pos.s, car.speed, t + 1);
    const fixtures = propsNear(w, car.x, car.z, 9).map((p) => ({ x: p.x, z: p.z, r: p.r, person: false }));
    const advanced = advanceCab(w, car, tourInput(r, car, pos, stop), fixtures, [], 1);
    ({ car, suspension: susp } = stepCurb(advanced, susp, curbs.contact, DT));
    // Lateral error on the corrected Mason St block (gate + 20 m to n51533000).
    if (pos.s > GATE_S + 20 && pos.s < GATE_S + 160) worst = Math.max(worst, pos.dist);
    if (r.length - pos.s < 8 && Math.abs(car.speed) < 0.3) return { arrived: true, s: pos.s, hits: car.hits, worst, seconds: t * DT };
  }
  return { arrived: false, s: r.nearest(car.x, car.z).s, hits: car.hits, worst };
}

test('the ride-along drives the cab from the Marina Gate to Crissy Field without touching a building', () => {
  const run = drive(route, world, roads, detail, GATE_S - 40);
  assert(run.arrived, JSON.stringify(run));
  assert.equal(run.hits, 0);
  // The cab keeps the right lane (2.1 m off the centre line): its 0.95 m half body stays on the 5.7 m half road.
  assert(run.worst + 0.95 < 5.7 - 0.5, `cross-track ${run.worst.toFixed(2)} m on the corrected block`);
  // The same ride on the uncorrected street file runs into the warehouse wall: it either stops
  // there or is pushed off its own line round the building (both seen, by suspension version).
  const blocked = drive(rawRoute, buildWorld(tiles, null, json('boundary.json')), raw, shippedDetail, GATE_S - 40);
  assert(blocked.hits > 0 && (!blocked.arrived || blocked.worst > 6), JSON.stringify(blocked));
});

test('the ground under the leg is the gentle Crissy Field flat', () => {
  let last = null, steepest = 0, lo = Infinity, hi = -Infinity;
  for (let s = GATE_S; s <= route.length; s += 1) {
    const p = route.at(s), y = meshGroundHeight(world, p.x, p.z);
    if (last !== null) steepest = Math.max(steepest, Math.abs(y - last));
    last = y; lo = Math.min(lo, y); hi = Math.max(hi, y);
  }
  assert(steepest < 0.12, `steepest ${steepest.toFixed(3)} m per metre`);
  assert(lo > 1.5 && hi < 6, `${lo.toFixed(2)}..${hi.toFixed(2)} m`);
});

// ------------------------------------------------------------------ drawn pavement

const tileFields = (() => {
  const out = [];
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const f = new URL(`t${-10 + dx}_${-3 + dz}.collider.json`, dir);
    if (fs.existsSync(f)) { const c = JSON.parse(fs.readFileSync(f)); if (c.ground) out.push(c.ground); }
  }
  return out;
})();

/** Tile t-10_-3 as the waterfront streamer admits it: GLTFLoader, drapePavement, `tile:<id>` group. */
async function streamedTile(correct) {
  const buf = read('t-10_-3.glb');
  const gltf = await createTileLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
  const group = new THREE.Group();
  group.name = 'tile:t-10_-3';
  group.add(gltf.scene);
  group.updateMatrixWorld(true);
  let mesh = null;
  gltf.scene.traverse((o) => {
    if (!o.isMesh || o.name !== 'roads') return;
    const d = drapePavement(o.geometry, o.matrixWorld, tileFields);
    if (d) { o.geometry.dispose(); o.geometry = d; }
    mesh = o;
  });
  const result = correct ? correctPresidioTile(group, tileFields) : null;
  const g = mesh.geometry, pos = g.getAttribute('position'), uv = g.getAttribute('uv'), idx = g.getIndex(), v = new THREE.Vector3(), tris = [];
  for (let t = 0; t < (idx?.count ?? pos.count); t += 3) {
    tris.push([0, 1, 2].map((k) => { const i = idx ? idx.getX(t + k) : t + k; v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld); return { x: v.x, y: v.y, z: v.z, u: uv.getX(i), s: uv.getY(i) }; }));
  }
  return { result, tris, mesh };
}
function paved(tris, x, z, skip = null) {
  for (const t of tris) {
    if (skip?.(t)) continue;
    const [a, b, c] = t, d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
    if (Math.abs(d) < 1e-9) continue;
    const l1 = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / d, l2 = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / d, l3 = 1 - l1 - l2;
    if (l1 >= -1e-6 && l2 >= -1e-6 && l3 >= -1e-6) return l1 * a.y + l2 * b.y + l3 * c.y;
  }
  return null;
}
const field = (x, z) => tileFields.find((g) => x >= g.x0 && z >= g.z0 && x <= g.x0 + (g.nx - 1) * g.cellSizeM && z <= g.z0 + (g.nz - 1) * g.cellSizeM);

const shipped = await streamedTile(false);
const fixed = await streamedTile(true);

test('the baked DataSF Mason St ribbon is replaced by one on the corrected line', () => {
  assert(fixed.result.removed > 300 && fixed.result.added > 300, JSON.stringify(fixed.result));
  // The new c19523000 ribbon starts on the old one's first 14 m, so only kept triangles count.
  assert.equal(fixed.tris.slice(0, -fixed.result.added).filter((t) => oldMasonEdge(t)).length, 0, 'no old ribbon left');
  assert.equal(shipped.tris.filter((t) => oldMasonEdge(t)).length, fixed.result.removed);
  const fix = masonCorrection();
  for (const id of CORRECTED_EDGES) {
    const pts = fix.points[id];
    // Every metre along each segment (not on the cut ends), across the ribbon.
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i], l = Math.hypot(bx - ax, bz - az);
      for (let d = 0.5; d < l - 0.25; d += 1) for (const k of [-5.2, -2.5, 0, 2.5, 5.2]) {
        const x = ax + ((bx - ax) * d) / l, z = az + ((bz - az) * d) / l;
        const px = x - ((bz - az) / l) * k, pz = z + ((bx - ax) / l) * k;
        const y = paved(fixed.tris, px, pz);
        assert(y !== null, `${id} unpaved at ${px.toFixed(1)},${pz.toFixed(1)}`);
        const lift = y - heightOnField(field(px, pz), px, pz);
        assert(lift > 0.1 && lift < 0.25, `lift ${lift.toFixed(3)} at ${px.toFixed(1)},${pz.toFixed(1)}`);
        if (!pointInPolygon(px, pz, warehouse.footprint)) continue;
        assert.fail(`corrected ribbon inside the warehouse at ${px.toFixed(1)},${pz.toFixed(1)}`);
      }
    }
  }
});

test('the old pavement between the gate and the warehouse wall is gone; other streets keep theirs', () => {
  const [[gx, gz], [jx, jz]] = [DATASF_BEFORE.c19524000.points[1], DATASF_BEFORE.c19524000.points[0]];
  for (let d = 20; d <= 30; d += 1) {
    const t = d / Math.hypot(jx - gx, jz - gz), x = gx + (jx - gx) * t, z = gz + (jz - gz) * t;
    assert.notEqual(paved(shipped.tris, x, z), null, 'paved before');
    assert.equal(paved(fixed.tris, x, z), null, `unpaved after at ${d} m from the gate`);
  }
  const near = (tris) => tris.filter((t) => t.some((c) => c.x > -5000 && c.x < -4790 && c.z > -1080 && c.z < -990));
  const others = near(shipped.tris).filter((t) => !oldMasonEdge(t)), after = near(fixed.tris);
  let checked = 0;
  for (let x = -4990; x <= -4800; x += 1.5) for (let z = -1070; z <= -1000; z += 1.5) {
    if (paved(others, x, z) === null) continue;
    checked++;
    assert.notEqual(paved(after, x, z), null, `other street lost pavement at ${x},${z}`);
  }
  assert(checked > 500, String(checked));
});

test('the new ribbon meets the baked ribbons at the gate and at n51533000 at their height', () => {
  const fix = masonCorrection();
  let compared = 0;
  for (const [x, z] of [fix.line[0], fix.line.at(-1)]) {
    for (let dx = -3; dx <= 3; dx += 1.5) for (let dz = -3; dz <= 3; dz += 1.5) {
      const mine = paved(fixed.tris.slice(-fixed.result.added), x + dx, z + dz);
      const other = paved(shipped.tris, x + dx, z + dz, (t) => !!oldMasonEdge(t));
      if (mine === null || other === null) continue;
      assert(Math.abs(mine - other) < 0.03, `step ${(mine - other).toFixed(3)} m at ${x + dx},${z + dz}`);
      compared++;
    }
  }
  assert(compared > 10, String(compared));
});

test('a tile the correction does not reach, a second pass, or a tile without ground is not touched', async () => {
  const g = new THREE.Group();
  g.name = 'tile:t-12_-2';
  assert.deepEqual(correctPresidioTile(g, tileFields), { tile: 'tile:t-12_-2', removed: 0, added: 0 });
  assert.deepEqual(correctPresidioTile(fixed.mesh.parent.parent, tileFields), { tile: 'tile:t-10_-3', removed: 0, added: 0 });
  const bare = await streamedTile(false);
  const group = bare.mesh.parent.parent;
  assert.equal(group.name, 'tile:t-10_-3');
  assert.deepEqual(correctPresidioTile(group, []), { tile: 'tile:t-10_-3', removed: 0, added: 0 });
});

// ------------------------------------------------------------------ junction detail

test('the junction detail records are the pipeline builders\' output on the corrected graph', () => {
  const NODES = ['n27027000', 'n51532000', 'n51533000'];
  const shippedById = new Map(shippedDetail.markings.junctions.map((r) => [r.id, r]));
  const signals = json('signals.json').signals.filter((s) => s.kind === 'signal');
  const facts = {
    continental: new Set(NODES.filter((n) => shippedById.get(n)?.legs.some((l) => l[7] === 'c'))),
    signals: new Set(signals.map((s) => s.node)),
    stopApproaches: new Set(shippedDetail.furniture.stopSigns.map((s) => { const [, node, edge] = s.id.split(':'); return `${node}|${edge}`; })),
  };
  const ped = new Map(signals.map((s) => [s.node, { ped: s.ped }]));
  const regen = (graph) => {
    const sub = { ...graph, edges: graph.edges.filter((e) => NODES.includes(e.a) || NODES.includes(e.b)), nodes: graph.nodes.filter((n) => NODES.includes(n.id)) };
    const junctions = buildMarkings(sub, facts, (x, z) => groundHeight(world, x, z)).junctions;
    return { junctions, encoded: junctions.map(encodeJunction), furniture: buildFurniture(graph, junctions, ped, facts.stopApproaches), signs: buildStreetSigns(graph, junctions, []) };
  };
  // The method reproduces the shipped records from the uncorrected graph ...
  const before = regen(raw);
  assert.deepEqual(before.encoded.map((r) => r.id), NODES);
  for (const r of before.encoded) assert.deepEqual(r, shippedById.get(r.id));
  for (const s of before.furniture.stopSigns) assert.deepEqual(s, shippedDetail.furniture.stopSigns.find((x) => x.id === s.id));
  // ... and gives the constants from the corrected one.
  const after = regen(roads);
  assert.deepEqual(after.encoded.map((r) => r.id), Object.keys(REPLACED_JUNCTIONS));
  for (const r of after.encoded) assert.deepEqual(r, REPLACED_JUNCTIONS[r.id]);
  for (const [id, s] of Object.entries(REPLACED_STOP_SIGNS)) assert.deepEqual(after.furniture.stopSigns.find((x) => x.id === id), s);
  for (const [id, c] of Object.entries(REPLACED_CORNERS)) assert.deepEqual(after.signs.corners.find((x) => x.id === id), c);
  for (const id of REMOVED_CORNERS) assert(!after.signs.corners.some((x) => x.id === id));
  for (const id of REMOVED_JUNCTIONS) assert(!after.encoded.some((x) => x.id === id));
});

test('the street-detail correction swaps only those records', () => {
  const { markings, furniture, signs } = detail;
  assert.equal(markings.junctions.length, shippedDetail.markings.junctions.length - REMOVED_JUNCTIONS.length);
  const changed = markings.junctions.filter((r) => !shippedDetail.markings.junctions.includes(r)).map((r) => r.id).sort();
  assert.deepEqual(changed, Object.keys(REPLACED_JUNCTIONS).sort());
  assert.deepEqual(furniture.stopSigns.filter((s) => !shippedDetail.furniture.stopSigns.includes(s)).map((s) => s.id), Object.keys(REPLACED_STOP_SIGNS));
  assert.equal(signs.corners.length, shippedDetail.signs.corners.length - REMOVED_CORNERS.length);
  const stop = REPLACED_STOP_SIGNS['stop:n27027000:c19524000'], at = offsetFrom(masonCorrection().line, stop.x, stop.z);
  assert(at > 5.7 && at < 8.1, `stop sign ${at.toFixed(2)} m from the centre line: on the north sidewalk`);
  assert.throws(() => correctPresidioStreetDetail({ furniture: { stopSigns: [{ ...stop, x: 1, z: 1 }] } }), /stop:n27027000/);
});
