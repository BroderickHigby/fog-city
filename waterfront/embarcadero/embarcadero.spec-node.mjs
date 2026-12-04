// node --test waterfront/embarcadero/embarcadero.spec-node.mjs
// The Embarcadero at Washington St and Broadway: the divided carriageways joined straight
// through their shared median nodes, with the route, paint, signal poles, curbs, lane stripes,
// signals, traffic and a ride-along checked on the shipped SF files. Every place is found from
// world positions (the DataSF straights and the nodes), not from route metres.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import canopy from '../landscape/canopy.json' with { type: 'json' };
import { decodeColliderPack } from '../../src/sim/pack.ts';
import { buildWorld, meshGroundHeight, pointInPolygon } from '../../src/sim/world.ts';
import { buildRoadGraph } from '../../src/sim/roads.ts';
import { buildTrafficSignals } from '../../src/sim/traffic-signals.ts';
import { replaceLandmarkWorld } from '../../src/io/landmark-world.ts';
import { propsFromStreetDetail, propIndex, propsNear } from '../../src/sim/props.ts';
import { drapePavement } from '../../src/render/pavement-drape.ts';
import { createTileLoader } from '../../src/render/gltf-loader.ts';
import { decodeJunction } from '../../src/render/street-markings.ts';
import { makeCar } from '../../src/sim/car.ts';
import { insideRibbon } from '../../pipeline/lib/street-markings.ts';
import { buildFurniture, offStreet, streetIndex } from '../../pipeline/lib/street-furniture.ts';
import { buildStreetSigns } from '../../pipeline/lib/street-signs.ts';
import { buildItinerary, makeRoute } from '../route.mjs';
import { makeCurbs } from '../curbs.mjs';
import { createNeighborhoodCurbs, CHUNK_M } from '../neighborhood-curbs.mjs';
import { addRoadMarkings } from '../markings.js';
import { spawnCab, advanceCab, tourInput, DT } from '../journey.mjs';
import { stepCurb, wheelSupports, restingSuspension } from '../suspension.mjs';
import { makeIntersections, drivingRule } from '../intersections.mjs';
import { createTraffic } from '../traffic.mjs';
import { correctPresidioRoads, extendItinerary } from '../presidio/mason.mjs';
import { correctPresidioStreetDetail } from '../presidio/street-detail.mjs';
import { buildAlignment } from '../streetcar/alignment.mjs';
import { correctEmbarcaderoRoads, embarcaderoCorrection, DATASF_BEFORE, JUNCTIONS, ALL_JUNCTIONS, CORRECTED_EDGES } from './junctions.mjs';
import { junctionRecord, PHOTO, PHOTO_BLUR_M } from './paint.mjs';
import { correctEmbarcaderoStreetDetail, patchPieces, REPLACED_JUNCTIONS, REPLACED_SIGNALS, ADDED_CORNERS, REMOVED_CORNERS, PATCH_PIECE_M } from './street-detail.mjs';
import { trimJunctionCurbs, junctionPatches, inPatch } from './curbs.mjs';
import { clipStripes } from './markings.js';

const dir = new URL('../../public/tiles/sf/', import.meta.url);
const read = (f) => fs.readFileSync(new URL(f, dir));
const json = (f) => JSON.parse(read(f));
const raw = json('roads.json');
const rawText = JSON.stringify(raw);
// The waterfront's own roads before (Presidio only) and after this correction.
const before = correctPresidioRoads(raw);
const roads = correctEmbarcaderoRoads(before);
const rawRoute = makeRoute(extendItinerary(buildItinerary(before), before));
const route = makeRoute(extendItinerary(buildItinerary(roads), roads));
const tiles = replaceLandmarkWorld(decodeColliderPack(read('world.colliders.bin')).tiles, 'sf').tiles;
const world = buildWorld(tiles, null, json('boundary.json'));
const streetTrees = json('street-trees.json'), trees = { ...streetTrees, trees: [...streetTrees.trees, ...canopy] };
const shipped = correctPresidioStreetDetail({ markings: json('street-markings.json'), furniture: json('street-furniture.json'), signs: json('street-signs.json') });
const detail = correctEmbarcaderoStreetDetail(shipped);
world.props = propsFromStreetDetail({ furniture: detail.furniture, trees, signs: detail.signs });
propIndex(world);
const ground = (x, z) => meshGroundHeight(world, x, z);
const signals = json('signals.json');
const all = embarcaderoCorrection();
// (this spec checks the two photo-checked junctions; the five median jogs north of Broadway have
// their own: median-jogs.spec-node.mjs)
const fix = { ...all, junctions: Object.fromEntries(Object.entries(all.junctions).filter(([id]) => id in JUNCTIONS)) };
const NODES = Object.keys(JUNCTIONS);
const patches = junctionPatches();
const outline = (id) => patches.find((p) => p.id === id).ring;

// ------------------------------------------------------------------ world-frame helpers

