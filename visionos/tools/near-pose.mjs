// How the app poses a near body (FogCityDriveKit NearBodies.swift), in JavaScript: the spec the
// Swift follows line for line, and what the Node tests hold to the game's own bones
// (near-bodies.spec-node.mjs). From a body's row (core/near-bodies.mjs NEAR_ROW: the clips weighing
// on it, each with its time and weight, in the mixer's order) and the clips' keyframes (the near
// clips file, tools/game-near-bodies.mjs), each bone's position, turn and scale as three.js's
// AnimationMixer leaves them:
//  - a track is read at the clip's time as its Interpolant reads it (Interpolant.evaluate: the key
//    before and the key after; before the first key the first, from the last key on the last; a
//    step track the key before, a linear one the two mixed, a turn's by Quaternion.slerpFlat);
//  - the clips' values are mixed as PropertyMixer mixes them (accumulate: the first taken as it is,
//    each next one mixed in by its weight over the weights so far; apply: where the weights come
//    to less than one, the rest is the bone's own rest), positions and scales mixed straight, turns
//    by slerpFlat;
//  - the lift HumanFeet gives the body (update(false, support)): its shoes' vertices skinned, and
//    the body raised by what keeps the lowest CLEARANCE_M above the floor, at most
//    MAX_CORRECTION_M;
//  - for one knocked over, leaping or getting up (core/near-falls.mjs NEAR_FALL), the tumble's pose
//    after all that (nearTumble: promenade/tumble-body.js over skateboard/body.js pose, three.js's
//    sums done as three.js does them), held to the game's own bodies by near-falls.spec-node.mjs;
//  - for one carrying a canvas tote (core/near-bodies.mjs totesPacked), the bag hung from the hand
//    on their side as market-bags.js hangs it (nearTote), held to the game's own bags on its own
//    bodies by near-totes.spec-node.mjs;
//  - for one who cheers or films a car going by fast (core/near-bodies.mjs NEAR_GESTURE), the arms
//    aimed as gestures.mjs aims them after the glance, and a filming person's phone (nearGesture),
//    held to the game's own gestures on its own bodies by near-gestures.spec-node.mjs.

/** src/render/human-feet.ts: `const CLEARANCE_M = 0.004;`, `const MAX_CORRECTION_M = 0.25;` */
export const FEET = Object.freeze({ clearance: 0.004, most: 0.25 });

/** three.js Quaternion.slerpFlat, as it is (src/math/Quaternion.js). */
export function slerpFlat(dst, dstOffset, src0, srcOffset0, src1, srcOffset1, t) {
  let x0 = src0[srcOffset0 + 0], y0 = src0[srcOffset0 + 1], z0 = src0[srcOffset0 + 2], w0 = src0[srcOffset0 + 3];
  let x1 = src1[srcOffset1 + 0], y1 = src1[srcOffset1 + 1], z1 = src1[srcOffset1 + 2], w1 = src1[srcOffset1 + 3];
  if (w0 !== w1 || x0 !== x1 || y0 !== y1 || z0 !== z1) {
    let dot = x0 * x1 + y0 * y1 + z0 * z1 + w0 * w1;
    if (dot < 0) { x1 = -x1; y1 = -y1; z1 = -z1; w1 = -w1; dot = -dot; }
    let s = 1 - t;
    if (dot < 0.9995) {
      const theta = Math.acos(dot), sin = Math.sin(theta);
      s = Math.sin(s * theta) / sin;
      t = Math.sin(t * theta) / sin;
      x0 = x0 * s + x1 * t; y0 = y0 * s + y1 * t; z0 = z0 * s + z1 * t; w0 = w0 * s + w1 * t;
    } else {
      x0 = x0 * s + x1 * t; y0 = y0 * s + y1 * t; z0 = z0 * s + z1 * t; w0 = w0 * s + w1 * t;
      const f = 1 / Math.sqrt(x0 * x0 + y0 * y0 + z0 * z0 + w0 * w0);
      x0 *= f; y0 *= f; z0 *= f; w0 *= f;
    }
  }
  dst[dstOffset] = x0; dst[dstOffset + 1] = y0; dst[dstOffset + 2] = z0; dst[dstOffset + 3] = w0;
}

/** A track's value at time `t` into `out` (Interpolant.evaluate and its LinearInterpolant, QuaternionLinearInterpolant, DiscreteInterpolant). */
export function sample(track, t, out) {
  const { times, values, size, interpolation, property } = track;
  const n = times.length;
  // (the first key after t: pp[i1 - 1] <= t < pp[i1])
  let lo = 0, hi = n;
  while (lo < hi) { const mid = (lo + hi) >>> 1; if (t < times[mid]) hi = mid; else lo = mid + 1; }
  const i1 = lo;
  const copy = (k) => { for (let i = 0; i < size; i++) out[i] = values[k * size + i]; };
  if (i1 === 0) return copy(0);
  if (i1 === n) return copy(n - 1);
  if (interpolation === 0) return copy(i1 - 1);
  const t0 = times[i1 - 1], t1 = times[i1];
  if (property === 1) return slerpFlat(out, 0, values, (i1 - 1) * 4, values, i1 * 4, (t - t0) / (t1 - t0));
  const weight1 = (t - t0) / (t1 - t0), weight0 = 1 - weight1;
  for (let i = 0; i < size; i++) out[i] = values[(i1 - 1) * size + i] * weight0 + values[i1 * size + i] * weight1;
}

/**
 * The poser for a near clips file (readNearClips). pose(body, plays) gives each of the body's bones
 * (its skeleton's order) as 10 numbers: position x, y, z, turn x, y, z, w, scale x, y, z.
 */
export function nearPoser({ header, track }) {
  const tracks = new Map();
  const trackOf = (row) => { let t = tracks.get(row); if (!t) tracks.set(row, t = track(row)); return t; };
  // Each body's clips as a table: for (bone in its own order, property) the track's row, or -1.
  const tables = header.bodies.map((body) => {
    const own = new Map(body.skeleton.map((g, j) => [g, j]));
    return body.clips.map((clip) => {
      const table = new Int32Array(body.skeleton.length * 3).fill(-1);
      for (const row of clip.tracks) { const t = trackOf(row); table[own.get(t.bone) * 3 + t.property] = row; }
      return table;
    });
  });
  const incoming = new Float64Array(4), acc = new Float64Array(4);
  function pose(b, plays) {
    const body = header.bodies[b], count = body.skeleton.length, out = new Float64Array(count * 10);
    for (let j = 0; j < count; j++) {
      for (let property = 0; property < 3; property++) {
        const size = property === 1 ? 4 : 3, at = j * 10 + [0, 3, 7][property];
        const rest = body.rest[j].slice([0, 3, 7][property], [0, 3, 7][property] + size);
        let cumulative = 0;
        for (const [clip, time, weight] of plays) {
          const row = tables[b][clip][j * 3 + property];
          if (row < 0) continue;
          sample(trackOf(row), time, incoming);
          if (cumulative === 0) {
            for (let i = 0; i < size; i++) acc[i] = incoming[i];
            cumulative = weight;
          } else {
            cumulative += weight;
            const mix = weight / cumulative;
            if (property === 1) slerpFlat(acc, 0, acc, 0, incoming, 0, mix);
            else for (let i = 0; i < size; i++) acc[i] = acc[i] * (1 - mix) + incoming[i] * mix;
          }
        }
        if (cumulative === 0) { for (let i = 0; i < size; i++) out[at + i] = rest[i]; continue; }
        if (cumulative < 1) {
          const mix = 1 - cumulative;
          if (property === 1) slerpFlat(acc, 0, acc, 0, rest, 0, mix);
          else for (let i = 0; i < size; i++) acc[i] = acc[i] * (1 - mix) + rest[i] * mix;
        }
        for (let i = 0; i < size; i++) out[at + i] = acc[i];
      }
    }
    return out;
  }
  return { header, pose };
}

/** three.js Matrix4.compose(position, quaternion, scale), column-major, into `m` at `o`. */
export function compose(m, o, p, q, s) {
  const [x, y, z, w] = q, x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
  const [sx, sy, sz] = s;
  m[o] = (1 - (yy + zz)) * sx; m[o + 1] = (xy + wz) * sx; m[o + 2] = (xz - wy) * sx; m[o + 3] = 0;
  m[o + 4] = (xy - wz) * sy; m[o + 5] = (1 - (xx + zz)) * sy; m[o + 6] = (yz + wx) * sy; m[o + 7] = 0;
  m[o + 8] = (xz + wy) * sz; m[o + 9] = (yz - wx) * sz; m[o + 10] = (1 - (xx + yy)) * sz; m[o + 11] = 0;
  m[o + 12] = p[0]; m[o + 13] = p[1]; m[o + 14] = p[2]; m[o + 15] = 1;
}
/** three.js Matrix4.multiplyMatrices(a, b) into `m` at `o` (a, b at their offsets). */
export function multiply(m, o, a, ao, b, bo) {
  const t = new Float64Array(16);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
    let v = 0;
    for (let k = 0; k < 4; k++) v += a[ao + k * 4 + r] * b[bo + c * 4 + k];
    t[c * 4 + r] = v;
  }
  m.set(t, o);
}

/**
 * Each bone's place in the body's model frame (the scene the clips file's `chain` is in, before
 * HumanFeet's lift), 16 numbers a bone: the top bone under the chain, each other under its parent.
 */
export function bonePlaces(body, locals) {
  const count = body.skeleton.length, places = new Float64Array(count * 16), local = new Float64Array(16);
  for (let j = 0; j < count; j++) {
    const l = locals.subarray(j * 10, j * 10 + 10);
    compose(local, 0, l.subarray(0, 3), l.subarray(3, 7), l.subarray(7, 10));
    const parent = body.parents[j];
    if (parent < 0) multiply(places, j * 16, body.chain, 0, local, 0);
    else multiply(places, j * 16, places, parent * 16, local, 0);
  }
  return places;
}

