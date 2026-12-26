// The palms of the phone race as plain numbers: where they stand, and one crown and trunk at three levels of detail.
// Canary Island date palms, shaped after street photos of The Embarcadero. No three.js here, so it is tested in node.

/** Palms of the city's street tree survey near the race: [x, z, height in metres]. */
export const SURVEY = Object.freeze([
  [-154.7, -97.2, 10.1], [-3708.9, -1136.8, 5.2], [-3760.7, -1208.7, 8.5], [-3739.3, -1202.5, 12.9], [-3712.9, -1136.1, 5.2],
  [-2485.1, -991.6, 9], [-2484.1, -990.3, 5.2], [-2483.3, -985.1, 5.2], [-2482.6, -982.1, 6.3], [-2483.3, -980, 5.2],
  [-103, -12, 18.9], [-99.4, -3.4, 13.4], [-96.2, 3.9, 14], [-83.8, 28, 13.4], [-79.4, 35.2, 12.3],
  [-75.1, 42.3, 18.4], [-69.8, 50.1, 17.3], [-2420.3, -1027.8, 13.4], [-2424.5, -1027.2, 12.3], [-2183.3, -987.6, 12.9],
  [-3697.6, -1145.2, 10.1], [-3697, -1142.8, 5.2], [-42.4, 85, 16.7], [-36.1, 91.6, 18.4], [-29.6, 97.6, 17.8],
  [-23.6, 103.4, 17.3], [-16.4, 108.8, 19.5], [-8.9, 115.1, 16.7], [-2.5, 120.3, 18.4], [5.1, 126, 18.9],
  [73.3, 154.0, 15.6], [62.7, 144.7, 11.8], [54.8, 135.5, 13.4],
]);
/** Palms of the packed street that the survey does not have (Pier 39's gate): taken out with the others, drawn again. */
export const PLANTED = Object.freeze([[-962, -1173, 13], [-966, -1165, 13], [-990, -1188, 13]]);
/** The photos show a row in the median from the Ferry Building to Bay Street that the survey lacks. */
export const ROW = Object.freeze({ from: 415, to: 1998, every: 13.6, off: 2.9 });

const noise = (i, k) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };

/** All palms: [{ x, z, tall, size, turn, tint }]. points: the race line; crossings: road-shape.mjs. */
export function palmPlaces({ points, step }, crossings) {
  const out = [...SURVEY, ...PLANTED].map(([x, z, h], i) => ({ x, z, tall: Math.max(4.5, h * .72), size: h < 8 ? .72 : 1, turn: noise(i, 1) * 6.283, tint: noise(i, 2) }));
  for (let s = ROW.from, i = 1; s < ROW.to; s += ROW.every, i++) {
    const at = s + (noise(i, 3) - .5) * 3, [x, z, , h, left] = points[Math.round(at / step)];
    if (crossings.some((c) => at > c.from - 9 && at < c.to + 9)) continue;
    const lat = -left - ROW.off - noise(i, 4) * .5, px = x + Math.cos(h) * lat, pz = z + Math.sin(h) * lat;
    if (out.some((o) => Math.hypot(o.x - px, o.z - pz) < 8)) continue;
    out.push({ x: px, z: pz, tall: 6.6 + 3.6 * noise(i, 5), size: .84 + .22 * noise(i, 6), turn: noise(i, 7) * 6.283, tint: noise(i, 8) });
  }
  return out;
}

const cell = (x, z) => Math.floor(x / 8) * 65536 + Math.floor(z / 8), cells = new Map();
for (const p of [...SURVEY, ...PLANTED]) for (const a of [-7, 0, 7]) for (const b of [-7, 0, 7]) { const k = cell(p[0] + a, p[1] + b), list = cells.get(k) ?? []; if (!list.includes(p)) list.push(p); cells.set(k, list); }
/** Is this point part of a palm of the packed street? kind: the class of shapes (leaf or solid). */
export function palmReplaced(x, y, z, kind) {
  const list = cells.get(cell(x, z)), reach = kind === 'leaf' ? 6.5 : 1.15;
  return list !== undefined && list.some(([a, b]) => (x - a) ** 2 + (z - b) ** 2 < reach * reach);
}

/**
 * One palm. position: the trunk runs from y 0 to 1 (the shader stretches it), the crown stands around y 0 at its top.
 * leaf = [metres along the frond, across -1..1, half its width in metres, age 0..1]; for the trunk [angle, 0, radius, -1].
 */
export function palmShape({ fronds, steps, sides, rings, wide = 1 }) {
  const position = [], normal = [], leaf = [], index = [];
  for (let r = 0; r <= rings; r++) {
    const t = r / rings, radius = .40 + .14 * (1 - Math.min(1, t * 7)) + .17 * Math.max(0, (t - .8) / .2);
    for (let i = 0; i <= sides; i++) {
      const a = i / sides * 2 * Math.PI; position.push(Math.cos(a) * radius, t, Math.sin(a) * radius); normal.push(Math.cos(a), 0, Math.sin(a)); leaf.push(a, 0, radius, -1);
      if (r && i) { const d = position.length / 3 - 1, b = d - sides - 1; index.push(b - 1, d - 1, b, b, d - 1, d); }
    }
  }
  for (let i = 0; i < fronds; i++) {
    const age = (i + .5) / fronds, turn = i * 2.39996 + noise(i, 1) * .5, rise = (84 - 142 * age ** .85) / 57.3, bend = (34 + 42 * Math.sin(Math.PI * Math.min(1, age * 1.25)) + 14 * noise(i, 2)) / 57.3, long = 3.5 + 1.1 * Math.sin(Math.PI * (.2 + .7 * age)) + .4 * noise(i, 3);
    const c = Math.cos(turn), s = Math.sin(turn), twist = (noise(i, 4) - .5) * 1.1;
    let out = .22, y = -.12 - .42 * age;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps, e = rise - bend * t ** 1.25;
      if (k) { out += Math.cos(e) * long / steps; y += Math.sin(e) * long / steps; }
      const half = wide * .56 * Math.min(1, .25 + t * 3.4) * (1 - .72 * Math.max(0, (t - .55) / .45) ** 1.4), fold = .34 - .75 * t;
      for (const v of [-1, 0, 1]) {
        const q = v * half * Math.cos(twist * t), lift = Math.abs(v) * half * fold + v * half * Math.sin(twist * t);
        const o = out - Math.sin(e) * lift, h = y + Math.cos(e) * lift;
        position.push(c * o - s * q, h, s * o + c * q);
        // light it like a round, soft crown: out from its middle, with a little of the leaf's own side
        const nx = c * o - s * q * 1.6, nz = s * o + c * q * 1.6, ny = h + 1.5 + 1.2 * (1 - age), l = Math.hypot(nx, ny, nz);
        normal.push(nx / l, ny / l, nz / l); leaf.push(t * long, v, half, age);
      }
      if (k) { const d = position.length / 3 - 3, b = d - 3; for (const j of [0, 1]) index.push(b + j, d + j, b + j + 1, b + j + 1, d + j, d + j + 1); }
    }
  }
  return { position, normal, leaf, index };
}