const sub = (p, q) => [p[0] - q[0], p[1] - q[1]];
const dot = (p, q) => p[0] * q[0] + p[1] * q[1];
/** Signed metres right of a line through `o` along unit `u` (route.at convention). */
const lateral = (o, u, p) => dot(sub(p, o), [-u[1], u[0]]);
const along = (o, u, p) => dot(sub(p, o), u);
function segDist(p, a, b) {
  const d = sub(b, a), l2 = dot(d, d), t = Math.max(0, Math.min(1, dot(sub(p, a), d) / l2));
  return Math.hypot(p[0] - a[0] - d[0] * t, p[1] - a[1] - d[1] * t);
}
/** A carriageway's two DataSF straights, each run on 60 m into and past the junction. */
function straights(c) {
  const ext = (p, u, d) => [p[0] + u[0] * d, p[1] + u[1] * d];
  return [[ext(c.from, c.inDir, -80), ext(c.from, c.inDir, 60)], [ext(c.to, c.outDir, -60), ext(c.to, c.outDir, 80)]];
}
/** Route metres from 40 m before a carriageway's join to 40 m after it, found by projection. */
function span(r, c, margin = 40) {
  const a = r.nearest(c.from[0] - c.inDir[0] * margin, c.from[1] - c.inDir[1] * margin).s;
  const b = r.nearest(c.to[0] + c.outDir[0] * margin, c.to[1] + c.outDir[1] * margin).s;
  return [a, b];
}
const angle = (v) => Math.atan2(Math.sin(v), Math.cos(v));
const deg = (r) => (r * 180) / Math.PI;

// ------------------------------------------------------------------ road graph

test('only the corrected carriageway edges change, and only their points at the corrected junctions', () => {
  assert.equal(JSON.stringify(raw), rawText, 'input unchanged');
  const was = new Map(before.edges.map((e) => [e.id, e])), now = new Map(roads.edges.map((e) => [e.id, e]));
  assert.equal(now.size, was.size);
  for (const [id, e] of now) {
    if (!CORRECTED_EDGES.includes(id)) { assert.equal(e, was.get(id), id + ' is the same record'); continue; }
    const o = was.get(id);
    assert.deepEqual({ ...e, points: null }, { ...o, points: null }, id + ' keeps its ids, ends, width, lanes and direction');
    // (a median jog that bends is joined by a curve: one more vertex at each end that meets it)
    const curved = (id) => [...Object.values(fix.junctions), ...Object.values(all.junctions)].some((j) => [j.nb, j.sb].some((c) => c.curve && (c.into === id || c.out === id)));
    if (!curved(id)) assert.equal(e.points.length, o.points.length);
    // every vertex but an end at a corrected junction is unchanged, in its order
    const inner = o.points.filter((_, i) => !((i === 0 && o.a in ALL_JUNCTIONS) || (i === o.points.length - 1 && o.b in ALL_JUNCTIONS)));
    let k = 0;
    for (const p of e.points) if (k < inner.length && p[0] === inner[k][0] && p[1] === inner[k][1]) k++;
    assert.equal(k, inner.length, `${id}: every other vertex unchanged, in order`);
  }
  assert.equal(roads.nodes, before.nodes, 'node ids and positions unchanged');
  for (const [id, j] of Object.entries(JUNCTIONS)) {
    // Routing connectivity: every edge still meets the shared node by id.
    const at = roads.edges.filter((e) => e.a === id || e.b === id).map((e) => e.id).sort();
    assert.deepEqual(at, before.edges.filter((e) => e.a === id || e.b === id).map((e) => e.id).sort());
    assert(at.includes(j.cross));
  }
  assert(buildRoadGraph(roads).edges.length > 0);
});

test('a refreshed street file fails loudly; another world passes through', () => {
  const changed = structuredClone(before);
  changed.edges.find((e) => e.id === 'c12554201').points[2] = [-239.8, -278.95];
  assert.throws(() => correctEmbarcaderoRoads(changed), /c12554201/);
  const other = { edges: before.edges.filter((e) => !(e.id in DATASF_BEFORE)), nodes: [] };
  assert.equal(correctEmbarcaderoRoads(other), other);
});

test('each carriageway meets itself on its own lanes, at the point nearest the shared node', () => {
  for (const [id, j] of Object.entries(fix.junctions)) {
    for (const side of ['nb', 'sb']) {
      const c = j[side], into = roads.edges.find((e) => e.id === c.into), out = roads.edges.find((e) => e.id === c.out);
      assert.deepEqual(into.points.at(-1), out.points[0], `${id} ${side}: the two edges share one point`);
      assert(segDist(c.at, c.from, c.to) < 0.01, 'on the straight join');
      // No other point of the join is nearer the node.
      for (let t = 0; t <= 1; t += 0.01) {
        const q = [c.from[0] + (c.to[0] - c.from[0]) * t, c.from[1] + (c.to[1] - c.from[1]) * t];
        assert(Math.hypot(q[0] - j.node[0], q[1] - j.node[1]) >= Math.hypot(c.at[0] - j.node[0], c.at[1] - j.node[1]) - 0.01);
      }
      // The old end on the node was 11 to 15 m into the median.
      const off = Math.abs(lateral(c.from, c.inDir, j.node));
      assert(off > 10 && off < 15.5, `${id} ${side}: node ${off.toFixed(1)} m off the carriageway`);
    }
  }
});

