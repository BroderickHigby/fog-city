// The Marina grocery store at 15 Marina Boulevard and its parking lot. A barrel roof whose arched,
// glazed end faces the lot, a storefront under a flat canopy, stone-faced side walls and mosaic
// panels beside the east door. The sign location in the arch is used by the
// storefront lettering. Stalls are laid out from the photo's rows.
import { rgb, pointInRing } from './geometry.js';
import { wallRect, shade } from './parts.js';
import { GROCERY, GROCERY_FRAME as F, GROCERY_LOT as LOT } from './sites.mjs';

const C = {
  stone: rgb(0xc4b294),
  stoneLine: rgb(0xa8977a),
  roof: rgb(0xb9b6ad),
  roofFlat: rgb(0x8f8c86),
  fascia: rgb(0xe8e4d8),
  trim: rgb(0x2f6b63),
  glass: rgb(0x34454b),
  mullion: rgb(0xd7d6cf),
  canopy: rgb(0xe9e6dc),
  canopyUnder: rgb(0xb5b2a8),
  signSlot: rgb(0x3a3f42),
  asphalt: rgb(0x625d58),
  walk: rgb(0xb3afa6),
  stripe: rgb(0xeeeeea),
  blue: rgb(0x2c5aa0),
  curb: rgb(0xbdb8ae),
  shrub: rgb(0x4d6b3a),
  trunk: rgb(0x5b4a3b),
  crown: rgb(0x3f5f33),
  crownLight: rgb(0x557a3f),
  pole: rgb(0x5c6166),
  lamp: rgb(0xf2efe2),
  corral: rgb(0x9aa0a4),
  mosaic: [0x2e5f8a, 0x3f86a8, 0xd2a845, 0xc46a3a, 0x6f9a5a, 0xe9dcc0, 0x8a4b6e, 0x264a6b].map(rgb),
};

const W = (s, t) => F.at(s, t);
const P3 = (s, t, y) => { const [x, z] = F.at(s, t); return [x, y, z]; };
const north = [F.n[0], 0, F.n[1]], east = [F.e[0], 0, F.e[1]];

/** The arch of the barrel roof: height above the base at frame s. */
export function vaultHeight(s) {
  const v = GROCERY.vault, half = (v.s1 - v.s0) / 2, x = (s - (v.s0 + half)) / half;
  return v.eave + (v.crown - v.eave) * (1 - x * x);
}

/** Stall layout: every stall's centre, heading (compass bearing of a parked car's nose), corners. */
export function lotStalls() {
  const stalls = [];
  const lines = [];
  const footprint = GROCERY.footprint.map(([x, z]) => F.local(x, z));
  const paved = LOT.paved;
  for (const row of LOT.rows) {
    const th = (row.angle * Math.PI) / 180, A = row.axis === 's' ? [1, 0] : [0, 1], N = row.axis === 's' ? [0, row.side] : [row.side, 0];
    const at = (u, v) => (row.axis === 's' ? [u, row.at] : [row.at, u]).map((c, i) => c + N[i] * v);
    const spacing = LOT.stallWidth / Math.sin(th), run = row.depth / Math.tan(th);
    const dir = [A[0] * Math.cos(th) + N[0] * Math.sin(th), A[1] * Math.cos(th) + N[1] * Math.sin(th)];
    const inGap = (u) => row.gaps.some(([g0, g1]) => u > g0 - 0.2 && u < g1 + 0.2);
    let prev = null;
    for (let u = row.from; u <= row.to + 1e-6; u += spacing) {
      const ok = !inGap(u);
      if (ok) {
        const a = at(u, 0);
        lines.push({ row: row.id, a, b: [a[0] + A[0] * run + N[0] * row.depth, a[1] + A[1] * run + N[1] * row.depth] });
      }
      if (prev !== null && ok && !inGap(prev)) {
        const c0 = at(prev, 0), c1 = at(u, 0);
        const corners = [c0, c1, [c1[0] + A[0] * run + N[0] * row.depth, c1[1] + A[1] * run + N[1] * row.depth], [c0[0] + A[0] * run + N[0] * row.depth, c0[1] + A[1] * run + N[1] * row.depth]];
        const inside = corners.every(([s, t]) => pointInRing(s, t, paved)) && corners.every(([s, t]) => !pointInRing(s, t, footprint));
        if (inside) {
          const cs = corners.reduce((m, p) => m + p[0] / 4, 0), ct = corners.reduce((m, p) => m + p[1] / 4, 0);
          const wx = F.e[0] * dir[0] + F.n[0] * dir[1], wz = F.e[1] * dir[0] + F.n[1] * dir[1];
          stalls.push({ row: row.id, s: cs, t: ct, ...xz(cs, ct), heading: Math.atan2(wx, -wz), corners: corners.map(([s, t]) => W(s, t)) });
        }
      }
      prev = u;
    }
  }
  return { stalls, lines };
}
const xz = (s, t) => { const [x, z] = W(s, t); return { x, z }; };

