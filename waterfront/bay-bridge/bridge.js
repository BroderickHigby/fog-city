// Caltrans / USCG west span elevation, HAER CA-32 and USDA NAIP. Stations in metres
// follow the imported west span's own heading, increasing toward Yerba Buena Island.
import * as T from 'three';
import { applyTextureRole } from '../look/texture-roles.mjs';
import { buildBayApproach } from './approach-render.js';
import { TOWER_STATIONS, ANCHORAGE_STATION, drawTower, drawTowerFar, drawAnchorage } from './towers.js';
import { Builder } from '../south-waterfront/models.js';
import { toLocal } from '../../src/geo/project.ts';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';

const origin = toLocal(37.8032496, -122.3723977);
const bearing = (40.38 * Math.PI) / 180;
const sn = Math.sin(bearing),
  cs = Math.cos(bearing);

/**
 * Switches for the west span's look (bay-bridge-2). Defaults follow the photographs: the 1936 steel is a
 * weathered mid-dark Caltrans grey, the main cables carry white necklace lamps at night, and the stiffening
 * truss swaps to a plain band beyond farTier metres. darkPaint: false restores the earlier light steel.
 */
export const BAY_BRIDGE_LOOK = Object.freeze({
  darkPaint: true,
  necklace: true,
  necklaceSpacing: 15.24, // 50 ft between lamps along each main cable
  farTier: 1700,
  // The imported GLB's flat white bars on each tower (material light_tower_outline). The photographs show none.
  towerOutline: false,
  // Beyond this distance from the east tower the east crossing swaps to a roadbed ribbon and a tower box.
  eastFarTier: 2500,
  // The four suspension towers are drawn here (towers.js: stepped legs, X bracing, portal strut, pier and
  // fender) in place of the imported posts. false keeps the imported towers.
  towers: true,
  // Beyond this distance from a tower it swaps to plain legs and flat X members.
  towerFarTier: 2200,
  // The Bay Lights only on the suspenders (the main cables keep the necklace lamps): splitMainCables.
  hangerLights: true,
  // The steel's sky reflection (environment) at this share: a weathered paint, not a sheen. At grazing angles under
  // a sunrise sky the full reflection turned the deck and cables white (ferry-bridge-look).
  steelEnv: 0.35,
  // The share of the trailer's low marine layer the bridge takes (tameSteelSheen).
  lowFogShare: 0.4,
});
const dark = BAY_BRIDGE_LOOK.darkPaint;
// Linear albedo. Mid grey in sun, near black in the shade under the deck, as in the Embarcadero photographs.
export const WEST_SPAN_GREY = dark ? [0.19, 0.205, 0.217] : [0.45, 0.48, 0.5];
const concrete = [0.45, 0.44, 0.4],
  steel = dark ? WEST_SPAN_GREY : [0.31, 0.34, 0.36],
  white = [0.72, 0.75, 0.74];
const pavement = [0.095, 0.1, 0.105],
  lower = [0.18, 0.2, 0.21],
  cable = dark ? [0.235, 0.25, 0.262] : [0.53, 0.55, 0.55];
export const westPoint = (station, y, side = 0) => [
  origin.x + sn * station + cs * side,
  y,
  origin.z - cs * station + sn * side,
];
export const W1 = -1819 - 1171 * 0.3048;
export const WEST_ANCHORAGE = W1 - 3 * 380 * 0.3048;
const W7 = 355 + 1160 * 0.3048;
const WEST_PORTAL = 832,
  EAST_PORTAL = 1017;

// Replace portions of the loaded landmark without changing the source registry's shared geometry.
function omitTriangles(mesh, omit) {
  const geo = mesh.geometry,
    p = geo.getAttribute('position'),
    src = geo.index;
  const count = src?.count ?? p.count,
    keep = [];
  for (let i = 0; i < count; i += 3) {
    const a = src ? src.getX(i) : i,
      b = src ? src.getX(i + 1) : i + 1,
      c = src ? src.getX(i + 2) : i + 2;
    const station = -(p.getZ(a) + p.getZ(b) + p.getZ(c)) / 3;
    const height = (p.getY(a) + p.getY(b) + p.getY(c)) / 3;
    if (!omit(station, height)) keep.push(a, b, c);
  }
  if (keep.length < count) mesh.geometry = geo.clone().setIndex(keep);
}

function pathFrames(points) {
  return points.map((p, i) => {
    const a = points[Math.max(0, i - 1)],
      b = points[Math.min(i + 1, points.length - 1)],
      l = Math.hypot(b[0] - a[0], b[2] - a[2]);
    return { p, rx: -(b[2] - a[2]) / l, rz: (b[0] - a[0]) / l };
  });
}
const at = (f, side, dy = 0) => [f.p[0] + f.rx * side, f.p[1] + dy, f.p[2] + f.rz * side];
const span = (a, b, u) => a.map((v, i) => v + (b[i] - v) * u);
function densify(points, maxStep) {
  const out = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i],
      n = Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / maxStep);
    for (let j = 1; j <= n; j++) out.push(span(a, b, j / n));
  }
  return out;
}

