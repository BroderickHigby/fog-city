// Pure parts of the Pier 39 garage layer (no three.js): the parked-car stand-in mesh and the
// stall list the model carries. The garage model (assets/blender/models/pier39_garage.py ->
// public/models/pier39-garage.glb) lists every occupied stall in its root node's extras:
// parkedCars = [x, y, z, yaw, colour index, length scale, shade] per car (carStride numbers),
// in the model's own frame (metres, +y up, the Beach Street face along +x), and carColors.
// index.js turns them into two instanced draws placed with the landmark's world matrix.

export const LANDMARK_NAME = 'landmark:pier39-garage';
/** The light far tier replaces the model past FAR_FROM_M and gives way again inside FAR_TO_M. */
export const FAR_FROM_M = 900;
export const FAR_TO_M = 850;
/** Parked cars are drawn inside this distance (they are smaller than a pixel well before it). */
export const CARS_M = 700;

/** One row of a car: x, y, z, yaw, colour, length scale, shade, and whether it is on the roof. */
export function parkedPlacements(extras) {
  const list = Array.isArray(extras?.parkedCars) ? extras.parkedCars : [];
  const stride = Number.isInteger(extras?.carStride) ? extras.carStride : 7;
  const colors = Array.isArray(extras?.carColors) ? extras.carColors : ['#8c9095'];
  const levels = Array.isArray(extras?.levels) ? extras.levels : [];
  const roofY = levels.length ? levels[levels.length - 1] : Infinity;
  const out = [];
  for (let i = 0; i + stride <= list.length; i += stride) {
    const [x, y, z, yaw, c, scale, shade] = list.slice(i, i + stride);
    if (![x, y, z, yaw].every(Number.isFinite)) continue;
    out.push({
      x, y, z, yaw,
      color: colors[Number.isInteger(c) && c >= 0 && c < colors.length ? c : 0],
      scale: Number.isFinite(scale) && scale > 0 ? scale : 1,
      shade: Number.isFinite(shade) ? Math.min(1, Math.max(0, shade)) : 1,
      roof: y >= roofY - 0.05,
    });
  }
  return out;
}

const PAINT = 1, GLASS = 0.09, RUBBER = 0.13, LAMP = 0.75;

/**
 * A light parked-car stand-in (about 160 triangles): body, shoulders, cabin with dark glass, bumpers and
 * wheels. Forward is +z, the wheels stand on y = 0, 4.5 m long and 1.8 m wide. Non-indexed:
 * positions, flat normals and a grey level per vertex (the instance colour paints it).
 */
export function standInCar() {
  const pos = [], nrm = [], col = [];
  const tri = (a, b, c, k) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    for (const p of [a, b, c]) { pos.push(...p); nrm.push(nx, ny, nz); col.push(k, k, k); }
  };
  // A polygon (convex, ordered) facing `dir`: wound so its normal agrees.
  const face = (pts, k, dir) => {
    const [a, b, c] = pts;
    const n = [(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])];
    const p = n[0] * dir[0] + n[1] * dir[1] + n[2] * dir[2] < 0 ? [...pts].reverse() : pts;
    for (let i = 1; i + 1 < p.length; i++) tri(p[0], p[i], p[i + 1], k);
  };
  // Extrude a side profile [(z, y)] across x in [-w, w]; `shadeOf(i)` colours the band after point i.
  const extrude = (profile, w, shadeOf, sideShade) => {
    const L = profile.map(([z, y]) => [-w, y, z]), R = profile.map(([z, y]) => [w, y, z]);
    face(L, sideShade, [-1, 0, 0]);
    face(R, sideShade, [1, 0, 0]);
    const cz = profile.reduce((s, p) => s + p[0], 0) / profile.length, cy = profile.reduce((s, p) => s + p[1], 0) / profile.length;
    for (let i = 0; i < profile.length; i++) {
      const j = (i + 1) % profile.length, [z0, y0] = profile[i], [z1, y1] = profile[j];
      const out = [0, (y0 + y1) / 2 - cy, (z0 + z1) / 2 - cz];
      face([L[i], L[j], R[j], R[i]], shadeOf(i), out);
    }
  };
  const box = (x0, y0, z0, x1, y1, z1, k) => {
    const q = (x, y, z) => [x, y, z];
    face([q(x0, y1, z0), q(x1, y1, z0), q(x1, y1, z1), q(x0, y1, z1)], k, [0, 1, 0]);
    face([q(x1, y0, z0), q(x1, y0, z1), q(x1, y1, z1), q(x1, y1, z0)], k, [1, 0, 0]);
    face([q(x0, y0, z0), q(x0, y0, z1), q(x0, y1, z1), q(x0, y1, z0)], k, [-1, 0, 0]);
    face([q(x0, y0, z1), q(x1, y0, z1), q(x1, y1, z1), q(x0, y1, z1)], k, [0, 0, 1]);
    face([q(x0, y0, z0), q(x1, y0, z0), q(x1, y1, z0), q(x0, y1, z0)], k, [0, 0, -1]);
  };
  // lower body to the belt line, full width: rear bumper, boot, cowl, bonnet, nose
  const lower = [[-2.25, 0.3], [2.25, 0.3], [2.27, 0.6], [2.1, 0.76], [-2.18, 0.8], [-2.27, 0.62]];
  extrude(lower, 0.9, () => PAINT, PAINT);
  // shoulders, a little narrower: boot lid and bonnet sloping to the screens
  const upper = [[-2.12, 0.79], [2.05, 0.75], [1.85, 0.86], [0.9, 0.96], [-1.75, 0.98], [-2.08, 0.92]];
  extrude(upper, 0.84, () => PAINT, PAINT);
  // the cabin: windscreen, roof, rear screen; dark side glass with the roof painted
  const cabin = [[-1.68, 0.96], [0.88, 0.94], [0.1, 1.38], [-1.12, 1.42]];
  extrude(cabin, 0.76, (i) => (i === 0 || i === 2 ? PAINT : GLASS), GLASS);
  // bumpers and tail lamps
  box(-0.93, 0.28, 2.18, 0.93, 0.5, 2.31, RUBBER);
  box(-0.93, 0.28, -2.31, 0.93, 0.5, -2.18, RUBBER);
  box(-0.86, 0.64, -2.29, -0.5, 0.76, -2.2, LAMP * 0.6);
  box(0.5, 0.64, -2.29, 0.86, 0.76, -2.2, LAMP * 0.6);
  // wheels: six-sided tyres, a little proud of the body
  for (const sx of [-1, 1]) for (const z of [-1.42, 1.42]) {
    const xo = sx * 0.95, xi = sx * 0.72, r = 0.33, ring = [];
    for (let k = 0; k < 6; k++) { const a = (k + 0.5) * Math.PI / 3; ring.push([z + r * Math.cos(a), 0.33 + r * Math.sin(a)]); }
    face(ring.map(([zz, y]) => [xo, y, zz]), RUBBER, [sx, 0, 0]);
    for (let k = 0; k < 6; k++) {
      const [z0, y0] = ring[k], [z1, y1] = ring[(k + 1) % 6], mz = (z0 + z1) / 2 - z, my = (y0 + y1) / 2 - 0.33;
      face([[xo, y0, z0], [xo, y1, z1], [xi, y1, z1], [xi, y0, z0]], RUBBER, [0, my, mz]);
    }
  }
  return { positions: new Float32Array(pos), normals: new Float32Array(nrm), grey: new Float32Array(col) };
}
