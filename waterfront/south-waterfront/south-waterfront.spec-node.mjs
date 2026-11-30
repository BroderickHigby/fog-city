// node --test waterfront/south-waterfront/south-waterfront.spec-node.mjs
// The south waterfront on the shipped SF files: placements against their sources, the surface
// rules (no new surface on the drawn ground, no two surfaces on one plane), clearances, budget
// and the collision/deck API guards.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import { prepareWorld } from '../world.mjs';
import { meshGroundHeight, groundWater } from '../../src/sim/world.ts';
import { makeFoot, stepFoot } from '../../src/sim/foot.ts';
import { planSouthWaterfront, planDigest, streetSegments, streetClearance, pointInPolygon, ferryTransform, GAP, FACE_OFFSET, CLEAR_ROAD_M, lineLength } from './plan.mjs';
import {lawnHeight, applyLawnUVs} from './lawns.js';
import {addGangway, addGreen} from './models.js';
import {RINCON_RESTAURANTS} from '../bay-bridge/rincon-restaurants.js';
import { SEAWALL, FERRY, PIER_ONE, PIER14, PIERS, SUPPRESS, SOUTH_STOPS, EXCLUDE, HARBOR } from './sites.mjs';
import { createSouthWaterfront, BUDGET } from './index.js';
import { addCentralBulkheads } from './central-bulkheads.js';
import { CENTRAL_BULKHEADS, CENTRAL_ROOF_BOXES } from './sites.mjs';
import { addNorthPierFronts, NORTH_PIER_BUILDINGS } from './north-piers.js';
import { Builder } from './models.js';

const TILES = new URL('../../public/tiles/sf/', import.meta.url);
const read = (f) => fs.readFileSync(new URL(f, TILES));
const rawRoads = JSON.parse(read('roads.json'));
const { world, roads, replacedPortBuildings } = prepareWorld(new Uint8Array(read('world.colliders.bin')), rawRoads, JSON.parse(read('boundary.json')));
const ground = (x, z) => meshGroundHeight(world, x, z);
const water = (x, z) => groundWater(world, x, z);
// The shipped records (before any loader removes the suppressed ones).
const shipped = new Map();
for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 4; iz++) {
  const f = new URL(`t${ix}_${iz}.collider.json`, TILES);
  if (fs.existsSync(f)) for (const b of JSON.parse(fs.readFileSync(f)).buildings) shipped.set(b.id, b);
}
const plan = planSouthWaterfront({ ground, water, roads, building: (id) => shipped.get(id) ?? null });
const streets = streetSegments(roads);
const drawn = (x, z) => !water(x, z);

function* samples(poly, step = 1.25) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const [x, z] of poly) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
  for (let x = x0; x <= x1; x += step) for (let z = z0; z <= z1; z += step) if (pointInPolygon(x, z, poly)) yield [x, z];
}
/** Strip surface as quads with a bilinear top. */
function stripQuads(s) {
  const out = [];
  for (let i = 1; i < s.outer.length; i++) out.push({ poly: [s.outer[i - 1], s.outer[i], s.inner[i], s.inner[i - 1]], top: Math.min(s.top[i - 1], s.top[i]) });
  return out;
}

test('Rincon planting leaves the crossing path and restaurant footprints clear', () => {
  const bed = plan.greens.find(g => g.id === 'rincon-oval');
  const round = plan.greens.find(g => g.id === 'rincon-round');
  assert.ok(lawnHeight(bed,327.7,434) > bed.top+2);
  assert.ok(plan.greens.every(g => !pointInPolygon(330,461,g.polygon)));
  for (const [x,z] of samples(round.polygon,.5)) {
    assert.ok(RINCON_RESTAURANTS.every(r => !pointInPolygon(x,z,r.footprint)));
  }
  const b=new Builder(), range=addGreen(b,bed), geometry=b.geometry();
  applyLawnUVs(geometry,[range]);
  const uv=geometry.getAttribute('lawnUv');
  for(let i=0;i<uv.count;i++) {
    assert.equal(uv.getZ(i),i<range.end ? 1 : 0);
    if(i<range.end) assert.ok(uv.getX(i)>0 && uv.getX(i)<1 && uv.getY(i)>0 && uv.getY(i)<1);
  }
  geometry.dispose();
});

