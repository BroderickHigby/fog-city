// A Marina trail cyclist posed as the game's view poses one (waterfront/marina-trail/bikes.js
// createBicycle `pose(phase, roll)`), from the scene's records alone: the pedalling's keys
// (game-trail-life.mjs cyclistRig `pedal`), the skin's joints and the bike's parts (export-scene.mjs
// exportTrailLife). This is what FogCityDriveKit TrailRiders.swift does on the headset, written in
// JavaScript so that the tests can hold it to the game's own bikes (tests/trail-life.spec-node.mjs)
// and the Swift tests to the reference it writes (export-reference.mjs).
//
// The body: the mixer's time is the phase's share of a turn (`mixer.setTime(((phase/2π)%1+1)%1)`);
// each turned bone's turn is three.js's QuaternionLinearInterpolant between the keys either side
// (Quaternion.slerpFlat), the root's place its LinearInterpolant; the top bone's place in the bike
// is the root's place then the nodes down to it (`chain`), which the clip does not move. The helmet
// sits at the helmet's point on the head bone as posed now (three's localToWorld brings the world
// matrices up to date first), unturned. The wheels turn by the roll about the bike's x, the cranks
// by the phase, and each pedal stands on its crank.

/** The Pedal clip's time for the pedals' phase (bikes.js pose: `mixer.setTime((((phase / (2 * Math.PI)) % 1) + 1) % 1)`). */
export function pedalTime(phase) {
  return (((phase / (2 * Math.PI)) % 1) + 1) % 1;
}

/** three.js Quaternion.slerpFlat (src/math/Quaternion.js), as it is. */
export function slerpFlat(a, b, t) {
  let [x0, y0, z0, w0] = a;
  let [x1, y1, z1, w1] = b;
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
  return [x0, y0, z0, w0];
}

/** The keys either side of `time` and how far between them (three's Interpolant over keys from 0 to the clip's end). */
export function pedalKey(times, time) {
  let k = 0;
  while (k < times.length - 2 && time >= times[k + 1]) k++;
  return { k, alpha: (time - times[k]) / (times[k + 1] - times[k]) };
}

/**
 * Each joint's own transform at the pedals' `phase`: `joints` the skin's (their rests), `pedal`
 * the keys. { t, r (x, y, z, w), s } a joint, the top's in the bike's frame, the others' in their
 * parent's.
 */
export function pedalLocals(pedal, joints, phase) {
  const { k, alpha } = pedalKey(pedal.times, pedalTime(phase));
  const locals = joints.map((j) => ({ t: j.rest.t.slice(), r: j.rest.r.slice(), s: j.rest.s.slice() }));
  // (three's LinearInterpolant: `values[offset0 + i] * weight0 + values[offset1 + i] * weight1`)
  const w1 = alpha, w0 = 1 - w1, p = pedal.top.positions, c = pedal.top.chain;
  const at = [0, 1, 2].map((i) => p[k * 3 + i] * w0 + p[(k + 1) * 3 + i] * w1);
  locals[pedal.top.joint] = { t: at.map((v, i) => v + c.t[i]), r: c.r.slice(), s: c.s.slice() };
  for (const { joint, values } of pedal.turns)
    locals[joint].r = slerpFlat(values.slice(k * 4, k * 4 + 4), values.slice((k + 1) * 4, (k + 1) * 4 + 4), alpha);
  return locals;
}

/** three.js Matrix4.compose, column-major. */
export function compose({ t, r, s }) {
  const [x, y, z, w] = r, x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
  const [sx, sy, sz] = s;
  return [
    (1 - (yy + zz)) * sx, (xy + wz) * sx, (xz - wy) * sx, 0,
    (xy - wz) * sy, (1 - (xx + zz)) * sy, (yz + wx) * sy, 0,
    (xz + wy) * sz, (yz - wx) * sz, (1 - (xx + yy)) * sz, 0,
    t[0], t[1], t[2], 1,
  ];
}

/** a x b, column-major 4x4 (three.js multiplyMatrices). */
export function multiply(a, b) {
  const out = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
    out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return out;
}

/** Each joint's place in the bike's frame (the top's own, the rest after their parents'). */
export function jointPlaces(joints, locals) {
  const places = [];
  joints.forEach((j, i) => { places[i] = j.parent < 0 ? compose(locals[i]) : multiply(places[j.parent], compose(locals[i])); });
  return places;
}

/** `m` applied to the point `p`. */
export function apply(m, p) {
  return [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
}

/**
 * A bike's moving parts at the pedals' `phase` and the wheels' `roll` (createBicycle pose), in
 * the bike's frame, from the scene's `parts` (exportTrailLife view.parts) and the rider's `head`
 * place (jointPlaces at its head joint): each wheel's place and its turn about x, the cranks'
 * place and turn, each pedal's place, the helmet's place.
 */
export function bikeParts(parts, phase, roll, head, point) {
  const { crankY, crankRadius, pedalSide, pedalZ } = parts.pedals;
  return {
    wheels: parts.wheels.map((at) => ({ t: at.slice(), turn: roll })),
    cranks: { t: parts.cranks.slice(), turn: phase },
    pedals: [-1, 1].map((side) => [side * pedalSide, crankY - side * crankRadius * Math.sin(phase), pedalZ + side * crankRadius * Math.cos(phase)]),
    helmet: apply(head, point),
  };
}