// Solid fascia, soffit, roadway and parapets share their actual section corners through bends.
function roadbed(b, frames, center, half, dy, depth, sideColor) {
  for (let i = 1; i < frames.length; i++) {
    const f = frames[i - 1],
      g = frames[i],
      l = center - half,
      r = center + half;
    b.quad(at(f, l, dy), at(f, r, dy), at(g, r, dy), at(g, l, dy), pavement);
    b.quad(at(g, l, dy - depth), at(g, r, dy - depth), at(f, r, dy - depth), at(f, l, dy - depth), lower);
    for (const side of [l, r]) {
      b.quad(at(f, side, dy), at(g, side, dy), at(g, side, dy - depth), at(f, side, dy - depth), sideColor);
      b.beam(at(f, side, dy), at(g, side, dy), 0.45, 0.91, sideColor);
    }
  }
}
function suspender(b, a, c, w, color) {
  if (Math.hypot(a[0] - c[0], a[2] - c[2]) < 0.01)
    b.column(a[0], a[2], Math.min(a[1], c[1]), Math.max(a[1], c[1]), w * 0.52, w * 0.52, 5, color);
  else b.beam(a, c, w, w, color);
}
function hangingCable(b, start, end, sag, bottom, spacing, width, color) {
  const length = Math.hypot(end[0] - start[0], end[2] - start[2]);
  const steps = Math.ceil(length / spacing);
  let prev = start;
  for (let i = 1; i <= steps; i++) {
    const u = i / steps,
      p = span(start, end, u);
    p[1] -= 4 * sag * u * (1 - u);
    b.beam(prev, p, width, width, color);
    const foot = bottom?.(u, p);
    if (i < steps && foot && p[1] > foot[1] + 0.7) suspender(b, foot, p, width * 0.25, color);
    prev = p;
  }
}
function shaft(b, a, c, width, depth, color) {
  const direction = new T.Vector3(...c).sub(new T.Vector3(...a)).normalize();
  const x = new T.Vector3(0, 0, 1)
    .cross(direction)
    .normalize()
    .multiplyScalar(width / 2);
  const z = direction
    .clone()
    .cross(x)
    .normalize()
    .multiplyScalar(depth / 2);
  const cap = (p) =>
    [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([sx, sz]) => new T.Vector3(...p).addScaledVector(x, sx).addScaledVector(z, sz).toArray());
  const bottom = cap(a),
    top = cap(c);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    b.quad(bottom[i], bottom[j], top[j], top[i], color);
  }
  b.quad(...top, color);
}
function concretePortal(b, t) {
  // The two openings belong to stacked roadways. Portal geometry ends inside the hillside.
  const height = 60,
    bottom = 45;
  for (const side of [-1, 1]) {
    const p = westPoint(t, bottom, side * 13.2);
    b.box(p[0], bottom, p[2], 3.6, 25, 6, bearing, concrete);
  }
  const p = westPoint(t, height + 7.6);
  b.box(p[0], p[1], p[2], 30, 3.2, 6, bearing, concrete);
}
function westCrossing(b) {
  buildBayApproach(b, westPoint(-2203, 37), [sn, -cs], westPoint(WEST_ANCHORAGE, 0));
  // The massive SF cable anchorage belongs inland at Beale, west of the three 380 ft truss bays.
  // The cable drops into its enclosure. Preserve the separate upper and lower roadways.
  for (const side of [-1, 1]) {
    const base = westPoint(WEST_ANCHORAGE, 7, side * 13.7);
    b.box(base[0], 7, base[2], 6.4, 26, 42, bearing, concrete);
    const p = westPoint(W1, 0, side * 12.4);
    b.box(p[0], 1.6, p[2], 6.2, 38.7, 7.6, bearing, concrete);
    b.box(p[0], 39.8, p[2], 7.0, 6, 8.4, bearing, steel);
    const saddle = westPoint(W1, 50, side * 10.5);
    b.beam(westPoint(WEST_ANCHORAGE, 25.5, side * 12), saddle, 1.0, 1.0, cable);
    hangingCable(
      b,
      saddle,
      westPoint(-1819, 156, side * 10.5),
      16,
      (u) => westPoint(W1 + u * (-1819 - W1), 47 + 13 * u, side * 9.75),
      15,
      1.1,
      cable,
    );
    hangingCable(
      b,
      westPoint(355, 156, side * 10.5),
      westPoint(W7, 64, side * 10.5),
      16,
      (u) => westPoint(355 + u * (W7 - 355), 61, side * 9.75),
      15,
      1.1,
      cable,
    );
    // At the island the cables turn over W7 and enter the hillside anchor chambers.
    const islandSaddle = westPoint(W7, 64, side * 10.5);
    const bent = westPoint(W7, 56, side * 10.5);
    b.box(bent[0], 56, bent[2], 4.2, 8.4, 6, bearing, concrete);
    b.beam(islandSaddle, westPoint(WEST_PORTAL - 42, 49, side * 11.2), 1.1, 1.1, cable);
    // Steel open-web piers A and B on the approach to W1: each side a pair of legs on a concrete
    // footing, laced by struts and X bracing in both planes.
    for (const t of [W1 - 116, W1 - 232]) {
      const foot = westPoint(t, 0, side * 10.6);
      b.box(foot[0], 0, foot[2], 4.2, 2.2, 6.4, bearing, concrete);
      const legs = [-2.1, 2.1].map((dt) => westPoint(t + dt, 0, side * 10.6));
      for (const leg of legs) b.box(leg[0], 2.2, leg[2], 1.0, 30, 1.3, bearing, steel);
      for (let y = 2.2; y < 31; y += 7.2) {
        b.beam(westPoint(t - 2.1, y + 6.6, side * 10.6), westPoint(t + 2.1, y + 6.6, side * 10.6), 0.5, 0.6, steel);
        b.beam(westPoint(t - 2.1, y, side * 10.6), westPoint(t + 2.1, Math.min(31, y + 7.2), side * 10.6), 0.32, 0.36, steel);
        b.beam(westPoint(t + 2.1, y, side * 10.6), westPoint(t - 2.1, Math.min(31, y + 7.2), side * 10.6), 0.32, 0.36, steel);
      }
      if (side > 0) {
        // Transverse X bracing and struts between the two sides of the pier.
        for (const y of [9, 20]) {
          b.beam(westPoint(t, y, -10.6), westPoint(t, y + 10, 10.6), 0.5, 0.6, steel);
          b.beam(westPoint(t, y, 10.6), westPoint(t, y + 10, -10.6), 0.5, 0.6, steel);
          b.beam(westPoint(t, y + 10, -10.6), westPoint(t, y + 10, 10.6), 0.55, 0.7, steel);
        }
        b.beam(westPoint(t, 31, -11.2), westPoint(t, 31, 11.2), 2.2, 1.6, steel);
      }
    }
  }
  b.beam(westPoint(W1, 39, -16), westPoint(W1, 39, 16), 6.4, 2.5, concrete);
  // Imported YBI deck stops at station 717. Continue both decks through the actual portal pair.
  const island = pathFrames(
    densify([westPoint(717, 60), westPoint(WEST_PORTAL, 60), westPoint(EAST_PORTAL, 60)], 18),
  );
  roadbed(b, island, 0, 10, 0, 1.5, concrete);
  roadbed(b, island, 0, 9.5, -9, 1.1, steel);
  concretePortal(b, WEST_PORTAL);
  concretePortal(b, EAST_PORTAL);
  for (const s of [-12, 12]) {
    const p = westPoint(W7, 0, s);
    b.box(p[0], 0, p[2], 5.2, 56, 9, bearing, concrete);
  }
  b.beam(westPoint(W7, 50, -14), westPoint(W7, 50, 14), 8, 2.5, concrete);
}

