// Bakes waterfront/mission/mission.json from the shipped city tables (node waterfront/mission/make-mission.mjs).
// Run it again after storefronts.json, roads.json or world.colliders.bin change; mission.spec-node.mjs checks the
// result against them.
//
// - taco shops: every storefront named as a taqueria in the Mission (real names stay), and unnamed restaurant
//   and fast-food fronts on Mission, 24th, 16th and Valencia streets (icon only, no invented name)
// - papel picado: strands of cut paper flags across 24th Street (Mission to Potrero) and Mission Street
//   (20th to 26th), tied to the building faces on both sides
import fs from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { awningQuads, shopFrame } from './build.mjs';
import { isTaqueria, MISSION_BOX, STREET_BOXES, PICADO_RUNS, PICADO, AWNING } from './site.mjs';

const root = new URL('../../public/tiles/sf/', import.meta.url);
const tile = (n) => fs.readFileSync(new URL(n, root)), file = (n) => JSON.parse(tile(n + '.json'));
const { roads, world } = prepareWorld(tile('world.colliders.bin'), file('roads'), file('boundary'));
const shops = file('storefronts').storefronts, names = file('storefront-names').names;
const ground = (x, z) => meshGroundHeight(world, x, z);
const r2 = (v) => Math.round(v * 100) / 100;
const inBox = ([x0, z0, x1, z1], x, z) => x >= x0 && x <= x1 && z >= z0 && z <= z1;

const buildings = [];
for (const t of world.tiles) for (const b of t.buildings) if (b.footprint.some(([x, z]) => inBox(MISSION_BOX, x, z))) buildings.push(b);
const inPoly = (x, z, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, zi] = p[i], [xj, zj] = p[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
const inside = (x, z) => buildings.some((b) => inPoly(x, z, b.footprint));
const segDist = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz, t = L ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L)) : 0; return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz); };
const streetEdges = (name) => roads.edges.filter((e) => e.name === name && e.points.every(([x, z]) => inBox(STREET_BOXES[name], x, z)));
const nearestStreet = (x, z) => {
  let best = null;
  for (const name of Object.keys(STREET_BOXES)) for (const e of streetEdges(name)) for (let i = 1; i < e.points.length; i++) {
    const d = segDist(x, z, e.points[i - 1], e.points[i]);
    if (!best || d < best.d) best = { d, name, edge: e };
  }
  return best;
};

