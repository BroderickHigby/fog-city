// The front of the Mission Dolores Basilica. The shipped model is its surveyed footprint in plain
// stucco with a black door shape. San Francisco Planning's survey form (DPR 3566001) describes two
// square towers beside the front, decorated in 1926: three stepped tiers on the north one, one tier on
// the south one, arched openings on all four sides and round tile domes; inset arched stained glass
// between pilasters; and a dome over the crossing. The north tower's height is measured: it is the
// 39 m bell tower of the 2010 LiDAR (docs/data-sources.md), which the building record had to put in the
// middle of the footprint. The south tower's and the crossing dome's heights are estimates.
// Beside it stands the adobe mission of 1791 (the tiles drew its survey record as a four-storey
// block): a tiled gable roof, thick columns on plinths, a balcony and three bells.
// One mesh in the model's own frame: the front faces -z, the floor is at y = 0.
import { BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshStandardMaterial } from 'three';

const TINT = Object.freeze(Object.fromEntries(Object.entries({
  stucco: 0xece6da, trim: 0xd8cbb2, carved: 0xe3d8c2, shade: 0x8d8371, wood: 0x5b3a24, glass: 0x2c4258, lead: 0x7f7a68, tile: 0xa5543a, dome: 0xb98b4e, dark: 0x3a352e, stone: 0xb9b1a2,
}).map(([k, hex]) => { const c = new Color(hex); return [k, [c.r, c.g, c.b]]; })));
/** The body record's outer walls that carry window bays: [from, to] in model x, z. The first is the front. */
const FRONT = [[11.8, -33.3], [-12.17, -33.3]];
const SIDES = [
  [[11.83, -21.56], [11.8, -33.3]], [[10.12, -7.69], [9.83, -21.57]], [[13.2, 17.47], [13.86, -4.81]],
  [[-12.17, -33.3], [-12.81, -21.82]], [[-10.89, -21.79], [-11.08, -7.83]], [[-14.94, -4.95], [-15.02, 22.65]],
];
const EAVES = 14.32;
/** The survey's highest point, on the north bell tower. */
export const NORTH_TOWER_TOP = 39.25;
/** The model stretched its crossing dome up to the bell tower's 39 m. Over the eaves it is drawn at about half that. */
const CROSSING = Object.freeze({ radius: 4.6, scale: 0.51 });
export const crossingHeight = (x, y, z) => (y > EAVES && Math.hypot(x, z) < CROSSING.radius ? EAVES + (y - EAVES) * CROSSING.scale : y);
export const ADOBE_MISSION_RECORD = '201006.0005375';
/** The adobe mission inside its surveyed footprint: the front wall, its depth, eaves and ridge (the record's top). */
const ADOBE = Object.freeze({ front: [[25.9, -32.3], [14, -32.3]], depth: 45, eaves: 6.4, ridge: 10.8 });