export const EAST_TOWER = [3116, 160, -2198];
// Deck centre and touchdown traced from the NAIP natural-colour orthophoto.
const eastLine = [
  westPoint(EAST_PORTAL, 60),
  [2696, 59, -1836],
  [2780, 59, -1934],
  [2872, 58, -2026],
  [2972, 58, -2091],
  EAST_TOWER.map((v, i) => (i === 1 ? 58 : v)),
  [3427, 57, -2411],
  [3480, 56, -2443],
  [3610, 55, -2507],
  [3830, 53, -2563],
  [4270, 49, -2654],
  [4850, 41, -2772],
  [5370, 29, -2872],
  [5690, 17, -2921],
  [6010, 7, -2965],
  [6360, 3.8, -3025],
  [6750, 3.9, -3133],
];
function eastCrossing(b) {
  const fs = pathFrames(densify(eastLine, 22));
  let distance = 0,
    lastPier = 0;
  const split = fs.map((f, i) => {
    if (i) distance += Math.hypot(f.p[0] - fs[i - 1].p[0], f.p[2] - fs[i - 1].p[2]);
    const spread = Math.min(1, distance / 410);
    if (distance - lastPier >= 147 && (f.p[0] < 2950 || f.p[0] > 3480) && f.p[1] > 6) {
      lastPier = distance;
      for (const s of [-1, 1]) {
        const p = at(f, s * (3 + 15 * spread));
        b.column(p[0], p[2], -2, p[1] - 3.4, 3.6, 4.4, 10, concrete);
      }
    }
    return { f, spread };
  });
  for (const direction of [-1, 1]) {
    const laneFrames = split.map(({ f, spread }) => {
      const dy = direction === 1 ? -9 * (1 - spread) : 0;
      return { ...f, p: at(f, direction * 17.7 * spread, dy) };
    });
    // The five traffic lanes fan from the stacked decks into two parallel concrete box girders.
    for (let i = 1; i < laneFrames.length; i++) {
      const halfA = 10 + 3.9 * split[i - 1].spread,
        halfB = 10 + 3.9 * split[i].spread;
      const f = laneFrames[i - 1],
        g = laneFrames[i];
      b.quad(at(f, -halfA), at(f, halfA), at(g, halfB), at(g, -halfB), pavement);
      b.quad(at(g, -halfB, -3.4), at(g, halfB, -3.4), at(f, halfA, -3.4), at(f, -halfA, -3.4), concrete);
      for (const s of [-1, 1]) {
        b.quad(
          at(f, s * halfA, -3.4),
          at(g, s * halfB, -3.4),
          at(g, s * halfB, 0.85),
          at(f, s * halfA, 0.85),
          white,
        );
        b.beam(at(f, s * halfA, 0.8), at(g, s * halfB, 0.8), 0.5, 0.22, white);
      }
    }
  }
  const heading = Math.atan2(0.832, 0.555),
    frame = { p: [EAST_TOWER[0], 0, EAST_TOWER[2]], rx: Math.cos(heading), rz: Math.sin(heading) };
  const P = (along, y, side) => [
    frame.p[0] + along * Math.sin(heading) + side * frame.rx,
    y,
    frame.p[2] - along * Math.cos(heading) + side * frame.rz,
  ];
  const foot = P(0, 0, 0);
  b.box(foot[0], -2, foot[2], 21, 15, 26, heading, concrete);
  for (const [along, side] of [
    [-4, -4],
    [-4, 4],
    [4, -4],
    [4, 4],
  ]) {
    // Four steel shafts taper and remain separated by a visible slot.
    shaft(b, P(along, 13, side), P(along * 0.42, 157, side * 0.42), 4.0, 4.0, white);
  }
  for (const h of [37, 66, 92, 119, 144, 157]) {
    const p = P(0, h, 0);
    b.box(p[0], h, p[2], 6.5, 2.6, 7.5, heading, white);
  }
  b.column(foot[0], foot[2], 157, 160, 3.4, 2.7, 12, white);
  for (const side of [-1, 1]) {
    const saddle = P(0, 157, side * 3),
      outer = side * 30.8;
    hangingCable(b, P(-180, 57.8, outer), saddle, 11, (u, p) => P(-180 + 180 * u, 58, outer), 12, 1.3, white);
    hangingCable(b, saddle, P(385, 55.7, outer), 28, (u) => P(385 * u, 58 - 2 * u, outer), 12, 1.3, white);
  }
  oaklandShore(b);
}
// Bay Bridge Trail shoreline and low fill at the Oakland landing, outside the shipped SF tiles.
function oaklandShore(b) {
  const shore = [
    [5508, -2822],
    [5610, -2850],
    [5690, -2884],
    [6010, -2940],
    [6310, -3012],
    [6560, -3146],
    [6775, -3290],
    [6910, -3540],
    [7375, -3820],
    [8200, -3570],
    [8110, -2610],
    [7010, -2640],
    [6790, -2588],
    [6610, -2530],
    [6420, -2640],
    [6360, -2755],
    [6060, -2790],
    [5620, -2720],
  ];
  b.polygon(shore, 2.2, [0.31, 0.33, 0.24]);
  for (let i = 0; i < shore.length; i++) {
    const a = shore[i],
      c = shore[(i + 1) % shore.length];
    b.quad([a[0], 2.2, a[1]], [c[0], 2.2, c[1]], [c[0], -0.8, c[1]], [a[0], -0.8, a[1]], concrete);
  }
}
/**
 * The far tier of the east crossing: one closed roadbed ribbon on the coarse eastLine points (the two
 * decks fanning out to the pair of box girders read as one widening band from far off), one box for the
 * self-anchored tower, and the Oakland landing fill. About 200 triangles.
 */
function eastCrossingFar(b) {
  const fs = pathFrames(eastLine);
  let distance = 0;
  const half = fs.map((f, i) => {
    if (i) distance += Math.hypot(f.p[0] - fs[i - 1].p[0], f.p[2] - fs[i - 1].p[2]);
    return 10 + 21.6 * Math.min(1, distance / 410);
  });
  for (let i = 1; i < fs.length; i++) {
    const f = fs[i - 1],
      g = fs[i],
      ha = half[i - 1],
      hb = half[i];
    b.quad(at(f, -ha), at(f, ha), at(g, hb), at(g, -hb), pavement);
    b.quad(at(g, -hb, -3.4), at(g, hb, -3.4), at(f, ha, -3.4), at(f, -ha, -3.4), concrete);
    b.quad(at(f, -ha, -3.4), at(g, -hb, -3.4), at(g, -hb, 0.85), at(f, -ha, 0.85), white);
    b.quad(at(g, hb, -3.4), at(f, ha, -3.4), at(f, ha, 0.85), at(g, hb, 0.85), white);
  }
  const heading = Math.atan2(0.832, 0.555);
  b.box(EAST_TOWER[0], -2, EAST_TOWER[2], 10, 162, 10, heading, white);
  oaklandShore(b);
}
/** The east crossing as a THREE.LOD at EAST_TOWER: full detail near, eastCrossingFar beyond eastFarTier. */
function eastCrossingLod(model, material) {
  const inv = model.matrix.clone().invert();
  const centre = new T.Vector3(EAST_TOWER[0], 60, EAST_TOWER[2]).applyMatrix4(inv);
  const lod = new T.LOD();
  lod.name = 'Bay Bridge east crossing';
  lod.position.copy(centre);
  const tiers = { near: 0, far: 0 };
  for (const [draw, distance, key] of [
    [eastCrossing, 0, 'near'],
    [eastCrossingFar, BAY_BRIDGE_LOOK.eastFarTier, 'far'],
  ]) {
    const b = new Builder();
    draw(b);
    tiers[key] = b.triangles;
    const mesh = new T.Mesh(b.geometry().applyMatrix4(inv).translate(-centre.x, -centre.y, -centre.z), material);
    mesh.name = lod.name + ' ' + key;
    lod.addLevel(mesh, distance, distance ? 0.1 : 0);
  }
  model.add(lod);
  return tiers;
}

