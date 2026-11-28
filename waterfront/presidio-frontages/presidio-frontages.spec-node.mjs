// node --test waterfront/presidio-frontages/presidio-frontages.spec-node.mjs
// The Presidio frontages on the shipped SF files and the waterfront's own world: walls on the
// DataSF footprints, the store at its listed point, the East Beach lot on the NPS records, the
// curb cuts at the two real drives, the surfaces file, the lot streets without sidewalks, the
// street-detail correction, and a drive from Mason St through a cut into a stall with the
// game's own car, suspension and curb physics.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { decodeColliderPack } from '../../src/sim/pack.ts';
import { replaceLandmarkWorld } from '../../src/io/landmark-world.ts';
import { pointInPolygon, meshGroundHeight } from '../../src/sim/world.ts';
import { propsFromStreetDetail, propIndex, propsNear } from '../../src/sim/props.ts';
import { prepareWorld, prepareStreetDetail } from '../world.mjs';
import { makeCurbs } from '../curbs.mjs';
import { trimJunctionCurbs } from '../embarcadero/curbs.mjs';
import { createNeighborhoodCurbs } from '../neighborhood-curbs.mjs';
import { advanceCab, DT } from '../journey.mjs';
import { stepCurb, wheelSupports, restingSuspension, wheelOffsets } from '../suspension.mjs';
import { vehicleCircles } from '../street-vehicles.mjs';
import { makeCar } from '../../src/sim/car.ts';
import {
  createPresidioSite, presidioSite, presidioSurfaces, curbRoads, correctEastBeachStreetDetail, correctFrontageStorefronts, toUV, fromUV, REPLACED_STOREFRONTS,
  REPLACED_BUILDINGS, WAREHOUSES, CRISSY_CAMPUS, STORE, LOT, LOT_EDGES, LOT_JUNCTIONS, NPS_LOT_POINT, NPS_TRAIL_LINES, ROUTE_END,
} from './site.mjs';
import { surfacesText } from './make-surfaces.mjs';
import { oldMasonTrees } from '../presidio/old-mason-parking.mjs';

const dir = new URL('../../public/tiles/sf/', import.meta.url);
const read = (f) => fs.readFileSync(new URL(f, dir));
const json = (f) => JSON.parse(read(f));
const manifest = json('manifest.json');
// The waterfront's world, route and curbs exactly as main.js builds them.
const { world, route, roads } = prepareWorld(new Uint8Array(read(manifest.worldColliders)), json('roads.json'), json('boundary.json'));
const shipped = { markings: json('street-markings.json'), furniture: json('street-furniture.json'), signs: json('street-signs.json') };
const detail = prepareStreetDetail(shipped);
const shippedTrees = json('street-trees.json');
const trees = { ...shippedTrees, trees: [...shippedTrees.trees, ...oldMasonTrees(fromUV)] };
world.props = propsFromStreetDetail({ furniture: detail.furniture, trees, signs: detail.signs });
propIndex(world);
const routeCurbs = trimJunctionCurbs(makeCurbs(route, roads, world), { roads, world });
const presidio = createPresidioSite({ world, roads, routeCurbs });
const site = presidioSite(roads);
const tiles = replaceLandmarkWorld(decodeColliderPack(read(manifest.worldColliders)).tiles, 'sf').tiles;
const records = new Map(tiles.flatMap((t) => t.buildings).filter((b) => REPLACED_BUILDINGS.includes(b.id)).map((b) => [b.id, b]));
const local = ([lon, lat]) => [(lon + 122.3937) * 88075.7734, -(lat - 37.7955) * 110992.5853];

function edgeDistance(poly, x, z) {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % poly.length], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    best = Math.min(best, Math.hypot(ax + t * dx - x, az + t * dz - z));
  }
  return best;
}