test('the route keeps its lane through both junctions; the shipped route swerved 12 to 15 m into the median', () => {
  for (const [id, j] of Object.entries(fix.junctions)) {
    const c = j.nb, lines = straights(c);
    // Off the two DataSF straights: the join itself spans the real 2 m DataSF offset at Broadway.
    const offset = (r) => {
      const [s0, s1] = span(r, c);
      let worst = 0, turn = 0, last = null;
      for (let s = s0; s <= s1; s += 1) {
        const p = r.at(s), q = [p.x, p.z];
        worst = Math.max(worst, Math.min(...lines.map(([a, b]) => segDist(q, a, b))));
        if (last !== null) turn = Math.max(turn, Math.abs(angle(p.heading - last)));
        last = p.heading;
      }
      return { worst, turn: deg(turn) };
    };
    const now = offset(route), was = offset(rawRoute);
    const step = Math.abs(lateral(c.from, c.inDir, c.to));
    assert(now.worst <= step + 0.05, `${id}: ${now.worst.toFixed(2)} m off the carriageway (join step ${step.toFixed(2)} m)`);
    assert(was.worst > 11, `${id}: the shipped route went ${was.worst.toFixed(1)} m into the median`);
    // Heading change per metre: the shipped jog turned 50 to 80 degrees at once.
    assert(now.turn < 5, `${id}: ${now.turn.toFixed(1)} degrees per metre`);
    assert(was.turn > 45, `${id}: shipped ${was.turn.toFixed(1)} degrees per metre`);
  }
});

test('the changed joints barely bend: Washington St 0.3 degrees, Broadway 4.7', () => {
  const limits = { n24572000: 0.5, n24570000: 5 };
  for (const [id, j] of Object.entries(fix.junctions)) {
    const c = j.nb, inBend = Math.abs(deg(Math.asin(c.inDir[0] * c.dir[1] - c.inDir[1] * c.dir[0])));
    const outBend = Math.abs(deg(Math.asin(c.dir[0] * c.outDir[1] - c.dir[1] * c.outDir[0])));
    assert(inBend < limits[id] && outBend < limits[id], `${id}: ${inBend.toFixed(2)} / ${outBend.toFixed(2)} degrees`);
  }
});

test('the route is shorter by exactly the median detours (11.7 m and 10.6 m here, 22.5 m at the five north of Broadway)', () => {
  let removed = 0;
  for (const [id, j] of Object.entries(all.junctions)) {
    const c = j.nb, detour = Math.hypot(...sub(j.node, c.from)) + Math.hypot(...sub(c.to, j.node)) - c.joinLength;
    if (id in JUNCTIONS) assert(detour > 8 && detour < 16, `${id}: ${detour.toFixed(2)} m`);
    removed += detour;
  }
  assert(Math.abs(rawRoute.length - route.length - removed) < 0.05, `${(rawRoute.length - route.length).toFixed(2)} vs ${removed.toFixed(2)}`);
  // Stations south of Washington St do not move; the districts after it move by the same metres.
  const w = fix.junctions.n24572000.nb, first = rawRoute.nearest(w.from[0], w.from[1]).s;
  for (let s = 0; s <= first; s += 7) {
    const a = rawRoute.at(s), b = route.at(s);
    assert(Math.hypot(a.x - b.x, a.z - b.z) < 1e-9, `metre ${s} moved`);
  }
  // (the districts after the last join: North piers is just past North Point St)
  rawRoute.districts.slice(1).forEach((d, i) => assert(Math.abs(d.s - route.districts[i + 1].s - removed) < 0.05, d.name));
});

test('the F line block south of Washington St is untouched', () => {
  const muni = json('muni.json'), a = buildAlignment(before, muni, ground), b = buildAlignment(roads, muni, ground);
  const plain = (al) => JSON.stringify({ tracks: al.tracks, legs: al.legs, stops: al.stops, poles: al.poles, bumpers: al.bumpers, fixtures: al.fixtures, blocks: al.blocks },
    (k, v) => (ArrayBuffer.isView(v) ? Array.from(v) : v));
  assert.equal(plain(b), plain(a));
  // Its north bumpers stand clear of the corrected Washington St patch.
  for (const p of b.bumpers.filter((q) => q.dir > 0)) assert(!inPatch(patches, p.x, p.z));
});

// ------------------------------------------------------------------ junction paint

test('the paint records are the output of paint.mjs on the corrected roads', () => {
  for (const id of NODES) assert.deepEqual(junctionRecord(id, roads), REPLACED_JUNCTIONS[id]);
});

test('crosswalks and stop bars lie square across the real carriageways where the photo shows them', () => {
  for (const id of NODES) {
    const j = decodeJunction(REPLACED_JUNCTIONS[id]), J = fix.junctions[id];
    for (const leg of j.legs) {
      const m = PHOTO[id].legs[leg.edge], [[ox, oz], [tx, tz]] = PHOTO[id].frames[m.frame];
      const l = Math.hypot(tx - ox, tz - oz), u = [(tx - ox) / l, (tz - oz) / l];
      // Crosswalk band ends, at the leg's centre line, measured along the photo's own frame.
      const p = (t) => [j.x + leg.ox + leg.ux * t, j.z + leg.oz + leg.uz * t];
      const band = [leg.from, leg.to].map((t) => along([ox, oz], u, p(t))).sort((a, b) => a - b);
      assert(Math.abs(band[0] - (m.crosswalk[0] + PHOTO_BLUR_M)) < 0.25 && Math.abs(band[1] - (m.crosswalk[1] - PHOTO_BLUR_M)) < 0.25, `${id} ${leg.edge} crosswalk ${band}`);
      if (leg.edge === J.cross) continue;
      // A carriageway leg runs on its own DataSF straight (no jog).
      const c = J.nb.into === leg.edge || J.nb.out === leg.edge ? J.nb : J.sb, onInto = leg.edge === c.into;
      const s = onInto ? c.from : c.to;
      assert(Math.abs(lateral(s, [leg.ux, leg.uz], [j.x + leg.ox, j.z + leg.oz])) < 0.02, `${id} ${leg.edge} leg line on its straight`);
      if (onInto) {
        // The approach: a stop bar 2.5 to 3.5 m before the crosswalk, across every lane.
        assert(leg.stopAt - leg.to > 2.4 && leg.stopAt - leg.to < 3.6, `${id} ${leg.edge} stop bar ${leg.stopAt} after crosswalk ${leg.to}`);
        assert(leg.stopV1 - leg.stopV0 > 2 * leg.half - 1, 'all lanes');
      } else assert.equal(leg.stopAt, 0, 'no stop bar on the way out');
    }
  }
});

