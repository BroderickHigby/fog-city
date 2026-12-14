// Trees that North Beach and Washington Square show from the air but the street-tree
// snapshot lacks. Pure: tree records in the street-trees.json form
// [id, x, z, classIndex, heightM, crownDiameterM] (classes: broadleaf, conifer).
import { rand } from './roof-detail.mjs';
import { createTreeClearance } from '../street-canopy/clearance.mjs';
import { clearStreetTree } from '../street-canopy/trunks.mjs';

export const AIR_TREE_CLASSES = Object.freeze(['broadleaf', 'conifer']);

export function airTrees(roads, existing, clearTreeSite = createTreeClearance(roads)) {
  return [...washingtonSquareTrees(), ...northBeachStreetTrees(roads, existing)]
    .filter(row => clearStreetTree(clearTreeSite, row, AIR_TREE_CLASSES));
}

/** North Beach and the foot of Telegraph Hill: the infill box (local metres). */
export const NORTH_BEACH_BOX = Object.freeze({ x0: -1760, x1: -1000, z0: -980, z1: -250 });

// Washington Square: Union (south), Stockton (east), Filbert (north), Powell (west), Columbus (south-west).
export const WASHINGTON_SQUARE = Object.freeze([[-1364, -549], [-1380, -652], [-1525, -629], [-1520, -592], [-1454, -534]]);

function insetRing(ring, d) {
  // Shrink a convex ring toward its centroid by about d metres.
  const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cz = ring.reduce((s, p) => s + p[1], 0) / ring.length;
  return ring.map(([x, z]) => { const l = Math.hypot(x - cx, z - cz); return [x - (x - cx) / l * d, z - (z - cz) / l * d]; });
}
function insideRing(ring, x, z) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
}

/**
 * Washington Square from the aerial photographs: a dense grove on the Powell and Columbus
 * side, the tall cypress group west of the lawn's middle, and rows along Filbert, Stockton
 * and Union. The oval lawn in the east two thirds stays open.
 */
export function washingtonSquareTrees() {
  const out = [];
  const park = insetRing(WASHINGTON_SQUARE, 9);
  const lawn = { x: -1420, z: -594, rx: 46, rz: 30 };
  const inLawn = (x, z) => ((x - lawn.x) / lawn.rx) ** 2 + ((z - lawn.z) / lawn.rz) ** 2 < 1;
  let n = 0;
  // Perimeter rows, about 10 m apart, 2 m inside the kerb line.
  const ring = insetRing(park, 1.5);
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.floor(len / 10);
    for (let k = 0; k < steps; k++) {
      const t = (k + 0.5) / steps, id = `wsq-edge-${i}-${k}`;
      const x = a[0] + (b[0] - a[0]) * t + (rand(id, 2) - 0.5) * 2, z = a[1] + (b[1] - a[1]) * t + (rand(id, 3) - 0.5) * 2;
      if (rand(id, 1) < 0.18 || inLawn(x, z)) continue;
      out.push([id, x, z, 0, 9 + rand(id, 4) * 6, 7 + rand(id, 5) * 4]);
    }
  }
  // The west grove: large broadleaf crowns that close over the paths.
  for (let k = 0; k < 140 && n < 22; k++) {
    const id = `wsq-grove-${k}`;
    const x = -1525 + rand(id, 1) * 70, z = -640 + rand(id, 2) * 80;
    if (!insideRing(park, x, z) || inLawn(x, z) || x > -1468) continue;
    if (out.some((t) => Math.hypot(t[1] - x, t[2] - z) < 7.5)) continue;
    out.push([id, x, z, 0, 11 + rand(id, 3) * 6, 10 + rand(id, 4) * 5]); n++;
  }
  // The tall cypress group at the west end of the lawn.
  for (const [dx, dz, h] of [[0, 0, 22], [4.5, 2.5, 19], [-3, 4, 17], [2, -4.5, 20]]) {
    out.push([`wsq-cypress-${dx}-${dz}`, -1462 + dx, -598 + dz, 1, h, 5.5]);
  }
  return out;
}

/**
 * Street trees on both sidewalks of the North Beach streets, about every 9 to 16 m, kept
 * off the junctions and off trees the snapshot already has. Columbus gets an almost
 * unbroken row, the side streets a broken one, as in the photographs.
 */
export function northBeachStreetTrees(roads, existing = [], box = NORTH_BEACH_BOX) {
  const out = [];
  if (!roads?.edges) return out;
  const near = new Map();
  const key = (x, z) => `${Math.floor(x / 10)},${Math.floor(z / 10)}`;
  const add = (x, z) => { const k = key(x, z); if (!near.has(k)) near.set(k, []); near.get(k).push([x, z]); };
  const taken = (x, z, r) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const p of near.get(`${Math.floor(x / 10) + i},${Math.floor(z / 10) + j}`) ?? []) if (Math.hypot(p[0] - x, p[1] - z) < r) return true;
    }
    return false;
  };
  for (const t of existing) if (Array.isArray(t)) add(t[1], t[2]);
  const inBox = (x, z) => x > box.x0 && x < box.x1 && z > box.z0 && z < box.z1;
  const nodeXZ = new Map((roads.nodes ?? []).map((n) => [n.id, [n.x, n.z]]));
  const sq = insetRing(WASHINGTON_SQUARE, -6);
  for (const e of roads.edges) {
    const pts = e.points;
    if (!Array.isArray(pts) || pts.length < 2 || !Number.isFinite(e.widthM) || e.widthM > 24 || e.kind === 'freeway') continue;
    if (!pts.some(([x, z]) => inBox(x, z))) continue;
    const columbus = /columbus/i.test(e.name ?? '');
    const keep = columbus ? 0.92 : /alley|place|pl$|way$/i.test(e.name ?? '') ? 0.15 : 0.5;
    const spacing = columbus ? 9 : 11;
    const ends = [nodeXZ.get(e.a), nodeXZ.get(e.b)].filter(Boolean);
    let s = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], len = Math.hypot(bx - ax, bz - az);
      if (len < 1e-3) continue;
      const ux = (bx - ax) / len, uz = (bz - az) / len, off = e.widthM / 2 + 1.1;
      for (let d = (spacing - (s % spacing)) % spacing; d < len; d += spacing) {
        const cx = ax + ux * d, cz = az + uz * d;
        if (!inBox(cx, cz) || ends.some(([x, z]) => Math.hypot(x - cx, z - cz) < 13)) continue;
        for (const side of [-1, 1]) {
          const x = cx - uz * off * side, z = cz + ux * off * side, id = `nb-${e.id}-${Math.round(s + d)}-${side}`;
          if (rand(id, 1) > keep || insideRing(sq, x, z) || taken(x, z, 6)) continue;
          add(x, z);
          out.push([id, x, z, 0, 6 + rand(id, 2) * 4, 4.5 + rand(id, 3) * 2.5]);
        }
      }
      s += len;
    }
  }
  return out;
}
