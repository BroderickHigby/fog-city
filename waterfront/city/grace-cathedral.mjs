// Grace Cathedral on Nob Hill. The shipped model is its surveyed footprint raised to 24 m with plain
// walls, two square towers under copper pyramids, and flat black window shapes. The real one is French
// Gothic in bare concrete: flat-topped towers, buttresses down the long walls, pointed windows, and a
// rose window over the bronze doors, which are copies of Ghiberti's ten-panel doors in Florence.
// Measured: the towers reach 53 m and the spire 75 m above the street, and the floor stands 6.1 m above
// it, so the towers end 47 m over the floor and carry no roofs. The other sizes on the front are estimates.
// One mesh in the model's own frame: the front faces -z, the floor is at y = 0.
import { colorMesh, tints, wallKit } from './wall-kit.mjs';

// `stone` and `shade` are the model's own two concrete colors.
const TINT = tints({ stone: 0xcfc8b9, shade: 0xb3aa9c, carved: 0xd9d2c3, deep: 0x857d70, glass: 0x24364c, rose: 0x2f4a78, lead: 0x6f6b62, louver: 0x4b463d, bronze: 0x9a7434, panel: 0xc79a4b });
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
/** Long outer walls: [from, to] in model x, z, the way out, and the number of window bays. */
const WALLS = [
  [[23.3, -36.7], [23.3, 7.05], [1, 0], 7], [[-4.95, -4.6], [-4.95, -36.9], [-1, 0], 5],
  [[31.3, 25.7], [31.3, 47], [1, 0], 4], [[-31.7, -4.6], [-4.95, -4.6], [0, -1], 4],
  [[-12.4, 21.1], [-11.7, 39.3], [-1, 0], 3], [[-20.5, 48.1], [-2.9, 48.9], [0, 1], 3], [[-2.75, 32.6], [-2.8, 48.9], [1, 0], 3],
  [[31.15, 9.6], [31.15, 18], [1, 0], 2], [[25.1, -44.5], [25.1, -36.7], [1, 0], 2], [[-6.2, -36.9], [-6.2, -44.8], [-1, 0], 2],
];

/** The stairs, in meters out from the model's middle. They end at the back of the Taylor Street sidewalk. */
const STAIRS = Object.freeze({ from: 49.6, to: 77.6, x0: 2.1, x1: 14.1, tread: 0.56 });