test('the replaced records are the shipped footprints, and every drawn wall lies on them', () => {
  assert.equal(records.size, REPLACED_BUILDINGS.length);
  for (const b of site.buildings) {
    const rec = records.get(b.record);
    for (const [x, z] of b.ring) assert.ok(edgeDistance(rec.footprint, x, z) < 0.45, `${b.id} corner (${x}, ${z}) is ${edgeDistance(rec.footprint, x, z).toFixed(2)} m off ${b.record}`);
  }
  // Coverage: the drawn plan and the collider agree on a 0.5 m grid (walls and links together).
  for (const id of new Set(WAREHOUSES.map(w => w.record))) {
    const rec = records.get(id);
    const rings = [...site.buildings, ...site.links].filter((b) => b.record === id).map((b) => b.ring);
    const xs = rec.footprint.map((p) => p[0]), zs = rec.footprint.map((p) => p[1]);
    let inRec = 0, both = 0, drawnOnly = 0;
    for (let x = Math.min(...xs); x <= Math.max(...xs); x += 0.5) for (let z = Math.min(...zs); z <= Math.max(...zs); z += 0.5) {
      const r = pointInPolygon(x, z, rec.footprint), d = rings.some((g) => pointInPolygon(x, z, g));
      if (r) inRec++;
      if (r && d) both++;
      if (d && !r) drawnOnly++;
    }
    assert.ok(both / inRec > 0.985, `${id}: drawn plan covers ${(100 * both / inRec).toFixed(1)}% of the footprint`);
    assert.ok(drawnOnly / inRec < 0.012, `${id}: ${(100 * drawnOnly / inRec).toFixed(1)}% drawn outside the footprint`);
  }
  // Seven warehouses (Presidio Trust), ridge at the footprint's LiDAR top.
  assert.equal(WAREHOUSES.length, 7);
  for (const w of WAREHOUSES) assert.equal(w.ridge, records.get(w.record).topY);
});

test('the campus preserves the historic collider and supplies walls for both new wings', () => {
  const centre = CRISSY_CAMPUS.find(b => b.id === 'historic-center');
  const [cx, cz] = fromUV((centre.u[0] + centre.u[1]) / 2, (centre.v[0] + centre.v[1]) / 2);
  assert.ok(pointInPolygon(cx, cz, records.get('201006.0006616').footprint));
  for (const b of CRISSY_CAMPUS.filter(b => b.across)) {
    const [x, z] = fromUV(b.u[0], (b.v[0] + b.v[1]) / 2);
    assert.ok(presidio.nearby({x,z},1).some(w => Math.hypot(x-w.x,z-w.z) <= w.r));
  }
  const [x,z] = fromUV(-5232,-1764);
  assert.equal(presidio.nearby({x,z},3).length,0, 'courtyard between wings remains open');
});

test('the store is the warehouse that holds the listed entrance point', () => {
  const [x, z] = local([STORE.listing.lon, STORE.listing.lat]);
  const holder = site.buildings.filter((b) => pointInPolygon(x, z, b.ring)).map((b) => b.id);
  assert.deepEqual(holder, [STORE.building]);
  const [u] = toUV(x, z), w4 = WAREHOUSES.find((w) => w.id === STORE.building);
  assert.ok(u - w4.u[0] > 3 && u - w4.u[0] < 6, 'the entrance is at the west end, beside the deck');
  // The main sign is on the Mason St wall and fits under the eave.
  const base = Math.min(...site.buildings.find((b) => b.id === STORE.building).ring.map(([px, pz]) => meshGroundHeight(world, px, pz)));
  assert.ok(base + STORE.sign.y[1] < w4.eave - 0.2);
  assert.ok(STORE.sign.u[0] > w4.u[0] && STORE.sign.u[1] < w4.u[1]);
});

test('the one registered storefront on the replaced footprints is the pet store, in 1188, and the frontage takes its sign', () => {
  const doc = json('storefronts.json');
  const on = doc.storefronts.filter((r) => REPLACED_BUILDINGS.includes(r.buildingId));
  assert.deepEqual(on.map((r) => r.id), [...REPLACED_STOREFRONTS]);
  assert.equal(on[0].naics, '459910', 'NAICS 459910: pet and pet supplies retailers');
  const [u] = toUV(on[0].x, on[0].z), w4 = WAREHOUSES.find((w) => w.id === STORE.building);
  assert.ok(u > w4.u[0] && u < w4.u[1], 'on the 1188 warehouse');
  const out = correctFrontageStorefronts(doc);
  assert.equal(out.storefronts.length, doc.storefronts.length - 1);
  assert.equal(doc.storefronts.length, json('storefronts.json').storefronts.length, 'input unchanged');
});