function building(kit, near, ground) {
  const fp = GROCERY.footprint;
  const base = Math.min(...fp.map(([x, z]) => ground(x, z)));
  const v = GROCERY.vault;
  // Back of house: the whole footprint to the flat roof.
  kit.matte.prism(fp, base - 0.4, base + GROCERY.backRoof, C.stone, { top: C.roofFlat });
  // Vaulted sales floor: side walls up to the eaves, then the barrel.
  const rect = [W(v.s0, v.t0), W(v.s1, v.t0), W(v.s1, v.t1), W(v.s0, v.t1)];
  kit.matte.prism(rect, base + GROCERY.backRoof - 0.1, base + v.eave, C.stone, { top: false });
  const arch = [];
  // The barrel ends flush with the side walls under a light fascia (the photographs show a tight
  // eave, and an overhang's soffit catches the sky from the lot).
  for (let i = 0; i <= 24; i++) { const s = v.s0 + ((v.s1 - v.s0) * i) / 24; arch.push([s, base + vaultHeight(s)]); }
  const profile = [...arch, ...[...arch].reverse().map(([s, y]) => [s, y + 0.35])];
  // The profile's first edges are the soffit under the barrel: shaded, so the overhang reads as
  // the roof's underside from the lot.
  kit.matte.extrude(profile, (s, y, k) => P3(s, v.t0 - 0.3 + (v.t1 + 0.9 - v.t0 + 0.3) * k, y), C.roof, { capColor: C.fascia, sideColor: (i) => (i < arch.length - 1 ? shade(C.roof, 0.3) : i === arch.length - 1 || i === 2 * arch.length - 1 ? C.fascia : C.roof) });
  // The arched back wall above the flat roof.
  kit.matte.extrude([...arch, [v.s1, base + v.eave - 0.2], [v.s0, base + v.eave - 0.2]],
    (s, y, k) => P3(s, v.t0 - 0.05 + 0.3 * k, y), C.stone);

  // Front: storefront glass under the canopy, arch glazing above it, the sign backing.
  const front = { at: (s, o = 0) => W(s, o), out: north, length: v.s1 - v.s0 };
  const cy = base + GROCERY.canopy.height;
  wallRect(kit.glass, front, v.s0 + 0.6, v.s1 - 0.6, base + 0.05, cy - 0.1, C.glass, 0.05);
  for (let s = v.s0 + 0.6; s <= v.s1 - 0.5; s += (v.s1 - v.s0 - 1.2) / 18) wallRect(near.metal, front, s - 0.08, s + 0.08, base, cy, C.mullion, 0.09);
  for (const d of GROCERY.frontDoors) { wallRect(near.glass, front, d - 2.4, d + 2.4, base + 0.02, base + 2.5, shade(C.glass, 0.6), 0.1); wallRect(near.metal, front, d - 2.5, d + 2.5, base + 2.5, base + 2.65, C.mullion, 0.12); }
  // Arch glazing: glass panels between the canopy and the arch, with mullions.
  const panels = 14;
  for (let i = 0; i < panels; i++) {
    const s0 = v.s0 + 0.5 + ((v.s1 - v.s0 - 1) * i) / panels, s1 = v.s0 + 0.5 + ((v.s1 - v.s0 - 1) * (i + 1)) / panels;
    const pts = [P3(s0, 0.08, cy + 0.35), P3(s1, 0.08, cy + 0.35), P3(s1, 0.08, base + vaultHeight(s1) - 0.15), P3(s0, 0.08, base + vaultHeight(s0) - 0.15)];
    kit.glass.quadFacing(pts[0], pts[1], pts[2], pts[3], C.glass, north);
    const m0 = P3(s1, 0.14, cy + 0.3), m1 = P3(s1, 0.14, base + vaultHeight(s1));
    if (i < panels - 1) near.metal.rod(m0, m1, 0.07, C.mullion, 4);
  }
  {
    // Transom bar across the arch glazing, then the sign backing on it.
    const y = cy + 2.0;
    wallRect(near.metal, front, v.s0 + 0.6, v.s1 - 0.6, y, y + 0.14, C.mullion, 0.16);
    wallRect(near.matte, front, (v.s0 + v.s1) / 2 - 15, (v.s0 + v.s1) / 2 + 15, y + 0.35, y + 1.55, C.signSlot, 0.2);
  }
  // Arch fascia: a band following the roof edge.
  for (let i = 0; i < arch.length - 1; i++) {
    const [s0, y0] = arch[i], [s1, y1] = arch[i + 1];
    kit.matte.quadFacing(P3(s0, 0.92, y0 - 0.55), P3(s1, 0.92, y1 - 0.55), P3(s1, 0.92, y1 + 0.4), P3(s0, 0.92, y0 + 0.4), C.fascia, north);
    kit.matte.quadFacing(P3(s0, 0.94, y0 - 0.62), P3(s1, 0.94, y1 - 0.62), P3(s1, 0.94, y1 - 0.5), P3(s0, 0.94, y0 - 0.5), C.trim, north);
  }
  // Canopy.
  const cd = GROCERY.canopy.depth;
  kit.matte.prism([W(v.s0 - 0.6, 0), W(v.s1 + 0.6, 0), W(v.s1 + 0.6, cd), W(v.s0 - 0.6, cd)], cy, cy + 0.42, C.canopy, { bottom: C.canopyUnder });
  for (const s of [v.s0 - 0.4, 20.4, 40.6, 60.8, v.s1 + 0.4]) { const [x, z] = W(s, cd - 0.3); near.metal.cylinder(x, base, z, 0.11, GROCERY.canopy.height, C.mullion, 8); }

  // Stone coursing on the side walls.
  const west = east.map((c) => -c);
  for (const side of [{ at: (t, o = 0) => W(v.s0 - o, t), out: west }, { at: (t, o = 0) => W(v.s1 + o, t), out: east }]) {
    for (let y = base + 0.6; y < base + v.eave - 0.2; y += 0.62) wallRect(near.matte, side, v.t0 + 0.2, -0.2, y, y + 0.05, C.stoneLine, 0.04);
  }
  // East entrance with the mosaic panels either side.
  {
    const side = { at: (t, o = 0) => W(v.s1 + o, t), out: east };
    const d = GROCERY.eastDoor;
    wallRect(near.glass, side, d - 2.2, d + 2.2, base + 0.02, base + 2.6, shade(C.glass, 0.6), 0.06);
    wallRect(near.matte, side, d - 3, d + 3, base + 2.6, base + 3.1, C.canopy, 0.5);
    let k = 0;
    for (const c of [d - 7.4, d + 7.4]) {
      const cols = 14, rows = 8, w = 7, h = 3.6, y0 = base + 0.5;
      for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
        // Abstract tesserae: a seeded palette in broad diagonal bands (not a copy of the murals).
        const band = Math.floor((i + j * 1.7 + k * 3) / 3.2) % C.mosaic.length;
        const col = C.mosaic[(band + ((i * 7 + j * 3 + k) % 2)) % C.mosaic.length];
        wallRect(near.matte, side, c - w / 2 + (w * i) / cols, c - w / 2 + (w * (i + 1)) / cols - 0.03, y0 + (h * j) / rows, y0 + (h * (j + 1)) / rows - 0.03, col, 0.05);
      }
      k++;
    }
  }
  return base;
}