const trussSteel = dark ? WEST_SPAN_GREY : [0.45, 0.48, 0.5],
  trussShade = dark ? [0.15, 0.162, 0.172] : [0.41, 0.44, 0.46],
  soffit = dark ? [0.085, 0.092, 0.098] : [0.34, 0.355, 0.36];
/**
 * Stiffening truss and floor system of the suspended spans, under the imported double deck (which
 * draws its underside as one flat dark slab). bottomAt(t) is the deck's own underside at station t.
 * Each 10 m panel: the lower deck soffit, a floor beam, five stringers, X lateral bracing in the
 * bottom plane, and on each side bottom and top chords, a post and a diagonal (Warren with posts).
 * Inside the box: the lower deck's edge girders and the upper deck's floor beams, stringers and
 * underside, so the photographs' dark double deck shows through the truss instead of open sky.
 */
function trussPanels(b, bottomAt, t0, t1) {
  const n = Math.max(1, Math.round((t1 - t0) / 10.2)),
    step = (t1 - t0) / n;
  const P = (t, dy, side) => westPoint(t, bottomAt(t) + dy, side);
  for (let i = 0; i < n; i++) {
    const ta = t0 + i * step,
      tb = ta + step,
      panel = Math.round((ta - -2203) / 10.2);
    b.quad(P(ta, -0.02, -10.4), P(ta, -0.02, 10.4), P(tb, -0.02, 10.4), P(tb, -0.02, -10.4), soffit);
    b.beam(P(ta, -1.4, -10.6), P(ta, -1.4, 10.6), 0.62, 1.38, trussShade);
    for (const s of [-6.8, -3.4, 0, 3.4, 6.8]) b.beam(P(ta, -0.6, s), P(tb, -0.6, s), 0.34, 0.58, trussShade);
    b.beam(P(ta, -1.35, -10.1), P(tb, -1.35, 10.1), 0.32, 0.32, trussSteel);
    b.beam(P(ta, -1.35, 10.1), P(tb, -1.35, -10.1), 0.32, 0.32, trussSteel);
    // Upper deck: its underside, a floor beam at the panel point and four stringers.
    b.quad(P(tb, 9.3, -10.3), P(tb, 9.3, 10.3), P(ta, 9.3, 10.3), P(ta, 9.3, -10.3), soffit);
    b.beam(P(ta, 7.7, -10.6), P(ta, 7.7, 10.6), 0.62, 1.6, trussShade);
    for (const s of [-6, -2, 2, 6]) b.beam(P(ta, 8.6, s), P(tb, 8.6, s), 0.36, 0.7, soffit);
    for (const side of [-10.85, 10.85]) {
      b.beam(P(ta, -1.7, side), P(tb, -1.7, side), 1.05, 1.75, trussSteel);
      b.beam(P(ta, 9.5, side), P(tb, 9.5, side), 1.0, 1.6, trussSteel);
      // The lower deck's edge girder, seen through the truss.
      b.beam(P(ta, 0.0, side * 0.93), P(tb, 0.0, side * 0.93), 0.4, 1.3, trussShade);
      const [a, c] = panel % 2 ? [P(ta, -0.2, side), P(tb, 9.6, side)] : [P(ta, 9.6, side), P(tb, -0.2, side)];
      b.beam(a, c, 0.78, 0.95, trussSteel);
      const post = P(ta, -1.7, side);
      b.column(post[0], post[2], post[1], post[1] + 12.8, 0.5, 0.5, 4, trussShade, false);
    }
  }
}
/** The far tier of the same truss: a closed dark band, about 6 triangles every 38 m. */
function trussBand(b, bottomAt, t0, t1) {
  const n = Math.max(1, Math.round((t1 - t0) / 38)),
    step = (t1 - t0) / n;
  const P = (t, dy, side) => westPoint(t, bottomAt(t) + dy, side);
  for (let i = 0; i < n; i++) {
    const ta = t0 + i * step,
      tb = ta + step;
    for (const side of [-11.4, 11.4]) b.quad(P(ta, -1.7, side), P(tb, -1.7, side), P(tb, 11.1, side), P(ta, 11.1, side), trussShade);
    b.quad(P(tb, -1.7, -11.4), P(tb, -1.7, 11.4), P(ta, -1.7, 11.4), P(ta, -1.7, -11.4), soffit);
  }
}
/**
 * Truss in segments of about 380 m, each a THREE.LOD (as the landmark layer does for 415 Mission): the
 * panels near, the band beyond BAY_BRIDGE_LOOK.farTier. Returns the triangles of each tier.
 */
function stiffeningTruss(model, material, bottomAt, t0, t1) {
  const inv = model.matrix.clone().invert(),
    segments = Math.ceil((t1 - t0) / 380);
  const tiers = { near: 0, far: 0, segments };
  for (let k = 0; k < segments; k++) {
    const a = t0 + ((t1 - t0) * k) / segments,
      c = t0 + ((t1 - t0) * (k + 1)) / segments;
    const centre = new T.Vector3(...westPoint((a + c) / 2, bottomAt((a + c) / 2) + 5)).applyMatrix4(inv);
    const lod = new T.LOD();
    lod.name = 'Bay Bridge stiffening truss ' + k;
    lod.position.copy(centre);
    for (const [draw, distance, key] of [
      [trussPanels, 0, 'near'],
      [trussBand, BAY_BRIDGE_LOOK.farTier, 'far'],
    ]) {
      const b = new Builder();
      draw(b, bottomAt, a, c);
      tiers[key] += b.triangles;
      const mesh = new T.Mesh(b.geometry().applyMatrix4(inv).translate(-centre.x, -centre.y, -centre.z), material);
      mesh.name = lod.name + ' ' + key;
      lod.addLevel(mesh, distance, distance ? 0.1 : 0);
    }
    model.add(lod);
  }
  return tiers;
}

/**
 * The four suspension towers (towers.js), each a THREE.LOD at its own station: the full tower near, plain
 * legs and flat X members beyond BAY_BRIDGE_LOOK.towerFarTier. They hang from the imported model's own
 * root node and are named towers_<n>, so the night plan's pale tower flood (night-lights/plan.mjs,
 * 'bay-bridge-towers': meshes named "towers" under bay_bridge_west) lights them as it lit the posts.
 */