test('the lot holds the NPS lot point, its aisle carries the NPS East Beach loop, and it misses every building', () => {
  const [px, pz] = local(NPS_LOT_POINT);
  assert.ok(pointInPolygon(px, pz, site.lot.strip), 'NPS EAST BEACH PARKING LOT lies on the strip');
  const [, pv] = toUV(px, pz);
  assert.ok(pv > LOT.aisle[0] - 1 && pv < LOT.aisle[1] + 1, 'the NPS point is on the aisle');
  // NPS road 26326 runs (-4929.9, -1180.8) -> (-5064.6, -1160.1) along the aisle.
  for (const [x, z] of [[-4929.9, -1180.8], [-5064.6, -1160.1]]) {
    const [, v] = toUV(x, z);
    assert.ok(v > LOT.aisle[0] && v < LOT.aisle[1], `NPS aisle vertex v ${v.toFixed(2)}`);
  }
  for (const t of tiles) for (const b of t.buildings) for (const ring of Object.values(site.lot)) {
    if (ring === site.lot.island) continue;
    for (const [x, z] of b.footprint) assert.ok(!pointInPolygon(x, z, ring), `${b.id} stands in the lot`);
  }
});

test('each real drive gets a flared curb cut, and the strip is whole elsewhere', () => {
  const drives = presidio.cuts.filter((c) => c.id === 'east' || c.id === 'west');
  assert.equal(drives.length, 2);
  for (const cut of drives) {
    assert.ok(cut.gap && cut.gap.width > 12, `${cut.id}: makeCurbs leaves a gap`);
    assert.equal(cut.flares.length, 2);
    // Profile along the middle of the north curb band, across the drive.
    const [nu, nv] = toUV(...cut.node);
    const v = nv - 5.7 - 1.2;
    const h = (du) => { const [x, z] = fromUV(nu + du, v); return Math.max(routeCurbs.contact(x, z), presidio.contact(x, z)); };
    for (let du = -(cut.drive.half - 0.15); du <= cut.drive.half - 0.15; du += 0.25) assert.ok(h(du) < 0.005, `${cut.id}: flush across the drive at ${du}`);
    for (const du of [-12, -9, -7, -6, 6, 7, 9, 12]) assert.ok(h(du) > 0.155, `${cut.id}: curb stands at ${du}: ${h(du)}`);
    // The flares fall monotonically from the curb top to the road.
    for (const s of [-1, 1]) {
      let last = Infinity;
      for (let d = cut.drive.half + 1.6; d >= cut.drive.half; d -= 0.1) { const y = h(s * d); assert.ok(y <= last + 1e-6); last = y; }
    }
  }
});

test('surfaces.json is the file this module generates, paved first, and it registers the lot', () => {
  assert.equal(fs.readFileSync(new URL('./surfaces.json', import.meta.url), 'utf8'), surfacesText());
  const sites = presidioSurfaces(roads);
  assert.equal(sites[0].areas[0].kind, 'meadow', 'the island comes before the paved west block that holds it');
  const kind = presidio.surfaceKind;
  const at = (u, v) => kind(...fromUV(u, v));
  assert.equal(at(-4772.8, -1952), 'pavement');
  assert.equal(at(-4790, -1925), 'pavement');
  assert.equal(at(-4905, -1915), 'meadow');
  assert.equal(at(-4890, -1930), 'pavement');
  assert.equal(at(-4700, -1880), 'meadow');
  assert.equal(at(-4700, -1814.5), 'pavement', 'Bay Trail');
  assert.equal(at(-4700, -1700), null);
});