/** A kerbed planter with low shrubs and a row of trees along its long side. */
function planter(kit, near, ring, ground, seed, trees) {
  const base = Math.min(...ring.map(([x, z]) => ground(x, z)));
  near.matte.prism(ring, base - 0.2, base + 0.2, C.curb);
  near.matte.drape(ring, () => base + 0.2, 0.01, shade(C.shrub, 0.8), 3);
  const e1 = Math.hypot(ring[1][0] - ring[0][0], ring[1][1] - ring[0][1]), e3 = Math.hypot(ring[3][0] - ring[0][0], ring[3][1] - ring[0][1]);
  // Trees along the longer side, about 7 m apart.
  const [a, b] = e1 >= e3 ? [ring[1], ring[3]] : [ring[3], ring[1]];
  const len = Math.max(e1, e3), n = Math.max(1, Math.round(len / 7));
  for (let i = 0; i < n; i++) {
    const k = (i + 0.5) / n;
    const tx = ring[0][0] + (a[0] - ring[0][0]) * k + (b[0] - ring[0][0]) / 2, tz = ring[0][1] + (a[1] - ring[0][1]) * k + (b[1] - ring[0][1]) / 2;
    const h = 6.2 + ((i * 7 + seed * 3) % 5) * 0.5;
    trees.push([tx, tz, h]);
    near.matte.ball(tx, base + 0.45, tz, 0.6, C.shrub, 0.6, 0);
    if (!trees.draw) continue;
    kit.matte.cylinder(tx, base, tz, 0.17, h * 0.6, C.trunk, 6, false);
    kit.matte.ball(tx, base + h * 0.7, tz, h * 0.27, C.crown, 0.85);
    kit.matte.ball(tx + 0.8, base + h * 0.82, tz - 0.5, h * 0.19, C.crownLight, 0.85, 0);
    kit.matte.ball(tx - 0.7, base + h * 0.62, tz + 0.6, h * 0.18, C.crown, 0.8, 0);
  }
}