const pierConcrete = [0.37, 0.36, 0.325];
const towerColors = { steel: WEST_SPAN_GREY.map((v) => v * 1.05), concrete: pierConcrete, fender: [0.062, 0.05, 0.04] };
function westTowers(model, material, bottomAt) {
  const host = model.getObjectByName('bay_bridge_west') ?? model;
  const toModel = new T.Matrix4();
  for (let n = host; n && n !== model; n = n.parent) {
    n.updateMatrix();
    toModel.premultiply(n.matrix);
  }
  const inv = model.matrix.clone().multiply(toModel).invert();
  const tiers = { near: 0, far: 0, count: 0 };
  TOWER_STATIONS.forEach((station, k) => {
    const soffit = bottomAt(station);
    const at = (dt, y, side) => westPoint(station + dt, y, side);
    const centre = new T.Vector3(...westPoint(station, 80)).applyMatrix4(inv);
    const lod = new T.LOD();
    lod.name = 'Bay Bridge tower ' + (k + 1);
    lod.position.copy(centre);
    for (const [draw, distance, key, id] of [
      [drawTower, 0, 'near', 100 + k],
      [drawTowerFar, BAY_BRIDGE_LOOK.towerFarTier, 'far', 200 + k],
    ]) {
      const b = new Builder();
      draw(b, at, soffit, towerColors);
      tiers[key] += b.triangles;
      const mesh = new T.Mesh(b.geometry().applyMatrix4(inv).translate(-centre.x, -centre.y, -centre.z), material);
      mesh.name = 'towers_' + id;
      mesh.userData.towerTier = key;
      lod.addLevel(mesh, distance, distance ? 0.1 : 0);
    }
    host.add(lod);
    tiers.count++;
  });
  return tiers;
}

/**
 * White necklace lamps along both main cables of both suspension bridges, evenly spaced, shown only at
 * night (the city's NightLights shows nodes marked nightLight). Fixed-size points so the string reads from
 * under the deck and from 800 m up alike. Positions are model-local: (side, y, -station).
 * glbTop(side, t) is the top of the imported main cable at station t, or null where it has none.
 */
export function necklacePositions(glbTop, spacing = BAY_BRIDGE_LOOK.necklaceSpacing) {
  const out = [];
  const parabola = (t, ta, ya, tb, yb, sag) => {
    const u = (t - ta) / (tb - ta);
    return ya + (yb - ya) * u - 4 * sag * u * (1 - u);
  };
  for (const side of [-10.5, 10.5]) {
    for (let t = W1 + spacing / 2; t < W7; t += spacing) {
      let y;
      if (t < -1819) y = parabola(t, W1, 50, -1819, 156, 16) + 0.75;
      else if (t > 355) y = parabola(t, 355, 156, W7, 64, 16) + 0.75;
      else y = glbTop(side, t);
      if (y != null && Number.isFinite(y)) out.push(side, y + 0.35, -t);
    }
  }
  return out;
}
function glbCableTop(meshes) {
  const tops = [new Map(), new Map()];
  for (const mesh of meshes) {
    const p = mesh.geometry.getAttribute('position'),
      idx = mesh.geometry.index;
    const n = idx ? idx.count : p.count;
    for (let k = 0; k < n; k++) {
      const i = idx ? idx.getX(k) : k,
        x = p.getX(i);
      if (Math.abs(Math.abs(x) - 10.35) > 1.1) continue;
      const t = Math.round(-p.getZ(i)),
        m = tops[x < 0 ? 0 : 1];
      if (!m.has(t) || m.get(t) < p.getY(i)) m.set(t, p.getY(i));
    }
  }
  // The cable is long straight segments: interpolate between the vertex stations either side.
  const sorted = tops.map((m) => [...m.entries()].sort((a, c) => a[0] - c[0]));
  return (side, t) => {
    const pts = sorted[side < 0 ? 0 : 1];
    let lo = 0,
      hi = pts.length - 1;
    if (hi < 1 || t < pts[0][0] || t > pts[hi][0]) return null;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (pts[mid][0] <= t) lo = mid;
      else hi = mid;
    }
    const [ta, ya] = pts[lo],
      [tc, yc] = pts[hi];
    if (tc - ta > 60) return null;
    return ya + ((yc - ya) * (t - ta)) / Math.max(1e-6, tc - ta);
  };
}
function addNecklace(model, cableMeshes) {
  const positions = necklacePositions(glbCableTop(cableMeshes));
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  g.computeBoundingSphere();
  // A round lamp with a soft halo (bright 2 px core, 7 px glow), added over the night sky.
  const n = 16,
    data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const r = Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2) / (n / 2),
        a = Math.max(0, Math.min(1, r < 0.3 ? 1 : 0.55 * (1 - r) ** 2 / 0.49));
      data.set([255, 255, 255, Math.round(255 * a)], (y * n + x) * 4);
    }
  const halo = applyTextureRole(new T.DataTexture(data, n, n), 'sprite'); // (a DataTexture is nearest-filtered without mipmaps: a 16 px halo drawn 7 px wide sparkled)
  halo.needsUpdate = true;
  const points = new T.Points(
    g,
    new T.PointsMaterial({
      color: 0xfffaf0,
      map: halo,
      size: 7,
      sizeAttenuation: false,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      toneMapped: false,
    }),
  );
  // Scale each lamp with distance and clamp it: about 12 px within 500 m, 7 px at 900 m, and never under
  // 2.5 px, so far lamps stay separate dots or a thin string instead of overlapping into a solid band.
  points.material.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace(
      'gl_PointSize = size;',
      'gl_PointSize = clamp(size * 900.0 / max(1.0, -mvPosition.z), 0.35 * size, 1.7 * size);',
    );
  };
  points.material.customProgramCacheKey = () => 'wf:bay-bridge-necklace:v2';
  points.name = 'Bay Bridge necklace lights';
  points.userData.nightLight = true;
  points.visible = false;
  model.add(points);
  return positions.length / 3;
}

/** The deck's underside height by station, read from the GLB's own soffit triangles. */
function soffitProfile(meshes) {
  const samples = new Map();
  for (const mesh of meshes) {
    const p = mesh.geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const t = Math.round(-p.getZ(i) * 2) / 2, y = p.getY(i);
      if (!samples.has(t) || samples.get(t) > y) samples.set(t, y);
    }
  }
  const pts = [...samples.entries()].sort((a, c) => a[0] - c[0]);
  if (pts.length < 2) return (t) => 36 + 0.0365 * Math.max(0, Math.min(2900, t + 2200));
  return (t) => {
    if (t <= pts[0][0]) return pts[0][1];
    if (t >= pts.at(-1)[0]) return pts.at(-1)[1];
    let lo = 0, hi = pts.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (pts[mid][0] <= t) lo = mid; else hi = mid; }
    const [ta, ya] = pts[lo], [tc, yc] = pts[hi];
    return ya + ((yc - ya) * (t - ta)) / Math.max(1e-6, tc - ta);
  };
}