test('the lot streets lose their raised sidewalks; other streets keep theirs', () => {
  const probe = (r) => {
    const side = createNeighborhoodCurbs(r, world, { route, markings: detail.markings });
    let max = 0;
    for (const [u, v] of [[-4746.5, -1880], [-4741.5, -1870], [-4813, -1880], [-4808.6, -1860], [-4700, -1908], [-4700, -1899.5]]) {
      const [x, z] = fromUV(u, v);
      side.prime({ x, z, heading: 0, speed: 0 });
      max = Math.max(max, side.contact(x, z), side.contact(x + 0.5, z), side.contact(x - 0.5, z), side.contact(x, z + 0.5), side.contact(x, z - 0.5));
    }
    side.dispose();
    return max;
  };
  assert.ok(probe(roads) > 0.1, 'the shipped data gives the lot streets sidewalks');
  assert.equal(probe(curbRoads(roads)), 0);
  const changed = curbRoads(roads).edges.filter((e, i) => e !== roads.edges[i]).map((e) => e.id).sort();
  assert.deepEqual(changed, [...LOT_EDGES, 'presidio-frontages:old-mason-west-drive', 'presidio-frontages:route-end-drive'].sort());
  assert.equal(curbRoads(roads).edges.at(-1).kind, 'alley', 'the route-end stub gets no strip of its own');
});

test('the street-detail correction drops only the lot junctions, their stop signs and name posts', () => {
  const before = JSON.stringify(shipped);
  const out = correctEastBeachStreetDetail(shipped);
  assert.equal(JSON.stringify(shipped), before, 'input unchanged');
  const lot = new Set(LOT_JUNCTIONS);
  assert.ok(shipped.markings.junctions.some((j) => lot.has(j.id)));
  assert.equal(out.markings.junctions.length, shipped.markings.junctions.filter((j) => !lot.has(j.id)).length);
  // world.mjs serves the corrected detail (the integration).
  assert.ok(!detail.markings.junctions.some((j) => lot.has(j.id)), 'prepareStreetDetail applies the correction');
  assert.ok(out.signs.corners.every((c) => !lot.has(c.node)) && out.furniture.stopSigns.every((s) => !lot.has(s.node)));
  assert.ok(out.markings.junctions.some((j) => j.id === 'n51533000'), 'the Mason St junction at the drive keeps its crosswalk');
});

test('parked cars sit in stalls, clear of each other, props and buildings', () => {
  const cars = presidio.parkedCars(world);
  assert.ok(cars.length >= 10 && cars.length <= 16, `${cars.length} cars`);
  for (const v of cars) {
    assert.ok(v.id.startsWith('parked:presidio-lot:'));
    assert.ok(pointInPolygon(v.state.x, v.state.z, site.lot.strip));
    for (const c of vehicleCircles(v)) {
      assert.ok(propsNear(world, c.x, c.z, c.r).every((o) => Math.hypot(o.x - c.x, o.z - c.z) > c.r + o.r));
      for (const w of cars) if (w !== v) for (const d of vehicleCircles(w)) assert.ok(Math.hypot(d.x - c.x, d.z - c.z) > c.r + d.r - 0.05, `${v.id} overlaps ${w.id}`);
    }
  }
});