// --- taco shops ---
// A storefront point is 0.3 m outside its wall, facing the street. Some geocoded points stand inside their building
// or face a side street (El Farolito, Tacolicious): those are moved onto the wall that faces their shopping street.
const allEdges = roads.edges.filter((e) => e.points.some(([x, z]) => inBox(MISSION_BOX, x, z)));
const nearestOf = (edges, x, z) => {
  let best = null;
  for (const e of edges) for (let i = 1; i < e.points.length; i++) {
    const [a, b] = [e.points[i - 1], e.points[i]], dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L)), px = a[0] + t * dx, pz = a[1] + t * dz, d = Math.hypot(x - px, z - pz);
    if (!best || d < best.d) best = { d, px, pz, half: e.widthM / 2, edge: e, ux: dx / Math.sqrt(L), uz: dz / Math.sqrt(L) };
  }
  return best;
};
const shopping = Object.keys(STREET_BOXES).flatMap(streetEdges);
function onWall(s) {
  const fx = Math.sin(s.heading), fz = -Math.cos(s.heading), road = nearestOf(allEdges, s.x, s.z);
  const facing = ((road.px - s.x) * fx + (road.pz - s.z) * fz) / road.d;
  if (!inside(s.x - fx * 0.5, s.z - fz * 0.5) && !inside(s.x, s.z) && facing > 0.9 && road.d - road.half < 9) return { x: s.x, z: s.z, heading: s.heading, gap: road.d - road.half, moved: false };
  const st = nearestOf(shopping, s.x, s.z);
  if (!st || st.d > 30) return null;
  // straight out from the street on the shop's side (a point near a block's corner would aim past its wall)
  const side = Math.sign((s.x - st.px) * -st.uz + (s.z - st.pz) * st.ux) || 1, ox = -st.uz * side, oz = st.ux * side;
  for (let d = st.half + 0.5; d < st.half + 12; d += 0.05) {
    const x = st.px + ox * d, z = st.pz + oz * d;
    if (!inside(x, z)) continue;
    const w = d - 0.3;
    return { x: st.px + ox * w, z: st.pz + oz * w, heading: Math.atan2(-ox, oz), gap: w - st.half, moved: true };
  }
  return ownFace(s);
}
/** The middle of the shop's own building's face toward its shopping street (the point stands on another side). */
function ownFace(s) {
  const b = buildings.find((q) => q.id === s.buildingId);
  if (!b) return null;
  let best = null;
  const p = b.footprint;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], c = p[(i + 1) % p.length], L = Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (L < 3.6) continue;
    const mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2;
    let nx = -(c[1] - a[1]) / L, nz = (c[0] - a[0]) / L;
    if (inside(mx + nx * 0.3, mz + nz * 0.3)) { nx = -nx; nz = -nz; }
    const st = nearestOf(shopping, mx, mz);
    if (!st || st.d > 20) continue;
    const toward = ((st.px - mx) * nx + (st.pz - mz) * nz) / st.d;
    if (toward < 0.85) continue;
    if (!best || st.d < best.st.d) best = { st, x: mx + nx * 0.3, z: mz + nz * 0.3, heading: Math.atan2(nx, -nz) };
  }
  return best && { x: best.x, z: best.z, heading: best.heading, gap: best.st.d - 0.3 - best.st.half, moved: true };
}
const named = [], unnamed = [];
for (const s of shops) {
  if (!inBox(MISSION_BOX, s.x, s.z)) continue;
  const name = names[s.id]?.name ?? null;
  if (name && isTaqueria(name)) { named.push({ s, name }); continue; }
  if (name || !['restaurant', 'fast-food'].includes(s.category)) continue;
  const st = nearestStreet(s.x, s.z);
  if (st && st.d < 16) unnamed.push({ s, name: null, street: st.name });
}
const order = ['Mission St', '24th St', '16th St', 'Valencia St'];
unnamed.sort((a, b) => order.indexOf(a.street) - order.indexOf(b.street) || a.s.id.localeCompare(b.s.id));
const taco = [], dropped = [];
for (const { s, name } of [...named, ...unnamed]) {
  const w = onWall(s);
  // an awning needs a sidewalk under it: no room, no awning
  if (!w || w.gap < AWNING.depth * 0.5 + 0.6) { dropped.push([name ?? s.id, w ? 'no sidewalk' : 'no wall']); continue; }
  if (taco.some((t) => Math.hypot(t.x - w.x, t.z - w.z) < 3.2)) { dropped.push([name ?? s.id, 'next door to another']); continue; }
  // the awning is narrower where another shop's door is near along the wall
  const fx = Math.sin(w.heading), fz = -Math.cos(w.heading);
  const near = shops.filter((o) => o !== s && Math.hypot(o.x - w.x, o.z - w.z) < 4.2).map((o) => Math.abs((o.x - w.x) * -fz + (o.z - w.z) * fx));
  const width = near.some((a) => a < 3.4) ? 2.4 : 3.2;
  const depth = r2(Math.min(AWNING.depth, w.gap - 0.6));
  const shop = { id: s.id, name, category: s.category, x: r2(w.x), z: r2(w.z), heading: Math.round(w.heading * 1e4) / 1e4, y: r2(ground(w.x, w.z)), width, depth, ...(w.moved ? { moved: true } : {}) };
  // narrower where an end would reach into the next building (a corner, a jutting bay)
  const fr = shopFrame(shop), clear = () => awningQuads(shop).every((q) => q.p.every(([x, , z]) => (x - fr.wx) * fr.fx + (z - fr.wz) * fr.fz < 0.35 || !inside(x, z)));
  while (!clear() && shop.width > 1.5) shop.width = r2(shop.width - 0.3);
  // and never over a carriageway (a shop on a corner or by an alley)
  if (awningQuads(shop).some((q) => q.p.some(([x, , z]) => { const r = nearestOf(allEdges, x, z); return r.d - r.half < 0.3; }))) { dropped.push([name ?? s.id, 'over a road']); continue; }
  if (!clear()) { dropped.push([name ?? s.id, 'no room on the wall']); continue; }
  taco.push(shop);
}

// --- papel picado ---
const strands = [], misses = [];
for (const run of PICADO_RUNS) {
  const edges = streetEdges(run.street).filter((e) => e.points.every(([x, z]) => inBox(run.box, x, z)));
  for (const e of edges) {
    const pts = e.points, half = e.widthM / 2;
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]], L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, nx = -uz, nz = ux;
      // strands spread evenly over the block, none within endGap of either crossing
      const n = Math.floor((L - 2 * PICADO.endGap) / PICADO.spacing) + 1;
      if (L < 2 * PICADO.endGap) continue;
      for (let k = 0, s = (L - (n - 1) * PICADO.spacing) / 2; k < n; k++, s += PICADO.spacing) {
        const px = a[0] + ux * s, pz = a[1] + uz * s, ends = [];
        for (const side of [1, -1]) {
          let d = half + 1;
          while (d < half + PICADO.maxSidewalk && !inside(px + nx * side * d, pz + nz * side * d)) d += 0.1;
          if (d >= half + PICADO.maxSidewalk) { misses.push([run.street, Math.round(px), Math.round(pz), side]); break; } // no wall on this side (a crossing, a lot): no strand
          const x = px + nx * side * d, z = pz + nz * side * d;
          ends.push([r2(x), r2(ground(x, z) + PICADO.tieHeight), r2(z)]);
        }
        if (ends.length < 2) continue;
        strands.push({ street: run.street, a: ends[0], b: ends[1], mid: [r2(px), r2(ground(px, pz)), r2(pz)] });
      }
    }
  }
}

const out = { about: 'Baked by make-mission.mjs from storefronts.json, storefront-names.json, roads.json and world.colliders.bin', shops: taco, strands };
fs.writeFileSync(new URL('./mission.json', import.meta.url), JSON.stringify(out) + '\n');
// street-life leaves its own awning off these fronts: the Mission's striped one hangs there (street-life/plan.mjs)
fs.writeFileSync(new URL('./taco-shop-ids.json', import.meta.url), JSON.stringify(taco.map((t) => t.id).sort()) + '\n');
if (process.argv.includes('--misses')) console.log(misses, dropped);
console.log(`${named.length} named taquerias, ${taco.length} taco shops, ${strands.length} strands`);