test('the patch pieces cover exactly the outline, each one a fan the renderer draws flat', () => {
  const area = (ring) => { let a = 0; for (let i = 0; i < ring.length; i += 2) { const k = (i + 2) % ring.length; a += ring[i] * ring[k + 1] - ring[k] * ring[i + 1]; } return Math.abs(a) / 2; };
  for (const id of NODES) {
    const pieces = patchPieces(REPLACED_JUNCTIONS[id]);
    assert(Math.abs(pieces.reduce((s, p) => s + area(p.ring), 0) - area(REPLACED_JUNCTIONS[id].ring)) < 0.5);
    for (const p of pieces) {
      let pos = 0, neg = 0, reach = 0;
      for (let i = 0; i < p.ring.length; i += 2) {
        const k = (i + 2) % p.ring.length, c = p.ring[i] * p.ring[k + 1] - p.ring[k] * p.ring[i + 1];
        if (c > 1e-4) pos++; else if (c < -1e-4) neg++;
        reach = Math.max(reach, Math.hypot(p.ring[i], p.ring[i + 1]));
      }
      assert(!(pos && neg), `${p.id} is a fan from its centre`);
      assert(reach <= PATCH_PIECE_M * 0.8, `${p.id} reaches ${reach.toFixed(2)} m`);
    }
    const doc = detail.markings.junctions;
    assert.equal(doc.find((r) => r.id === id).ring.length, 0, 'the node record draws no coarse fan');
    assert.equal(doc.filter((r) => r.id.startsWith(id + '~')).length, pieces.length);
  }
});

/** Tile t-1_-1's road ribbons as the waterfront streamer admits them (GLTFLoader, drapePavement). */
async function bakedRibbons() {
  const fields = [];
  for (let dz = -2; dz <= 0; dz++) for (let dx = -2; dx <= 0; dx++) {
    const f = new URL(`t${dx}_${dz}.collider.json`, dir);
    if (fs.existsSync(f)) { const c = JSON.parse(fs.readFileSync(f)); if (c.ground) fields.push(c.ground); }
  }
  const buf = read('t-1_-1.glb');
  const gltf = await createTileLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
  gltf.scene.updateMatrixWorld(true);
  const tris = [], v = new THREE.Vector3();
  gltf.scene.traverse((o) => {
    if (!o.isMesh || (o.name !== 'roads' && o.parent?.name !== 'roads')) return;
    const g = drapePavement(o.geometry, o.matrixWorld, fields) ?? o.geometry, p = g.getAttribute('position'), idx = g.getIndex();
    for (let t = 0; t < (idx?.count ?? p.count); t += 3) tris.push([0, 1, 2].map((k) => { v.fromBufferAttribute(p, idx ? idx.getX(t + k) : t + k).applyMatrix4(o.matrixWorld); return [v.x, v.z]; }));
  });
  return tris;
}
function inTri([a, b, c], x, z) {
  const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
  if (Math.abs(d) < 1e-9) return false;
  const l1 = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (z - c[1])) / d, l2 = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (z - c[1])) / d;
  return l1 >= -1e-6 && l2 >= -1e-6 && 1 - l1 - l2 >= -1e-6;
}
const baked = await bakedRibbons();

test('no unpainted wedge: every metre of both carriageways is asphalt; the shipped junctions left 330 bare samples', () => {
  for (const [id, j] of Object.entries(fix.junctions)) {
    const near = baked.filter((t) => t.some((p) => Math.hypot(p[0] - j.node[0], p[1] - j.node[1]) < 95));
    const shippedRing = decodeJunction(shipped.markings.junctions.find((r) => r.id === id)).ring, oldRing = [];
    for (let i = 0; i < shippedRing.length; i += 2) oldRing.push([shippedRing[i], shippedRing[i + 1]]);
    let bare = 0, bareBefore = 0;
    for (const c of [j.nb, j.sb]) {
      for (let s = -40; s <= c.length + 40; s += 1) for (let v = -6.9; v <= 6.9; v += 0.75) {
        const [tx, tz] = s < 0 ? c.inDir : s > c.length ? c.outDir : c.dir;
        const o = s < 0 ? c.from : s > c.length ? c.to : c.from, d = s < 0 ? s : s > c.length ? s - c.length : s;
        const x = o[0] + tx * d - tz * v, z = o[1] + tz * d + tx * v;
        const ribbon = near.some((t) => inTri(t, x, z));
        if (!ribbon && !pointInPolygon(x, z, outline(id))) bare++;
        if (!ribbon && !pointInPolygon(x, z, oldRing)) bareBefore++;
      }
    }
    assert.equal(bare, 0, `${id}: ${bare} bare carriageway samples`);
    assert(bareBefore > 100, `${id}: shipped ${bareBefore}`);
  }
});

