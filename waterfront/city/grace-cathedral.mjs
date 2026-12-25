// Grace Cathedral on Nob Hill. The shipped model is its surveyed footprint raised to 24 m with plain
// walls, two square towers under copper pyramids, and flat black window shapes. The real one is French
// Gothic in bare concrete: flat-topped towers, buttresses down the long walls, pointed windows, and a
// rose window over a porch with bronze doors, copies of Ghiberti's ten-panel doors in Florence.
// How it looks is from written notes on five openly licensed photos, and these papers: the landmark form
// (sfplanninggis.org/docs/landmarks_and_districts/LM170.pdf) gives the towers 174 ft over Taylor Street,
// which is the model's 48 m, and a lead-coated spire; the rose follows its published geometry, twelve
// circles inside one and six lines through the middle. Sizes other than the heights are estimates.
// One mesh in the model's own frame: the front faces -z, the floor is at y = 0.
import { colorMesh, tints, wallKit } from './wall-kit.mjs';

// `stone` and `shade` are the model's own two concrete colors.
const TINT = tints({ stone: 0xcfc8b9, shade: 0xb3aa9c, carved: 0xd9d2c3, deep: 0x857d70, glass: 0x24364c, rose: 0x2f4a78, lead: 0x6f6b62, louver: 0x4b463d, bronze: 0x9a7434, panel: 0xc79a4b, roof: 0x5f6264, porch: 0x57504a });
const LEAD_ROOF = 0x74787b;
const BASE = -4.05, EAVES = 24;
/** The top of the model's tower slab. Its copper pyramids stood on it. */
export const TOWER_TOP = 48;
const TOWERS = [-7.9, 15.1], TOWER = 9, TOWER_FRONT = -48.12, TOWER_BACK = -39.1;
/**
 * Two repairs to the shipped shape. The tower pyramids are pressed flat, just inside the slab (the spire
 * over the crossing stays). And the cross roof ran 10 m past the walls and hung in the air: its two
 * gables move back to stand on the nave walls.
 */
export const fitShape = ([x, y, z]) => [
  y >= EAVES && x > 32.9 ? GABLES[0] : y >= EAVES && x < -21.5 && x > -22.2 ? GABLES[1] : x,
  z < TOWER_BACK + 0.2 && y > TOWER_TOP - 0.1 ? TOWER_TOP - 0.1 : y,
  z,
];
const GABLES = [23.35, -5], GABLE_MIDDLE = 5.7;
/** Long outer walls: [from, to] in model x, z, the way out, and the number of bays. */
const WALLS = [
  [[23.3, -36.7], [23.3, 7.05], [1, 0], 5], [[-4.95, -4.6], [-4.95, -36.9], [-1, 0], 4],
  [[31.3, 25.7], [31.3, 47], [1, 0], 3], [[-31.7, -4.6], [-4.95, -4.6], [0, -1], 3],
  [[-12.4, 21.1], [-11.7, 39.3], [-1, 0], 2], [[-20.5, 48.1], [-2.9, 48.9], [0, 1], 2], [[-2.75, 32.6], [-2.8, 48.9], [1, 0], 2],
  [[31.15, 9.6], [31.15, 18], [1, 0], 1], [[25.1, -44.5], [25.1, -36.7], [1, 0], 1], [[-6.2, -36.9], [-6.2, -44.8], [-1, 0], 1],
];

/** The nave over the aisles: its two window walls stand back from the aisle roofs, under a roof of its own. */
const NAVE = Object.freeze({ x: 8.1, half: 9.5, eaves: 29.6, ridge: 36.2, front: -39.1, back: 41.62 });
/**
 * The stairs, in meters out from the model's middle, down to the back of the Taylor Street sidewalk. They
 * are as wide as the front at the top. Farther out the building next door stands on the north side.
 */
const STAIRS = Object.freeze({ from: 48.3, to: 77.6, tread: 0.56, columns: 10 });
export const stairEdges = (out) => [out < 57.2 ? -6.4 : 1.4, 21.5 + (out - STAIRS.from) * 0.15];

