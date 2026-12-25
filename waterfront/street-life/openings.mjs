// Where the houses open to the street (pure): garage doors, front stairs and shop fronts, from the planned pieces.
import { GARAGE, SHOP, STAIRS } from './kit.mjs';

const WIDTH = { garage: GARAGE.width + 0.4, stairs: STAIRS.width, shopfront: SHOP.width, awning: SHOP.width }, REACH = 15, CELL = 16;

/** (x, z, r) => does an opening of `pieces`, or a trunk of `trees` ([id, x, z]), need the sidewalk within r of the point? */
export function openings(pieces, trees = []) {
  const cells = new Map(), add = (x, z, o) => { const k = Math.floor(x / CELL) + ',' + Math.floor(z / CELL); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(o); };
  for (const p of pieces) if (WIDTH[p.piece]) add(p.x, p.z, { x: p.x, z: p.z, nx: Math.sin(p.angle), nz: Math.cos(p.angle), half: WIDTH[p.piece] * (p.sx ?? 1) / 2, piece: p.piece });
  for (const [, x, z] of trees) add(x, z, { x, z, trunk: true });
  return (x, z, r) => {
    const i = Math.floor(x / CELL), k = Math.floor(z / CELL);
    for (let a = i - 1; a <= i + 1; a++) for (let b = k - 1; b <= k + 1; b++) for (const o of cells.get(a + ',' + b) ?? []) {
      const dx = x - o.x, dz = z - o.z;
      if (o.trunk) { if (Math.hypot(dx, dz) < r + 0.45) return true; continue; }
      const out = dx * o.nx + dz * o.nz;
      // (a stair only where little sidewalk is left at its foot)
      if (out > -0.5 && out < (o.piece === 'stairs' ? 3.9 : REACH) && Math.abs(dx * o.nz - dz * o.nx) < o.half + r) return true;
    }
    return false;
  };
}