for (const which of ['east', 'west']) test(`a cab drives from Mason St through the ${which} cut into the lot and stops in a free stall`, () => {
  const cut = presidio.cuts.find((c) => c.id === which);
  const [nu, nv] = toUV(...cut.node);
  // Westbound on Mason St, right lane, 45 m east of the drive; north up the drive; west along the aisle.
  const cars = presidio.parkedCars(world);
  // The nearest free north-row stall at least 20 m west of the drive: between parked cars.
  const free = presidio.site.stalls.filter((s) => s.row === 'north' && s.u < nu - 20 && !cars.some((v) => Math.hypot(v.state.x - s.x, v.state.z - s.z) < 2)).sort((a, b) => b.u - a.u)[0];
  const P = (u, v) => fromUV(u, v);
  const path = [P(nu + 45, nv + 2.6), P(nu + 12, nv + 2.6), P(nu + 1.5, nv - 6), P(cut.drive.u + 0.6, nv - 30), P(cut.drive.u + 0.6, -1946),
    P(nu - 6, LOT.aisle[0] + 3.2), P(free.u + 7, LOT.aisle[0] + 3.0), P(free.u + 1.5, LOT.aisle[0] + 1.0), [free.x, free.z]];
  const [sx, sz] = path[0], [tx, tz] = path[1];
  let car = makeCar(sx, sz, Math.atan2(tx - sx, -(tz - sz)), meshGroundHeight(world, sx, sz));
  const tire = (x, z) => routeCurbs.contact(x, z) || presidio.contact(x, z);
  let susp = restingSuspension(wheelSupports(car, tire));
  let k = 1, maxCurb = 0, hits = 0, ticks = 0, maxStep = 0;
  const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  while (ticks++ < 60 * 90) {
    while (k < path.length - 1 && Math.hypot(path[k][0] - car.x, path[k][1] - car.z) < 4.5) k++;
    const [wx, wz] = path[k], last = k === path.length - 1, dist = Math.hypot(wx - car.x, wz - car.z);
    const err = angle(Math.atan2(wx - car.x, -(wz - car.z)) - car.heading);
    const target = last ? Math.min(3, Math.sqrt(2.5 * Math.max(0, dist - 0.6))) : Math.abs(err) > 0.5 ? 3.5 : 7;
    const input = { throttle: Math.max(0, Math.min(1, (target - car.speed) * 0.5)), brake: last && dist < 0.8 ? 1 : Math.max(0, Math.min(1, (car.speed - target) * 0.4)), steer: Math.max(-1, Math.min(1, err * (1.85 + car.speed * 0.17) - car.yawRate * 0.32)), actions: 0 };
    const contacts = [];
    const before = car;
    const advanced = advanceCab(world, car, input, [...presidio.nearby(car), ...cars.flatMap((v) => vehicleCircles(v))], contacts, Math.min(1, susp.traction));
    ({ car, suspension: susp } = stepCurb(advanced, susp, tire, DT, before));
    hits += contacts.length;
    const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
    for (const [right, rear] of wheelOffsets) maxCurb = Math.max(maxCurb, tire(car.x + cos * right - sin * rear, car.z + sin * right + cos * rear));
    maxStep = Math.max(maxStep, Math.abs(car.y - before.y));
    if (last && dist < 1.2 && Math.abs(car.speed) < 0.05) break;
  }
  const [cu, cv] = toUV(car.x, car.z);
  assert.ok(Math.hypot(car.x - free.x, car.z - free.z) < 1.5, `stopped ${Math.hypot(car.x - free.x, car.z - free.z).toFixed(2)} m from the stall (u ${cu.toFixed(1)}, v ${cv.toFixed(1)}) after ${ticks} ticks`);
  assert.equal(hits, 0, 'no contact with a building, a parked car or a fixture');
  assert.ok(maxCurb < 0.02, `no tyre met a curb through the cut (max ${maxCurb.toFixed(3)} m)`);
});

test('the route end at Crissy Field: the north walk is whole, the south walk opens only at the real drive', () => {
  const end = presidio.cuts.find((c) => c.id === 'route-end');
  assert.ok(end, 'route-end cut');
  const node = roads.nodes.find((n) => n.id === 'n51523000');
  const [nu, nv] = toUV(node.x, node.z);
  // The side-street strip as main.js streams it (createCurbView with curbRoads).
  const side = createNeighborhoodCurbs(curbRoads(roads), world, { route, markings: detail.markings });
  side.prime({ x: node.x, z: node.z, heading: 0, speed: 0 });
  const h = (du, sign) => { const [x, z] = fromUV(nu + du, nv + sign * (5.7 + 1.2)); return Math.max(routeCurbs.contact(x, z), side.contact(x, z), presidio.contact(x, z)); };
  // Before: the shipped curbs leave both sides open for 12 m.
  const shippedSide = createNeighborhoodCurbs(roads, world, { route, markings: detail.markings });
  shippedSide.prime({ x: node.x, z: node.z, heading: 0, speed: 0 });
  const before = (du, sign) => { const [x, z] = fromUV(nu + du, nv + sign * (5.7 + 1.2)); return Math.max(routeCurbs.contact(x, z), shippedSide.contact(x, z)); };
  assert.ok([-3, 0, 3, 6].every((du) => before(du, -1) === 0 && before(du, 1) === 0), 'the shipped gap is there');
  for (let du = -16; du <= 14; du += 0.5) assert.ok(h(du, -1) > 0.155, `north walk at ${du}`);
  const d = end.drive.u - nu;
  for (let du = d - end.drive.half + 0.3; du <= d + end.drive.half - 0.1; du += 0.25) assert.ok(h(du, 1) < 0.005, `south drive flush at ${du}`);
  for (const du of [-12, -9, d + end.drive.half + 1.6, 4, 6, 9, 12]) assert.ok(h(du, 1) > 0.155, `south walk at ${du}`);
  side.dispose(); shippedSide.dispose();
  // The drive leads into the lot NPS marks as parking (POI 22682).
  const [px, pz] = local(ROUTE_END.lotPoint);
  const [fx, fz] = end.stub[1];
  assert.ok(Math.hypot(px - fx, pz - fz) < 45, `drive end ${Math.hypot(px - fx, pz - fz).toFixed(1)} m from the NPS parking point`);
  assert.equal(presidio.surfaceKind(...end.stub[1]), 'pavement');
});