test('the plan is deterministic', () => {
  const again = planSouthWaterfront({ ground, water, roads, building: (id) => shipped.get(id) ?? null });
  assert.deepEqual(planDigest(again), planDigest(plan));
});

test('every deck stands at least GAP above the drawn ground under it', () => {
  for (const d of plan.decks) {
    let worst = Infinity;
    for (const [x, z] of samples(d.polygon)) if (drawn(x, z)) worst = Math.min(worst, d.top - ground(x, z));
    assert.ok(worst >= GAP - 1e-6, `${d.id}: ${worst.toFixed(3)} m over the ground`);
  }
});

test('promenade strips and greens stand above the drawn ground', () => {
  for (const s of plan.strips) for (const q of stripQuads(s)) for (const [x, z] of samples(q.poly, 0.8)) {
    if (!drawn(x, z)) continue;
    assert.ok(q.top - ground(x, z) >= GAP - 0.02, `${s.id} at ${x.toFixed(1)},${z.toFixed(1)}: ${(q.top - ground(x, z)).toFixed(3)}`);
  }
  for (const gr of plan.greens) for (const [x, z] of samples(gr.polygon)) if (drawn(x, z)) assert.ok(gr.top - ground(x, z) >= GAP - 1e-6, gr.id);
});

test('no two added walkable surfaces share a plane where they overlap', () => {
  const surfaces = [...plan.decks.map((d) => ({ id: d.id, poly: d.polygon, top: d.top })), ...plan.strips.flatMap((s) => stripQuads(s).map((q, i) => ({ id: `${s.id}#${i}`, ...q })))];
  for (const s of surfaces) { const xs = s.poly.map((p) => p[0]), zs = s.poly.map((p) => p[1]); s.box = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)]; }
  for (let i = 0; i < surfaces.length; i++) for (let j = i + 1; j < surfaces.length; j++) {
    const a = surfaces[i], b = surfaces[j];
    if (a.id.split('#')[0] === b.id.split('#')[0]) continue;
    if (a.box[2] < b.box[0] || b.box[2] < a.box[0] || a.box[3] < b.box[1] || b.box[3] < a.box[1]) continue;
    for (const [x, z] of samples(a.poly, 2)) {
      if (!pointInPolygon(x, z, b.poly)) continue;
      assert.ok(Math.abs(a.top - b.top) >= GAP, `${a.id} and ${b.id} overlap on one plane at ${x.toFixed(1)},${z.toFixed(1)}`);
    }
  }
});

test('nothing solid stands on a carriageway; land parts stay clear of the ballpark and the public art', () => {
  for (const c of plan.colliders) assert.ok(streetClearance(streets, c.x, c.z) >= CLEAR_ROAD_M - 1e-6, `${c.id} at ${c.x},${c.z}`);
  for (const l of plan.lamps) assert.ok(streetClearance(streets, l.x, l.z) >= CLEAR_ROAD_M, l.id);
  const ballpark = EXCLUDE.find((e) => e.id === 'ballpark').z, cupid = EXCLUDE.find((e) => e.id === 'cupids-span');
  for (const p of [...plan.lamps, ...plan.benches, ...plan.colliders]) {
    assert.ok(p.z <= ballpark, `${p.id} south of the ballpark line`);
    assert.ok(Math.hypot(p.x - cupid.x, p.z - cupid.z) >= cupid.r, `${p.id} on Cupid's Span`);
  }
  for (const s of plan.strips) for (const p of [...s.outer, ...s.inner]) assert.ok(p[1] <= ballpark + 1, `${s.id} reaches the ballpark`);
  // Strips keep 2 m from every carriageway on their inner edge.
  for (const s of plan.strips) for (const p of s.inner) assert.ok(streetClearance(streets, p[0], p[1]) >= 1.99, `${s.id} inner edge near a street at ${p}`);
  // Decks never cover a carriageway.
  for (const d of plan.decks) for (const [x, z] of samples(d.polygon, 2)) assert.ok(streetClearance(streets, x, z) > 0, `${d.id} on a street at ${x},${z}`);
});