test('the old jog ribbons need no tile pass: under 2 m2 of them lies outside the new patch and streets', () => {
  for (const [id, j] of Object.entries(fix.junctions)) {
    const edges = roads.edges.filter((e) => e.points.some((p) => Math.hypot(p[0] - j.node[0], p[1] - j.node[1]) < 120));
    let stray = 0;
    for (const t of baked) {
      const cx = (t[0][0] + t[1][0] + t[2][0]) / 3, cz = (t[0][1] + t[1][1] + t[2][1]) / 3;
      if (Math.hypot(cx - j.node[0], cz - j.node[1]) > 70 || pointInPolygon(cx, cz, outline(id))) continue;
      if (edges.some((e) => insideRibbon(cx, cz, e.points, e.widthM / 2 + 0.3))) continue;
      stray += Math.abs((t[1][0] - t[0][0]) * (t[2][1] - t[0][1]) - (t[2][0] - t[0][0]) * (t[1][1] - t[0][1])) / 2;
      // What is left touches the patch.
      assert(Math.min(...outline(id).map((p, i, a) => segDist([cx, cz], p, a[(i + 1) % a.length]))) < 1.5, `${id}: stray at ${cx.toFixed(1)},${cz.toFixed(1)}`);
    }
    assert(stray < 2, `${id}: ${stray.toFixed(2)} m2`);
  }
});

// ------------------------------------------------------------------ poles, posts, props

const ped = new Map(signals.signals.filter((s) => s.kind === 'signal').map((s) => [s.node, { ped: s.ped }]));
const stopApproaches = new Set(shipped.furniture.stopSigns.map((s) => { const [, n, e] = s.id.split(':'); return n + '|' + e; }));
const decodeForPipeline = (r) => ({ id: r.id, x: r.x, z: r.z, kind: r.k, ring: [], legs: r.legs.map((l) => ({ edge: l[0], ux: l[1], uz: l[2], ox: l[3], oz: l[4], half: l[5], mouth: l[6], crosswalk: l[7] ? { style: 'continental', from: l[8], to: l[9] } : null, stop: l[10] > 0 ? { at: l[10], v0: l[11], v1: l[12] } : null })) });
// The two surveyed STREET NAME rows behind the shipped posts (street-detail.mjs header).
const SIGN_ROWS = [
  { objectid: '1', sign_category: 'STREET NAME', legend: 'THE EMBARCADERO', corner_side_facing: 'NORTH EAST CORNER', cnn: '24572000' },
  { objectid: '2', sign_category: 'STREET NAME', legend: 'WASHINGTON ST', corner_side_facing: 'SOUTH WEST CORNER', cnn: '24572000' },
];
function regenerate(graph, records) {
  const js = records.map(decodeForPipeline);
  return { signals: buildFurniture(graph, js, ped, stopApproaches).signals.filter((p) => NODES.includes(p.node)), corners: buildStreetSigns(graph, js, SIGN_ROWS).corners.filter((c) => NODES.includes(c.node)) };
}

test('signal poles and corner posts are the pipeline builders\' output; the same method reproduces the shipped ones', () => {
  const was = regenerate(before, shipped.markings.junctions.filter((r) => NODES.includes(r.id)));
  for (const s of was.signals) assert.deepEqual(s, shipped.furniture.signals.find((x) => x.id === s.id));
  assert.deepEqual(was.corners, shipped.signs.corners.filter((c) => NODES.includes(c.node)));
  const now = regenerate(roads, NODES.map((id) => REPLACED_JUNCTIONS[id]));
  assert.deepEqual(Object.fromEntries(now.signals.map((s) => [s.id, s])), { ...REPLACED_SIGNALS });
  assert.deepEqual(now.corners, [...ADDED_CORNERS]);
  assert.deepEqual(REMOVED_CORNERS.slice().sort(), was.corners.map((c) => c.id).sort());
  const nearby = streetIndex(roads);
  for (const p of [...now.signals, ...now.corners]) assert(offStreet(nearby, p.x, p.z), `${p.id} off every carriageway`);
  // The shipped northbound pole at Broadway stood on the straight lane's centre line.
  const c = fix.junctions.n24570000.nb, pole = shipped.furniture.signals.find((s) => s.id === 'sig:n24570000:c12554201');
  assert(Math.abs(lateral(c.from, c.inDir, [pole.x, pole.z])) < 0.5);
});

test('nothing stands in either carriageway across both junctions', () => {
  for (const [id, j] of Object.entries(fix.junctions)) {
    for (const c of [j.nb, j.sb]) {
      for (let s = -30; s <= c.length + 30; s += 1) for (let v = -6.6; v <= 6.6; v += 1.1) {
        const [tx, tz] = s < 0 ? c.inDir : s > c.length ? c.outDir : c.dir;
        const o = s < 0 ? c.from : s > c.length ? c.to : c.from, d = s < 0 ? s : s > c.length ? s - c.length : s;
        const x = o[0] + tx * d - tz * v, z = o[1] + tz * d + tx * v;
        const hit = propsNear(world, x, z, 0.6);
        assert.deepEqual(hit.map((p) => p.id), [], `${id} at ${x.toFixed(1)},${z.toFixed(1)}`);
      }
    }
  }
});

// ------------------------------------------------------------------ signals and stop rules

const intersections = makeIntersections(roads, signals, detail.markings, detail.furniture);

