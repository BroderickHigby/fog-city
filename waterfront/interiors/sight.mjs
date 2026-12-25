// A line of sight through triangles, for the tests: what is the first surface, and does it show its front?
/** `parts`: [{ name, position, both }], nine numbers a triangle; `both`: drawn on its two sides. Returns (origin, direction) => { t, front, name }. */
export function sightLines(parts) {
  const count = parts.reduce((n, p) => n + p.position.length / 9, 0), all = new Float64Array(count * 9), names = [], both = [];
  let at = 0;
  for (const { name, position: p, both: two = false } of parts) for (let i = 0; i < p.length; i += 9) {
    for (let k = 0; k < 3; k++) { all[at + k] = p[i + k]; all[at + 3 + k] = p[i + 3 + k] - p[i + k]; all[at + 6 + k] = p[i + 6 + k] - p[i + k]; }
    names.push(name); both.push(two); at += 9;
  }
  /** Moeller and Trumbore over every triangle; a front and a back at one distance: the front is what is drawn. */
  return ([ox, oy, oz], [dx, dy, dz]) => {
    let t = Infinity, front = true, hit = -1;
    for (let i = 0; i < all.length; i += 9) {
      const ax = all[i + 3], ay = all[i + 4], az = all[i + 5], bx = all[i + 6], by = all[i + 7], bz = all[i + 8];
      const hx = dy * bz - dz * by, hy = dz * bx - dx * bz, hz = dx * by - dy * bx, det = ax * hx + ay * hy + az * hz;
      if (det > -1e-9 && det < 1e-9) continue;
      const sx = ox - all[i], sy = oy - all[i + 1], sz = oz - all[i + 2], a = (sx * hx + sy * hy + sz * hz) / det;
      if (a < 0 || a > 1) continue;
      const qx = sy * az - sz * ay, qy = sz * ax - sx * az, qz = sx * ay - sy * ax, b = (dx * qx + dy * qy + dz * qz) / det;
      if (b < 0 || a + b > 1) continue;
      const far = (bx * qx + by * qy + bz * qz) / det;
      if (far > 1e-3 && (far < t - .004 || (far < t + .004 && det > 0 && !front))) { t = far; front = det > 0 || both[i / 9]; hit = i / 9; }
    }
    return { t, front, name: names[hit] ?? null };
  };
}