/**
 * Deck shade (landmarks-east). The sun's shadow map reaches about 90 m past the camera on Medium and High, so the
 * bridge, seen from 300 m to 3 km in nearly every view, had no shadows at all: the floor system, the far truss and
 * the legs and bracing below the deck were sunlit through the two solid decks and saw the whole sky. Its shader
 * now traces the deck section itself: a ray from each point toward the sun is tested against the two deck slabs
 * (the lower deck's underside at the soffit, the upper deck's `upper` metres above it, both `halfWidth` either side
 * of the axis, from station t0 to t1), with a soft edge as wide as the sun's disc and a pixel; and the sky light and
 * its reflection lose the share of the sky the nearest slab overhead hides (`sky` of it), in the section across the
 * bridge, weighted by where the surface faces. Only on levels with sun shadows (all of it inside USE_SHADOWMAP): Low's program is unchanged.
 * No uniform, texture or program is added; the soffit height comes from a table of `step` metres in the vertex shader.
 */
export const DECK_SHADE = Object.freeze({ on: true, halfWidth: 10.6, upper: 9.3, t0: -2203, t1: 717, table0: -2200, step: 50, count: 59, sky: 0.75 });

const glslFloat = (v) => {
  const s = (Math.round(v * 1e4) / 1e4).toString();
  return s.includes('.') || s.includes('e') ? s : s + '.0';
};

/** The lower deck's underside every DECK_SHADE.step metres from table0, from the GLB's own soffit (bottomAt). */
export function deckSoffitTable(bottomAt, d = DECK_SHADE) {
  return Array.from({ length: d.count }, (_, i) => Math.round(bottomAt(d.table0 + i * d.step) * 100) / 100);
}

/**
 * The deck shade's GLSL, pure (tested in node). table: deckSoffitTable(). Returns the vertex declarations and the
 * line that fills the soffit varying (after vBbWorld is set), the fragment declarations, the line for the sun loop
 * and the block that scales the sky light. Constant loop bounds, no derivative in a branch, no division by ~0.
 */
export function deckShadeGlsl(table, d = DECK_SHADE) {
  if (!Array.isArray(table) || table.length !== d.count || !table.every(Number.isFinite)) throw new Error('deck soffit table');
  const o = westPoint(0, 0);
  const frame = `const vec2 BB_ORIGIN = vec2( ${glslFloat(o[0])}, ${glslFloat(o[2])} );
const vec2 BB_ALONG = vec2( ${glslFloat(sn)}, ${glslFloat(-cs)} );
const vec2 BB_ACROSS = vec2( ${glslFloat(cs)}, ${glslFloat(sn)} );
const float BB_HALF = ${glslFloat(d.halfWidth)};
const float BB_UPPER = ${glslFloat(d.upper)};
const float BB_T0 = ${glslFloat(d.t0)};
const float BB_T1 = ${glslFloat(d.t1)};`;
  const vertexPars = `#ifdef USE_SHADOWMAP
varying float vBbSoffit;
${frame}
const float BB_SOFFIT[ ${d.count} ] = float[ ${d.count} ]( ${table.map(glslFloat).join(', ')} );
// The lower deck's underside at station t: piecewise linear through the table, as a sum of clamped ramps.
float bbSoffitAt( float t ) {
  float x = clamp( ( t - ${glslFloat(d.table0)} ) / ${glslFloat(d.step)}, 0.0, ${glslFloat(d.count - 1)} );
  float y = BB_SOFFIT[ 0 ];
  for ( int i = 0; i < ${d.count - 1}; i ++ ) y += ( BB_SOFFIT[ i + 1 ] - BB_SOFFIT[ i ] ) * clamp( x - float( i ), 0.0, 1.0 );
  return y;
}
#endif`;
  const vertexMain = `#ifdef USE_SHADOWMAP
  vBbSoffit = bbSoffitAt( dot( vBbWorld.xz - BB_ORIGIN, BB_ALONG ) );
  #endif`;
  const fragmentPars = `#ifdef USE_SHADOWMAP
varying float vBbSoffit;
${frame}
const float BB_SKY = ${glslFloat(d.sky)};
// 1 where the ray toward the sun clears the deck slab \`above\` metres overhead, 0 where the slab stops it.
float bbSlabSun( float t, float s, float above, vec3 L, float lt, float ls, float soft ) {
  float u = max( above, 0.0 ) / L.y;
  float sh = abs( s + ls * u ), th = t + lt * u;
  float pen = soft + 0.0093 * u;
  float under = 1.0 - smoothstep( BB_HALF - pen, BB_HALF + pen, sh );
  return 1.0 - under * step( BB_T0, th ) * step( th, BB_T1 ) * step( 0.0, above );
}
// The sun's share that reaches this point past both decks (dirView: the light's direction in view space).
float bbDeckSun( vec3 dirView ) {
  vec3 L = transformDirectionByInverseViewMatrix( dirView, viewMatrix );
  float up = step( 0.02, L.y );
  L.y = max( L.y, 0.02 );
  vec2 d = vBbWorld.xz - BB_ORIGIN;
  float t = dot( d, BB_ALONG ), s = dot( d, BB_ACROSS );
  float lt = dot( L.xz, BB_ALONG ), ls = dot( L.xz, BB_ACROSS );
  float above = vBbSoffit - vBbWorld.y;
  float soft = 0.2 + 0.5 * length( fwidth( vBbWorld ) );
  float vis = bbSlabSun( t, s, above, L, lt, ls, soft ) * bbSlabSun( t, s, above + BB_UPPER, L, lt, ls, soft );
  return mix( 1.0, vis, up );
}
// The share of the sky (cosine weighted, in the section across the bridge) that a slab \`above\` metres overhead
// hides from a surface at side s facing n (n.x across the bridge, n.y up; unit length).
float bbSlabSky( float s, float above, vec2 n ) {
  float y = max( above, 0.05 );
  float a1 = atan( - BB_HALF - s, y ), a2 = atan( BB_HALF - s, y );
  float phi = atan( n.x, n.y );
  float b1 = clamp( a1, phi - PI_HALF, phi + PI_HALF ), b2 = clamp( a2, phi - PI_HALF, phi + PI_HALF );
  return 0.5 * ( sin( b2 - phi ) - sin( b1 - phi ) ) * step( 0.0, above );
}
// The sky light's share left past the nearest deck slab overhead, for the shading normal (view space).
float bbDeckSky( vec3 normalView ) {
  vec3 nw = transformNormalByInverseViewMatrix( normalView, viewMatrix );
  vec2 d = vBbWorld.xz - BB_ORIGIN;
  float t = dot( d, BB_ALONG ), s = dot( d, BB_ACROSS );
  vec2 n = vec2( dot( nw.xz, BB_ACROSS ), nw.y );
  float k = length( n );
  n = k > 0.001 ? n / k : vec2( 0.0, 1.0 );
  float above = vBbSoffit - vBbWorld.y;
  float slab = above > 0.0 ? above : above + BB_UPPER;
  float hidden = bbSlabSky( s, slab, n ) * mix( 0.5, 1.0, k ) * step( BB_T0, t ) * step( t, BB_T1 );
  return 1.0 - BB_SKY * hidden;
}
#endif`;
  const sun = `#ifdef USE_SHADOWMAP
		directLight.color *= bbDeckSun( directLight.direction );
		#endif`;
  const sky = `#ifdef USE_SHADOWMAP
  {
    float bbSky = bbDeckSky( geometryNormal );
    irradiance *= bbSky;
    iblIrradiance *= bbSky;
    radiance *= bbSky;
  }
#endif`;
  return { vertexPars, vertexMain, fragmentPars, sun, sky };
}
const SUN_ANCHOR = 'getDirectionalLightInfo( directionalLight, directLight );';