test('signal phases: both Embarcadero carriageways share a green, the cross street has its own', () => {
  const shippedControls = buildTrafficSignals(buildRoadGraph(before), signals);
  for (const [id, j] of Object.entries(JUNCTIONS)) {
    const a = intersections.controls.get(id).approaches;
    assert.equal(a.get(j.nb.into), a.get(j.sb.into), `${id}: NB and SB together`);
    assert.notEqual(a.get(j.nb.into), a.get(j.cross), `${id}: cross street apart`);
  }
  // The shipped jog grouped Washington St with the southbound Embarcadero and left northbound alone.
  const w = shippedControls.get('n24572000').approaches;
  assert.equal(w.get('c13403000'), w.get('c12554101'));
  assert.notEqual(w.get('c12553201'), w.get('c12554101'));
});

test('the route stops at the painted stop bar in its own lane at both junctions', () => {
  const rules = intersections.forRoute(route);
  for (const [id, j] of Object.entries(fix.junctions)) {
    const rule = rules.find((r) => r.node === id);
    assert(rule && rule.kind === 'signal' && rule.edge === j.nb.into, id);
    const leg = decodeJunction(REPLACED_JUNCTIONS[id]).legs.find((l) => l.edge === j.nb.into);
    const bar = [j.node[0] + leg.ox + leg.ux * leg.stopAt, j.node[1] + leg.oz + leg.uz * leg.stopAt];
    const gap = route.nearest(...bar).s - rule.s;
    assert(gap > 2 && gap < 3.5, `${id}: holds ${gap.toFixed(2)} m before the bar`);
    // In the northbound carriageway, inside the bar's span.
    const v = lateral(j.nb.from, j.nb.inDir, [rule.x, rule.z]);
    assert(Math.abs(v) < 7.35 - 1.2, `${id}: ${v.toFixed(2)} m off the centre`);
    assert(-v >= leg.stopV0 && -v <= leg.stopV1, 'under the bar');
  }
});

// ------------------------------------------------------------------ curbs and stripes

const routeCurbs = trimJunctionCurbs(makeCurbs(route, roads, world), { roads, world });
const side = createNeighborhoodCurbs(roads, world, { route, markings: detail.markings });
const contact = side.contactWith(routeCurbs.contact);
for (const j of Object.values(JUNCTIONS)) side.prime({ x: j.node[0], z: j.node[1], heading: 0, speed: 0 });

test('no curb strip lies inside either junction box; the shipped median strip crossed it', () => {
  const stone = (seg) => [0.1, 0.5, 0.9].flatMap((f) => [0.3, 1.2, 2.0].map((w) => {
    const x = seg.a.x + (seg.b.x - seg.a.x) * f, z = seg.a.z + (seg.b.z - seg.a.z) * f;
    return [x + (seg.a.nx + (seg.b.nx - seg.a.nx) * f) * w, z + (seg.a.nz + (seg.b.nz - seg.a.nz) * f) * w];
  }));
  const inside = (segs) => segs.filter((s) => stone(s).some(([x, z]) => inPatch(patches, x, z))).length;
  assert.equal(inside(routeCurbs.segments), 0);
  assert(routeCurbs.embarcadero.removed > 0);
  const side2 = [];
  for (const j of Object.values(JUNCTIONS)) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++)
    side2.push(...side.inspectChunk(Math.floor(j.node[0] / CHUNK_M) + dx, Math.floor(j.node[1] / CHUNK_M) + dz).segments);
  assert(side2.length > 50);
  assert.equal(inside(side2), 0);
  // Kept strips are the same records.
  const all = new Set(makeCurbs(route, roads, world).segments.map((s) => `${s.a.x},${s.a.z}`));
  for (const s of routeCurbs.segments) if (!s.embarcadero) assert(all.has(`${s.a.x},${s.a.z}`));
  const shippedCurbs = makeCurbs(rawRoute, before, world);
  assert(inside(shippedCurbs.segments) > 10, 'the shipped median strip ran through the box');
});

test('the east kerb runs on unbroken past both junctions, where no street meets it', () => {
  assert(routeCurbs.embarcadero.filled >= 12, String(routeCurbs.embarcadero.filled));
  for (const [id, j] of Object.entries(fix.junctions)) {
    const c = j.nb;
    // Along the kerb from 30 m before the join to 30 m after it, a metre into the stone.
    for (let s = -30; s <= c.length + 30; s += 0.5) {
      const [tx, tz] = s < 0 ? c.inDir : s > c.length ? c.outDir : c.dir;
      const o = s < 0 ? c.from : s > c.length ? c.to : c.from, d = s < 0 ? s : s > c.length ? s - c.length : s;
      const x = o[0] + tx * d - tz * 8.4, z = o[1] + tz * d + tx * 8.4;
      assert(routeCurbs.contact(x, z) > 0.15, `${id}: no kerb at ${x.toFixed(1)},${z.toFixed(1)}`);
    }
  }
  // makeCurbs alone left a 16 m gap there (the promenade read it as a street to cross).
  const plain = makeCurbs(route, roads, world), c = fix.junctions.n24572000.nb;
  assert.equal(plain.contact(c.at[0] - c.dir[1] * 8.4, c.at[1] + c.dir[0] * 8.4), 0);
});