/**
 * HumanFeet's shoes for a skin (its constructor): for each side, the vertices weighted at least
 * half to that side's foot and toe bones (`Bip01_<side>_…Foot`, `…Toe…`), part by part.
 */
export function shoesOf(skin) {
  const { header } = skin;
  return ['L', 'R'].map((side) => {
    const bones = new Set(header.joints.flatMap((j, i) => (j.name.startsWith(`Bip01_${side}_`) && /_Foot$|_Toe/.test(j.name) ? [i] : [])));
    return header.parts.map((_, p) => {
      const { joints, weights } = skin.parts[p], list = [];
      for (let v = 0; v < joints.length / 4; v++) {
        let weight = 0;
        for (let k = 0; k < 4; k++) if (bones.has(joints[v * 4 + k])) weight += weights[v * 4 + k];
        if (weight >= 0.5) list.push(v);
      }
      return list;
    });
  });
}

/**
 * The lift HumanFeet gives a body standing with its root at `y` over `floor` (update(false,
 * support), the support the floor everywhere): the shoes' lowest skinned vertex above the floor,
 * and the body raised by what keeps it FEET.clearance up, at most FEET.most; 0 when it is high enough.
 */
export function feetLift(skin, shoes, places, contentY, y, floor) {
  const { header } = skin;
  const binds = header.joints.map((j) => j.inverseBind);
  const skinning = header.joints.map((_, j) => { const m = new Float64Array(16); multiply(m, 0, places, j * 16, binds[j], 0); return m; });
  let low = Infinity;
  for (const shoe of shoes) for (const [p, list] of shoe.entries()) {
    const { positions, joints, weights } = skin.parts[p];
    for (const v of list) {
      const px = positions[v * 3], py = positions[v * 3 + 1], pz = positions[v * 3 + 2];
      let vy = 0;
      for (let k = 0; k < 4; k++) {
        const w = weights[v * 4 + k];
        if (w === 0) continue;
        const m = skinning[joints[v * 4 + k]];
        vy += (m[1] * px + m[5] * py + m[9] * pz + m[13]) * w;
      }
      low = Math.min(low, y + contentY + vy - floor);
    }
  }
  return Number.isFinite(low) && low < FEET.clearance ? Math.min(FEET.most, FEET.clearance - low) : 0;
}


/**
 * glances.mjs apply on the posed bones (after the mixer and HumanFeet, as view.js calls it): the
 * head (`Bip01_Head`) turned by `glance` radians about up as its parent sees it, before its own
 * turn (`head.parent.getWorldQuaternion(parent); up.set(0,1,0).applyQuaternion(parent.invert());
 * head.quaternion.premultiply(turn.setFromAxisAngle(up,rig.yaw))`). The body's root turns only
 * about up, so its parent's place in the body's frame says where up is. `locals` changes in place.
 */
export function turnHead(header, body, locals, places, glance) {
  if (!glance) return;
  const head = body.skeleton.findIndex((g) => header.bones[g] === 'Bip01_Head'), parent = body.parents[head];
  const m = places.subarray(parent * 16, parent * 16 + 16);
  // (up in the parent's frame: the transpose of its turn applied to up, its columns unscaled)
  const s0 = Math.hypot(m[0], m[1], m[2]), s1 = Math.hypot(m[4], m[5], m[6]), s2 = Math.hypot(m[8], m[9], m[10]);
  let ax = m[1] / s0, ay = m[5] / s1, az = m[9] / s2;
  const n = Math.hypot(ax, ay, az);
  ax /= n; ay /= n; az /= n;
  // (Quaternion.setFromAxisAngle, then premultiply)
  const h = glance / 2, s = Math.sin(h), tx = ax * s, ty = ay * s, tz = az * s, tw = Math.cos(h);
  const q = locals.subarray(head * 10 + 3, head * 10 + 7), [x, y, z, w] = q;
  q[0] = tw * x + tx * w + ty * z - tz * y;
  q[1] = tw * y - tx * z + ty * w + tz * x;
  q[2] = tw * z + tx * y - ty * x + tz * w;
  q[3] = tw * w - tx * x - ty * y - tz * z;
}

/**
 * A near body as the app draws it, from its row (NEAR_ROW): its bones' places in its frame, the
 * lift HumanFeet gives it, its bones in their parents' frames with the head's glance, and the
 * matrix that puts its frame in the world: the root where it stands (PlayerBodies `root.position.set
 * (x,y,z)` and `root.rotation.set(0,-body.yaw,0)`), the body lifted within it (HumanFeet:
 * `content.position.y += …`).
 */
export function nearPose(poser, skin, shoes, row) {
  const [, b, x, y, z, yaw, floor, glance, n] = row;
  const plays = [];
  for (let k = 0; k < n; k++) plays.push(row.slice(9 + 3 * k, 12 + 3 * k));
  const body = poser.header.bodies[b];
  const locals = poser.pose(b, plays);
  const lift = feetLift(skin, shoes, bonePlaces(body, locals), body.content.t[1], y, floor);
  turnHead(poser.header, body, locals, bonePlaces(body, locals), glance);
  const places = bonePlaces(body, locals);
  const c = Math.cos(-yaw), s = Math.sin(-yaw);
  // (translate * rotateY(-yaw), column-major)
  const root = Float64Array.of(c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, x, y + body.content.t[1] + lift, z, 1);
  return { body: b, locals, places, lift, root };
}

/** Where vertex `v` of part `p` of a near body's skin is in the world, as three.js skins it (attached, the bind matrix identity). */
export function nearVertex(skin, pose, p, v) {
  const { positions, joints, weights } = skin.parts[p], out = [0, 0, 0], m = new Float64Array(16), w4 = new Float64Array(16);
  const px = positions[v * 3], py = positions[v * 3 + 1], pz = positions[v * 3 + 2];
  for (let k = 0; k < 4; k++) {
    const w = weights[v * 4 + k];
    if (w === 0) continue;
    const j = joints[v * 4 + k];
    multiply(m, 0, pose.places, j * 16, skin.header.joints[j].inverseBind, 0);
    multiply(w4, 0, pose.root, 0, m, 0);
    for (let i = 0; i < 3; i++) out[i] += (w4[i] * px + w4[4 + i] * py + w4[8 + i] * pz + w4[12 + i]) * w;
  }
  return out;
}

/**
 * A near body handed over as the walker the boarding starts from (core/boarding.mjs
 * BOARDING_WALKER, boarding/handoff.mjs walker(): the root's matrixWorld and each bone's position,
 * quaternion and scale): PlayerBodies' root where the body stands (the row's x, y, z, turned by
 * -yaw; the body's content, lifted within it, is not), then each bone in its parent's frame as the
 * mixer left it (`pose.locals`: the passenger's head gets no glance in view.js).
 */
export function nearWalker(pose, row) {
  const [, , x, y, z, yaw] = row;
  const c = Math.cos(-yaw), s = Math.sin(-yaw);
  const out = new Float64Array(16 + pose.locals.length);
  out.set([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, x, y, z, 1]);
  out.set(pose.locals, 16);
  return out;
}

// -- The tumble's pose (TumblePose.swift follows this line for line) --