/** Plain arrays (position, normal, color), so the shape can be tested without a renderer. `ground(x, z)` is the height of the land in the model's frame. */
export function cathedralMesh(ground) {
  const { position, normal, color, poly, wall, turned } = wallKit(TINT, { trim: 'carved', inside: 'deep', coarse: 1.3 });
  /** A pointed window of two lights under a small round one, in a raised frame. */
  const lancet = (s, mid, y0, width, height, out, fill = 'glass') => {
    const spring = y0 + height - width * 0.87;
    s.arch(mid, y0, width, height, out + 0.03, fill, true);
    s.frame(mid, y0, width, height, 0.28, out, out + 0.4, 'carved', true);
    s.box(mid - width / 2 - 0.4, mid + width / 2 + 0.4, y0 - 0.3, y0, out - 0.1, out + 0.5, 'carved');
    s.box(mid - 0.09, mid + 0.09, y0, spring + 0.2, out, out + 0.2, 'carved');
    for (const d of [-1, 1]) s.frame(mid + d * width / 4, spring - width * 0.35, width / 2 - 0.18, width * 0.7, 0.09, out, out + 0.18, 'carved', true);
    if (fill === 'louver') for (let y = y0 + 0.5; y < spring; y += 0.95) s.bar(mid - width / 2, mid + width / 2, y, y + 0.22, out, out + 0.14, 'shade');
    else for (let y = y0 + 1.8; y < spring; y += 2.4) s.bar(mid - width / 2, mid + width / 2, y, y + 0.08, out, out + 0.09, 'lead');
  };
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
  const pinnacle = (at, y, r, height) => turned(at, [[r, y], [r, y + height * 0.35], [r * 1.3, y + height * 0.38], [r * 0.8, y + height * 0.45], [0, y + height]], 4, 'carved');
  const arcade = (s, from, to, count, y0, height, out) => {
    const step = (to - from) / count;
    for (let i = 0; i < count; i++) {
      s.arch(from + (i + 0.5) * step, y0, step * 0.62, height, out + 0.03, 'louver', true);
      s.frame(from + (i + 0.5) * step, y0, step * 0.62, height, step * 0.12, out, out + 0.25, 'carved', true);
    }
    s.box(from, to, y0 - 0.35, y0, out - 0.1, out + 0.45, 'carved');
    s.box(from, to, y0 + height + 0.45, y0 + height + 0.8, out - 0.1, out + 0.5, 'carved');
  };

  for (const [a, b, away, bays] of WALLS) {
    const s = wall([a, b], away), step = s.length / bays;
    for (let i = 1; i < bays; i++) lancet(s, i * step, 6, 2.7, 15.2, 0.1);
    for (let i = 0; i < bays; i++) {
      const u = (i + 0.5) * step;
      buttress(s, u, 1.15, BASE, [[9, 1.5], [17.5, 1.05], [22.6, 0.65]]);
      pinnacle(s.at(u, 0, 0.1), 25, 0.5, 3.4);
    }
    s.box(0, s.length, 2.8, 3.15, -0.1, 0.25, 'carved');
    s.box(0, s.length, 22.9, 23.3, -0.1, 0.4, 'carved');
    s.box(0, s.length, 23.3, 25, -0.4, 0.22, 'stone');
    s.box(0, s.length, 25, 25.22, -0.5, 0.35, 'carved');
  }

  for (const x of GABLES) {
    const s = wall([[x, GABLE_MIDDLE - 12], [x, GABLE_MIDDLE + 12]], [x, 0]);
    for (const [d, top] of [[-2.7, 30.4], [0, 33], [2.7, 30.4]]) lancet(s, 12 + d, 25.8, 1.7, top - 25.8, 0.02);
    for (const k of [-1, 1]) poly([s.at(12 + k * 12.2, EAVES, 0.3), s.at(12 + k * 11.4, EAVES, 0.3), s.at(12, 35.5, 0.3), s.at(12, 36.3, 0.3)], s.dir(0, 0, 1), 'carved');
  }

  for (const x of TOWERS) {
    const [a, b, c, d] = [[x, TOWER_FRONT], [x + TOWER, TOWER_FRONT], [x + TOWER, TOWER_BACK], [x, TOWER_BACK]];
    // Only what shows: the inner sides over the middle of the front, the backs over the nave.
    for (const [from, to, away, low] of [[a, b, [0, -1], BASE], [b, c, [1, 0], x > 0 ? BASE : 31], [d, c, [0, 1], EAVES], [a, d, [-1, 0], x > 0 ? 31 : BASE]]) {
      const s = wall([from, to], away), mid = s.length / 2;
      for (const u of [0.62, s.length - 0.62]) buttress(s, u, 1.24, low, [[12, 1.35], [22, 1.05], [32, 0.8], [43.6, 0.5]].filter(([top]) => top > low));
      for (const y of [10.4, 21, 31.6]) if (y > low) {
        s.box(1.24, s.length - 1.24, y, y + 0.25, -0.1, 0.4, 'carved');
        s.box(1.24, s.length - 1.24, y + 0.25, y + 0.5, -0.1, 0.2, 'shade');
      }
      // The bells: two tall openings a side, on a panel that covers the model's single one.
      s.box(1.3, s.length - 1.3, 32.4, 45.4, -0.1, 0.14, 'stone');
      for (const k of [-1, 1]) lancet(s, mid + k * 1.55, 33.4, 2.1, 10.6, 0.14, 'louver');
      if (low < 0) {
        for (const k of [-1, 1]) lancet(s, mid + k * 1.4, 23, 1.7, 7.2, 0.14);
        lancet(s, mid, 12, 2.6, 7.6, 0.14);
      }
      s.box(-0.5, s.length + 0.5, TOWER_TOP, TOWER_TOP + 0.75, 0.1, 0.5, 'stone');
      s.box(-0.5, s.length + 0.5, TOWER_TOP, TOWER_TOP + 0.75, -0.1, 0.1, 'deep');
      for (let i = 0; i < 6; i++) { const u = (i + 0.5) * s.length / 6; s.arch(u, 46.35, 0.8, 1.35, 0.53, 'deep', true); }
    }
    for (const [px, pz] of [a, b, c, d]) pinnacle([px, 0, pz], TOWER_TOP, 0.62, 2.6);
  }

  // The middle of the front, between the towers. Its wall also covers the model's rose, which stood half in the air.
  const f = wall([[1.1, -49.7], [15.1, -49.7]], [0, -1]), mid = f.length / 2, O = 0.15, TOP = 31.4;
  f.box(0, f.length, BASE, TOP, -2.4, O, 'stone');
  poly([f.at(0, TOP, O), f.at(f.length, TOP, O), f.at(mid, 36.6, O)], f.dir(0, 0, 1), 'stone');
  poly([f.at(0, TOP, -2.4), f.at(f.length, TOP, -2.4), f.at(mid, 36.6, -2.4)], f.dir(0, 0, -1), 'stone');
  for (const [u, k] of [[0, -1], [f.length, 1]]) {
    poly([f.at(u, TOP, -2.5), f.at(u, TOP, O + 0.35), f.at(mid, 36.6, O + 0.35), f.at(mid, 36.6, -2.5)], f.dir(k, 1.3, 0), 'carved');
    poly([f.at(u, TOP - 0.5, O + 0.35), f.at(u, TOP, O + 0.35), f.at(mid, 36.6, O + 0.35), f.at(mid, 36.1, O + 0.35)], f.dir(0, 0, 1), 'carved');
  }
  pinnacle(f.at(mid, 0, -1), 36.4, 0.4, 3);
  // Doors under a deep pointed arch.
  f.arch(mid, 0, 4.4, 9, O + 0.03, 'shade', true);
  [[4.4, 0.3], [5.2, 0.6], [6, 0.9]].forEach(([w, out], i) => f.frame(mid, 0, w, 9 + i * 0.68, 0.4, O, O + out, i % 2 ? 'stone' : 'carved', true));
  for (const k of [-1, 1]) {
    f.box(mid + k * 0.88 - 0.84, mid + k * 0.88 + 0.84, 0, 5.1, O, O + 0.12, 'bronze');
    for (let i = 0; i < 5; i++) f.box(mid + k * 0.88 - 0.62, mid + k * 0.88 + 0.62, 0.2 + i * 0.98, 1.02 + i * 0.98, O, O + 0.17, 'panel');
    f.box(mid + k * 5.4 - 0.75, mid + k * 5.4 + 0.75, 0, 2.6, O, O + 0.1, 'bronze');
    f.arch(mid + k * 5.4, 0, 1.6, 4.6, O + 0.03, 'louver', true);
    f.frame(mid + k * 5.4, 0, 1.6, 4.6, 0.3, O, O + 0.4, 'carved', true);
  }
  f.box(mid - 2.2, mid + 2.2, 5.1, 5.45, O, O + 0.25, 'carved');
  arcade(f, 0.2, f.length - 0.2, 11, 11.6, 2, O);
  // The rose: a glass wheel in a stone ring, under one big arch.
  const ROSE = 20.7, ring = (r0, r1, out, tint, n = 32) => {
    for (let i = 0; i < n; i++) {
      const p = (r, j) => f.at(mid + r * Math.cos(j * 2 * Math.PI / n), ROSE + r * Math.sin(j * 2 * Math.PI / n), out);
      poly(r0 ? [p(r0, i), p(r1, i), p(r1, i + 1), p(r0, i + 1)] : [f.at(mid, ROSE, out), p(r1, i), p(r1, i + 1)], f.dir(0, 0, 1), tint);
    }
  };
  ring(0, 3.9, O + 0.04, 'rose');
  ring(3.8, 4.5, O + 0.32, 'carved'); ring(2.3, 2.5, O + 0.2, 'carved'); ring(0.75, 1, O + 0.24, 'carved');
  for (let i = 0; i < 16; i++) {
    const t = i * Math.PI / 8, w = 0.075, p = (r, k) => f.at(mid + r * Math.cos(t) - k * w * Math.sin(t), ROSE + r * Math.sin(t) + k * w * Math.cos(t), O + 0.18);
    poly([p(0.9, -1), p(3.9, -1), p(3.9, 1), p(0.9, 1)], f.dir(0, 0, 1), 'carved');
  }
  f.frame(mid, 14.9, 10.4, 13.2, 0.55, O, O + 0.6, 'carved', true);
  arcade(f, 0.2, f.length - 0.2, 11, 28.6, 1.9, O);
  if (ground) stairs();
  return { position, normal, color };

  /** The broad stairs from the doors down the lawn to Taylor Street. Each tread lies on the ground under it, so walkers need no new floor. */
  function stairs() {
    const { from, to, x0, x1, tread } = STAIRS, count = Math.round((to - from) / tread), edges = [x0, (x0 + x1) / 2, x1];
    const line = wall([[x0, 0], [x1, 0]], [0, -1]), width = x1 - x0;
    // From the sidewalk up, so that no tread is lower than the one before it.
    let top = -Infinity;
    for (let i = count - 1; i >= 0; i--) {
      const out = from + i * tread, low = top;
      top = Math.max(low, ...edges.flatMap((x) => [ground(x, -out), ground(x, -out - tread)]).map((y) => y + 0.03));
      poly([line.at(0, top, out), line.at(width, top, out), line.at(width, top, out + tread), line.at(0, top, out + tread)], [0, 1, 0], 'carved');
      const drop = low === -Infinity ? top - 0.5 : low;
      if (top - drop > 0.01) poly([line.at(0, drop, out + tread), line.at(width, drop, out + tread), line.at(width, top, out + tread), line.at(0, top, out + tread)], line.dir(0, 0, 1), 'shade');
      // Low walls down both sides, in blocks of five treads.
      if (i % 5 === 0) for (const u of [-0.5, width]) line.box(u, u + 0.5, top - 2, top + 0.45, out, out + tread * 5, 'stone');
    }
  }
}

export function dressCathedral(model, height) {
  if (model.name !== 'landmark:grace-cathedral') return;
  model.traverse((node) => {
    if (!node.isMesh) return;
    node.geometry = node.geometry.clone();
    const at = node.geometry.getAttribute('position');
    for (let i = 0; i < at.count; i++) at.setXYZ(i, ...fitShape([at.getX(i), at.getY(i), at.getZ(i)]));
    node.geometry.computeBoundingBox(); node.geometry.computeBoundingSphere();
  });
  const { position: at, rotation } = model, c = Math.cos(rotation.y), s = Math.sin(rotation.y);
  const ground = (x, z) => height(at.x + x * c + z * s, at.z - x * s + z * c) - at.y;
  model.add(colorMesh(cathedralMesh(ground), 'cathedral-stone', 0.88));
}
