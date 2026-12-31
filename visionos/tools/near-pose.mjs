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