/** three.js Quaternion.setFromRotationMatrix of the turn in column-major `m` (its upper 3x3 unscaled). */
function quatOfRotation(m) {
  const m11 = m[0], m12 = m[4], m13 = m[8], m21 = m[1], m22 = m[5], m23 = m[9], m31 = m[2], m32 = m[6], m33 = m[10], trace = m11 + m22 + m33;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1.0);
    return [(m32 - m23) * s, (m13 - m31) * s, (m21 - m12) * s, 0.25 / s];
  } else if (m11 > m22 && m11 > m33) {
    const s = 2.0 * Math.sqrt(1.0 + m11 - m22 - m33);
    return [0.25 * s, (m12 + m21) / s, (m13 + m31) / s, (m32 - m23) / s];
  } else if (m22 > m33) {
    const s = 2.0 * Math.sqrt(1.0 + m22 - m11 - m33);
    return [(m12 + m21) / s, 0.25 * s, (m23 + m32) / s, (m13 - m31) / s];
  }
  const s = 2.0 * Math.sqrt(1.0 + m33 - m11 - m22);
  return [(m13 + m31) / s, (m23 + m32) / s, 0.25 * s, (m21 - m12) / s];
}
/** three.js Matrix4.decompose's turn (getWorldQuaternion) of column-major `m` at `o`. */
function worldTurn(m, o = 0) {
  const e = m.subarray(o, o + 16);
  // (determinantAffine: the upper 3x3's)
  const det = e[0] * (e[5] * e[10] - e[9] * e[6]) - e[4] * (e[1] * e[10] - e[9] * e[2]) + e[8] * (e[1] * e[6] - e[5] * e[2]);
  if (det === 0) return [0, 0, 0, 1];
  let sx = Math.sqrt(e[0] * e[0] + e[1] * e[1] + e[2] * e[2]);
  const sy = Math.sqrt(e[4] * e[4] + e[5] * e[5] + e[6] * e[6]), sz = Math.sqrt(e[8] * e[8] + e[9] * e[9] + e[10] * e[10]);
  if (det < 0) sx = -sx;
  const ix = 1 / sx, iy = 1 / sy, iz = 1 / sz;
  return quatOfRotation([e[0] * ix, e[1] * ix, e[2] * ix, 0, e[4] * iy, e[5] * iy, e[6] * iy, 0, e[8] * iz, e[9] * iz, e[10] * iz, 0, 0, 0, 0, 1]);
}
/** three.js Quaternion.multiplyQuaternions(a, b). */
const qmul = (a, b) => {
  const [ax, ay, az, aw] = a, [bx, by, bz, bw] = b;
  return [ax * bw + aw * bx + ay * bz - az * by, ay * bw + aw * by + az * bx - ax * bz, az * bw + aw * bz + ax * by - ay * bx, aw * bw - ax * bx - ay * by - az * bz];
};
const conj = (q) => [-q[0], -q[1], -q[2], q[3]];
/** three.js Vector3.applyQuaternion. */
function rotate(v, q) {
  const [vx, vy, vz] = v, [qx, qy, qz, qw] = q;
  const tx = 2 * (qy * vz - qz * vy), ty = 2 * (qz * vx - qx * vz), tz = 2 * (qx * vy - qy * vx);
  return [vx + qw * tx + qy * tz - qz * ty, vy + qw * ty + qz * tx - qx * tz, vz + qw * tz + qx * ty - qy * tx];
}
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** three.js Vector3.normalize (divideScalar(length || 1): multiplyScalar(1 / l)). */
const unit3 = (v) => { const k = 1 / (Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) || 1); return [v[0] * k, v[1] * k, v[2] * k]; };
/** three.js Quaternion.normalize. */
function qnorm(q) {
  let l = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]);
  if (l === 0) return [0, 0, 0, 1];
  l = 1 / l;
  return [q[0] * l, q[1] * l, q[2] * l, q[3] * l];
}
/** three.js Quaternion.setFromUnitVectors. */
function fromUnitVectors(f, t) {
  let r = dot3(f, t) + 1;
  if (r < 1e-8) {
    r = 0;
    return qnorm(Math.abs(f[0]) > Math.abs(f[2]) ? [-f[1], f[0], 0, r] : [0, -f[2], f[1], r]);
  }
  return qnorm([f[1] * t[2] - f[2] * t[1], f[2] * t[0] - f[0] * t[2], f[0] * t[1] - f[1] * t[0], r]);
}
/** three.js Quaternion.setFromAxisAngle. */
const fromAxisAngle = (axis, angle) => { const h = angle / 2, s = Math.sin(h); return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(h)]; };
/** three.js Vector3.angleTo. */
function angleTo(a, b) {
  const d = Math.sqrt(dot3(a, a) * dot3(b, b));
  if (d === 0) return Math.PI / 2;
  return Math.acos(Math.min(1, Math.max(-1, dot3(a, b) / d)));
}
/** three.js Matrix4.invert, column-major. */
function invert4(te) {
  const n11 = te[0], n21 = te[1], n31 = te[2], n41 = te[3], n12 = te[4], n22 = te[5], n32 = te[6], n42 = te[7];
  const n13 = te[8], n23 = te[9], n33 = te[10], n43 = te[11], n14 = te[12], n24 = te[13], n34 = te[14], n44 = te[15];
  const t1 = n11 * n22 - n21 * n12, t2 = n11 * n32 - n31 * n12, t3 = n11 * n42 - n41 * n12, t4 = n21 * n32 - n31 * n22, t5 = n21 * n42 - n41 * n22, t6 = n31 * n42 - n41 * n32;
  const t7 = n13 * n24 - n23 * n14, t8 = n13 * n34 - n33 * n14, t9 = n13 * n44 - n43 * n14, t10 = n23 * n34 - n33 * n24, t11 = n23 * n44 - n43 * n24, t12 = n33 * n44 - n43 * n34;
  const det = t1 * t12 - t2 * t11 + t3 * t10 + t4 * t9 - t5 * t8 + t6 * t7;
  if (det === 0) return new Float64Array(16);
  const d = 1 / det;
  return Float64Array.of(
    (n22 * t12 - n32 * t11 + n42 * t10) * d, (n31 * t11 - n21 * t12 - n41 * t10) * d, (n24 * t6 - n34 * t5 + n44 * t4) * d, (n33 * t5 - n23 * t6 - n43 * t4) * d,
    (n32 * t9 - n12 * t12 - n42 * t8) * d, (n11 * t12 - n31 * t9 + n41 * t8) * d, (n34 * t3 - n14 * t6 - n44 * t2) * d, (n13 * t6 - n33 * t3 + n43 * t2) * d,
    (n12 * t11 - n22 * t9 + n42 * t7) * d, (n21 * t9 - n11 * t11 - n41 * t7) * d, (n14 * t5 - n24 * t3 + n44 * t1) * d, (n23 * t3 - n13 * t5 - n43 * t1) * d,
    (n22 * t8 - n12 * t10 - n32 * t7) * d, (n11 * t10 - n21 * t8 + n31 * t7) * d, (n24 * t2 - n14 * t4 - n34 * t1) * d, (n13 * t4 - n23 * t2 + n33 * t1) * d);
}
/** three.js Vector3.applyMatrix4 (with its divide by w). */
function transform(v, e) {
  const [x, y, z] = v, w = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15]);
  return [(e[0] * x + e[4] * y + e[8] * z + e[12]) * w, (e[1] * x + e[5] * y + e[9] * z + e[13]) * w, (e[2] * x + e[6] * y + e[10] * z + e[14]) * w];
}

/** skateboard/points.mjs `J`: the fourteen joints' order. */
export const TUMBLE_JOINTS = Object.freeze({ crown: 0, neck: 1, shL: 2, shR: 3, hipL: 4, hipR: 5, elL: 6, haL: 7, elR: 8, haR: 9, knL: 10, anL: 11, knR: 12, anR: 13 });
/** skateboard/body.js `LIMBS`: each limb's bone, the bone at its end, the joint it is aimed at and the one it starts from. */
export const TUMBLE_LIMBS = Object.freeze([['L_UpperArm', 'L_Forearm', 'elL', 'shL'], ['L_Forearm', 'L_Hand', 'haL', 'elL'], ['R_UpperArm', 'R_Forearm', 'elR', 'shR'], ['R_Forearm', 'R_Hand', 'haR', 'elR'],
  ['L_Thigh', 'L_Calf', 'knL', 'hipL'], ['L_Calf', 'L_Foot', 'anL', 'knL'], ['R_Thigh', 'R_Calf', 'knR', 'hipR'], ['R_Calf', 'R_Foot', 'anR', 'knR']].map((l) => Object.freeze(l)));

/**
 * The tumble's pose on a near body (promenade/tumble-body.js over skateboard/body.js pose, as
 * view.js and run-club.js call it after the clips): `locals` the bones as the mixer left them (10
 * numbers each: position, turn, scale; changed in place), `root` the matrix that puts the body's
 * frame in the world (nearPose's), `fall` the tumble's fourteen joints in the world (`points`), where
 * the eyes go (`look`, or null: with the trunk) and the way both shoes point (`shoes`, or null: with
 * the shins). Returns false when the body lacks a bone the pose turns.
 */
export function nearTumble(header, body, locals, root, fall) {
  const count = body.skeleton.length, own = new Map(body.skeleton.map((g, j) => [header.bones[g], j]));
  const get = (n) => own.get('Bip01_' + n) ?? -1;
  const bones = { pelvis: get('Pelvis'), spine: get('Spine1') >= 0 ? get('Spine1') : get('Spine'), neck: get('Neck'), head: get('Head'), feet: [[get('L_Foot'), get('L_Toe0')], [get('R_Foot'), get('R_Toe0')]] };
  for (const [p, n] of TUMBLE_LIMBS) { bones[p] = get(p); bones[n] = get(n); }
  if (Object.values(bones).flat(2).some((v) => v < 0)) return false;
  const J = TUMBLE_JOINTS, P = fall.points;
  // Each bone's place in the world: the root, the chain, then each under its parent (Object3D.updateMatrixWorld).
  const world = new Float64Array(count * 16), local = new Float64Array(16), top = new Float64Array(16);
  multiply(top, 0, root, 0, body.chain, 0);
  const update = () => {
    for (let j = 0; j < count; j++) {
      const l = locals.subarray(j * 10, j * 10 + 10);
      compose(local, 0, l.subarray(0, 3), l.subarray(3, 7), l.subarray(7, 10));
      const parent = body.parents[j];
      if (parent < 0) multiply(world, j * 16, top, 0, local, 0);
      else multiply(world, j * 16, world, parent * 16, local, 0);
    }
  };
  const parentWorld = (j) => (body.parents[j] < 0 ? top : world.subarray(body.parents[j] * 16, body.parents[j] * 16 + 16));
  const at = (j) => [world[j * 16 + 12], world[j * 16 + 13], world[j * 16 + 14]];
  const turnOf = (j) => worldTurn(world, j * 16);
  /** body.js turnWorld: the bone turned by `by` in the world (its children follow). */
  const turnWorld = (j, by) => {
    const qa = turnOf(j), qp = conj(worldTurn(parentWorld(j)));
    locals.set(qmul(qmul(qp, by), qa), j * 10 + 3);
    update();
  };
  /** body.js basis: the turn of a trunk whose left side points along `left` and whose spine along `spine` (made square). */
  const basis = (left, spine) => {
    const y = unit3(spine), z = unit3(cross3(left, y)), x = cross3(y, z);
    return quatOfRotation([x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, 0, 0, 0, 1]);
  };
  const trunk = (shL, shR, hipL, hipR) => {
    const left = add3(unit3(sub3(hipL, hipR)), unit3(sub3(shL, shR)));
    const spine = sub3(sub3(add3(shL, shR), hipL), hipR);
    return basis(left, spine);
  };
  update();
  // The face's own way before anything turns, to know later where it looks.
  const rootTurn = worldTurn(root), face = rotate([0, 0, -1], rootTurn), faced = conj(turnOf(bones.head));
  const ways = bones.feet.map(([f, t]) => rotate(sub3(at(t), at(f)), conj(turnOf(f))));
  const from = trunk(at(bones.L_UpperArm), at(bones.R_UpperArm), at(bones.L_Thigh), at(bones.R_Thigh));
  const to = trunk(P[J.shL], P[J.shR], P[J.hipL], P[J.hipR]);
  turnWorld(bones.pelvis, qmul(to, conj(from)));
  // Hips where the joints say.
  const mid = [(at(bones.L_Thigh)[0] + at(bones.R_Thigh)[0]) * 0.5, (at(bones.L_Thigh)[1] + at(bones.R_Thigh)[1]) * 0.5, (at(bones.L_Thigh)[2] + at(bones.R_Thigh)[2]) * 0.5];
  const shift = sub3([(P[J.hipL][0] + P[J.hipR][0]) * 0.5, (P[J.hipL][1] + P[J.hipR][1]) * 0.5, (P[J.hipL][2] + P[J.hipR][2]) * 0.5], mid);
  locals.set(transform(add3(at(bones.pelvis), shift), invert4(parentWorld(bones.pelvis))), bones.pelvis * 10);
  update();
  // The chest turns on over the hips toward the shoulders.
  turnWorld(bones.spine, fromUnitVectors(unit3(sub3(at(bones.L_UpperArm), at(bones.R_UpperArm))), unit3(sub3(P[J.shL], P[J.shR]))));
  for (const [p, n, end, start] of TUMBLE_LIMBS) {
    const a = at(bones[p]), b = unit3(sub3(at(bones[n]), a));
    // (aimed from the joint as drawn: small differences of measure never add up at the hands and shoes)
    const c = unit3(sub3(P[J[end]], end.startsWith('el') || end.startsWith('kn') ? P[J[start]] : a));
    turnWorld(bones[p], fromUnitVectors(b, c));
  }
  if (fall.look) {
    // The neck takes half of the way there, the head the rest; never more than the neck can.
    for (const [bone, share] of [[bones.neck, 0.5], [bones.head, 1]]) {
      const a = rotate(rotate(face, faced), turnOf(bones.head)), b = unit3(fall.look);
      const angle = Math.min(1.5, angleTo(a, b)) * share;
      if (angle > 1e-3) turnWorld(bone, fromAxisAngle(unit3(cross3(a, b)), angle));
    }
    // Level eyes: the top of the head leans no more than a little.
    let crown = rotate(rotate(rotate([0, 1, 0], rootTurn), faced), turnOf(bones.head));
    const b = unit3(fall.look), k = dot3(crown, b);
    crown = unit3([crown[0] + b[0] * -k, crown[1] + b[1] * -k, crown[2] + b[2] * -k]);
    const c = unit3([b[0] * -b[1], 1 + b[1] * -b[1], b[2] * -b[1]]);
    const tilt = Math.atan2(dot3(cross3(crown, c), b), dot3(crown, c));
    turnWorld(bones.head, fromAxisAngle(b, tilt * 0.75));
  }
  if (fall.shoes) bones.feet.forEach(([f], i) => {
    const a = unit3(rotate(ways[i], turnOf(f)));
    turnWorld(f, fromUnitVectors(a, unit3(fall.shoes)));
  });
  return true;
}