function lot(kit, near, ground, trees) {
  const paved = LOT.paved.map(([s, t]) => W(s, t));
  const fp = GROCERY.footprint;
  kit.b.asphalt.drape(paved, ground, 0.045, C.asphalt, 4, [fp]);
  // Walks along the front, east and west walls.
  for (const ring of [
    [[-3.2, 0], [84.5, 0], [84.5, 3.0], [-3.2, 3.0]],
    [[81.1, -49.8], [84.5, -49.8], [84.5, 0], [81.1, 0]],
    [[-3.2, -38.8], [0, -38.8], [0, 0], [-3.2, 0]],
  ]) near.paint.drape(ring.map(([s, t]) => W(s, t)), ground, 0.075, C.walk, 3);
  const g = (x, z) => ground(x, z);
  const { stalls, lines } = lotStalls();
  for (const l of lines) near.paint.stripe(W(...l.a), W(...l.b), 0.12, g, 0.08, C.stripe, 2.5);
  // Accessible stalls nearest the front doors.
  const front = stalls.filter((s) => s.row === 'front').sort((a, b) => Math.min(...GROCERY.frontDoors.map((d) => Math.abs(a.s - d))) - Math.min(...GROCERY.frontDoors.map((d) => Math.abs(b.s - d))));
  const accessible = new Set(front.slice(0, 4));
  for (const s of accessible) near.paint.drape(s.corners, g, 0.07, C.blue, 2);
  // Double-row centre lines.
  for (const row of LOT.rows.filter((r) => r.axis === 's' && r.side === 1 && LOT.rows.some((o) => o !== r && o.at === r.at))) {
    let u0 = row.from;
    for (const [g0, g1] of [...row.gaps, [row.to, row.to]]) { if (g0 > u0) near.paint.stripe(W(u0, row.at), W(g0, row.at), 0.12, g, 0.08, C.stripe, 2.5); u0 = g1; }
  }
  // Planter islands where the photo shows trees: the rows' gaps and the planted strips.
  const islands = [];
  for (const row of LOT.rows) for (const [g0, g1] of row.gaps) {
    const A = row.axis === 's' ? (u, w) => [u, row.at + row.side * w] : (u, w) => [row.at + row.side * w, u];
    islands.push([A(g0, 0.3), A(g1, 0.3), A(g1, row.depth - 0.3), A(g0, row.depth - 0.3)]);
  }
  for (const [s0, s1, t0, t1] of LOT.islands) islands.push([[s0, t0], [s0, t1], [s1, t1], [s1, t0]]);
  islands.forEach((frameRing, k) => planter(kit, near, frameRing.map(([s, t]) => W(s, t)), ground, k, trees));
  // Driveway stop bars and arrows.
  for (const d of LOT.driveways) {
    const [s, t] = d.at, inward = { east: [-1, 0], west: [1, 0], north: [0, -1] }[d.toward];
    const across = [inward[1], -inward[0]];
    const p = (a, b) => W(s + inward[0] * a + across[0] * b, t + inward[1] * a + across[1] * b);
    near.paint.stripe(p(2, -d.width / 2 + 0.3), p(2, -0.2), 0.4, g, 0.085, C.stripe);
    for (const [a0, a1] of [[4, 7.5]]) near.paint.stripe(p(a0, d.width / 4), p(a1, d.width / 4), 0.3, g, 0.085, C.stripe);
    near.paint.stripe(p(7.5, d.width / 4 - 0.7), p(8.4, d.width / 4), 0.28, g, 0.085, C.stripe);
    near.paint.stripe(p(7.5, d.width / 4 + 0.7), p(8.4, d.width / 4), 0.28, g, 0.085, C.stripe);
  }
  // Light poles and cart corrals.
  for (const [s, t] of LOT.lights) {
    const [x, z] = W(s, t), y = ground(x, z);
    near.metal.cylinder(x, y, z, 0.32, 0.7, C.curb, 8);
    near.metal.cylinder(x, y + 0.7, z, 0.11, 8.6, C.pole, 6);
    for (const k of [-1, 1]) {
      const [hx, hz] = W(s + k * 0.9, t);
      near.metal.box(hx, y + 9.1, hz, 0.9, 0.45, 0.22, F.sHeading, C.pole);
      near.glass.box(hx, y + 9.0, hz, 0.75, 0.35, 0.1, F.sHeading, C.lamp);
    }
  }
  for (const [s, t] of LOT.corrals) {
    const pts = [[s - 1.1, t - 2.6], [s + 1.1, t - 2.6], [s + 1.1, t + 2.6], [s - 1.1, t + 2.6]].map(([a, b]) => W(a, b));
    const y = ground(...W(s, t));
    for (let i = 0; i < 3; i++) {
      const a = pts[i], b = pts[i + 1];
      near.metal.rod([a[0], y + 1.0, a[1]], [b[0], y + 1.0, b[1]], 0.035, C.corral, 5);
      near.metal.rod([a[0], y + 0.55, a[1]], [b[0], y + 0.55, b[1]], 0.035, C.corral, 5);
    }
    for (const p of pts) near.metal.rod([p[0], y, p[1]], [p[0], y + 1.05, p[1]], 0.04, C.corral, 5);
  }
  return stalls;
}