/** A turn: a quadratic Bezier from a lane point before the box to a lane point after it. */
function turnPath(from, fromDir, to, toDir) {
  const det = fromDir[0] * -toDir[1] - fromDir[1] * -toDir[0];
  const t = ((to[0] - from[0]) * -toDir[1] - (to[1] - from[1]) * -toDir[0]) / det, ctl = [from[0] + fromDir[0] * t, from[1] + fromDir[1] * t];
  const out = [];
  for (let k = 0; k <= 40; k++) { const f = k / 40, a = (1 - f) ** 2, b = 2 * (1 - f) * f, c = f * f; out.push([a * from[0] + b * ctl[0] + c * to[0], a * from[1] + b * ctl[1] + c * to[1]]); }
  return out;
}

test('every turn crosses the junction box on flat road: no curb, island or prop on its path', () => {
  for (const [id, j] of Object.entries(fix.junctions)) {
    const crossEdge = roads.edges.find((e) => e.id === j.cross), cp = crossEdge.points, cu = (() => { const d = sub(cp[1], cp[0]), l = Math.hypot(...d); return [d[0] / l, d[1] / l]; })();
    const crossAt = (t, v) => [cp[0][0] + cu[0] * t - cu[1] * v, cp[0][1] + cu[1] * t + cu[0] * v];
    const lane = (c, s, v, dir) => [c.at[0] + dir[0] * s - dir[1] * v, c.at[1] + dir[1] * s + dir[0] * v];
    const nb = j.nb, sb = j.sb, back = (u) => [-u[0], -u[1]];
    const turns = {
      // Northbound left into the cross street (the lead car's Broadway turn), from its left lane.
      'NB left': turnPath(lane(nb, -16, -3.5, nb.inDir), nb.inDir, crossAt(28, 2.75), cu),
      // Southbound right into the cross street, from its right lane.
      'SB right': turnPath(lane(sb, -20, 3.5, sb.inDir), sb.inDir, crossAt(26, 2.75), cu),
      // Out of the cross street: right turn north... the cross street leaves westward, so traffic in
      // arrives heading east: left onto northbound, right onto southbound.
      'cross left to NB': turnPath(crossAt(26, -2.75), back(cu), lane(nb, 22, -3.5, nb.outDir), nb.outDir),
      'cross right to SB': turnPath(crossAt(26, -2.75), back(cu), lane(sb, 20, 3.5, sb.outDir), sb.outDir),
    };
    for (const [name, path] of Object.entries(turns)) {
      for (let i = 1; i < path.length; i++) {
        const [x, z] = path[i], d = sub(path[i], path[i - 1]), l = Math.hypot(...d), n = [-d[1] / l, d[0] / l];
        for (const w of [-0.95, 0, 0.95]) {
          const px = x + n[0] * w, pz = z + n[1] * w;
          assert.equal(contact(px, pz), 0, `${id} ${name}: curb at ${px.toFixed(1)},${pz.toFixed(1)}`);
          assert.deepEqual(propsNear(world, px, pz, 0.3).map((p) => p.id), [], `${id} ${name}: prop`);
        }
      }
    }
  }
});

test('lane stripes stop at the stop bar and start after the far crosswalk', () => {
  const scene = { children: [], add(o) { this.children.push(o); } };
  addRoadMarkings(scene, route, roads, ground);
  const all = scene.children[0].geometry.getIndex().count / 6;
  const scene2 = { children: [], add(o) { this.children.push(o); } };
  const removed = clipStripes(addRoadMarkings(scene2, route, roads, ground));
  const g = scene2.children[0].geometry, pos = g.getAttribute('position'), idx = g.getIndex();
  assert(removed > 0 && idx.count / 6 === all - removed, `${removed} of ${all}`);
  for (let i = 0; i < idx.count; i += 6) for (let k = 0; k < 4; k++) {
    const v = idx.getX(i) + k;
    assert(!inPatch(patches, pos.getX(v), pos.getZ(v)), 'stripe inside a junction box');
  }
});

// ------------------------------------------------------------------ driving

function ride(r, rd, det, from, to) {
  const ints = makeIntersections(rd, signals, det.markings, det.furniture), rules = ints.forRoute(r), state = {};
  const curbs = r === route ? routeCurbs : makeCurbs(r, rd, world);
  let car = spawnCab(world, r, from), susp = restingSuspension(wheelSupports(car, curbs.contact)), worst = 0;
  const path = [];
  for (let t = 0; t < 60 * 200; t++) {
    const pos = r.nearest(car.x, car.z), stop = drivingRule(rules, state, ints.controls, pos.s, car.speed, t + 1);
    const fixtures = propsNear(world, car.x, car.z, 9).map((p) => ({ x: p.x, z: p.z, r: p.r, person: false }));
    const advanced = advanceCab(world, car, tourInput(r, car, pos, stop), fixtures, [], 1);
    ({ car, suspension: susp } = stepCurb(advanced, susp, curbs.contact, DT));
    worst = Math.max(worst, pos.dist);
    if (t % 6 === 0) path.push([car.x, car.z]);
    if (pos.s > to) return { arrived: true, hits: car.hits, worst, path };
  }
  return { arrived: false, hits: car.hits, worst, path };
}