test('Old Mason parking matches the NPS location and keeps the fleet, planting islands and aisles separated', () => {
  const lot = site.terminusLot, vehicles = presidio.terminusParkedCars();
  assert.ok(pointInPolygon(...local(ROUTE_END.lotPoint),lot.boundary));
  assert.equal(presidio.surfaceKind(...local(ROUTE_END.lotPoint)), 'pavement');
  assert.equal(lot.stalls.length, 201);
  assert.equal(vehicles.length, 24);
  for (const [,x,z] of oldMasonTrees(fromUV)) {
    assert.ok(propsNear(world,x,z,.5).some(o=>o.kind==='tree' && Math.hypot(o.x-x,o.z-z)<.01));
  }
  for (const ring of lot.planters) {
    const center = ring.reduce(([x,z],[a,b]) => [x+a/ring.length,z+b/ring.length], [0,0]);
    assert.equal(presidio.surfaceKind(...center),'meadow');
    assert.equal(presidio.contact(...center),.14);
  }
  for (const [i,v] of vehicles.entries()) {
    assert.ok(lot.stalls.some(stall => Math.hypot(stall.x-v.state.x,stall.z-v.state.z)<.001));
    for (const c of vehicleCircles(v)) {
      assert.equal(presidio.contact(c.x,c.z),0);
      for (const other of vehicles.slice(i+1)) for (const o of vehicleCircles(other)) {
        assert.ok(Math.hypot(c.x-o.x,c.z-o.z)>c.r+o.r-.05, v.id+' overlaps '+other.id);
      }
    }
  }
});

for (const [name,u] of [['east',ROUTE_END.drive.u],['west',-5516.0]]) {
  test('a cab drives from Old Mason Street into the route-end lot through its '+name+' entrance', () => {
    const [x,z] = fromUV(u,-1804.8), [tx,tz] = fromUV(u,-1752.0);
    let car = makeCar(x,z,Math.atan2(tx-x,-(tz-z)),meshGroundHeight(world,x,z));
    const curb = createNeighborhoodCurbs(curbRoads(roads),world,{route,markings:detail.markings});
    curb.prime(car);
    const tire = (cx,cz) => Math.max(routeCurbs.contact(cx,cz),presidio.contact(cx,cz),curb.contact(cx,cz));
    let suspension = restingSuspension(wheelSupports(car,tire)), highest = 0;
    const parked = presidio.terminusParkedCars().flatMap(v=>vehicleCircles(v)), contacts=[];
    for (let tick=0;tick<60*30 && toUV(car.x,car.z)[1]< -1754;tick++) {
      const old = car, input={throttle:Math.max(0,Math.min(1,(5-car.speed)*.4)),brake:0,steer:0,actions:0};
      const advanced = advanceCab(world,car,input,[...parked,...presidio.nearby(car)],contacts,Math.min(1,suspension.traction));
      ({car,suspension} = stepCurb(advanced,suspension,tire,DT,old));
      highest = Math.max(highest,...wheelSupports(car,tire));
    }
    curb.dispose();
    assert.ok(toUV(car.x,car.z)[1]>=-1754,'the taxi crossed the entrance and first aisles');
    assert.ok(pointInPolygon(car.x,car.z,site.terminusLot.boundary));
    assert.equal(contacts.length,0);
    assert.ok(highest<.005,'maximum curb strike '+highest);
  });
}