/** The hole of the bronze doors in the front: half its width, its height. */
const DOOR_HALF = 1.72, DOOR_HIGH = 5.1;
/** The two leaves shut, five panels each, as they are drawn until the inside is there to walk into. */
export function doorsMesh() {
  const { position, normal, color, wall } = wallKit(TINT, { trim: 'carved', inside: 'deep' }), f = wall([[1.1, -49.7], [15.1, -49.7]], [0, -1]), mid = f.length / 2, O = 0.28;
  for (const k of [-1, 1]) {
    f.box(mid + k * 0.88 - 0.84, mid + k * 0.88 + 0.84, 0, 5.1, O - 0.2, O + 0.12, 'bronze');
    for (let i = 0; i < 5; i++) f.box(mid + k * 0.88 - 0.62, mid + k * 0.88 + 0.62, 0.2 + i * 0.98, 1.02 + i * 0.98, O, O + 0.17, 'panel');
  }
  f.box(mid - 0.05, mid + 0.05, 0, 5.1, O - 0.2, O + 0.02, 'louver');
  return { position, normal, color };
}

/** Plain arrays (position, normal, color), so the shape can be tested without a renderer. `ground(x, z)` is the height of the land in the model's frame. */
export function cathedralMesh(ground) {
  const { position, normal, color, poly, wall, turned } = wallKit(TINT, { trim: 'carved', inside: 'deep', coarse: 1.3 });
  /** A buttress in stages, each with a sloped top: [top, how far it stands out]. */
  const buttress = (s, u, width, from, stages) => {
    let y = from;
    stages.forEach(([top, out], i) => {
      const a = u - width / 2, b = u + width / 2, next = stages[i + 1]?.[1] ?? 0, slope = (out - next) * 1.3;
      poly([s.at(a, y, out), s.at(b, y, out), s.at(b, top, out), s.at(a, top, out)], s.dir(0, 0, 1), 'stone');
      for (const [e, d] of [[a, -1], [b, 1]]) poly([s.at(e, y, 0), s.at(e, y, out), s.at(e, top, out), s.at(e, top + slope, next), ...(next ? [s.at(e, top + slope, 0)] : [])], s.dir(d, 0, 0), 'stone');
      poly([s.at(a, top, out), s.at(b, top, out), s.at(b, top + slope, next), s.at(a, top + slope, next)], s.dir(0, 1, 1), 'shade');
      y = top;
    });
  };
  /** The blunt block that ends a corner pier. */
  const block = ([x, z], half, y0, y1, sides = 4) => {
    turned([x, 0, z], [[half * (sides === 4 ? Math.SQRT2 : 1), y0], [half * (sides === 4 ? Math.SQRT2 : 1), y1], [0, y1 + 0.35]], sides, 'stone');
  };
  /** A row of dark openings through a parapet. */
  const pierced = (s, from, to, count, y0, width, height, out) => {
    for (let i = 0; i < count; i++) s.arch(from + (i + 0.5) * (to - from) / count, y0, width, height, out, 'deep', true);
  };
  /** A tall opening with nothing in it, and a blind one, which is only an arch drawn on the wall. */
  const opening = (s, mid, y0, width, height, out, fill) => {
    s.arch(mid, y0, width, height, out + 0.03, fill, true);
    s.frame(mid, y0, width, height, 0.24, out, out + 0.35, 'carved', true);
  };
  for (const [a, b, away, bays] of WALLS) {
    const s = wall([a, b], away), step = s.length / bays, W = Math.min(5.8, step - 2), light = W * 0.36;
    // A plain skin over the model's own window shapes.
    s.box(0, s.length, 5, 21.3, -0.1, 0.14, 'stone');
    for (let i = 0; i < bays; i++) {
      // Two pointed windows and a round one, inside one large blind arch.
      const u = (i + 0.5) * step, out = 0.14, round = W * 0.17, high = 18.9 - W * 0.34;
      s.frame(u, 6, W, 14.6, 0.35, out, out + 0.4, 'carved', true);
      s.box(u - W / 2 - 0.35, u + W / 2 + 0.35, 5.7, 6, out - 0.1, out + 0.5, 'carved');
      for (const k of [-1, 1]) {
        opening(s, u + k * W * 0.235, 6.4, light, high - round - 6.9, out, 'glass');
        s.box(u + k * W * 0.235 - 0.05, u + k * W * 0.235 + 0.05, 6.4, high - round - 1.4, out, out + 0.12, 'lead');
      }
      const eye = (r0, r1, o, tint) => {
        const p = (r, j) => s.at(u + r * Math.cos(j * Math.PI / 6), high + r * Math.sin(j * Math.PI / 6), o);
        for (let j = 0; j < 12; j++) poly(r0 ? [p(r0, j), p(r1, j), p(r1, j + 1), p(r0, j + 1)] : [s.at(u, high, o), p(r1, j), p(r1, j + 1)], s.dir(0, 0, 1), tint);
      };
      eye(0, round, out + 0.03, 'glass'); eye(round, round + 0.22, out + 0.2, 'carved');
    }
    for (let i = 0; i <= bays; i++) buttress(s, Math.min(s.length - 0.7, Math.max(0.7, i * step)), 1.4, BASE, [[9, 1.5], [17.5, 1.05], [22.6, 0.65]]);
    s.box(0, s.length, 2.8, 3.15, -0.1, 0.25, 'carved');
    s.box(0, s.length, 22.9, 23.3, -0.1, 0.4, 'carved');
    s.box(0, s.length, 23.3, 25, -0.4, 0.22, 'stone');
    s.box(0, s.length, 25, 25.22, -0.5, 0.35, 'carved');
    pierced(s, 0, s.length, Math.round(s.length / 1.1), 23.5, 0.6, 1.2, 0.25);
  }

  // The upper level of the nave, with a row of small windows a side.
  for (const k of [-1, 1]) {
    const x = NAVE.x + k * NAVE.half, s = wall([[x, NAVE.front], [x, NAVE.back]], [k, 0]), n = 12, edge = NAVE.half + 0.5, low = NAVE.eaves - 0.35;
    s.box(0, s.length, 24.5, NAVE.eaves, -0.3, 0, 'stone');
    for (let i = 0; i < n; i++) s.arch((i + 0.5) * s.length / n, 27.3, 1.5, 1.95, 0.03, 'glass', true);
    s.box(0, s.length, NAVE.eaves - 0.5, NAVE.eaves - 0.25, -0.1, 0.35, 'carved');
    poly([[NAVE.x + k * edge, low, NAVE.front], [NAVE.x + k * edge, low, NAVE.back], [NAVE.x, NAVE.ridge, NAVE.back], [NAVE.x, NAVE.ridge, NAVE.front]], [k * 0.5, 1, 0], 'roof');
  }
  poly([[NAVE.x - NAVE.half, 24.5, NAVE.back], [NAVE.x + NAVE.half, 24.5, NAVE.back], [NAVE.x + NAVE.half, NAVE.eaves, NAVE.back], [NAVE.x, NAVE.ridge, NAVE.back], [NAVE.x - NAVE.half, NAVE.eaves, NAVE.back]], [0, 0, 1], 'stone');
  for (const [w, y0, y1] of [[0.09, 69.6, 71.6], [0.5, 70.7, 70.9]]) wall([[NAVE.x - w, GABLE_MIDDLE], [NAVE.x + w, GABLE_MIDDLE]], [0, -1]).box(0, w * 2, y0, y1, -0.09, 0.09, 'panel');

  for (const x of GABLES) {
    const s = wall([[x, GABLE_MIDDLE - 12], [x, GABLE_MIDDLE + 12]], [x, 0]);
    for (const [d, top] of [[-2.7, 30.4], [0, 33], [2.7, 30.4]]) opening(s, 12 + d, 25.8, 1.7, top - 25.8, 0.02, 'glass');
    for (const k of [-1, 1]) poly([s.at(12 + k * 12.2, EAVES, 0.3), s.at(12 + k * 11.4, EAVES, 0.3), s.at(12, 35.5, 0.3), s.at(12, 36.3, 0.3)], s.dir(0, 0, 1), 'carved');
  }

  for (const x of TOWERS) {
    const [a, b, c, d] = [[x, TOWER_FRONT], [x + TOWER, TOWER_FRONT], [x + TOWER, TOWER_BACK], [x, TOWER_BACK]];
    // Only what shows: the inner sides over the middle of the front, the backs over the nave.
    for (const [from, to, away, low] of [[a, b, [0, -1], BASE], [b, c, [1, 0], x > 0 ? BASE : 31], [d, c, [0, 1], EAVES], [a, d, [-1, 0], x > 0 ? 31 : BASE]]) {
      const s = wall([from, to], away), mid = s.length / 2;
      for (const u of [0.62, s.length - 0.62]) buttress(s, u, 1.24, low, [[12, 1.35], [22, 1.05], [32, 0.8], [43.6, 0.5]].filter(([top]) => top > low));
      for (const y of [13, 22.4, 28.6]) if (y > low) {
        s.box(1.24, s.length - 1.24, y, y + 0.25, -0.1, 0.4, 'carved');
        s.box(1.24, s.length - 1.24, y + 0.25, y + 0.5, -0.1, 0.2, 'shade');
      }
      // From the top: two tall open bell arches (on a panel that covers the model's single one), two small
      // openings, two blind arches, and a pierced parapet over plain wall.
      s.box(1.3, s.length - 1.3, 28.9, 45.4, -0.1, 0.14, 'stone');
      for (const k of [-1, 1]) opening(s, mid + k * 1.6, low > 30 ? 33 : 30, 2.3, low > 30 ? 11 : 14, 0.14, 'louver');
      if (low < 0) {
        for (const k of [-1, 1]) opening(s, mid + k * 1.6, 23.6, 1.2, 4, 0.14, 'louver');
        if (away[0] > 0) clock(s, mid, 18.4);
        else for (const k of [-1, 1]) opening(s, mid + k * 1.6, 14.6, 2.3, 7, 0.14, 'shade');
        s.box(1.24, s.length - 1.24, 11.6, 13, 0, 0.3, 'stone');
        pierced(s, 1.3, s.length - 1.3, 7, 11.75, 0.55, 1.05, 0.33);
        if (away[1] < 0) towerDoor(s, mid);
      }
      s.box(-0.5, s.length + 0.5, TOWER_TOP, TOWER_TOP + 0.75, 0.1, 0.5, 'stone');
      s.box(-0.5, s.length + 0.5, TOWER_TOP, TOWER_TOP + 0.75, -0.1, 0.1, 'deep');
      pierced(s, 0.3, s.length - 0.3, 7, 46.4, 0.75, 1.9, 0.53);
    }
    // Blunt blocks on the corners. The front one nearest the middle is a thicker, eight-sided turret.
    const inner = x < 0 ? b : a;
    for (const corner of [a, b, c, d]) if (corner !== inner) block(corner, 0.75, TOWER_TOP - 2.2, TOWER_TOP + 1.7);
    block(inner, 1.3, 30, TOWER_TOP + 3, 8);
  }

  /** A low door under a carved panel of small arches, with a thin spire up its middle. */
  function towerDoor(s, mid) {
    s.box(mid - 1.7, mid + 1.7, 0, 3.7, 0, 0.35, 'carved');
    s.box(mid - 1.25, mid + 1.25, 0, 3.1, 0.3, 0.38, 'bronze');
    s.box(mid - 0.03, mid + 0.03, 0, 3.1, 0.3, 0.41, 'louver');
    s.box(mid - 1.9, mid + 1.9, 3.7, 6.6, 0, 0.25, 'stone');
    for (let i = 0; i < 4; i++) opening(s, mid - 1.35 + i * 0.9, 4, 0.55, 2, 0.25, 'shade');
    s.box(mid - 1.95, mid + 1.95, 6.6, 6.85, 0, 0.4, 'carved');
    turned(s.at(mid, 0, 0.35), [[0.2, 3.9], [0.16, 7], [0, 9.6]], 4, 'carved');
  }

  /** Hands and hour marks fixed on the wall. */
  function clock(s, mid, y) {
    const hand = (t, r0, r1, w, tint) => {
      const p = (r, k) => s.at(mid + r * Math.sin(t) + k * w * Math.cos(t), y + r * Math.cos(t) - k * w * Math.sin(t), 0.2);
      poly([p(r0, -1), p(r1, -1), p(r1, 1), p(r0, 1)], s.dir(0, 0, 1), tint);
    };
    for (let i = 0; i < 12; i++) hand(i * Math.PI / 6, i % 3 ? 1.75 : 1.5, 2.1, 0.08, 'louver');
    hand(5.25, -0.25, 1.15, 0.09, 'louver'); hand(0.9, -0.3, 1.65, 0.06, 'louver');
  }

  // The middle of the front, between the towers. Its wall also covers the model's rose, which stood half in the air.
  const f = wall([[1.1, -49.7], [15.1, -49.7]], [0, -1]), mid = f.length / 2, O = 0.28, TOP = 31.4;
  // (open at the bronze doors, which are a mesh of their own: ../grace-inside is behind them)
  f.box(0, mid - DOOR_HALF, BASE, DOOR_HIGH, -2.4, O, 'stone'); f.box(mid + DOOR_HALF, f.length, BASE, DOOR_HIGH, -2.4, O, 'stone');
  f.box(mid - DOOR_HALF, mid + DOOR_HALF, BASE, 0, -2.4, O, 'stone'); f.box(0, f.length, DOOR_HIGH, TOP, -2.4, O, 'stone');
  f.box(0, f.length, TOP - 0.3, TOP, 0, O + 0.4, 'carved');
  // The gable stands back behind the row of arches, at the end of the nave roof.
  const BACK = -2.2, side = NAVE.ridge - 4.3;
  poly([f.at(0, TOP - 0.1, BACK), f.at(f.length, TOP - 0.1, BACK), f.at(f.length, side, BACK), f.at(mid, NAVE.ridge + 0.4, BACK), f.at(0, side, BACK)], f.dir(0, 0, 1), 'stone');
  f.arch(mid, 32.9, 0.45, 1.9, BACK + 0.04, 'louver', true);
  for (const [u, k] of [[0, -1], [f.length, 1]]) {
    poly([f.at(u, side, BACK + 0.2), f.at(mid, NAVE.ridge + 0.4, BACK + 0.2), f.at(mid, NAVE.ridge + 0.4, -10.7), f.at(u, side, -10.7)], f.dir(k * 0.6, 1, 0), 'roof');
    poly([f.at(u, side - 0.4, BACK + 0.2), f.at(mid, NAVE.ridge, BACK + 0.2), f.at(mid, NAVE.ridge + 0.4, BACK + 0.2), f.at(u, side, BACK + 0.2)], f.dir(0, 0, 1), 'carved');
  }
  // Eight small arches in two groups of four, with a statue between them.
  for (const k of [-1, 1]) for (let i = 0; i < 4; i++) opening(f, mid + k * (1.75 + i * 1.35), 27.3, 0.85, 2.7, O, 'louver');
  f.box(0.2, f.length - 0.2, 26.8, 27.15, 0, O + 0.45, 'carved');
  opening(f, mid, 27.3, 1.3, 3.2, O, 'shade');
  turned(f.at(mid, 0, O + 0.25), [[0.3, 27.15], [0.22, 28.7], [0.3, 28.9], [0.12, 29.15], [0.15, 29.4], [0, 29.6]], 6, 'carved');
  porch();

  /** The porch: a deep pointed arch under a steep gable, with the bronze doors at the back of it. */
  function porch() {
    const OUT = 4.2, W = 3.7, EAVE = 8.6, PEAK = 15.2, arch = 5, high = 8.8, roofAt = (u) => PEAK - Math.abs(u - mid) * (PEAK - EAVE) / W;
    // The face around the arch: two piers, then the wall over each piece of the arch up to the gable's edge.
    for (const k of [-1, 1]) {
      const [u0, u1] = [mid + k * arch / 2, mid + k * W];
      poly([f.at(u0, BASE, OUT), f.at(u1, BASE, OUT), f.at(u1, roofAt(u1), OUT), f.at(u0, roofAt(u0), OUT)], f.dir(0, 0, 1), 'stone');
      const spring = high - arch * Math.sqrt(3) / 2, n = 5, on = (t) => [mid + k * (arch * Math.cos(t) - arch / 2), spring + arch * Math.sin(t)];
      for (let i = 0; i < n; i++) {
        const [p, q] = [on(i * Math.PI / 3 / n), on((i + 1) * Math.PI / 3 / n)];
        poly([f.at(...p, OUT), f.at(...q, OUT), f.at(q[0], roofAt(q[0]), OUT), f.at(p[0], roofAt(p[0]), OUT)], f.dir(0, 0, 1), 'stone');
      }
      const edge = mid + k * (W + 0.35), low = roofAt(edge) + 0.12;
      poly([f.at(edge, low, 0), f.at(edge, low, OUT + 0.35), f.at(mid, PEAK + 0.12, OUT + 0.35), f.at(mid, PEAK + 0.12, 0)], f.dir(k * 1.7, 1, 0), 'porch');
      poly([f.at(edge, low - 0.5, OUT + 0.35), f.at(mid, PEAK - 0.5, OUT + 0.35), f.at(mid, PEAK + 0.12, OUT + 0.35), f.at(edge, low, OUT + 0.35)], f.dir(0, 0, 1), 'carved');
      // Each side has a dark opening of its own.
      const [a, b] = [f.at(u1, 0, 0), f.at(u1, 0, OUT)], cheek = wall([[a[0], a[2]], [b[0], b[2]]], [k, 0]);
      cheek.box(0, cheek.length, BASE, EAVE, -0.4, 0, 'stone');
      opening(cheek, cheek.length / 2, 0, 1.7, 4.8, 0, 'louver');
      f.box(mid + k * (W + 0.1) - 0.45, mid + k * (W + 0.1) + 0.45, BASE, 7.2, OUT - 0.5, OUT + 0.45, 'stone');
    }
    // The vault inside, and the ring of moldings around its mouth.
    f.frame(mid, 0, arch, high, 0.2, O, OUT - 0.01, 'shade', true);
    f.frame(mid, 0, arch, high, 0.4, OUT, OUT + 0.25, 'carved', true);
    f.box(mid - 2.4, mid + 2.4, 5.1, 5.4, O, O + 0.25, 'carved');
    for (let i = 0; i < 3; i++) opening(f, mid - 1.1 + i * 1.1, 5.6, 0.7, 1.6, O, 'shade');
    // A four-lobed opening in the gable.
    for (let i = 0; i < 4; i++) {
      const cu = mid + 0.42 * Math.cos(i * Math.PI / 2), cy = 11.4 + 0.42 * Math.sin(i * Math.PI / 2);
      poly(Array.from({ length: 8 }, (_, j) => f.at(cu + 0.4 * Math.cos(j * Math.PI / 4), cy + 0.4 * Math.sin(j * Math.PI / 4), OUT + 0.03 + i * 0.002)), f.dir(0, 0, 1), 'louver');
    }
  }

  // The rose: a glass wheel in a stone ring, in a square frame with a round ornament in each corner.
  const ROSE = 20.7, turn = (r, a, u = 0, y = 0) => [mid + u + r * Math.cos(a), ROSE + y + r * Math.sin(a)];
  const ring = (r0, r1, out, tint, n = 36, u = 0, y = 0) => {
    for (let i = 0; i < n; i++) {
      const p = (r, j) => f.at(...turn(r, j * 2 * Math.PI / n, u, y), out);
      poly(r0 ? [p(r0, i), p(r1, i), p(r1, i + 1), p(r0, i + 1)] : [f.at(mid + u, ROSE + y, out), p(r1, i), p(r1, i + 1)], f.dir(0, 0, 1), tint);
    }
  };
  ring(0, 3.95, O + 0.04, 'rose');
  ring(3.8, 4.5, O + 0.32, 'carved');
  // Twelve circles that touch each other and the outer ring, with a smaller ring inside them.
  const petal = 3.85 * Math.sin(Math.PI / 12) / (1 + Math.sin(Math.PI / 12)), reach = 3.85 - petal, hub = reach - petal;
  ring(hub - 0.14, hub + 0.02, O + 0.22, 'carved'); ring(0.55, 0.72, O + 0.24, 'carved', 12);
  for (let i = 0; i < 12; i++) {
    const t = i * Math.PI / 6;
    ring(petal - 0.1, petal, O + 0.2, 'carved', 12, reach * Math.cos(t), reach * Math.sin(t));
    const p = (r, k) => f.at(mid + r * Math.cos(t) - k * 0.06 * Math.sin(t), ROSE + r * Math.sin(t) + k * 0.06 * Math.cos(t), O + 0.18);
    poly([p(0.6, -1), p(hub, -1), p(hub, 1), p(0.6, 1)], f.dir(0, 0, 1), 'carved');
  }
  for (const k of [-1, 1]) {
    f.box(mid + k * 4.95 - 0.25, mid + k * 4.95 + 0.25, ROSE - 5.2, ROSE + 5.2, 0, O + 0.45, 'carved');
    f.box(mid - 4.7, mid + 4.7, ROSE + k * 4.95 - 0.25, ROSE + k * 4.95 + 0.25, 0, O + 0.45, 'carved');
    for (const h of [-1, 1]) { ring(0, 0.45, O + 0.04, 'louver', 8, k * 3.85, h * 3.85); ring(0.45, 0.65, O + 0.2, 'carved', 8, k * 3.85, h * 3.85); }
  }
  if (ground) stairs();
  return { position, normal, color };

  /** The broad stairs from the doors down to Taylor Street. Each tread follows the ground under it, so walkers need no new floor. */
  function stairs() {
    const { from, to, tread, columns } = STAIRS, count = Math.round((to - from) / tread);
    const lay = (x, out) => Math.max(ground(x, -out), ground(x, -out - tread)) + 0.06;
    for (let i = count - 1; i >= 0; i--) {
      const out = from + i * tread, end = out + tread, [x0, x1] = stairEdges(out + tread / 2);
      for (let c = 0; c < columns; c++) {
        const a = x0 + (x1 - x0) * c / columns, b = x0 + (x1 - x0) * (c + 1) / columns, ya = lay(a, out), yb = lay(b, out);
        poly([[a, ya, -out], [b, yb, -out], [b, yb, -end]], [0, 1, 0], 'carved');
        poly([[a, ya, -out], [b, yb, -end], [a, ya, -end]], [0, 1, 0], 'carved');
        const drop = Math.min(ground(a, -end - tread), ground(b, -end - tread)) - 0.1;
        poly([[a, drop, -end], [b, drop, -end], [b, yb, -end], [a, ya, -end]], [0, 0, -1], 'shade');
      }
      // Low walls down both sides, in blocks of five treads.
      if (i % 5 === 0) for (const [x, k] of [[x0, -1], [x1, 1]]) if (k > 0 || x0 > 0) {
        const line = wall([[x, 0], [x + k * 0.6, 0]], [0, -1]), top = lay(x, out) + 0.6;
        line.box(0, 0.6, top - 3, top, out, Math.min(out + tread * 5, to), 'stone');
      }
    }
  }
}

export function dressCathedral(model, height) {
  if (model.name !== 'landmark:grace-cathedral') return;
  model.traverse((node) => {
    if (!node.isMesh) return;
    if (node.material.name === 'roof_copper') { node.material = node.material.clone(); node.material.color.set(LEAD_ROOF); }
    node.geometry = node.geometry.clone();
    const at = node.geometry.getAttribute('position');
    for (let i = 0; i < at.count; i++) at.setXYZ(i, ...fitShape([at.getX(i), at.getY(i), at.getZ(i)]));
    node.geometry.computeBoundingBox(); node.geometry.computeBoundingSphere();
  });
  const { position: at, rotation } = model, c = Math.cos(rotation.y), s = Math.sin(rotation.y);
  const ground = (x, z) => height(at.x + x * c + z * s, at.z - x * s + z * c) - at.y;
  model.add(colorMesh(cathedralMesh(ground), 'cathedral-stone', 0.88), colorMesh(doorsMesh(), 'cathedral-doors', 0.7));
}