/** market-bags.js: `const COLORS=['#d9b785','#90a68f','#e1c8a5','#b59472','#af9a87'];` */
export const TOTE_COLOURS = Object.freeze(['#d9b785', '#90a68f', '#e1c8a5', '#b59472', '#af9a87']);

/**
 * The canvas tote of the person whose near body is `pose` (nearPose's: its places and root) and
 * whose row is `row` (NEAR_ROW: the id, where the root stands, the way it faces), as the game's
 * market-bags.js `add` hangs it: the middle of the straps at the grip bone of the hand on their side
 * (an odd id: the left; `Bip01_<side>_Finger21`, else `…_Finger2`), turned with the body
 * (`root.rotation.y`) and canted 0.14 rad away from the hips (`Math.sign(across)*.14`, Euler 'YXZ'),
 * scaled `.93+(w.id%5)*.025`; `matrix` as three.js composes it (column-major), `colour` the index in
 * TOTE_COLOURS (`COLORS[w.id%COLORS.length]`). Null when that hand has no grip bone.
 */
export function nearTote(header, body, pose, row) {
  const [id, , x, , z, yaw] = row;
  const side = id % 2 ? 'L' : 'R', names = body.skeleton.map((g) => header.bones[g]);
  let grip = names.indexOf(`Bip01_${side}_Finger21`);
  if (grip < 0) grip = names.indexOf(`Bip01_${side}_Finger2`);
  if (grip < 0) return null;
  const m = new Float64Array(16);
  multiply(m, 0, pose.root, 0, pose.places, grip * 16);
  const hand = [m[12], m[13], m[14]];
  // (market-bags.js: `const yaw=-root.rotation.y,across=(hand.x-rootPos.x)*Math.cos(yaw)+(hand.z-rootPos.z)*Math.sin(yaw);`)
  const across = (hand[0] - x) * Math.cos(yaw) + (hand[2] - z) * Math.sin(yaw);
  const turn = -yaw, cant = Math.sign(across) * 0.14, k = id % TOTE_COLOURS.length, scale = 0.93 + (id % 5) * 0.025;
  // (Quaternion.setFromEuler for 'YXZ' with no turn about x: the turn about up, then the cant about the bag's long seam)
  const c2 = Math.cos(turn / 2), s2 = Math.sin(turn / 2), c3 = Math.cos(cant / 2), s3 = Math.sin(cant / 2);
  const matrix = new Float64Array(16);
  compose(matrix, 0, hand, [s2 * s3, s2 * c3, c2 * s3, c2 * c3], [scale, scale, scale]);
  return { position: hand, turn, cant, scale, colour: k, matrix };
}

/** gestures.mjs POSES, in core/near-bodies.mjs GESTURE_KINDS' order: the upper arm's and the forearm's ways in the body's frame ([right, up, forward]); `s` 1 the right arm, -1 the left. */
export const GESTURE_POSES = Object.freeze([
  (s, t, p) => { const k = Math.sin(t * 9 + p) * .16; return [[.42 * s + k, .9, .12], [.14 * s + k * 1.6, 1, .1]]; },
  (s, t, p) => s > 0 ? [[.5, .3, .62], [.1 + Math.sin(t * 13 + p) * .22, 1, .3 + Math.cos(t * 13 + p) * .18]] : [[-.62, -.72, -.1], [.72, -.35, .45]],
  (s, t, p) => { const k = Math.sin(t * 5 + p) * .14; return [[.66 * s, -.35 + k, .45], [.5 * s, .75 + k, .42]]; },
  (s, t, p) => { const k = Math.sin(t * 17 + p) * .06; return [[.34 * s, -.85, .16 + k], [-.62 * s, -.12 + k, .72]]; },
  (s) => [[.3 * s, -.42, .8], [-.42 * s, .72, .62]],
]);
/** GESTURE_POSES' film. */
export const GESTURE_FILM = 4;

/** three.js Quaternion.slerp (`a.slerp(b, t)`), as it is. */
function slerp(a, b, t) {
  let [x, y, z, w] = b, dot = a[0] * x + a[1] * y + a[2] * z + a[3] * w;
  if (dot < 0) { x = -x; y = -y; z = -z; w = -w; dot = -dot; }
  let s = 1 - t;
  if (dot < 0.9995) {
    const theta = Math.acos(dot), sin = Math.sin(theta);
    s = Math.sin(s * theta) / sin;
    t = Math.sin(t * theta) / sin;
    return [a[0] * s + x * t, a[1] * s + y * t, a[2] * s + z * t, a[3] * s + w * t];
  }
  return qnorm([a[0] * s + x * t, a[1] * s + y * t, a[2] * s + z * t, a[3] * s + w * t]);
}

/**
 * The arms of one who cheers or films a car going by fast, laid over a near body as gestures.mjs
 * `apply` lays them (view.js calls it after the glance): `locals` the bones (10 numbers each;
 * changed in place), `root` the matrix that puts the body's frame in the world (nearPose's),
 * `gesture` the core's NEAR_GESTURE numbers, `heading` the body's yaw (`-root.rotation.y`). Each
 * upper arm, then its forearm, turned from where the clips have it toward the pose's way by the
 * gesture's weight (`aim`), the right arm first. Returns the phone's matrix (16 numbers,
 * column-major) for one filming with the arms at least 0.6 of the way up, null otherwise, false
 * when the body lacks an arm's bone (rigOf).
 */
export function nearGesture(header, body, locals, root, gesture, heading) {
  const [, kind, weight, time, phase] = gesture;
  const pose = GESTURE_POSES[kind];
  if (!pose || !(weight > .01)) return null;
  const count = body.skeleton.length, own = new Map(body.skeleton.map((g, j) => [header.bones[g], j]));
  const arms = ['R', 'L'].map((s) => ['UpperArm', 'Forearm', 'Hand'].map((n) => own.get(`Bip01_${s}_${n}`) ?? -1));
  if (arms.flat().some((j) => j < 0)) return false;
  const world = new Float64Array(count * 16), local = new Float64Array(16), top = new Float64Array(16);
  multiply(top, 0, root, 0, body.chain, 0);
  const update = () => {
    for (let j = 0; j < count; j++) {
      const l = locals.subarray(j * 10, j * 10 + 10);
      compose(local, 0, l.subarray(0, 3), l.subarray(3, 7), l.subarray(7, 10));
      const parent = body.parents[j];
      if (parent < 0) multiply(world, j * 16, top, 0, local, 0);
      else multiply(world, j * 16, world, parent * 16, local, 0);
    }
  };
  const parentWorld = (j) => (body.parents[j] < 0 ? top : world.subarray(body.parents[j] * 16, body.parents[j] * 16 + 16));
  const at = (j) => [world[j * 16 + 12], world[j * 16 + 13], world[j * 16 + 14]];
  const sin = Math.sin(heading), cos = Math.cos(heading);
  /** gestures.mjs aim(bone, child, dir, heading, weight). */
  const aim = (bone, child, dir) => {
    const from = unit3(sub3(at(child), at(bone)));
    // (the body faces its compass heading: forward is (sin h, -cos h))
    const to = unit3([dir[0] * cos + dir[2] * sin, dir[1], dir[0] * sin - dir[2] * cos]);
    const turn = slerp([0, 0, 0, 1], fromUnitVectors(from, to), weight);
    const turned = qmul(turn, worldTurn(world, bone * 16));
    locals.set(qmul(conj(worldTurn(parentWorld(bone))), turned), bone * 10 + 3);
    update();
  };
  update();
  arms.forEach(([upper, fore, hand], i) => {
    const dirs = pose(i ? -1 : 1, time, phase);
    aim(upper, fore, dirs[0]);
    aim(fore, hand, dirs[1]);
  });
  if (kind !== GESTURE_FILM || weight < .6) return null;
  // (gestures.mjs: `a.add(b).multiplyScalar(.5); a.y += .07; a.x += Math.sin(heading) * .05; a.z -= Math.cos(heading) * .05;`)
  const r = at(arms[0][2]), l = at(arms[1][2]), a = [(r[0] + l[0]) * .5, (r[1] + l[1]) * .5, (r[2] + l[2]) * .5];
  a[1] += .07; a[0] += sin * .05; a[2] -= cos * .05;
  const phone = new Float64Array(16);
  compose(phone, 0, a, fromAxisAngle([0, 1, 0], -heading), [1, 1, 1]);
  return phone;
}