test('the ride-along drives straight through both junctions in its lane, stopping at the bars on red', () => {
  const w = fix.junctions.n24572000.nb, b = fix.junctions.n24570000.nb;
  const from = route.nearest(w.from[0] - w.inDir[0] * 60, w.from[1] - w.inDir[1] * 60).s;
  const to = route.nearest(b.to[0] + b.outDir[0] * 40, b.to[1] + b.outDir[1] * 40).s;
  const run = ride(route, roads, detail, from, to);
  assert(run.arrived, JSON.stringify({ ...run, path: run.path.length }));
  assert.equal(run.hits, 0);
  assert(run.worst < 1.2, `cross-track ${run.worst.toFixed(2)} m`);
  // Off the DataSF straights, in world terms, through both boxes.
  for (const c of [w, b]) {
    const lines = straights(c);
    const near = run.path.filter(([x, z]) => along(c.from, c.inDir, [x, z]) > -40 && along(c.to, c.outDir, [x, z]) < 40);
    assert(near.length > 10);
    const off = Math.max(...near.map((q) => Math.min(...lines.map(([p, e]) => segDist(q, p, e)))));
    assert(off < Math.abs(lateral(c.from, c.inDir, c.to)) + 1.5, `${off.toFixed(2)} m off the carriageway`);
  }
  // The shipped ride swerved into the median.
  const was = ride(rawRoute, before, shipped, rawRoute.nearest(w.from[0] - w.inDir[0] * 60, w.from[1] - w.inDir[1] * 60).s,
    rawRoute.nearest(b.to[0] + b.outDir[0] * 40, b.to[1] + b.outDir[1] * 40).s);
  const swerve = Math.max(...was.path.map((q) => Math.min(...straights(w).map(([p, e]) => segDist(q, p, e))).valueOf()).filter((v) => v < 40));
  assert(swerve > 6, `shipped swerve ${swerve.toFixed(1)} m`);
});

test('traffic: the lead car keeps its lane, then turns onto Broadway through the box; oncoming cars stay in their carriageway', () => {
  const traffic = createTraffic(world, route, roads, intersections);
  const lead = traffic.vehicles.find((v) => v.kind === 'lead');
  assert.deepEqual(lead.path.streets.map((s) => s.id), ['c12553201', 'c12554201', 'c3142000']);
  const trace = [];
  let player = makeCar(0, 0, 0, 3);
  for (let tick = 0; tick < 60 * 120; tick++) {
    // The player rides 70 m east of the lead car, over the water: every car near it stays active.
    player = { ...player, x: lead.state.x + 70, z: lead.state.z, speed: 0 };
    traffic.nearby(player);
    traffic.update([], player, tick);
    if (tick % 6 === 0) trace.push([lead.state.x, lead.state.z]);
  }
  const w = fix.junctions.n24572000.nb, b = fix.junctions.n24570000, bnb = b.nb;
  const atWashington = trace.filter((q) => along(w.from, w.inDir, q) > -30 && along(w.to, w.outDir, q) < 30);
  assert(atWashington.length > 5);
  assert(Math.max(...atWashington.map((q) => Math.min(...straights(w).map(([p, e]) => segDist(q, p, e))))) < 3.7, 'kept the northbound carriageway');
  const broadway = roads.edges.find((e) => e.id === 'c3142000');
  // (it no longer parks at the end of Broadway: traffic carries on along the streets ahead, traffic.mjs)
  assert(trace.filter((q) => insideRibbon(q[0], q[1], broadway.points, broadway.widthM / 2)).length > 20, 'drives along Broadway');
  // Every point of the turn is on the northbound carriageway, in the box, or on Broadway.
  for (const q of trace.filter((p) => Math.hypot(p[0] - b.node[0], p[1] - b.node[1]) < 45)) {
    const ok = pointInPolygon(q[0], q[1], outline('n24570000')) || insideRibbon(q[0], q[1], broadway.points, broadway.widthM / 2)
      || ['c12554201', 'c12555202'].some((id) => { const e = roads.edges.find((x) => x.id === id); return insideRibbon(q[0], q[1], e.points, e.widthM / 2); });
    assert(ok, `lead car at ${q[0].toFixed(1)},${q[1].toFixed(1)}`);
  }
  // It holds its lane up to the box: no early swing toward the median node.
  // (the trace up to Broadway: the car carries on afterwards, and may cross this line again streets away)
  const upTo = trace.slice(0, trace.findIndex((q) => insideRibbon(q[0], q[1], broadway.points, broadway.widthM / 2)));
  const approach = upTo.filter((q) => along(bnb.from, bnb.inDir, q) > -40 && along(bnb.from, bnb.inDir, q) < -2);
  assert(approach.length > 3 && Math.max(...approach.map((q) => Math.abs(lateral(bnb.from, bnb.inDir, q)))) < 3.7);
  // Oncoming cars on the southbound carriageway: their paths stay on it (the shipped paths jogged 11 m).
  // (their first streets, `origin`: a car that has carried on or joined another street has a new path by now)
  const oncoming = traffic.vehicles.filter((x) => x.origin.path.streets.some((s) => ['c12554101', 'c12555102', 'c12553103'].includes(s.id)));
  assert(oncoming.length > 0);
  for (const v of oncoming) {
    for (let s = 0; s <= v.origin.path.length; s += 1) {
      const p = v.origin.path.at(s), q = [p.x, p.z];
      for (const [id, j] of Object.entries(fix.junctions)) {
        if (Math.hypot(q[0] - j.node[0], q[1] - j.node[1]) > 40) continue;
        const off = Math.min(...straights(j.sb).map(([a, e]) => segDist(q, a, e)));
        assert(off <= Math.abs(lateral(j.sb.from, j.sb.inDir, j.sb.to)) + 0.05, `${v.id} ${off.toFixed(2)} m off at ${id}`);
      }
    }
  }
});
