// Which triangles of the packed street can a driver ever see? Looks from the whole race street, every few metres and from both
// edges, with a small depth picture to each side, and marks what is not behind something else. Pure: no browser, no graphics chip.
const W = 640, H = 448, UP = .7; // one picture looks 90 degrees wide and 35 degrees up and down
const NEAR = .25, SLACK = 1.00002, SLIP = .03; // paint on a wall is as deep as the wall: three centimetres behind still counts as seen

/**
 * shapes: [{ p, index, chunks: [[start, count, x0, y0, z0, x1, y1, z1], ...], both, faces }]. both: seen from behind too.
 * faces: Int32Array with the number of each triangle's face, or null for what only hides others.
 * eyes: [[x, y, z], ...]. most: how far to look. Returns for each shape a Uint8Array by face number, 1 where seen.
 */
export function seenFrom(shapes, eyes, most = 900) {
  const marks = shapes.map(({ faces }) => (faces ? new Uint8Array(faces.reduce((a, b) => Math.max(a, b), -1) + 1) : null)), depth = new Float32Array(W * H);
  const q = new Float64Array(24), r = new Float64Array(24);
  let ex = 0, ey = 0, ez = 0, dx = 0, dz = 0;
  /** One triangle: writes its nearness (write), or tells if a pixel of it lies in front. */
  function fill(p, a, b, c, both, write) {
    let n = 0;
    for (const i of [a, b, c]) { const x = p[i * 3] - ex, y = p[i * 3 + 1] - ey, z = p[i * 3 + 2] - ez; r[n++] = x * -dz + z * dx; r[n++] = y; r[n++] = x * dx + z * dz; }
    if (r[2] < NEAR && r[5] < NEAR && r[8] < NEAR) return false;
    // outside of the picture?
    if ((r[0] > r[2] && r[3] > r[5] && r[6] > r[8]) || (-r[0] > r[2] && -r[3] > r[5] && -r[6] > r[8]) || (r[1] > UP * r[2] && r[4] > UP * r[5] && r[7] > UP * r[8]) || (-r[1] > UP * r[2] && -r[4] > UP * r[5] && -r[7] > UP * r[8])) return false;
    let m = 0;
    for (let i = 0; i < 3; i++) { // (cut at the near plane)
      const s = i * 3, t = ((i + 1) % 3) * 3, zs = r[s + 2], zt = r[t + 2];
      if (zs >= NEAR) { q[m++] = r[s]; q[m++] = r[s + 1]; q[m++] = zs; }
      if ((zs >= NEAR) !== (zt >= NEAR)) { const k = (NEAR - zs) / (zt - zs); q[m++] = r[s] + (r[t] - r[s]) * k; q[m++] = r[s + 1] + (r[t + 1] - r[s + 1]) * k; q[m++] = NEAR; }
    }
    for (let i = 0; i < m; i += 3) { const w = 1 / q[i + 2]; q[i] = (q[i] * w + 1) * W / 2; q[i + 1] = (1 - q[i + 1] * w / UP) * H / 2; q[i + 2] = w; }
    for (let i = 3; i + 3 < m; i += 3) {
      const x0 = q[0], y0 = q[1], w0 = q[2], x1 = q[i], y1 = q[i + 1], w1 = q[i + 2], x2 = q[i + 3], y2 = q[i + 4], w2 = q[i + 5];
      const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
      if (area === 0 || (area > 0 && !both)) continue; // (y runs down: a front turns the other way round)
      const u1 = (w1 - w0), u2 = (w2 - w0), gx = (u1 * (y2 - y0) - u2 * (y1 - y0)) / area, gy = (u2 * (x1 - x0) - u1 * (x2 - x0)) / area;
      const slip = area > 0 ? 0 : SLIP; // (not for a back: along its edges the far side of a box lies right behind the near one)
      const from = Math.max(0, Math.ceil(Math.min(y0, y1, y2) - .5)), to = Math.min(H - 1, Math.floor(Math.max(y0, y1, y2) - .5));
      for (let y = from; y <= to; y++) {
        const cy = y + .5; let lo = Infinity, hi = -Infinity;
        for (let e = 0; e < 3; e++) {
          const ax = e === 0 ? x0 : e === 1 ? x1 : x2, ay = e === 0 ? y0 : e === 1 ? y1 : y2, bx = e === 0 ? x1 : e === 1 ? x2 : x0, by = e === 0 ? y1 : e === 1 ? y2 : y0;
          if ((ay <= cy) === (by <= cy)) continue;
          const x = ax + (cy - ay) * (bx - ax) / (by - ay); if (x < lo) lo = x; if (x > hi) hi = x;
        }
        const x3 = Math.max(0, Math.ceil(lo - .5)), x4 = Math.min(W - 1, Math.floor(hi - .5));
        let w = w0 + (x3 + .5 - x0) * gx + (cy - y0) * gy, at = y * W + x3;
        if (write) { for (let x = x3; x <= x4; x++, at++, w += gx) if (w > depth[at]) depth[at] = w; } else for (let x = x3; x <= x4; x++, at++, w += gx) if (w * (SLACK + slip * w) >= depth[at]) return true;
      }
    }
    return false;
  }
  for ([ex, ey, ez] of eyes) for ([dx, dz] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
    depth.fill(0);
    const near = shapes.map(({ chunks }) => chunks.filter(([, , x0, , z0, x1, , z1]) => Math.hypot(Math.max(x0 - ex, 0, ex - x1), Math.max(z0 - ez, 0, ez - z1)) < most
      && Math.max((x0 - ex) * dx, (x1 - ex) * dx) + Math.max((z0 - ez) * dz, (z1 - ez) * dz) > 0));
    for (const write of [true, false]) shapes.forEach(({ p, index, both, faces }, k) => {
      if (!write && !faces) return;
      for (const [start, count] of near[k]) for (let i = start; i < start + count; i += 3) {
        if (write) fill(p, index[i], index[i + 1], index[i + 2], both, true);
        else if (!marks[k][faces[i / 3]] && fill(p, index[i], index[i + 1], index[i + 2], both, false)) marks[k][faces[i / 3]] = 1;
      }
    });
  }
  return marks;
}