/** green-poses.js: `const up=new T.Vector3(0,1,0), sideways=new T.Vector3(1,0,0), forward=new T.Vector3(0,0,1);` */
const GREEN_UP = [0, 1, 0], GREEN_SIDEWAYS = [1, 0, 0], GREEN_FORWARD = [0, 0, 1];
const greenClamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
/** three.js MathUtils.lerp. */
const greenLerp = (x, y, t) => (1 - t) * x + t * y;
/** three.js Vector3.length / distanceTo (the root of the sum, not Math.hypot). */
const len3 = (v) => Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);

/**
 * The green's actor as green-poses.js createGreenActor makes it on a near body: its bones by their
 * names less `Bip01_`, and what it works out from the body as made (`creation`: the body's bones as
 * the idle clip's first pose leaves them, nearPoser's numbers): the head's height, which way is left,
 * where each palm is planted for a push-up and the arm's length, whether it has limbs, lips and a
 * torso. Null for a body without bones.
 */
export function greenActor(header, body, creation) {
  const bones = new Map(body.skeleton.map((g, j) => [header.bones[g].replace(/^Bip01[ _]/, '').replaceAll(' ', '_'), j]));
  const places = bonePlaces(body, creation);
  const point = (name) => { const j = bones.get(name); return [places[j * 16 + 12], places[j * 16 + 13], places[j * 16 + 14]]; };
  const has = (name) => bones.has(name);
  const sides = ['L', 'R'];
  const limbs = sides.every((s) => ['UpperArm', 'Forearm', 'Hand', 'Foot'].every((n) => has(s + '_' + n)));
  const headHeight = has('Head') ? point('Head')[1] : 1.55;
  const leftSign = limbs ? Math.sign(point('L_UpperArm')[0]) || 1 : 1;
  const toeName = (s) => (has(s + '_Toe0') ? s + '_Toe0' : s + '_Foot');
  const planted = new Map();
  if (limbs) {
    for (const side of sides) {
      const toe = point(toeName(side)), shoulder = point(side + '_UpperArm'), elbow = point(side + '_Forearm');
      const d = (a, b) => len3(sub3(a, b));
      const arm = d(shoulder, elbow) + d(point(side + '_Hand'), elbow);
      const length = Math.hypot(shoulder[1] - toe[1], shoulder[2] - toe[2]);
      planted.set(side, { x: shoulder[0] + (Math.sign(shoulder[0]) || 1) * .042, z: toe[2] - Math.sqrt(Math.max(0, length * length - (arm * .51) ** 2)), arm });
    }
  }
  return { bones, has, limbs, headHeight, leftSign, toeName, planted, hasMouth: has('MUpperLip') && has('MBottomLip'), torso: has('Spine1') ? bones.get('Spine1') : -1 };
}

/**
 * A green visitor's activity laid over a near body's clips as green-poses.js update lays it (after
 * the mixer, which nearPoser's plays are): `locals` the bones (10 numbers each; changed in place),
 * `actor` greenActor's, `move` the core's GREEN_MOVE numbers (id, activity, phase, intensity, role,
 * partnerHeightDelta). Everything is worked in the actor's own frame (the page's `point()`, a bone's
 * place under its anchor), the body under the actor's pivot. Returns the pivot's matrix (16 numbers,
 * column-major): the body rolled for a push-up, lowered for a dance or leant in for a hug, under
 * which the skeleton's top bone hangs with the scene's own nodes.
 */
export function nearGreen(header, body, actor, locals, move) {
  const [, kindIndex, phase, intensity, role, partnerHeightDelta] = move;
  const activity = ['walk', 'idle', 'dance', 'pushup', 'laugh', 'hug', 'kiss'][kindIndex];
  const count = body.skeleton.length, world = new Float64Array(count * 16), local = new Float64Array(16), top = new Float64Array(16), pivot = new Float64Array(16);
  let pivotX = 0, pivotPosition = [0, 0, 0];
  const update = () => {
    compose(pivot, 0, pivotPosition, fromAxisAngle([1, 0, 0], pivotX), [1, 1, 1]);
    multiply(top, 0, pivot, 0, body.chain, 0);
    for (let j = 0; j < count; j++) {
      const l = locals.subarray(j * 10, j * 10 + 10);
      compose(local, 0, l.subarray(0, 3), l.subarray(3, 7), l.subarray(7, 10));
      const parent = body.parents[j];
      if (parent < 0) multiply(world, j * 16, top, 0, local, 0);
      else multiply(world, j * 16, world, parent * 16, local, 0);
    }
  };
  const { bones, has } = actor;
  const parentWorld = (j) => (body.parents[j] < 0 ? top : world.subarray(body.parents[j] * 16, body.parents[j] * 16 + 16));
  const point = (name) => { const j = bones.get(name); return [world[j * 16 + 12], world[j * 16 + 13], world[j * 16 + 14]]; };
  /** green-poses.js turn(name, direction, radians). */
  const turn = (name, direction, radians) => {
    const j = bones.get(name);
    if (j === undefined) return;
    const axis = rotate(direction, conj(worldTurn(parentWorld(j))));
    locals.set(qnorm(qmul(fromAxisAngle(axis, radians), locals.subarray(j * 10 + 3, j * 10 + 7))), j * 10 + 3);
    update();
  };
  /** green-poses.js aim(name, child, goal). */
  const aim = (name, child, goal) => {
    const j = bones.get(name), from0 = point(name);
    const to = unit3(sub3(point(child), from0)), from = unit3(sub3(goal, from0));
    const parentQ = conj(worldTurn(parentWorld(j)));
    locals.set(qnorm(qmul(fromUnitVectors(rotate(to, parentQ), rotate(from, parentQ)), locals.subarray(j * 10 + 3, j * 10 + 7))), j * 10 + 3);
    update();
  };
  /** green-poses.js reach(side, x, y, z, poleX, poleY, poleZ): both arm segments solved to put the wrist there. */
  const reach = (side, x, y, z, poleX, poleY, poleZ) => {
    const a = side + '_UpperArm', f = side + '_Forearm', h = side + '_Hand';
    const origin = point(a), upper = point(f), lower = point(h);
    const l1 = len3(sub3(upper, origin)), l2 = len3(sub3(lower, upper));
    let offset = sub3([x, y, z], origin);
    const d = greenClamp(len3(offset), Math.abs(l1 - l2) + .001, l1 + l2 - .001);
    offset = unit3(offset);
    let bend = [poleX, poleY, poleZ];
    const along0 = dot3(bend, offset);
    bend = unit3([bend[0] - offset[0] * along0, bend[1] - offset[1] * along0, bend[2] - offset[2] * along0]);
    const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d), up = Math.sqrt(Math.max(0, l1 * l1 - along * along));
    const elbow = [origin[0] + offset[0] * along + bend[0] * up, origin[1] + offset[1] * along + bend[1] * up, origin[2] + offset[2] * along + bend[2] * up];
    const target = [origin[0] + offset[0] * d, origin[1] + offset[1] * d, origin[2] + offset[2] * d];
    aim(a, f, elbow); aim(f, h, target);
  };
  update();
  const custom = activity !== 'walk' && activity !== 'idle' && intensity > 0;
  if (!custom) return pivot.slice();
  const k = greenClamp(intensity, 0, 1), beat = Math.sin(Math.PI * 2 * phase), accent = Math.cos(Math.PI * 2 * phase);
  const chuckle = activity === 'laugh' ? .5 + .32 * beat + .18 * Math.sin(2 * Math.PI * 2 * phase + .35) : 0;
  if (activity === 'pushup') {
    const toe = actor.toeName('L');
    let p = point(toe);
    const toeY = p[1], toeZ = p[2];
    p = point('L_UpperArm');
    const dy = p[1] - toeY, dz = p[2] - toeZ;
    const extension = (.54 - .24 * beat) * actor.planted.get('L').arm;
    const tilt = Math.atan2(dz, dy) + Math.acos(greenClamp(extension / Math.hypot(dy, dz), 0, 1));
    pivotX = -tilt * k; update();
    p = point(toe);
    const newToeZ = p[2], lowToe = Math.min(p[1], point(actor.toeName('R'))[1]);
    pivotPosition = [0, (.022 - lowToe) * k, toeZ - newToeZ]; update();
    turn('Head', GREEN_SIDEWAYS, .25 * k);
  } else if (activity === 'dance') {
    turn('Spine1', GREEN_UP, .22 * beat * k); turn('Spine2', GREEN_FORWARD, .12 * accent * k);
    pivotPosition = [pivotPosition[0], -.028 * (1 - accent * accent) * k, pivotPosition[2]]; update();
  } else if (activity === 'laugh') {
    turn('Spine1', GREEN_SIDEWAYS, -(.10 + .27 * chuckle) * k);
    turn('Spine2', GREEN_FORWARD, (role ? 1 : -1) * (.025 + .075 * chuckle) * k);
    turn('Head', GREEN_SIDEWAYS, (.04 + .15 * accent) * k);
    turn('MJaw', GREEN_SIDEWAYS, -(.09 + .20 * chuckle) * k);
  } else {
    const isKiss = activity === 'kiss', delta = greenClamp(partnerHeightDelta, -.27, .27);
    turn('Spine1', GREEN_SIDEWAYS, -(isKiss ? .16 : .19) * k);
    turn('Head', GREEN_FORWARD, (isKiss ? .50 : .11) * k);
    if (isKiss) turn('Head', GREEN_UP, -.10 * k);
    turn('Head', GREEN_SIDEWAYS, (-delta * .7 + .05) * k);
    if (isKiss && actor.hasMouth && actor.torso >= 0) {
      // (both meet at the average head height: only the upper body moves, the torso's bone moved in its parent's frame)
      const up = point('MUpperLip'), lo = point('MBottomLip');
      const mouth = [up[0] + (lo[0] - up[0]) * .5, up[1] + (lo[1] - up[1]) * .5, up[2] + (lo[2] - up[2]) * .5];
      const dx = (-.003 - mouth[0]) * k, dy = greenClamp(actor.headHeight + delta * .5 - .004 - mouth[1], -.085, .085) * k;
      const inverse = invert4(parentWorld(actor.torso));
      const origin = transform([0, 0, 0], inverse), moved = transform([dx, dy, 0], inverse);
      const t = actor.torso * 10;
      locals[t] += moved[0] - origin[0]; locals[t + 1] += moved[1] - origin[1]; locals[t + 2] += moved[2] - origin[2];
      update();
    } else {
      pivotPosition = [.065 * k, (delta < 0 ? delta * .46 : Math.min(.035, delta * .3)) * k, pivotPosition[2]]; update();
    }
  }
  for (const side of ['L', 'R']) {
    const sign = side === 'L' ? actor.leftSign : -actor.leftSign;
    const hand = side + '_Hand';
    const [hx, hy, hz] = point(hand);
    const sy = point(side + '_UpperArm')[1];
    if (activity === 'pushup') {
      const support = greenClamp((k - .42) / .58, 0, 1), palm = actor.planted.get(side);
      reach(side, greenLerp(hx, palm.x, k), greenLerp(hy, .042, support), greenLerp(hz, palm.z, k), sign * .65, .1, 1);
      const finger = side + '_Finger22';
      if (has(finger)) {
        const origin = point(hand), upper = point(finger), target = [origin[0] + (upper[0] - origin[0]) * (1 - k), origin[1] + (upper[1] - origin[1]) * (1 - k), origin[2] + (upper[2] - origin[2]) * (1 - k)];
        target[1] -= .023 * k; target[2] -= .16 * k;
        aim(hand, finger, target);
      }
    } else if (activity === 'hug' || activity === 'kiss') {
      const hug = activity === 'hug';
      const targetY = sy - (hug ? .085 : .16) + (role === 0 ? .035 : -.035) + greenClamp(partnerHeightDelta, -.24, .24) * .45;
      reach(side, greenLerp(hx, sign * (hug ? .15 : .20), k), greenLerp(hy, targetY, k), greenLerp(hz, hug ? -.53 : -.33, k), sign, 0, -.12);
    } else {
      const wave = beat * sign;
      if (activity === 'dance') {
        turn(side + '_Thigh', GREEN_SIDEWAYS, -(.13 + .12 * wave) * k);
        turn(side + '_Calf', GREEN_SIDEWAYS, (.24 + .22 * wave) * k);
        reach(side, greenLerp(hx, sign * (.40 + .07 * accent), k), greenLerp(hy, sy - .16 + .25 * wave, k), greenLerp(hz, -.20 - .13 * accent * sign, k), sign, -.3, .2);
      } else {
        // (one stifles a laugh, the other laughs openly toward the first; the spare hand across the belly)
        const gesturing = side === (role ? 'R' : 'L');
        const mouth = gesturing && role === 0;
        const landmark = mouth && has('MUpperLip') ? 'MUpperLip' : mouth ? 'Head' : 'Spine1';
        const [lx, ly, lz] = point(landmark);
        let x = lx + sign * .10, y = ly - .025, z = lz - .18;
        if (mouth) { x = lx + sign * .095; y = ly - .10; z = lz - .065; }
        else if (gesturing) { x = sign * (.28 + .09 * chuckle); y = sy - .27 + .17 * chuckle; z = -.28 - .09 * chuckle; }
        reach(side, greenLerp(hx, x, k), greenLerp(hy, y, k), greenLerp(hz, z, k), sign, -.65, .20);
        const finger = side + '_Finger22';
        if (has(finger) && (!gesturing || mouth)) {
          const target = point(finger), upper = [mouth ? lx + sign * .018 : lx - sign * .045, mouth ? ly + .005 : ly - .035, lz - (mouth ? .028 : .19)];
          for (let i = 0; i < 3; i++) target[i] += (upper[i] - target[i]) * k;
          aim(hand, finger, target);
        }
      }
    }
  }
  return pivot.slice();
}