/**
 * Apply the deck shade to a shader at onBeforeCompile (after the weathering edit, which declares vBbWorld). lightsChunk
 * is three's lights_fragment_begin source: the sun line goes into the directional-light loop. Returns false (shader
 * untouched) when an anchor is missing.
 */
export function applyDeckShade(shader, glsl, lightsChunk) {
  const v = shader.vertexShader,
    f = shader.fragmentShader,
    vWorld = 'vBbWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;',
    vPars = '#include <clipping_planes_pars_vertex>',
    fPars = '#include <clipping_planes_pars_fragment>';
  if (!glsl || typeof lightsChunk !== 'string' || !lightsChunk.includes(SUN_ANCHOR)) return false;
  if (!v.includes(vPars) || !v.includes(vWorld) || !f.includes('varying vec3 vBbWorld;')) return false;
  if (!f.includes(fPars) || !f.includes('#include <lights_fragment_begin>') || !f.includes('#include <lights_fragment_maps>')) return false;
  // Declarations go after the last pars include, so the weathering's varyings come first.
  shader.vertexShader = v
    .replace(vPars, `${vPars}\n${glsl.vertexPars}`)
    .replace(vWorld, `${vWorld}\n  ${glsl.vertexMain}`);
  shader.fragmentShader = f
    .replace(fPars, `${fPars}\n${glsl.fragmentPars}`)
    .replace('#include <lights_fragment_begin>', lightsChunk.replace(SUN_ANCHOR, `${SUN_ANCHOR}\n\t\t${glsl.sun}`))
    .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>\n${glsl.sky}`);
  return true;
}

// Weathered concrete and painted steel: the game's concrete scan in world space (triplanar), relative
// to its mean so the vertex colours stay authoritative, plus run-off streaks on the concrete.
// deck: deckShadeGlsl() output, or null for no deck shade.
let bridgeScan = null;
function weatherBridge(material, deck = null) {
  material.onBeforeCompile = (shader) => {
    bridgeScan ??= new T.TextureLoader().load(CITY_ASSET_ROOT + 'textures/surfaces/concrete_albedo.webp', (t) => { t.needsUpdate = true; });
    bridgeScan.colorSpace = T.SRGBColorSpace;
    bridgeScan.wrapS = bridgeScan.wrapT = T.RepeatWrapping;
    shader.uniforms.bbScan = { value: bridgeScan };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBbWorld;\nvarying vec3 vBbNormal;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n  vBbWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;\n  vBbNormal = mat3( modelMatrix ) * objectNormal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vBbWorld;
varying vec3 vBbNormal;
uniform sampler2D bbScan;
float bbHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float bbNoise( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( bbHash( i ), bbHash( i + vec2( 1, 0 ) ), f.x ), mix( bbHash( i + vec2( 0, 1 ) ), bbHash( i + vec2( 1, 1 ) ), f.x ), f.y ); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  {
    vec3 n = abs( normalize( vBbNormal ) ) + 1e-4;
    n /= n.x + n.y + n.z;
    vec3 p = vBbWorld / 2.2;
    vec3 scan = texture2D( bbScan, p.zy ).rgb * n.x + texture2D( bbScan, p.xz ).rgb * n.y + texture2D( bbScan, p.xy ).rgb * n.z;
    vec3 rel = clamp( scan / vec3( 0.216, 0.178, 0.136 ), vec3( 0.5 ), vec3( 1.6 ) );
    float concreteLike = step( diffuseColor.b, diffuseColor.r );
    float hi = max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) );
    float grey = 1.0 - smoothstep( 0.18, 0.4, ( hi - min( diffuseColor.r, min( diffuseColor.g, diffuseColor.b ) ) ) / max( hi, 0.001 ) );
    float lum = dot( rel, vec3( 0.3, 0.59, 0.11 ) );
    diffuseColor.rgb *= mix( vec3( 1.0 ), mix( vec3( lum ), rel, 0.5 * concreteLike ), grey * mix( 0.4, 0.85, concreteLike ) );
    // Run-off streaks and grime toward the base of walls.
    float wall = 1.0 - smoothstep( 0.3, 0.7, abs( normalize( vBbNormal ).y ) );
    float streak = bbNoise( vec2( dot( vBbWorld.xz, vec2( 0.7071 ) ) * 1.7, vBbWorld.y * 0.06 ) );
    diffuseColor.rgb *= 1.0 - wall * grey * ( 0.16 * smoothstep( 0.45, 0.95, streak ) * concreteLike + 0.06 * bbNoise( vBbWorld.xz * 0.3 + vBbWorld.y * 0.2 ) );
  }`);
    if (deck && !applyDeckShade(shader, deck, T.ShaderChunk.lights_fragment_begin)) console.warn('[bay-bridge] deck shade anchor not found; left out');
  };
  material.customProgramCacheKey = () => (deck ? 'wf:bay-bridge-weathered:v1|deck-shade:v1' : 'wf:bay-bridge-weathered:v1');
}

/**
 * Scale the steel's environment (sky) reflection by BAY_BRIDGE_LOOK.steelEnv. three.js takes the scene's
 * environmentIntensity for every standard material without its own envMap, so the share is applied in the shader,
 * after the image-based light is added (ferry-bridge-look).
 */
