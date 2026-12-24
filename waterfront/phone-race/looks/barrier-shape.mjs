// The race barrier and its chevron board as plain numbers, in metres. No three.js here, so it is tested in node.
// Local frame: the wall runs along z (-z is forward), the road is at +x, and x = 0 is the side toward the road.
export const LENGTH_M = 1.9, HEIGHT_M = .9, DEPTH_M = .46, BOARD_M = .75;
// Half depth at each height, from the foot to the top: a wide foot, a waist, a narrow top with a rounded edge.
const PROFILE = [[.23, 0], [.23, .13], [.135, .34], [.105, .80], [.085, .875], [.045, HEIGHT_M]];

function shape() {
  const position = [], normal = [], index = [];
  return { position, normal, index, quad(a, b, c, d) { // (counterclockwise from outside)
    const e = b.map((v, i) => v - a[i]), f = d.map((v, i) => v - a[i]), n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...n), i = position.length / 3;
    position.push(...a, ...b, ...c, ...d); for (let k = 0; k < 4; k++) normal.push(...n.map((v) => v / l)); index.push(i, i + 1, i + 2, i, i + 2, i + 3);
  } };
}

/** One barrier: { position, normal, index }. */
export function barrier() {
  const s = shape(), mid = -DEPTH_M / 2, z = LENGTH_M / 2 - .012;
  for (let i = 1; i < PROFILE.length; i++) {
    const [d0, y0] = PROFILE[i - 1], [d1, y1] = PROFILE[i];
    s.quad([mid + d0, y0, z], [mid + d0, y0, -z], [mid + d1, y1, -z], [mid + d1, y1, z]);
    s.quad([mid - d0, y0, -z], [mid - d0, y0, z], [mid - d1, y1, z], [mid - d1, y1, -z]);
    s.quad([mid - d0, y0, z], [mid + d0, y0, z], [mid + d1, y1, z], [mid - d1, y1, z]);
    s.quad([mid + d0, y0, -z], [mid - d0, y0, -z], [mid - d1, y1, -z], [mid + d1, y1, -z]);
  }
  const [top, y] = PROFILE.at(-1);
  s.quad([mid + top, y, z], [mid + top, y, -z], [mid - top, y, -z], [mid - top, y, z]);
  return { position: s.position, normal: s.normal, index: s.index };
}

/** The board on two short posts that stand on the barrier's top. */
export function board() {
  const s = shape(), mid = -DEPTH_M / 2, h = BOARD_M / 2, low = HEIGHT_M + .1, box = (x0, x1, y0, y1, z0, z1) => {
    s.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]); s.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
    s.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]); s.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
    s.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
  };
  box(mid + .02, mid + .045, low, low + BOARD_M, -h, h);
  for (const z of [-.24, .24]) box(mid - .02, mid + .02, HEIGHT_M - .03, low + .5, z - .02, z + .02);
  return { position: s.position, normal: s.normal, index: s.index };
}

/** places: [{ x, z, heading, corner, turn, side? }] -> [{ x, z, turned, orange, sign }]. turned: heading with the road on its right. */
export function barrierPlaces(places) {
  let n = 0, before = null;
  return places.map((p) => {
    n = before && Math.hypot(p.x - before.x, p.z - before.z) < LENGTH_M * 1.6 ? n + 1 : 0; before = p;
    const side = p.side ?? (p.turn || 1);
    return { x: p.x, z: p.z, turned: p.heading + (side < 0 ? Math.PI : 0), orange: n % 2 === 0, sign: p.corner && p.turn && n % 2 === 1 ? p.turn : 0 };
  });
}

/** curbTop(x, z) -> height of the curb's top within .7 m of a spot, or null where there is no curb. segments: readPhoneRace().curbs.segments. */
export function curbTop(segments) {
  const grid = new Map(), key = (x, z) => Math.floor(x / 8) * 65536 + Math.floor(z / 8);
  for (const it of segments) {
    const n = Math.max(1, Math.ceil(it.len / 4));
    for (const k of new Set(Array.from({ length: n + 1 }, (_, i) => key(it.a.x + (it.b.x - it.a.x) * i / n, it.a.z + (it.b.z - it.a.z) * i / n)))) { if (!grid.has(k)) grid.set(k, []); grid.get(k).push(it); }
  }
  return (x, z) => {
    let best = null, reach = .7;
    for (const cell of new Set([-1, 1].flatMap((a) => [-1, 1].map((b) => key(x + a, z + b))))) for (const { a, b } of grid.get(cell) ?? []) {
      const dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1))), d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
      if (d < reach) { reach = d; best = a.y + (b.y - a.y) * t; }
    }
    return best;
  };
}
