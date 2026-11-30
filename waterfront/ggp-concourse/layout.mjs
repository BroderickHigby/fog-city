// Music Concourse placement: pure functions, no three.js (tested by layout.spec-node.mjs).
// The frame and the plazas come from layout.json; positions are world metres (x east, z south).
import layout from './layout.json' with {type:'json'};

const rad = layout.AXIS_DEG * Math.PI / 180;
export const AXIS = Object.freeze([Math.sin(rad), -Math.cos(rad)]);
export const ACROSS = Object.freeze([Math.cos(rad), Math.sin(rad)]);
export const { CENTRE, BOWL, CROSS_U, FOUNTAINS, TREE_STEP } = layout;
/** The heading (radians, the renderer's rotation.y) that turns a model's -z toward +u. */
export const AXIS_ROTATION = -rad;

export function toWorld(u, v) {
  return [CENTRE[0] + u * AXIS[0] + v * ACROSS[0], CENTRE[1] + u * AXIS[1] + v * ACROSS[1]];
}

export function toConcourse(x, z) {
  const dx = x - CENTRE[0], dz = z - CENTRE[1];
  return [dx * AXIS[0] + dz * AXIS[1], dx * ACROSS[0] + dz * ACROSS[1]];
}

function hash(i) {
  let s = (i * 2654435761) >>> 0;
  s = Math.imul(s ^ (s >>> 15), 2246822519) >>> 0;
  return ((s ^ (s >>> 13)) >>> 0) / 4294967296;
}

/** Is the world point inside the sunken bowl (where the pollards stand)? */
export function inBowl(x, z) {
  const [u, v] = toConcourse(x, z);
  return Math.abs(v) < BOWL.half_width && u > BOWL.u0 && u < BOWL.u1;
}

/** Is (u, v) on a walk, a plaza or the central lawn circle (no tree there)? */
export function onWalk(u, v, margin = 0) {
  if (Math.abs(v) < 4.2 + margin) return true;
  if (CROSS_U.some((c) => Math.abs(u - c) < 2.4 + margin)) return true;
  if (Math.hypot(u, v) < 15 + margin) return true;
  for (const [fu, , plaza] of FOUNTAINS) if (Math.hypot(u - fu, v) < plaza + margin) return true;
  if (Math.abs(Math.abs(v) - (BOWL.half_width - 3)) < 2.2 + margin) return true;
  return false;
}

/**
 * The pollarded plane trees: a 6.4 m grid over the gravel half (south-west of the centre) and the
 * bench rows, and single rows along the walks round the north-east lawn panels.
 * Returns [x, z, yaw, scale, u, v].
 */
export function concourseTrees() {
  const out = [];
  let i = 0;
  for (let u = BOWL.u0 + 4; u < BOWL.u1 - 3; u += TREE_STEP) {
    for (let k = 0; k < 7; k++) {
      for (const side of [-1, 1]) {
        const v = side * (7.4 + k * TREE_STEP);
        if (Math.abs(v) > BOWL.half_width - 7) continue;
        i++;
        if (onWalk(u, v, 1.4)) continue;
        if (u > 0) {
          // north-east lawns: trees only in the rows that line the walks
          const nearAxis = k === 0, nearRim = Math.abs(v) > BOWL.half_width - 14;
          const nearCross = CROSS_U.some((c) => Math.abs(u - c) < TREE_STEP);
          if (!nearAxis && !nearRim && !nearCross) continue;
        }
        const [x, z] = toWorld(u, v);
        out.push([x, z, hash(i) * Math.PI * 2, 0.88 + 0.24 * hash(i + 999), u, v]);
      }
    }
  }
  return out;
}

/** Rows of park benches facing the bandshell (yaw turns the bench's -z front toward -u). [x, z, yaw] */
export function benchRows() {
  const out = [];
  const [u0, u1] = BOWL.bench_u;
  for (let u = u0 + 2; u < u1; u += 2.5) {
    for (let v = -BOWL.bench_v + 1.4; v < BOWL.bench_v - 1.2; v += 2.75) {
      if (Math.abs(v) < 5.6 || Math.abs(Math.abs(v) - 18) < 1.6) continue;
      if (CROSS_U.some((c) => Math.abs(u - c) < 3.4)) continue;
      const [x, z] = toWorld(u, v);
      out.push([x, z, AXIS_ROTATION + Math.PI]);
    }
  }
  // benches along the axis walk and round the plazas elsewhere, facing the walk
  for (let u = -54; u < BOWL.u1 - 6; u += 9) {
    if (CROSS_U.some((c) => Math.abs(u - c) < 4) || Math.abs(u) < 17) continue;
    if (FOUNTAINS.some(([fu, , p]) => Math.abs(u - fu) < p + 2)) continue;
    for (const side of [-1, 1]) {
      const [x, z] = toWorld(u, side * 5.4);
      out.push([x, z, AXIS_ROTATION + (side < 0 ? -Math.PI / 2 : Math.PI / 2)]);
    }
  }
  return out;
}

/** Lamp posts: both sides of the axis walk, the central ring and each fountain plaza. [x, z] */
export function lamps() {
  const out = [];
  for (let u = BOWL.u0 + 6; u < BOWL.u1 - 4; u += 16) {
    if (Math.hypot(u, 0) < 16 || FOUNTAINS.some(([fu, , p]) => Math.abs(u - fu) < p + 1)) continue;
    for (const side of [-1, 1]) out.push(toWorld(u, side * 4.9));
  }
  for (let k = 0; k < 6; k++) {
    const a = k * Math.PI / 3 + Math.PI / 6;
    out.push(toWorld(15.6 * Math.cos(a), 15.6 * Math.sin(a)));
  }
  for (const [fu, , p] of FOUNTAINS) for (const s of [-1, 1]) out.push(toWorld(fu, s * (p - 0.8)));
  return out;
}