test('the seawall runs keep the bay on their left and sit on the game shore within 25 m', () => {
  for (const run of SEAWALL) {
    let wet = 0, n = 0;
    for (let i = 1; i < run.line.length; i++) {
      const [ax, az] = run.line[i - 1], [bx, bz] = run.line[i], L = Math.hypot(bx - ax, bz - az), nx = (bz - az) / L, nz = -(bx - ax) / L;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      n++; if (water(mx + nx * 25, mz + nz * 25)) wet++;
      // Somewhere within 25 m inland the drawn ground is dry.
      assert.ok([5, 10, 15, 20, 25].some((t) => drawn(mx - nx * t, mz - nz * t)), `${run.id} segment ${i} is far from the drawn shore`);
    }
    assert.ok(wet / n > 0.9, `${run.id}: bay on the left for ${wet}/${n}`);
  }
});

test('Pier 14 keeps its published 638 ft length; the Ferry gates land on the deck', () => {
  const L = Math.hypot(PIER14.end[0] - PIER14.root[0], PIER14.end[1] - PIER14.root[1]);
  assert.ok(Math.abs(L - 194.5) / 194.5 < 0.02, `Pier 14 is ${L.toFixed(1)} m`);
  for (const [id, d] of Object.entries(plan.stats.snaps)) assert.ok(d <= 2, `${id} gangway root ${d} m off the deck edge`);
  assert.deepEqual(plan.gangways.filter(g => FERRY.gates.some(gate => gate.id === g.id)).map(g => g.id), FERRY.gates.map(gate => gate.id));
  assert.ok(plan.walkable.some(w => w.id === 'hornblower-landing' && pointInPolygon(-80,-310,w.polygon)));
  assert.equal(plan.gangways.filter(g => g.id.endsWith('-float-gangway') || g.id === 'hornblower-float-1-gangway').length, 2);
  for (const fl of plan.floats) assert.ok(water(fl.x, fl.z), `${fl.id} float on dry ground`);
});

test('Pier 1 rests on its wharf and Gate B leaves the slip open', () => {
  const deck = plan.decks.find(d => d.id === 'pier-one');
  const buildings = world.tiles.flatMap(tile => tile.buildings ?? []);
  const shed = buildings.find(b => b.id === PIER_ONE.building);
  assert.equal(shed.baseY, deck.top);
  assert.ok(shed.footprint.every(([x,z]) => pointInPolygon(x,z,deck.polygon)));
  const gateBuilding = '201006.0009288';
  assert.ok([shed.id, gateBuilding].every(id => replacedPortBuildings.some(b => b.id === id)));
  assert.ok(!buildings.some(b => b.id === gateBuilding));
  assert.ok(plan.decks.some(d => d.id === 'gate-b-landing'));
  assert.ok(plan.floats.some(f => f.id === 'gate-b' && water(f.x, f.z)));
  assert.ok(water(-46,-138) && !plan.walkable.some(s => pointInPolygon(-46,-138,s.polygon)));
});

test('pier fronts follow the DataSF footprints and skins stand off their walls', () => {
  for (const pier of PIERS) {
    const rec = shipped.get(pier.building);
    assert.ok(rec, `${pier.id}: ${pier.building} missing from the shipped tiles`);
    const near = (p) => Math.min(...rec.footprint.map((q) => Math.hypot(q[0] - p[0], q[1] - p[1])));
    for (const side of pier.sides) for (const p of side) assert.ok(near(p) < 0.05, `${pier.id} side vertex ${p} is not a footprint vertex`);
    if (pier.front) assert.ok(near(pier.front[0]) < 0.05 && near(pier.front.at(-1)) < 0.05, `${pier.id} front ends are not footprint vertices`);
  }
  for (const f of [...plan.facades, ...plan.skins]) assert.ok(f.offset >= FACE_OFFSET - 1e-9, `${f.id} offset ${f.offset}`);
  for (const f of plan.facades) {
    // Every footprint vertex near the front lies behind the facade plane.
    const pier = PIERS.find((p) => p.id === f.id), rec = shipped.get(pier.building), pts = f.front;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i], L = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / L, dz = (bz - az) / L, nx = dz, nz = -dx;
      for (const [x, z] of rec.footprint) {
        const along = (x - ax) * dx + (z - az) * dz, out = (x - ax) * nx + (z - az) * nz;
        if (along > 1 && along < L - 1 && Math.abs(out) < 3) assert.ok(out <= f.offset - 0.05, `${f.id}: wall vertex ${x},${z} pokes through the front (${out.toFixed(2)} m)`);
      }
    }
  }
});

