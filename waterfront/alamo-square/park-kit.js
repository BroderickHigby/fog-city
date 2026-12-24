// Wall, lamp and colors that Alamo Square and the other city parks (city-parks/) share.
import { rgb } from './mesher.js';
import { PAT } from './materials.js';

export const COL = {
  concrete: rgb('#b3ada2'), coping: rgb('#c6c0b4'), stone: rgb('#8d8478'), iron: rgb('#1f2224'), fenceGreen: rgb('#22302a'),
  stucco: rgb('#bdb8ad'), roofEdge: rgb('#6d6a64'), door: rgb('#4c5a55'), wood: rgb('#8a6a48'), red: rgb('#a3412f'), blue: rgb('#3f6f9a'),
  yellow: rgb('#d9b23a'), green: rgb('#4b7d3a'), white: rgb('#ecebe6'), globe: rgb('#f4ead2'), net: rgb('#1d1f1e'),
};

/** A run of wall along points [[x, z, bottom, top]], thickness t, with a coping. Faces outward (toward `out`). */
export function wallRun(m, pts, t, col, capCol, pat = PAT.stone) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az, ab, at] = pts[i], [bx, bz, bb, bt] = pts[i + 1];
    const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz); if (len < 0.01) continue;
    const nx = -dz / len * t / 2, nz = dx / len * t / 2;
    for (const s of [1, -1]) m.paint.quadFacing([ax + nx * s, ab, az + nz * s], [bx + nx * s, bb, bz + nz * s], [bx + nx * s, bt, bz + nz * s], [ax + nx * s, at, az + nz * s], col, [nx * s, 0, nz * s], pat);
    // Coping: a slab a little wider than the wall.
    const cx = nx * 1.35, cz = nz * 1.35;
    m.paint.quadFacing([ax + cx, at + 0.1, az + cz], [bx + cx, bt + 0.1, bz + cz], [bx - cx, bt + 0.1, bz - cz], [ax - cx, at + 0.1, az - cz], capCol, [0, 1, 0], PAT.stone);
    for (const s of [1, -1]) m.paint.quadFacing([ax + cx * s, at, az + cz * s], [bx + cx * s, bt, bz + cz * s], [bx + cx * s, bt + 0.1, bz + cz * s], [ax + cx * s, at + 0.1, az + cz * s], capCol, [nx * s, 0, nz * s], PAT.plain);
  }
  // End caps.
  for (const [p, q] of [[pts[0], pts[1]], [pts[pts.length - 1], pts[pts.length - 2]]]) {
    if (!q) continue;
    const dx = p[0] - q[0], dz = p[1] - q[1], len = Math.hypot(dx, dz) || 1, nx = -dz / len * t * 0.675, nz = dx / len * t * 0.675;
    m.paint.quadFacing([p[0] - nx, p[2], p[1] - nz], [p[0] + nx, p[2], p[1] + nz], [p[0] + nx, p[3] + 0.1, p[1] + nz], [p[0] - nx, p[3] + 0.1, p[1] - nz], col, [dx, 0, dz], PAT.stone);
  }
}

/** A classic park lamp: fluted foot, slim post, a white globe that lights at night. */
export function parkLamp(m, x, y, z) {
  m.metal.lathe(x, z, [[0.2, y], [0.2, y + 0.12], [0.15, y + 0.2], [0.13, y + 0.75], [0.09, y + 0.9], [0.065, y + 1.1], [0.055, y + 3.3], [0.09, y + 3.38], [0.11, y + 3.5]], COL.iron, 8);
  // Light 2 marks the globe as a lamp (materials.js): a soft glow by day, bright at night.
  m.glass.lathe(x, z, [[0.0, y + 3.5], [0.17, y + 3.58], [0.23, y + 3.78], [0.2, y + 3.98], [0.1, y + 4.08], [0.0, y + 4.1]], COL.globe, 10, PAT.plain, 2);
  m.metal.lathe(x, z, [[0.05, y + 4.08], [0.06, y + 4.18], [0.0, y + 4.3]], COL.iron, 6);
}