/**
 * Builds the store and lot. Returns { base, stalls, trees }: stalls for parked cars, and the lot's
 * trees as [x, z, height]. With `drawTrees` false the trees are only returned, for the city's own
 * tree layer (see lotTreeRecords).
 */
export function buildGrocery(kit, near, { ground, drawTrees = true }) {
  const base = building(kit, near, ground);
  const trees = Object.assign([], { draw: drawTrees });
  const stalls = lot(kit, near, ground, trees);
  return { base, stalls, trees: trees.map((t) => [...t]) };
}

/**
 * The lot's trees in the city tree format ([id, x, z, class, height], as in street-trees.json and
 * landscape/canopy.json), for appending to the trees world.mjs gives the city and the sim props.
 */
export function lotTreeRecords(trees) {
  return trees.map(([x, z, h], i) => [800100000 + i, +x.toFixed(2), +z.toFixed(2), 0, +h.toFixed(1)]);
}

/** The reserved sign slot in the arch (world centre, outward normal, size), for storefront lettering. */
export function signSlot(ground) {
  const v = GROCERY.vault, s = (v.s0 + v.s1) / 2;
  const base = Math.min(...GROCERY.footprint.map(([x, z]) => ground(x, z)));
  const [x, z] = W(s, 0.22);
  return { x, y: base + GROCERY.canopy.height + 2.95, z, normal: north, width: 30, height: 1.2 };
}