test('South Beach Harbor boats float on open water and never overlap', () => {
  assert.ok(plan.boats.length > 450, `${plan.boats.length} boats`);
  const sail = plan.boats.filter((b) => b.kind === 'sail').length / plan.boats.length;
  assert.ok(Math.abs(sail - HARBOR.sailShare) < 0.08, `sail share ${sail.toFixed(2)}`);
  const quads = plan.boats.map((b) => {
    const fx = Math.sin(b.heading), fz = -Math.cos(b.heading), rx = -fz, rz = fx, l = b.length / 2, w = b.beam / 2;
    return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([u, v]) => [b.x + fx * l * u + rx * w * v, b.z + fz * l * u + rz * w * v]);
  });
  for (const [i, q] of quads.entries()) for (const [x, z] of q) assert.ok(water(x, z), `${plan.boats[i].id} corner on dry ground`);
  for (let i = 0; i < quads.length; i++) for (let j = i + 1; j < quads.length; j++) {
    if (Math.hypot(plan.boats[i].x - plan.boats[j].x, plan.boats[i].z - plan.boats[j].z) > 14) continue;
    const c = [plan.boats[j].x, plan.boats[j].z];
    assert.ok(!pointInPolygon(c[0], c[1], quads[i]), `${plan.boats[i].id} and ${plan.boats[j].id} overlap`);
  }
});

test('the records to suppress exist in the shipped tiles; the nav stops are Embarcadero nodes', () => {
  for (const s of SUPPRESS) assert.ok(shipped.has(s.id), `${s.id} not shipped`);
  // The phantom towers are lidar returns of the Bay Bridge: far taller than their sheds.
  for (const s of SUPPRESS.filter((r) => r.kind === 'phantom')) {
    const tower = shipped.get(s.id), base = shipped.get(s.id.replace('-tower', ''));
    assert.ok(tower.topY - tower.baseY > 4 * (base.topY - base.baseY), s.id);
  }
  const ends = new Set(rawRoads.edges.filter((e) => e.name === 'The Embarcadero').flatMap((e) => [e.a, e.b]));
  for (const [id] of SOUTH_STOPS) assert.ok(ends.has(id), `${id} is not on The Embarcadero`);
});

test('the Ferry deck meets the landmark: its inner edge is the placed footprint wall', () => {
  const fb = ferryTransform();
  const [n, e] = [fb.toWorld(101.38, 50.81), fb.toWorld(-101.21, 50.76)];
  const deck = FERRY.decks[0].polygon;
  const close = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.3;
  assert.ok(deck.some((p) => close(p, n)) && deck.some((p) => close(p, e)), 'bay wall corners');
  for (const f of plan.flags) assert.ok(f.y > ground(f.x, f.z) + 12, 'flags stand on the roof');
});

test('the module builds within budget and its API is guarded', () => {
  const scene = new T.Scene();
  const t0 = performance.now();
  const sw = createSouthWaterfront(scene, { world, roads });
  const ms = performance.now() - t0;
  sw.update({ x: 520, z: 1600 }, 12, { position: { x: 520, z: 1600 } });
  const info = sw.info();
  assert.ok(ms < 3000, `build ${ms.toFixed(0)} ms`);
  assert.ok(info.triangles.total < 300000, `${info.triangles.total} triangles`);
  assert.ok(info.draws <= 26, `${info.draws} draws`);
  assert.ok(info.counts.boatsNear <= BUDGET.boatNearMax);
  assert.deepEqual(info.errors, []);
  // Collision guard: circles near the promenade, none for bad input, a kill switch.
  const near = sw.nearby({ x: 300, z: 380 });
  assert.ok(near.length > 0 && near.every((c) => Number.isFinite(c.x) && c.r > 0 && c.person === false));
  assert.deepEqual(sw.nearby({ x: NaN, z: 0 }), []);
  assert.deepEqual(sw.nearby(null), []);
  sw.setCollision(false); assert.deepEqual(sw.nearby({ x: 300, z: 380 }), []); sw.setCollision(true);
  // Deck heights: the Ferry bayside deck, nothing off the decks.
  const bay = plan.decks.find((d) => d.id === 'ferry-bayside');
  assert.equal(sw.deckHeight(140, -40), bay.top);
  assert.equal(sw.deckHeight(-900, -900), null);
  assert.equal(sw.deckHeight(NaN, 3), null);
  sw.setWeather('clear'); assert.equal(sw.info().lampsOn, false);
  sw.setWeather('fog'); assert.equal(sw.info().lampsOn, true);
  sw.dispose();
  assert.equal(scene.children.length, 0);
  assert.deepEqual(sw.nearby({ x: 300, z: 380 }), []);
  assert.throws(() => createSouthWaterfront(null, { world }), TypeError);
});

