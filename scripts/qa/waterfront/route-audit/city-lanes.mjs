// What stands in a lane, on every street of the city: node city-lanes.mjs [out.json]
// Every STEP_M along each street and every ACROSS_M from curb line to curb line: buildings and other solids of
// the running game's world. Then each street object (tree, hydrant, signal, sign, lamp) against the same
// carriageways and the open middles of the junctions.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { meshGroundHeight } from '../../../../src/sim/world.ts';
import { prepareWorld, prepareTables } from '../../../../waterfront/world.mjs';
import { blocksBand, circleBlockedBand, groundHeight, nearbyBuildings, pointInPolygon } from '../../../../src/sim/world.ts';
import { hydrantSpots } from '../../../../waterfront/street-fixes/hydrant-spots.mjs';
import { createJunctionTop } from '../../../../waterfront/street-fixes/paving-height.mjs';
import { FITS_FILE, applyStreetFits } from '../../../../waterfront/street-fixes/street-fits.mjs';
import { createLampPosts } from '../../../../waterfront/city-lamps/posts.mjs';

export const STEP_M = 5, ACROSS_M = 0.5;
/** An object this far inside the curb line counts: less is the thickness of the curb and of the post. */
export const INSIDE_M = 0.3;
/** The surveyed ring of a junction reaches over the rounded corners of the sidewalk by up to this much. */
export const CORNER_M = 1;
const CELL = 64, read = (f) => fs.readFileSync(new URL('../../../../public/tiles/sf/' + f, import.meta.url)), plain = (f) => JSON.parse(read(f));
const r1 = (v) => Math.round(v * 10) / 10;

/** The corrected world and street tables of the game, without a browser. `fits: null`: before the streets were fitted (street-fits.mjs). */
export function loadCity({ fits = plain(FITS_FILE) } = {}) {
  const json = (f) => applyStreetFits(f, plain(f), fits);
  const { world, roads } = prepareWorld(read('world.colliders.bin'), json('roads.json'), json('boundary.json'));
  const tables = prepareTables({ streetTrees: json('street-trees.json'), rawMarkings: json('street-markings.json'), rawFurniture: json('street-furniture.json'),
    rawSigns: json('street-signs.json'), rawLawns: json('street-grass.json'), signals: json('signals.json') }, roads, (x, z) => meshGroundHeight(world, x, z));
  return { world, roads, tables };
}

/** Streets a car drives at ground level: no footpaths, no freeways and their ramps. */
export const streetsOf = (roads) => roads.edges.filter((e) => !e.pedestrian && e.kind !== 'freeway' && e.kind !== 'ramp' && !e.gradeSeparated && !e.bridge);

/** Solids inside the carriageways: one row a street and solid, {edge, name, id, kind, in (metres inside the curb line), places, x, z}. */
export function solidsInLanes(world, streets) {
  const rows = new Map();
  let places = 0;
  for (const e of streets) {
    const half = e.widthM / 2;
    let left = 0;
    for (let i = 1; i < e.points.length; i++) {
      const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], l = Math.hypot(bx - ax, bz - az);
      if (!l) continue;
      const tx = (bx - ax) / l, tz = (bz - az) / l;
      let t = left;
      for (; t <= l; t += STEP_M) {
        const cx = ax + tx * t, cz = az + tz * t, here = new Map();
        places++;
        for (let o = -half; o <= half + 0.01; o += ACROSS_M) {
          const x = cx - tz * o, z = cz + tx * o, y = groundHeight(world, x, z);
          const b = nearbyBuildings(world, x, z, 0.1).find((q) => pointInPolygon(x, z, q.footprint) && blocksBand(q, y + 0.15, y + 1.65));
          const id = b?.id ?? (circleBlockedBand(world, x, z, 0.1, y + 0.4, y + 1.65) ? 'wall' : null);
          if (id && half - Math.abs(o) > (here.get(id)?.in ?? -1)) here.set(id, { in: half - Math.abs(o), x, z });
        }
        if (here.size > 1) here.delete('wall'); // (the edge of the building found beside it)
        for (const [id, h] of here) {
          const key = e.id + ' ' + id, row = rows.get(key) ?? { edge: e.id, name: e.name, kind: e.kind, lanes: e.lanes, w: e.widthM, id, in: -1, places: 0 };
          row.places++;
          if (h.in > row.in) Object.assign(row, { in: r1(h.in), x: r1(h.x), z: r1(h.z) });
          rows.set(key, row);
        }
      }
      left = t - l;
    }
  }
  return { places, rows: [...rows.values()].filter((r) => r.in > INSIDE_M) };
}