/** park-life/near-bodies.js `BONES` and the limb bones `LIMBS` a body must have to be drawn (else it stays the figure). */
export const FIGURE_BONES = Object.freeze(['Pelvis', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'MJaw',
  ...['L', 'R'].flatMap((s) => ['Clavicle', 'UpperArm', 'Forearm', 'Hand', 'Thigh', 'Calf', 'Foot', 'Toe0'].map((n) => s + '_' + n))]);
export const FIGURE_LIMBS = Object.freeze(['Pelvis', 'L_UpperArm', 'R_UpperArm', 'L_Forearm', 'R_Forearm', 'L_Hand', 'R_Hand', 'L_Thigh', 'R_Thigh', 'L_Calf', 'R_Calf', 'L_Foot', 'R_Foot']);
/**
 * near-bodies.js's hand that holds a cup: `const FINGERS = [1, 2, 3, 4], CURL = [['', 0.45], ['1', 0.9], ['2', 0.6]];`,
 * `const GRIP_TURN = 1.7, GRIP_LEAN = 0.6;`, `const CUP_R = 0.038, CUP_OUT = 0.058;`, grip's steps of a finger's close
 * (`for (const part of [0.25, 0.15, 0.15, 0.15, 0.15, 0.15])`), the cup's middle along the fingers (cupPlace `0.012`)
 * and the palm's way from the wrist (palm: `-0.08`).
 */
export const FIGURE_GRIP = Object.freeze({ fingers: [1, 2, 3, 4], curl: [['', 0.45], ['1', 0.9], ['2', 0.6]], turn: 1.7, lean: 0.6, cupR: 0.038, cupOut: 0.058,
  parts: [0.25, 0.15, 0.15, 0.15, 0.15, 0.15], along: 0.012, palm: 0.08 });
/** The finger bones makeBody takes (`for (const s of ['L', 'R']) for (const f of FINGERS) for (const [n] of CURL)`). */
export const FIGURE_FINGERS = Object.freeze(['L', 'R'].flatMap((s) => FIGURE_GRIP.fingers.flatMap((f) => FIGURE_GRIP.curl.map(([n]) => `${s}_Finger${f}${n}`))));
/** rig.mjs solvePose's joints as a figure row hands them (core/figure-bodies.mjs FIGURE_JOINTS): P, the three turns (nine numbers each, row by row), then the places. */
export const FIGURE_JOINT_NAMES = Object.freeze(['P', 'Rp', 'Rc', 'Rh', 'hipL', 'hipR', 'neck', 'shL', 'shR', 'head', 'elL', 'elR', 'wrL', 'wrR', 'knL', 'knR', 'anL', 'anR', 'toL', 'toR']);

/** The content (the scene's own root) as a matrix, raised `dy` within its parent: compose(t + (0, dy, 0), r, s). */
function contentMatrix(body, dy = 0) {
  const m = new Float64Array(16), { t, r, s } = body.content;
  compose(m, 0, [t[0], t[1] + dy, t[2]], r, s);
  return m;
}
const identity4 = () => Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
const position4 = (m, o = 0) => [m[o + 12], m[o + 13], m[o + 14]];
/** three.js Matrix4.decompose's scale (getWorldScale). */
function worldScale(e, o = 0) {
  const det = e[o] * (e[o + 5] * e[o + 10] - e[o + 9] * e[o + 6]) - e[o + 4] * (e[o + 1] * e[o + 10] - e[o + 9] * e[o + 2]) + e[o + 8] * (e[o + 1] * e[o + 6] - e[o + 5] * e[o + 2]);
  let sx = Math.sqrt(e[o] * e[o] + e[o + 1] * e[o + 1] + e[o + 2] * e[o + 2]);
  const sy = Math.sqrt(e[o + 4] * e[o + 4] + e[o + 5] * e[o + 5] + e[o + 6] * e[o + 6]), sz = Math.sqrt(e[o + 8] * e[o + 8] + e[o + 9] * e[o + 9] + e[o + 10] * e[o + 10]);
  if (det < 0) sx = -sx;
  return [sx, sy, sz];
}
/** rotQ: a row-by-row 3x3 turn (rig.mjs) as a quaternion (Matrix4.set(R0, R1, R2, 0, R3, …) then setFromRotationMatrix). */
const rowTurn = (R) => quatOfRotation([R[0], R[3], R[6], 0, R[1], R[4], R[7], 0, R[2], R[5], R[8], 0, 0, 0, 0, 1]);

/**
 * What park-life/near-bodies.js makeBody works out from a body as made (`creation`: its bones as
 * the idle clip's first pose leaves them, nearPoser's numbers), with its anchor unturned and
 * unscaled: its bones by name (BONES, less `Bip01_`, and the root `Bip01`), whether the left arm
 * stands to the right (`flip`: `left > 0`), and each side's sole, the foot's turn in the anchor's
 * frame with the bind toe-out taken off (`soles`, made only for a body with shoe contact). Null for
 * a body short of a limb bone (load(): such a body is 'failed', and the person stays a figure).
 */