export function tameSteelSheen(material, k = BAY_BRIDGE_LOOK.steelEnv) {
  if (!material || material.userData.bbSteelEnv !== undefined || !(k < 1)) return material;
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = function (shader, renderer) {
    prev?.call(this, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>\n  radiance *= ${k.toFixed(3)};`);
    // The trailer's low marine layer (?lowFog, look/sunrise.js) is added in the fog chunk. On the bridge it is cut to
    // lowFogShare: the deck stands in the layer's thin top, and at the full share the span read as a white ghost,
    // brighter than the sky behind it (S02b, ferry-bridge-look). Without ?lowFog the chunk has no such term: no change.
    const fog = T.ShaderChunk.fog_fragment, term = 'lowFogAmount( vLowFogRel, cameraPosition.y )';
    if (fog.includes(term))
      shader.fragmentShader = shader.fragmentShader.replace('#include <fog_fragment>', fog.replace(term, `( ${BAY_BRIDGE_LOOK.lowFogShare.toFixed(3)} * ${term} )`));
  };
  const key = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => (key ? key() : '') + ':bb-steel-env:' + k;
  material.userData.bbSteelEnv = k;
  material.needsUpdate = true;
  return material;
}

/**
 * The Bay Lights are LEDs on the vertical suspenders only; the main cables carry the white necklace lamps
 * (ferry-bridge-look, night photographs in work/ferry-bridge-look/SOURCES.md). The imported `cables` mesh holds both,
 * so the night plan's LED wash lit the main cables as two solid white bars. Split it: the suspenders keep the name
 * `cables` (the night plan's LED wash and LED points), the main cable runs move to a sibling mesh `main_cables`.
 * A suspender triangle spans under 0.6 m along the bridge and over 1 m in height. Returns the triangle counts.
 */
export function splitMainCables(mesh) {
  const geo = mesh.geometry,
    p = geo.getAttribute('position'),
    src = geo.index;
  const count = src?.count ?? p.count,
    hangers = [],
    main = [];
  for (let i = 0; i < count; i += 3) {
    const v = [0, 1, 2].map((k) => (src ? src.getX(i + k) : i + k));
    const zs = v.map((k) => p.getZ(k)),
      ys = v.map((k) => p.getY(k));
    const along = Math.max(...zs) - Math.min(...zs),
      tall = Math.max(...ys) - Math.min(...ys);
    (along < 0.6 && tall > 1 ? hangers : main).push(...v);
  }
  if (!main.length || !hangers.length || !mesh.parent) return { hangers: hangers.length / 3, main: main.length / 3, split: false };
  const run = new T.Mesh(geo.clone().setIndex(main), mesh.material);
  run.name = 'main_cables';
  run.position.copy(mesh.position);
  run.quaternion.copy(mesh.quaternion);
  run.scale.copy(mesh.scale);
  run.castShadow = mesh.castShadow;
  run.receiveShadow = mesh.receiveShadow;
  mesh.parent.add(run);
  mesh.geometry = geo.clone().setIndex(hangers);
  return { hangers: hangers.length / 3, main: main.length / 3, split: true };
}

export function correctBayBridge(model) {
  if (model.name !== 'landmark:bay-bridge-west' || model.userData.approaches) return null;
  const soffits = [],
    cables = [];
  model.traverse((n) => {
    if (!n.isMesh) return;
    const group = n.parent?.name ?? '',
      part = n.name;
    if (!BAY_BRIDGE_LOOK.towerOutline && n.material?.name === 'light_tower_outline') omitTriangles(n, () => true);
    // With the towers on, the centre anchorage is drawn here too (a portal for the decks, pilasters, the cap).
    if (part === 'anchorages' || group === 'anchorages') omitTriangles(n, (t) => t < -1500 || t > 500 || BAY_BRIDGE_LOOK.towers);
    // The imported posts and their piers give way to towers.js; the red status lamps on top stay.
    if (BAY_BRIDGE_LOOK.towers && (part === 'towers' || group === 'towers') && n.material?.name !== 'light_status') {
      omitTriangles(n, () => true);
      n.visible = false;
    }
    if (part === 'cables' || group === 'cables') {
      omitTriangles(n, (t) => t < -1819 || t > 355);
      cables.push(n);
    }
    if (part.startsWith('deck') || group === 'deck') {
      omitTriangles(n, (t, y) => t < -1990 && y < 36.5);
      // The flat dark soffit is replaced by the stiffening truss and floor system below.
      if (n.material?.name === 'paint_bridge_grey_dark') soffits.push(n);
    }
    // The imported towers, cables and deck sides share one light grey; give them the same paint as the truss.
    if (BAY_BRIDGE_LOOK.darkPaint && n.material?.name === 'paint_bridge_grey' && !n.material.userData.bayBridgeGrey) {
      n.material.color.setRGB(WEST_SPAN_GREY[0] * 1.05, WEST_SPAN_GREY[1] * 1.05, WEST_SPAN_GREY[2] * 1.05);
      n.material.metalness = 0.12;
      n.material.roughness = 0.7;
      tameSteelSheen(n.material);
      n.material.userData.bayBridgeGrey = true;
    }
  });
  const batch = new Builder();
  westCrossing(batch);
  model.updateMatrix();
  const bottomAt = soffits.length ? soffitProfile(soffits) : null;
  if (BAY_BRIDGE_LOOK.towers && bottomAt)
    drawAnchorage(batch, (dt, y, side) => westPoint(ANCHORAGE_STATION + dt, y, side), bottomAt(ANCHORAGE_STATION), pierConcrete);
  const geometry = batch.geometry().applyMatrix4(model.matrix.clone().invert());
  const material = new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.83 });
  weatherBridge(material, DECK_SHADE.on && bottomAt ? deckShadeGlsl(deckSoffitTable(bottomAt)) : null);
  tameSteelSheen(material);
  let truss = { near: 0, far: 0, segments: 0 },
    towers = { near: 0, far: 0, count: 0 };
  if (bottomAt) {
    for (const n of soffits) omitTriangles(n, () => true);
    truss = stiffeningTruss(model, material, bottomAt, -2203, 713);
    if (BAY_BRIDGE_LOOK.towers) towers = westTowers(model, material, bottomAt);
  }
  const east = eastCrossingLod(model, material);
  const necklace = BAY_BRIDGE_LOOK.necklace && cables.length ? addNecklace(model, cables) : 0;
  const cableSplit = BAY_BRIDGE_LOOK.hangerLights ? cables.map(splitMainCables) : [];
  // every standard material of the span (paint, deck, piers): the sheen and the low marine layer share
  model.traverse((n) => { if (n.isMesh && n.material?.isMeshStandardMaterial) tameSteelSheen(n.material); });
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'Bay Bridge approaches and tunnel';
  model.add(mesh);
  return (model.userData.approaches = {
    triangles: batch.triangles,
    truss,
    towers,
    east,
    necklace,
    cableSplit,
    westPortal: westPoint(WEST_PORTAL, 60),
    eastPortal: westPoint(EAST_PORTAL, 60),
    eastTower: [...EAST_TOWER],
    w1: westPoint(W1, 0),
  });
}