test('stretch lengths match the traced runs', () => {
  for (const run of SEAWALL) assert.ok(Math.abs(plan.stats.strips[run.id].length - lineLength(run.line)) < 0.2);
});

test('the stock north pier fronts and cafe generate their labels while the restored Pier 19 entrance owns its cast inscription', () => {
  const wanted = new Set(NORTH_PIER_BUILDINGS);
  const records = new Map(world.tiles.flatMap(tile => tile.buildings).filter(b => wanted.has(b.id)).map(b => [b.id, b]));
  assert.equal(records.size, wanted.size);
  const builder = new Builder();
  const labels = addNorthPierFronts(builder, records, ground);
  assert.deepEqual(labels.map(({ text }) => text), [
    'PIER 23', 'PIER 23 CAFE', 'PIER 27', 'PIER 29', 'PIER 31', 'PIER 33', 'PIER 35',
  ]);
  assert.ok(builder.triangles > 600 && builder.triangles < 3500);
  assert.ok(builder.p.every(Number.isFinite));
  for (const label of labels) {
    const [x, y, z] = label.P(label.x, label.y, label.z);
    assert.ok(y > ground(x, z) + 2, label.text);
  }
});


test('historic central entrances replace their baked survey walls and roof boxes', () => {
  const physicsIds = new Set(world.tiles.flatMap(tile => tile.buildings).map(b => b.id));
  const removedIds = new Set(replacedPortBuildings.map(b => b.id));
  for (const id of CENTRAL_BULKHEADS) {
    assert.ok(physicsIds.has(id) && removedIds.has(id), id);
  }
  for (const id of CENTRAL_ROOF_BOXES) {
    assert.ok(!physicsIds.has(id) && removedIds.has(id), id);
  }
  const builder = new Builder(), lighting = {p:[],c:[]};
  const labels = addCentralBulkheads(builder, shipped, ground, lighting);
  assert.deepEqual(labels.map(label => label.text), ['PIER 3','PIER 1½','PIER 1','PIER 5']);
  // The nameplates are fixed to their individual entrances, in north-to-south order.
  const centers = Object.fromEntries(labels.map(label => [label.text, label.P(label.x,label.y,label.z)]));
  const northToSouth = ['PIER 5','PIER 3','PIER 1½','PIER 1'].map(name => centers[name][2]);
  assert.deepEqual(northToSouth, [...northToSouth].sort((a,b) => a-b));
  assert.ok(builder.p.every(Number.isFinite) && builder.triangles > 600);
  assert.equal(lighting.p.length,lighting.c.length);
  assert.ok(lighting.p.length > 0 && lighting.p.every(Number.isFinite));
});

test('Pier 1 south street wing has four lower openings and eight upper windows on the surveyed wall', () => {
  const scene = new T.Scene();
  const sw = createSouthWaterfront(scene, {world, roads, labels: false});
  try {
    const glass = scene.getObjectByName('Pier 1 sash glass');
    const plaster = scene.getObjectByName('Pier 1 scored stucco');
    assert.ok(glass && plaster);
    const ring = shipped.get(CENTRAL_BULKHEADS[0]).footprint;
    const [ax, az] = ring[0], [endX, endZ] = ring[8];
    const along = new T.Vector3(endX-ax, 0, endZ-az).normalize();
    const outward = new T.Vector3(-along.z, 0, along.x);
    const floor = ground((ax + endX)/2, (az + endZ)/2) - .06;
    const end = new T.Vector3(endX, floor, endZ);
    const ray = new T.Raycaster();
    ray.ray.direction.copy(outward).negate();
    function groupsAt(height) {
      let count = 0, previous = -Infinity;
      for (let u = .05; u < 20.6; u += .10) {
        ray.ray.origin.copy(end).addScaledVector(along, u-20.6).addScaledVector(outward, 2);
        ray.ray.origin.y += height;
        const hit = ray.intersectObject(glass)[0];
        if (!hit) continue;
        const face = ray.intersectObject(plaster)[0];
        assert.ok(hit.distance > 2.08 && (!face || face.distance > hit.distance), 'clear opening behind the street wall');
        if (u - previous > .28) count++;
        previous = u;
      }
      return count;
    }
    assert.equal(groupsAt(1.62), 4);
    assert.equal(groupsAt(7.22), 8);
    assert.equal(plaster.geometry.attributes.uv.count, plaster.geometry.attributes.position.count);
    sw.update({x: endX, z: endZ}, 0);
    assert.ok(glass.visible && plaster.visible);
    sw.update({x: endX+1500, z: endZ}, 1);
    assert.ok(!glass.visible && !plaster.visible);
    sw.update({x: endX, z: endZ}, 2);
    assert.ok(glass.visible && plaster.visible);
  } finally {
    sw.dispose();
  }
});