export function figureActor(header, body, creation, { shoeContact = true } = {}) {
  const byName = new Map();
  body.skeleton.forEach((g, j) => { if (!byName.has(header.bones[g])) byName.set(header.bones[g], j); });
  const bones = new Map();
  for (const n of FIGURE_BONES) if (byName.has('Bip01_' + n)) bones.set(n, byName.get('Bip01_' + n));
  for (const n of FIGURE_FINGERS) if (byName.has('Bip01_' + n)) bones.set(n, byName.get('Bip01_' + n));
  if (!FIGURE_LIMBS.every((n) => bones.has(n))) return null;
  const places = bonePlaces(body, creation), content = contentMatrix(body), world = new Float64Array(places.length);
  for (let j = 0; j < places.length / 16; j++) multiply(world, j * 16, content, 0, places, j * 16);
  const left = bones.has('L_UpperArm') ? world[bones.get('L_UpperArm') * 16 + 12] : -1;
  const soles = new Map();
  if (shoeContact) for (const side of ['L', 'R']) {
    const foot = bones.get(side + '_Foot'), toe = bones.get(side + '_Toe0');
    if (foot === undefined || toe === undefined) continue;
    const v1 = sub3(position4(world, toe * 16), position4(world, foot * 16));
    const yaw = Math.atan2(v1[0], -v1[2]);
    soles.set(side, qmul(fromAxisAngle([0, 1, 0], yaw), worldTurn(world, foot * 16)));
  }
  return { bones, root: !!body.root, flip: left > 0, soles };
}

/**
 * A figure crowd's person as the game's skinned crowd body poses it (park-life/near-bodies.js
 * createNearBodies pose(b, e, j), which draw() calls): the body's bones as made, the anchor at the
 * person's place turned by -heading and scaled to their height (`H / height`: bodyDims's height over
 * the body's own, its Box3 as loaded), the pelvis moved to the solved hip centre, the pelvis, chest
 * (split over two spine bones), neck and head turned to the solved frames, the jaw opened by the
 * mouth, each limb bone aimed along its solved limb (the sides swapped for a body whose left arm
 * stands to the right), the shoes turned with the step (upright) or aimed at the toes, then stood on
 * the ground: the lower foot at the lower solved ankle and the shoes lifted by HumanFeet (update
 * (false), with no floor: its lowest shoe vertex FEET.clearance over the anchor's plane), and last the
 * hand that holds a cup closed round it (`if (e.m.holds) grip(b, e.m.holds)`: figureGrip).
 * `figure`: { x, y, z, heading, H, height, joints (solvePose's, or jointsOf's for one down), upright
 * (a dancer or visitor not down), ground, pointL, pointR, mouth, holds ('wrL', 'wrR' or none) }; `feet`: { skin, shoes } for a body
 * with shoe contact, else null. `parent`: the crowd's frame (16 numbers; the identity for one in the
 * world's). Returns the bones (`locals`), each bone's world matrix (`world`), the anchor's matrix
 * without its scale (`root`: translate then turn, as a near body's root), the top bone's matrix in
 * it with the scale, the lift and the body's place in the stance folded in (`top`), and the lift in
 * metres (`lift`, what draw() returns).
 */
export function nearFigure(header, body, actor, creation, figure, feet = null, parent = identity4()) {
  const { bones } = actor, j = figure.joints, s = figure.H / figure.height, count = body.skeleton.length;
  const locals = Float64Array.from(creation);
  let anchorY = figure.y, stanceY = 0, bodyY = 0;
  // (the chain as the node Bip01 under its parent, so that the pelvis's move can move Bip01 as the page's `bones.root.position.add`)
  const rootNode = new Float64Array(16), chainParent = new Float64Array(16), chain = Float64Array.from(body.chain);
  const rootAt = body.root ? [...body.root.t] : null;
  if (body.root) { compose(rootNode, 0, body.root.t, body.root.r, body.root.s); multiply(chainParent, 0, body.chain, 0, invert4(rootNode), 0); }
  const chained = { ...body, chain };
  const turnY = [0, Math.sin(-figure.heading / 2), 0, Math.cos(-figure.heading / 2)];
  const anchorWorld = new Float64Array(16), anchorLocal = new Float64Array(16), bodyWorld = new Float64Array(16), tmp = new Float64Array(16);
  let places = null, world = new Float64Array(count * 16), anchorInverse = null;
  const update = () => {
    compose(anchorLocal, 0, [figure.x, anchorY, figure.z], turnY, [s, s, s]);
    multiply(anchorWorld, 0, parent, 0, anchorLocal, 0);
    anchorInverse = invert4(anchorWorld);
    compose(tmp, 0, [0, stanceY, 0], [0, 0, 0, 1], [1, 1, 1]);
    multiply(bodyWorld, 0, anchorWorld, 0, tmp, 0);
    multiply(bodyWorld, 0, bodyWorld, 0, contentMatrix(body, bodyY), 0);
    if (body.root) { compose(rootNode, 0, rootAt, body.root.r, body.root.s); multiply(chain, 0, chainParent, 0, rootNode, 0); }
    places = bonePlaces(chained, locals);
    for (let k = 0; k < count; k++) multiply(world, k * 16, bodyWorld, 0, places, k * 16);
  };
  const parentWorld = (k) => {
    const p = body.parents[k];
    if (p >= 0) return world.subarray(p * 16, p * 16 + 16);
    const m = new Float64Array(16);
    multiply(m, 0, bodyWorld, 0, chain, 0);
    return m;
  };
  const setTurn = (k, q) => locals.set(q, k * 10 + 3);
  update();
  const aq = worldTurn(anchorWorld), aqi = conj(aq);
  // Rotate a bone by dq (a rotation in the anchor's frame), keeping its children attached.
  const rotateBone = (k, dq) => {
    if (k === undefined) return;
    const pq = worldTurn(parentWorld(k)), q2 = qmul(qmul(qmul(aq, dq), aqi), worldTurn(world, k * 16));
    setTurn(k, qmul(conj(pq), q2));
    update();
  };
  // Turn `bone` so that `child` lies along direction dir (anchor frame).
  const aim = (k, child, dir) => {
    if (k === undefined || child === undefined) return;
    const v1 = position4(world, k * 16), v2 = unit3(sub3(position4(world, child * 16), v1));
    const v3 = rotate(unit3(dir), aq);
    const q = fromUnitVectors(v2, v3), pq = worldTurn(parentWorld(k));
    setTurn(k, qmul(conj(pq), qmul(q, worldTurn(world, k * 16))));
    update();
  };
  // pelvis to the solved hip centre
  const pel = bones.get('Pelvis');
  if (actor.root && pel !== undefined) {
    const v1 = transform(position4(world, pel * 16), anchorInverse);
    const delta = sub3([j.P[0] / s, j.P[1] / s, j.P[2] / s], v1);
    let v3 = rotate(delta, aq).map((v) => v * s);
    // (move the biped root by delta: anchor frame -> the root's parent's frame)
    const pm = new Float64Array(16);
    multiply(pm, 0, bodyWorld, 0, chainParent, 0);
    const ws = worldScale(pm);
    v3 = rotate(v3, conj(worldTurn(pm)));
    rootAt[0] += v3[0] / ws[0]; rootAt[1] += v3[1] / ws[1]; rootAt[2] += v3[2] / ws[2];
    update();
  }
  let qa = rowTurn(j.Rp);
  rotateBone(pel, qa);
  // chest relative to the pelvis, split over two spine bones
  const qb = rowTurn(j.Rc);
  let qc = qmul(qb, conj(qa));
  const half = slerp([0, 0, 0, 1], qc, 0.5);
  rotateBone(bones.get('Spine1'), half); rotateBone(bones.get('Spine2'), half);
  qa = rowTurn(j.Rh); qc = qmul(qa, conj(qb));
  rotateBone(bones.get('Neck'), slerp([0, 0, 0, 1], qc, 0.4)); rotateBone(bones.get('Head'), slerp([0, 0, 0, 1], qc, 0.6));
  if (bones.has('MJaw') && j.mouth > 0.01) rotateBone(bones.get('MJaw'), fromAxisAngle([1, 0, 0], 0.22 * j.mouth));
  const L = actor.flip ? 'R' : 'L', R = actor.flip ? 'L' : 'R';
  for (const [side, sh, el, wr, hip, kn, an, to] of [[L, j.shL, j.elL, j.wrL, j.hipL, j.knL, j.anL, j.toL], [R, j.shR, j.elR, j.wrR, j.hipR, j.knR, j.anR, j.toR]]) {
    aim(bones.get(side + '_UpperArm'), bones.get(side + '_Forearm'), sub3(el, sh));
    aim(bones.get(side + '_Forearm'), bones.get(side + '_Hand'), sub3(wr, el));
    aim(bones.get(side + '_Thigh'), bones.get(side + '_Calf'), sub3(kn, hip));
    aim(bones.get(side + '_Calf'), bones.get(side + '_Foot'), sub3(an, kn));
    const foot = bones.get(side + '_Foot');
    if (figure.upright && actor.soles.has(side) && !(side === L ? figure.pointL : figure.pointR)) {
      // Turn the whole shoe with the step, without importing shin roll.
      const yaw = Math.atan2(to[0] - an[0], an[2] - to[2]);
      const pq = conj(worldTurn(parentWorld(foot)));
      setTurn(foot, qmul(qmul(qmul(pq, aq), fromAxisAngle([0, 1, 0], -yaw)), actor.soles.get(side)));
      update();
    } else if (bones.has(side + '_Toe0')) aim(foot, bones.get(side + '_Toe0'), sub3(to, an));
  }
  // stand on the ground: put the lower foot where the solved lower ankle is
  if (!figure.ground && bones.has('L_Foot') && bones.has('R_Foot') && actor.root) {
    const fl = transform(position4(world, bones.get('L_Foot') * 16), anchorInverse)[1], fr = transform(position4(world, bones.get('R_Foot') * 16), anchorInverse)[1];
    const want = Math.min(j.anL[1], j.anR[1]) / s, have = Math.min(fl, fr);
    if (feet) {
      bodyY += want - have;
      update();
      stanceY = feetStance(feet, bodyWorld, anchorInverse, places);
      update();
    } else { anchorY += (want - have) * s; update(); }
  }
  // (`if (e.m.holds) grip(b, e.m.holds);`)
  if (figure.holds) {
    // (turnBone: a bone turned by `angle` about `axis` in the world, its children with it)
    const turnBone = (k, axis, angle) => {
      const pq = worldTurn(parentWorld(k));
      setTurn(k, qmul(conj(pq), qmul(fromAxisAngle(axis, angle), worldTurn(world, k * 16))));
      update();
    };
    figureGrip(actor, () => world, turnBone, figure.holds);
  }
  const root = new Float64Array(16), top = new Float64Array(16), topBone = body.parents.indexOf(-1);
  compose(root, 0, [figure.x, anchorY, figure.z], turnY, [1, 1, 1]);
  // (the top bone in the root's frame: scale, stance, content, chain, then the bone's own)
  compose(top, 0, [0, stanceY * s, 0], [0, 0, 0, 1], [s, s, s]);
  multiply(top, 0, top, 0, contentMatrix(body, bodyY), 0);
  multiply(top, 0, top, 0, places, topBone * 16);
  return { locals, world, root, top, lift: feet ? stanceY * s : 0, scale: s, places, chain };
}