/** Plain arrays (position, normal, color), so the shape can be tested without a renderer. */
export function basilicaMesh() {
  const position = [], normal = [], color = [];
  /** A flat convex polygon, wound to face `toward`. */
  const poly = (points, toward, tint) => {
    const [a, b, c] = points, e = [0, 1, 2].map((k) => b[k] - a[k]), f = [0, 1, 2].map((k) => c[k] - a[k]);
    let n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    const size = Math.hypot(...n), flip = n[0] * toward[0] + n[1] * toward[1] + n[2] * toward[2] < 0;
    n = n.map((v) => (flip ? -v : v) / size);
    for (let i = 1; i < points.length - 1; i++) for (const p of flip ? [a, points[i + 1], points[i]] : [a, points[i], points[i + 1]]) {
      position.push(...p); normal.push(...n); color.push(...TINT[tint]);
    }
  };
  /** Drawing on one wall: u meters along it, y up, out from its face. */
  const wall = ([a, b]) => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / length, tz = (b[1] - a[1]) / length, nx = -tz * wall.sign(a, b), nz = tx * wall.sign(a, b);
    const at = (u, y, out) => [a[0] + tx * u + nx * out, y, a[1] + tz * u + nz * out], dir = (u, y, out) => [tx * u + nx * out, y, tz * u + nz * out];
    const box = (u0, u1, y0, y1, o0, o1, tint) => {
      poly([at(u0, y0, o1), at(u1, y0, o1), at(u1, y1, o1), at(u0, y1, o1)], dir(0, 0, 1), tint);
      for (const [u, s] of [[u0, -1], [u1, 1]]) poly([at(u, y0, o0), at(u, y0, o1), at(u, y1, o1), at(u, y1, o0)], dir(s, 0, 0), tint);
      poly([at(u0, y1, o0), at(u1, y1, o0), at(u1, y1, o1), at(u0, y1, o1)], [0, 1, 0], tint);
      if (y0 > 1) poly([at(u0, y0, o0), at(u1, y0, o0), at(u1, y0, o1), at(u0, y0, o1)], [0, -1, 0], tint);
    };
    /** The outline of an arched opening, from its lower left over the round head to its lower right. */
    const outline = (mid, y0, width, height, n = 8) => {
      const r = width / 2, spring = y0 + height - r, points = [[mid - r, y0]];
      for (let i = 0; i <= n; i++) { const t = Math.PI * (1 - i / n); points.push([mid + r * Math.cos(t), spring + r * Math.sin(t)]); }
      points.push([mid + r, y0]);
      return points;
    };
    const arch = (mid, y0, width, height, out, tint) => poly(outline(mid, y0, width, height).map(([u, y]) => at(u, y, out)), dir(0, 0, 1), tint);
    /** A raised frame around an arched opening: `band` wide, standing from `o0` to `o1`. */
    const frame = (mid, y0, width, height, band, o0, o1, tint) => {
      const inner = outline(mid, y0, width, height), outer = outline(mid, y0, width + band * 2, height + band);
      for (let i = 0; i < inner.length - 1; i++) {
        const [p, q, r, s] = [inner[i], inner[i + 1], outer[i + 1], outer[i]], mu = (p[0] + q[0]) / 2 - mid, my = (p[1] + q[1]) / 2 - (y0 + height - width / 2);
        poly([at(...p, o1), at(...q, o1), at(...r, o1), at(...s, o1)], dir(0, 0, 1), tint);
        const away = i === 0 ? dir(-1, 0, 0) : i === inner.length - 2 ? dir(1, 0, 0) : dir(mu, Math.max(my, 0), 0);
        poly([at(...s, o0), at(...r, o0), at(...r, o1), at(...s, o1)], away, tint);
        poly([at(...p, o0), at(...q, o0), at(...q, o1), at(...p, o1)], away.map((v) => -v), 'shade');
      }
    };
    /** Stained glass in a raised frame with a sill and lead lines. */
    const window = (mid, y0, width, height, out = 0) => {
      arch(mid, y0, width, height, out + 0.03, 'glass');
      frame(mid, y0, width, height, 0.24, out, out + 0.22, 'trim');
      box(mid - width / 2 - 0.35, mid + width / 2 + 0.35, y0 - 0.22, y0, out, out + 0.32, 'trim');
      box(mid - 0.05, mid + 0.05, y0, y0 + height - 0.1, out, out + 0.08, 'lead');
      for (let y = y0 + 1; y < y0 + height - width / 2 + 0.1; y += 1) box(mid - width / 2, mid + width / 2, y, y + 0.07, out, out + 0.07, 'lead');
    };
    return { length, at, dir, box, arch, frame, window };
  };
  // Outward is away from the middle of the building.
  wall.sign = (a, b) => (-(b[1] - a[1]) * (a[0] + b[0]) + (b[0] - a[0]) * (a[1] + b[1]) > 0 ? 1 : -1);
  /** A faceted solid of revolution about a vertical line: profile of [radius, y] from the bottom up. */
  const turned = ([cx, , cz], profile, n, tint) => {
    for (let i = 0; i < profile.length - 1; i++) for (let k = 0; k < n; k++) {
      const [r0, y0] = profile[i], [r1, y1] = profile[i + 1], p = (r, y, j) => { const t = 2 * Math.PI * (j + 0.5) / n; return [cx + r * Math.cos(t), y, cz + r * Math.sin(t)]; };
      const t = 2 * Math.PI * (k + 1) / n, ring = [p(r0, y0, k), p(r0, y0, k + 1), p(r1, y1, k + 1), p(r1, y1, k)];
      poly(r1 < 0.01 ? ring.slice(0, 3) : ring, [Math.cos(t) * (y1 - y0) + 1e-3 * Math.cos(t), r0 - r1, Math.sin(t) * (y1 - y0) + 1e-3 * Math.sin(t)], tint);
    }
  };

  const f = wall(FRONT), mid = f.length / 2, TOWER = 6.6;
  /** One square stage of a tower: an arch in each face, carved corners, and a cornice. */
  const tier = (c, middle, half, y0, y1) => {
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => f.at(c + a * half, 0, middle + b * half)), center = f.at(c, 0, middle);
    const open = half * 0.8, head = y1 - y0 - half * 0.75, sill = y0 + half * 0.35, rib = half * 0.24;
    for (let k = 0; k < 4; k++) {
      const p = corners[k], q = corners[(k + 1) % 4], sx = (p[0] + q[0]) / 2 - center[0], sz = (p[2] + q[2]) / 2 - center[2], keep = wall.sign;
      wall.sign = (a, b) => (-(b[1] - a[1]) * sx + (b[0] - a[0]) * sz > 0 ? 1 : -1);
      const s = wall([[p[0], p[2]], [q[0], q[2]]]); wall.sign = keep;
      s.box(0, s.length, y0, y1, -0.3, 0, 'stucco');
      s.arch(half, sill, open, head, 0.04, 'dark');
      s.frame(half, sill, open, head, 0.22, 0, 0.2, 'carved');
      s.box(half - open / 2, half + open / 2, sill + 0.75, sill + 0.85, 0, 0.14, 'lead');
      for (const e of [0, s.length - rib]) s.box(e - 0.05, e + rib + 0.05, y0, y1 - 0.1, 0, 0.22, 'carved');
      s.box(-0.35, s.length + 0.35, y1 - 0.5, y1, -0.3, 0.4, 'trim');
    }
    poly(corners.map(([x, , z]) => [x, y1 - 0.01, z]), [0, 1, 0], 'trim');
    for (const [x, , z] of corners) turned([x + (center[0] - x) * 0.12, 0, z + (center[2] - z) * 0.12], [[0.22, y1], [0.3, y1 + 0.5], [0, y1 + 1.4]], 6, 'carved');
  };
  // The front wall runs from south to north, so the first tower is the south one.
  for (const [u0, tiers, top] of [[0, [[2.7, 22.2]], 27], [f.length - TOWER, [[2.7, 23.6], [2.15, 30], [1.6, 34.6]], NORTH_TOWER_TOP]]) {
    const u1 = u0 + TOWER, c = u0 + TOWER / 2, middle = 0.8 - TOWER / 2, base = EAVES + 1.2;
    f.box(u0, u1, -1.2, base, -TOWER + 0.8, 0.8, 'stucco');
    f.box(u0 - 0.12, u1 + 0.12, -1.2, 2, 0.5, 0.95, 'trim');
    f.box(u0 - 0.25, u1 + 0.25, base - 0.7, base, -TOWER + 0.6, 1.05, 'trim');
    f.window(c, 4.2, 1.5, 4.4, 0.8);
    f.window(c, 10, 1.1, 2.5, 0.8);
    let y = base;
    for (const [half, y1] of tiers) { tier(c, middle, half, y, y1); y = y1; }
    const r = tiers.at(-1)[0] * 0.85, at = f.at(c, 0, middle), round = [0, 0.35, 0.7, 1.05, 1.4].map((t) => [r * Math.cos(t), y + 0.4 + r * Math.sin(t)]);
    turned(at, [[r, y - 0.05], [r, y + 0.4]], 12, 'carved');
    turned(at, round, 12, 'dome');
    const crown = round.at(-1)[1];
    turned(at, [[r * 0.17, crown], [0.24, crown + 0.6], [0.1, crown + 0.9], [0.06, top - 0.1], [0, top]], 6, 'trim');
  }
  // The carved middle: the doors, a tier of columns, the great window over them and a round window.
  // (wide enough to cover the model's black door shape, 2.3 m to one side)
  f.box(mid - 4.4, mid + 4.4, -1.2, 9.1, 0, 0.55, 'carved');
  f.arch(mid, 0, 3.2, 5.6, 0.6, 'dark');
  for (const s of [-1, 1]) f.box(mid + s * 0.76 - 0.7, mid + s * 0.76 + 0.7, 0, 3.9, 0.55, 0.68, 'wood');
  f.box(mid - 1.6, mid + 1.6, 3.9, 4.1, 0.55, 0.72, 'trim');
  f.frame(mid, 0, 3.2, 5.6, 0.45, 0.55, 0.95, 'trim');
  for (const s of [-1, 1]) for (const d of [2.55, 3.45]) {
    f.box(mid + s * d - 0.32, mid + s * d + 0.32, -1.2, 1.1, 0.5, 1.15, 'trim');
    f.box(mid + s * d - 0.22, mid + s * d + 0.22, 1.1, 7, 0.5, 1.02, 'stucco');
    f.box(mid + s * d - 0.32, mid + s * d + 0.32, 7, 7.5, 0.5, 1.15, 'trim');
  }
  f.box(mid - 4.6, mid + 4.6, 7.5, 8, 0.4, 1.3, 'trim');
  f.box(mid - 4.4, mid + 4.4, 8, 8.7, 0.4, 1, 'carved');
  f.box(mid - 4.7, mid + 4.7, 8.7, 9.1, 0.4, 1.35, 'trim');
  f.box(mid - 2.9, mid + 2.9, 9.1, 14.2, 0, 0.4, 'carved');
  f.window(mid, 9.7, 2.4, 3.9, 0.4);
  for (const s of [-1, 1]) {
    f.box(mid + s * 2.25 - 0.22, mid + s * 2.25 + 0.22, 9.1, 13.4, 0.35, 0.8, 'stucco');
    f.box(mid + s * 2.25 - 0.32, mid + s * 2.25 + 0.32, 13.4, 13.8, 0.35, 0.95, 'trim');
    turned(f.at(mid + s * 3.6, 0, 0.75), [[0.3, 9.1], [0.42, 9.9], [0.2, 10.5], [0, 11.4]], 6, 'trim');
  }
  f.box(mid - 3.1, mid + 3.1, 13.8, 14.3, 0, 1, 'trim');
  // A stepped gable over the middle. The model's own gable, with a black disc in it, stands 2.3 m to one
  // side of the doors, so this one is wide enough to hide it.
  const half = [[0, 24.4], [2.6, 23.9], [5.1, 22.5], [5.5, 20.6], [6.9, 19.6]];
  for (const s of [-1, 1]) for (let i = 1; i < half.length; i++) {
    const [[u0, y0], [u1, y1]] = [half[i - 1], half[i]], a = mid + s * u0, b = mid + s * u1;
    poly([f.at(a, EAVES - 0.1, 0.1), f.at(b, EAVES - 0.1, 0.1), f.at(b, y1, 0.1), f.at(a, y0, 0.1)], f.dir(0, 0, 1), 'stucco');
    poly([f.at(a, EAVES - 0.1, -0.75), f.at(b, EAVES - 0.1, -0.75), f.at(b, y1, -0.75), f.at(a, y0, -0.75)], f.dir(0, 0, -1), 'stucco');
    poly([f.at(a, y0, -0.85), f.at(b, y1, -0.85), f.at(b, y1, 0.3), f.at(a, y0, 0.3)], f.dir(s * (y0 - y1), u1 - u0, 0), 'trim');
    poly([f.at(a, y0 - 0.35, 0.3), f.at(b, y1 - 0.35, 0.3), f.at(b, y1, 0.3), f.at(a, y0, 0.3)], f.dir(0, 0, 1), 'trim');
  }
  const rose = EAVES + 4.2;
  const disc = (r, out, tint) => poly(Array.from({ length: 16 }, (_, i) => f.at(mid + r * Math.cos(i * Math.PI / 8), rose + r * Math.sin(i * Math.PI / 8), out)), f.dir(0, 0, 1), tint);
  disc(1.8, 0.18, 'trim'); disc(1.42, 0.22, 'glass');
  for (const [w, h] of [[0.06, 1.4], [1.4, 0.06]]) f.box(mid - w, mid + w, rose - h, rose + h, 0.1, 0.28, 'lead');
  for (let i = 0; i < 3; i++) f.box(mid - 5 + i * 0.4, mid + 5 - i * 0.4, -1.2, -0.3 + i * 0.15, 0.5, 2.3 - i * 0.4, 'stone');
  // Stained glass between pilasters down the long walls.
  for (const line of SIDES) {
    const s = wall(line), bays = Math.max(1, Math.round(s.length / 4)), step = s.length / bays;
    for (let i = 0; i < bays; i++) s.window((i + 0.5) * step, 5.2, 1.4, 5);
    for (let i = 1; i < bays; i++) s.box(i * step - 0.3, i * step + 0.3, -1.2, EAVES - 1, 0, 0.3, 'trim');
    s.box(0, s.length, EAVES - 0.35, EAVES + 0.02, 0, 0.45, 'trim');
  }
  adobeMission();
  return { position, normal, color };

  function adobeMission() {
    const { front, depth, eaves, ridge } = ADOBE, m = wall(front), c = m.length / 2, over = 0.9;
    m.box(0, m.length, -1.2, eaves, -depth, 0, 'stucco');
    for (const [out, way] of [[0.02, 1], [-depth - 0.02, -1]]) poly([m.at(0, eaves - 0.3, out), m.at(m.length, eaves - 0.3, out), m.at(m.length, eaves, out), m.at(c, ridge - 0.25, out), m.at(0, eaves, out)], m.dir(0, 0, way), 'stucco');
    // The tile roof hangs over the front, with its dark underside and a row of tiles along the edge.
    const slope = (ridge - eaves) / c, low = eaves - over * slope;
    for (const s of [-1, 1]) {
      const edge = c + s * (c + over);
      poly([m.at(edge, low, 1.3), m.at(c, ridge, 1.3), m.at(c, ridge, -depth - 0.4), m.at(edge, low, -depth - 0.4)], m.dir(s * slope, 1, 0), 'tile');
      poly([m.at(edge, low - 0.18, 1.3), m.at(c, ridge - 0.18, 1.3), m.at(c, ridge - 0.18, -depth - 0.4), m.at(edge, low - 0.18, -depth - 0.4)], m.dir(-s * slope, -1, 0), 'wood');
      poly([m.at(edge, low - 0.18, 1.3), m.at(c, ridge - 0.18, 1.3), m.at(c, ridge, 1.3), m.at(edge, low, 1.3)], m.dir(0, 0, 1), 'tile');
      // Two thick columns a side on a tall plinth, up to the balcony.
      m.box(c + s * 3.75 - 1.75, c + s * 3.75 + 1.75, -1.2, 1.2, 0, 1.25, 'trim');
      for (const d of [2.85, 4.65]) turned(m.at(c + s * d, 0, 0.65), [[0.5, 1.2], [0.46, 3.7], [0.6, 3.8], [0.6, 4.1]], 10, 'stucco');
      for (const d of [0.95, 2.85, 4.65]) turned(m.at(c + s * d, 0, 0.7), [[0.24, 4.4], [0.21, 5.9 + (4.65 - d) * 0.6]], 8, 'stucco');
    }
    m.box(0.1, m.length - 0.1, 4.1, 4.4, 0, 1.3, 'wood');
    for (let i = 0; i < 3; i++) m.box(c - 1.95, c + 1.95, -1.2, -0.45 + i * 0.15, 0, 1.5 - i * 0.4, 'stone');
    m.arch(c, 0, 2.5, 3.5, 0.03, 'wood');
    m.frame(c, 0, 2.5, 3.5, 0.3, 0, 0.18, 'trim');
    m.box(c - 0.04, c + 0.04, 0, 3.3, 0, 0.08, 'dark');
    for (const d of [-1.9, 0, 1.9]) {
      m.arch(c + d, 5.2, 1, 1.7, 0.03, 'dark');
      m.frame(c + d, 5.2, 1, 1.7, 0.14, 0, 0.12, 'trim');
      turned(m.at(c + d, 0, 0.3), [[0.34, 5.5], [0.2, 5.95], [0.12, 6.2], [0, 6.25]], 8, 'dome');
    }
    // The low wing on the garden side.
    const wing = wall([[31.2, -28.6], [25.9, -28.6]]);
    wing.box(0, wing.length, -1.2, 3.3, -7, 0, 'stucco');
    wing.box(-0.2, wing.length, 3.3, 3.5, -7.2, 0.3, 'tile');
    wing.window(2.6, 1, 1.1, 1.7, 0);
  }
}

export function dressBasilica(model) {
  if (model.name !== 'landmark:mission-dolores') return;
  model.traverse((node) => {
    if (!node.isMesh) return;
    node.geometry = node.geometry.clone();
    const at = node.geometry.getAttribute('position');
    for (let i = 0; i < at.count; i++) at.setY(i, crossingHeight(at.getX(i), at.getY(i), at.getZ(i)));
    node.geometry.computeBoundingBox(); node.geometry.computeBoundingSphere();
  });
  const { position, normal, color } = basilicaMesh(), geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(color, 3));
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ name: 'basilica_front', vertexColors: true, roughness: 0.82 }));
  mesh.name = 'basilica-front';
  model.add(mesh);
}
