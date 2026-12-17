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
//    MAX_CORRECTION_M.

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