test('Ferry and Pier 3 walking heights match the rendered gangways and float landings', () => {
  const sw=createSouthWaterfront(new T.Scene(),{world,roads,quality:'low',labels:false});
  try {
    assert.equal(sw.plan.gangways.length,8);
    for (const ramp of sw.plan.gangways) {
      const solid=new Builder();
      addGangway(solid,new Builder(),ramp);
      const vertex=(i)=>new T.Vector3().fromArray(solid.p,i*3);
      // The first two triangles are the drawn top at the handrails, above the steel soffit.
      const plane=new T.Plane().setFromCoplanarPoints(vertex(0),vertex(1),vertex(2));
      const [ax,az]=ramp.a,[bx,bz]=ramp.b,L=Math.hypot(bx-ax,bz-az);
      const dx=(bx-ax)/L,dz=(bz-az)/L;
      const at=(along,across=0)=>[ax+along*dx+across*dz,az+along*dz-across*dx];
      for(const t of [.2,.35,.5,.75,.9]) for(const side of [-.499,0,.499]) {
        const [x,z]=at(t*L,side*ramp.width);
        const y=-(plane.constant+plane.normal.x*x+plane.normal.z*z)/plane.normal.y;
        // At an oblique landfall, part of one rail can still overlap the shore deck.
        const covers=sw.plan.decks.filter(deck=>pointInPolygon(x,z,deck.polygon));
        const visibleTop=Math.max(y,...covers.map(deck=>deck.top));
        assert.ok(Math.abs(sw.deckHeight(x,z)-visibleTop)<1e-6,ramp.id+' walking plane');
      }
      for(const sign of [-1,1]) {
        const off=at(L/2,sign*(ramp.width/2+.025));
        assert.equal(sw.deckHeight(...off),null,ramp.id+' edge over water');
      }
      // Walk off each end so the quay, sloped floor and floating dock exchange support.
      const walk = { throttle: 1, steer: 0, brake: 0, actions: 0 };
      for (const direction of [1, -1]) {
        const [x, z] = at(direction === 1 ? -.35 : L + .35);
        const startY = sw.deckHeight(x, z);
        assert.ok(Number.isFinite(startY), ramp.id + ' landing');
        let walker = makeFoot(x, startY, z, Math.atan2(direction * dx, -direction * dz));
        let progress = 0;
        for (let tick = 0; progress < L + .7 && tick < 1200; tick++) {
          walker = stepFoot(world, walker, walk, [], sw.nearby(walker), sw.deckHeight);
          const floor = sw.deckHeight(walker.x, walker.z);
          assert.ok(Number.isFinite(floor) && Math.abs(walker.y - floor) < .01, ramp.id + ' foot height');
          progress = direction * ((walker.x - x) * dx + (walker.z - z) * dz);
        }
        assert.ok(progress >= L + .7, ramp.id + ' failed crossing in direction ' + direction);
      }
    }
    for(const fl of sw.plan.floats){
      assert.equal(sw.deckHeight(fl.x,fl.z),fl.top,fl.id+' boarding float center');
      const dx=Math.cos(fl.heading),dz=Math.sin(fl.heading);
      for (const sign of [-1,1]) {
        const offset=sign*(fl.width/2-.01);
        assert.equal(sw.deckHeight(fl.x+dx*offset,fl.z+dz*offset),fl.top);
        const outside=sign*(fl.width/2+.05);
        assert.equal(sw.deckHeight(fl.x+dx*outside,fl.z+dz*outside),null);
      }
    }
  } finally { sw.dispose(); }
});