/** near-bodies.js sideOf: the body's side of the figure's hand (`(joint === 'wrL') !== b.flip ? 'L' : 'R'`). */
const sideOf = (actor, joint) => ((joint === 'wrL') !== actor.flip ? 'L' : 'R');
/** near-bodies.js hasHand: the hand, the forearm and every joint of the four fingers. */
const hasHand = (actor, side) => FIGURE_GRIP.fingers.every((f) => FIGURE_GRIP.curl.every(([n]) => actor.bones.has(`${side}_Finger${f}${n}`))) && actor.bones.has(side + '_Hand') && actor.bones.has(side + '_Forearm');
/**
 * near-bodies.js handFrame, from each bone's world matrix (`world`): the knuckles' middle (gk), along the
 * fingers, across from the little finger to the index finger, and out of the palm.
 */
function handFrame(actor, world, side, right) {
  const at = (n) => position4(world, actor.bones.get(n) * 16);
  const gh = at(side + '_Hand'), g1 = at(side + '_Finger1'), g4 = at(side + '_Finger4');
  const gk = [(g1[0] + g4[0]) * 0.5, (g1[1] + g4[1]) * 0.5, (g1[2] + g4[2]) * 0.5];
  const along = unit3(sub3(gk, gh));
  let across = sub3(g1, g4);
  const d = dot3(across, along);
  across = unit3([across[0] - along[0] * d, across[1] - along[1] * d, across[2] - along[2] * d]);
  let palmward = cross3(across, along);
  if (!right) palmward = [-palmward[0], -palmward[1], -palmward[2]];
  return { gk, along, across, palmward };
}
/** near-bodies.js cupPlace: the cup's middle and which way is up for it (leaning GRIP_LEAN at most from the world's up). */
function cupPlace({ gk, along, across, palmward }) {
  const G = FIGURE_GRIP, lean = Math.acos(Math.max(-1, Math.min(1, across[1])));
  let upward = across;
  if (lean > G.lean) {
    const t = 1 - G.lean / lean;
    upward = unit3([upward[0] + (0 - upward[0]) * t, upward[1] + (1 - upward[1]) * t, upward[2] + (0 - upward[2]) * t]);
  }
  const at = [gk[0] + palmward[0] * G.cupOut + along[0] * G.along, gk[1] + palmward[1] * G.cupOut + along[1] * G.along, gk[2] + palmward[2] * G.cupOut + along[2] * G.along];
  return { at, up: upward };
}
/**
 * near-bodies.js grip, line for line: the hand on the figure's `joint` side closes round something upright,
 * thumb side up (the forearm and hand turned about the fingers, half each, GRIP_TURN at most), each finger
 * closing in steps until its tip is within CUP_R (and 6 mm) of the cup's middle line. `worldOf()` gives
 * each bone's world matrix as it is now, `turnBone(k, axis, angle)` turns a bone about a world axis.
 */
export function figureGrip(actor, worldOf, turnBone, joint) {
  const G = FIGURE_GRIP, side = sideOf(actor, joint), right = joint === 'wrR';
  if (!hasHand(actor, side)) return;
  let frame = handFrame(actor, worldOf(), side, right);
  const { along } = frame;
  let wanted = [-along[0] * along[1], 1 - along[1] * along[1], -along[2] * along[1]];
  if (Math.sqrt(dot3(wanted, wanted)) > 0.25) {
    wanted = unit3(wanted);
    const turn = Math.max(-G.turn, Math.min(G.turn, Math.atan2(dot3(cross3(frame.across, wanted), along), dot3(frame.across, wanted))));
    const v3 = [...along];
    turnBone(actor.bones.get(side + '_Forearm'), v3, turn * 0.5); // half in the forearm, as an arm does
    turnBone(actor.bones.get(side + '_Hand'), v3, turn * 0.5);
    frame = handFrame(actor, worldOf(), side, right);
  }
  const cup = cupPlace(frame);
  const v3 = unit3(cross3(frame.along, frame.palmward));
  // each finger closes as far as the cup lets it
  for (const f of G.fingers) {
    const joints = G.curl.map(([n]) => actor.bones.get(`${side}_Finger${f}${n}`)), tip = joints[2];
    for (const part of G.parts) {
      for (const [i, [, a]] of G.curl.entries()) turnBone(joints[i], v3, a * part);
      let v1 = sub3(position4(worldOf(), tip * 16), cup.at);
      const d = dot3(v1, cup.up);
      v1 = [v1[0] - cup.up[0] * d, v1[1] - cup.up[1] * d, v1[2] - cup.up[2] * d];
      if (Math.sqrt(dot3(v1, v1)) < G.cupR + 0.006) break;
    }
  }
}
/**
 * Where near-bodies.js puts a cup in the hand that holds one (held(member, joint, at, upward)), from each
 * bone's world matrix: its middle and which way is up for it (null for a body without that hand).
 */
export function figureHeld(actor, world, joint) {
  const side = sideOf(actor, joint);
  if (!hasHand(actor, side)) return null;
  return cupPlace(handFrame(actor, world, side, joint === 'wrR'));
}
/** near-bodies.js palm(member, joint): the hand moved 8 cm on from the forearm (null for a body without them). */
export function figurePalm(actor, world, joint) {
  const side = sideOf(actor, joint), hand = actor.bones.get(side + '_Hand'), elbow = actor.bones.get(side + '_Forearm');
  if (hand === undefined || elbow === undefined) return null;
  const v1 = position4(world, hand * 16), v2 = unit3(sub3(position4(world, elbow * 16), v1));
  return [v1[0] - v2[0] * FIGURE_GRIP.palm, v1[1] - v2[1] * FIGURE_GRIP.palm, v1[2] - v2[2] * FIGURE_GRIP.palm];
}

/**
 * FogCityDriveKit ParkBodyProps.placed, line for line: a park person's prop (core/park-life.mjs PARK_BODY_PROP:
 * { kind, side, type, figure: its 12 numbers as the figure holds it, at: the figure's hand }) on their posed body
 * (`body`: { actor, world (nearFigure's), lift }, or null for one drawn as the figure): lifted with the body
 * (BODY_PROP.lifted), at the body's palm, or in its closed hand (a cone, the type `cone`, 5 cm up). Returns its
 * 12 numbers.
 */
export function placeBodyProp(prop, body, cone) {
  const m = Array.from(prop.figure);
  if (!body) return m;
  const joint = prop.side === 0 ? 'wrL' : 'wrR';
  const twelve = (e) => [e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10], e[12], e[13], e[14]];
  const atPalm = () => {
    const palm = figurePalm(body.actor, body.world, joint);
    if (!palm) return m;
    m[9] = m[9] - prop.at[0] + palm[0]; m[10] = m[10] - prop.at[1] + palm[1]; m[11] = m[11] - prop.at[2] + palm[2];
    return m;
  };
  if (prop.kind === 2) {
    const cup = figureHeld(body.actor, body.world, joint);
    if (cup) {
      let at = cup.at;
      if (cone !== undefined && prop.type === cone) at = [at[0] + cup.up[0] * 0.05, at[1] + cup.up[1] * 0.05, at[2] + cup.up[2] * 0.05];
      const out = new Float64Array(16);
      compose(out, 0, at, fromUnitVectors([0, 1, 0], cup.up), [1, 1, 1]);
      return twelve(out);
    }
    return atPalm();
  }
  if (prop.kind === 1) return atPalm();
  m[10] += body.lift;
  return m;
}

/**
 * HumanFeet update(false) with no floor, for a body whose content is at `bodyWorld` under its
 * anchor (the stance at rest): the lowest shoe vertex in the anchor's frame, and the stance raised to
 * keep it FEET.clearance over the anchor's plane, at most FEET.most (0 when it is high enough).
 */
function feetStance({ skin, shoes }, bodyWorld, anchorInverse, places) {
  const inContent = new Float64Array(16);
  multiply(inContent, 0, anchorInverse, 0, bodyWorld, 0);
  const binds = skin.header.joints.map((jt) => jt.inverseBind);
  const skinning = skin.header.joints.map((_, k) => { const m = new Float64Array(16); multiply(m, 0, places, k * 16, binds[k], 0); multiply(m, 0, inContent, 0, m, 0); return m; });
  let low = Infinity;
  for (const shoe of shoes) for (const [p, list] of shoe.entries()) {
    const { positions, joints, weights } = skin.parts[p];
    for (const v of list) {
      const px = positions[v * 3], py = positions[v * 3 + 1], pz = positions[v * 3 + 2];
      let vy = 0;
      for (let k = 0; k < 4; k++) {
        const w = weights[v * 4 + k];
        if (w === 0) continue;
        const m = skinning[joints[v * 4 + k]];
        vy += (m[1] * px + m[5] * py + m[9] * pz + m[13]) * w;
      }
      low = Math.min(low, vy);
    }
  }
  return Number.isFinite(low) && low < FEET.clearance ? Math.min(FEET.most, FEET.clearance - low) : 0;
}