/** (x, z) => {in, edge, name} of the carriageway the point is deepest in, between the ends of the street's pieces; or null. */
export function createCarriageway(streets) {
  const grid = new Map();
  for (const e of streets) for (let i = 1; i < e.points.length; i++) {
    const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], h = e.widthM / 2, s = { e, ax, az, bx, bz, h };
    for (let x = Math.floor((Math.min(ax, bx) - h) / CELL); x <= Math.floor((Math.max(ax, bx) + h) / CELL); x++)
      for (let z = Math.floor((Math.min(az, bz) - h) / CELL); z <= Math.floor((Math.max(az, bz) + h) / CELL); z++) {
        const k = x + ',' + z;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(s);
      }
  }
  return (x, z) => {
    let best = null;
    for (const { e, ax, az, bx, bz, h } of grid.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)) ?? []) {
      const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz), t = ((x - ax) * dx + (z - az) * dz) / (l * l);
      if (!l || t < 0 || t > 1) continue;
      const inside = h - Math.abs((x - ax) * dz - (z - az) * dx) / l;
      if (inside > (best?.in ?? 0)) best = { in: inside, edge: e.id, name: e.name };
    }
    return best;
  };
}

/** Every street object the game plants: {kind, id, x, z}. */
export function streetObjects({ world, roads, tables }) {
  const top = createJunctionTop(tables.markings.junctions, () => 0), crossing = (x, z) => top(x, z) !== null, wall = (x, z) => nearbyBuildings(world, x, z, 0.3).some((b) => pointInPolygon(x, z, b.footprint));
  const out = [];
  for (const t of tables.trees.trees) out.push({ kind: 'tree', id: t[0], x: t[1], z: t[2] });
  for (const h of hydrantSpots(plain('hydrants.json').hydrants, roads, wall, crossing)) out.push({ kind: 'hydrant', id: h.id, x: h.x, z: h.z });
  for (const s of tables.furniture.signals) out.push({ kind: 'signal', id: s.id, x: s.x, z: s.z });
  for (const s of tables.furniture.stopSigns) out.push({ kind: 'stop sign', id: s.id, x: s.x, z: s.z });
  for (const c of tables.signs.corners) out.push({ kind: 'street sign', id: c.id, x: c.x, z: c.z });
  for (const c of tables.signs.curb) out.push({ kind: 'curb sign', id: c.id, x: c.x, z: c.z });
  const posts = createLampPosts({ roads, world, fixtures: tables.furniture.signals, paved: crossing });
  for (const l of posts.lamps) if (posts.standing(l)) out.push({ kind: 'lamp', id: 'lamp:' + l.n, x: l.x, z: l.z });
  // (open paving on all sides of the point, CORNER_M away)
  const open = (x, z) => { for (let k = 0; k < 16; k++) if (!crossing(x + Math.cos(k * Math.PI / 8) * CORNER_M, z + Math.sin(k * Math.PI / 8) * CORNER_M)) return false; return crossing(x, z); };
  return { out, open };
}

/** The objects inside a carriageway or on the open middle of a junction. */
export function objectsInLanes(city, streets) {
  const inside = createCarriageway(streets), { out, open } = streetObjects(city), rows = [];
  for (const o of out) {
    const at = inside(o.x, o.z);
    if (at && at.in > INSIDE_M) rows.push({ ...o, in: r1(at.in), edge: at.edge, name: at.name });
    else if (!at && open(o.x, o.z)) rows.push({ ...o, in: CORNER_M, edge: null, name: 'junction' });
  }
  return { total: out.length, rows };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const city = loadCity(), streets = streetsOf(city.roads), solids = solidsInLanes(city.world, streets), objects = objectsInLanes(city, streets);
  const count = (rows, by) => Object.fromEntries([...rows.reduce((m, r) => m.set(by(r), (m.get(by(r)) ?? 0) + 1), new Map())]);
  // (the strip for parked cars is 2 to 2.3 m wide: a solid deeper than that stands in a driving lane)
  const drive = solids.rows.filter((r) => r.in > Math.max(INSIDE_M, r.w / 2 - r.lanes * 1.65));
  console.log(JSON.stringify({ streets: streets.length, places: solids.places, solids: solids.rows.length, streetsWithSolids: new Set(solids.rows.map((r) => r.edge)).size,
    inDrivingLane: drive.length, streetsWithThose: new Set(drive.map((r) => r.edge)).size,
    solidKinds: count(solids.rows, (r) => (r.id === 'wall' ? 'wall' : 'building') + ' ' + r.kind), objects: objects.total, inLanes: objects.rows.length, objectKinds: count(objects.rows, (r) => r.kind + (r.edge ? ' lane' : ' junction')) }, null, 1));
  if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify({ solids: solids.rows.sort((a, b) => b.in - a.in), objects: objects.rows.sort((a, b) => b.in - a.in) }));
}
