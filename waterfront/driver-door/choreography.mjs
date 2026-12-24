// The driver's key poses for getting out of and into a car, built for one door of one vehicle
// (script.mjs layout()). The key format and its interpolation are the fare's
// (waterfront/boarding/choreography.mjs): a key lists what changes, each channel is a monotone
// cubic through its keys, and waterfront/boarding/pose.mjs turns a sample into bone rotations.
// Pure data and maths: no three.js, DOM, clock or Math.random.
//
// Everything is written once in the door's side frame (u outward, z along the car, angles "out"
// toward the door) and mirrored for a left or a right door. The limb on the door's side while
// seated is `O` (the left one for a left door) and the other is `I`.
import { fill, segment, monotone, scalar, toesAt } from '../boarding/choreography.mjs';
import { TIMING, EXIT, ENTER, smooth } from './script.mjs';

const hand = (w, at = null, curl = 0) => ({ w, at, curl });
const IDLE = hand(0);
const STAND = { ref: 'stand' };
const mix = (a, b, k) => ({ u: a.u + (b.u - a.u) * k, z: a.z + (b.z - a.z) * k });

/** The helpers that turn side-frame numbers into car-frame keys for layout `lay`. */
export function side(lay) {
  const sx = lay.sx, O = sx < 0 ? 'L' : 'R', I = sx < 0 ? 'R' : 'L';
  return {
    O, I,
    yaw: (out) => sx * out,
    /** A bend, twist or look toward the door's side. */
    toward: (v) => sx * v,
    /** Standing: the feet centre on the ground, `drop` below standing height, `back` behind the feet. */
    g: (p, drop = 0, back = 0) => ({ ref: 'ground', x: sx * p.u, z: p.z, drop, back }),
    /** From the seated hip of this door's seat (the far seat for the far door). */
    seat: (du = 0, dy = 0, dz = 0) => ({ ref: 'seat', dx: sx * (du + lay.shift), dy, dz }),
    /** From the driver's own seated hip. */
    own: (du = 0, dy = 0, dz = 0) => ({ ref: 'seat', dx: sx * du, dy, dz }),
    gf: (u, z, lift) => ({ ref: 'ground', x: sx * u, z, lift }),
    bf: (u, y, z, lift) => ({ ref: 'body', x: sx * u, y, z, lift }),
    sf: (du = 0, dz = 0, lift) => ({ ref: 'seat', dx: sx * (du + lay.shift), dz, lift }),
    feet: (o, i) => ({ ...(o ? { [O]: o } : {}), ...(i ? { [I]: i } : {}) }),
    hands: (o, i) => ({ ...(o ? { [O]: o } : {}), ...(i ? { [I]: i } : {}) }),
  };
}
/** The two shoes of a stance centred on `p` facing `out`, 20 cm apart, as side-frame points {O, I}. */
export function stanceOf(lay, p, out, spread = 0.2) {
  // compass yaw = sx * out; the right-hand vector in the car frame is (cos, sin) of it
  const psi = lay.sx * out, rx = Math.cos(psi), rz = Math.sin(psi), h = spread / 2;
  const L = { u: lay.sx * (lay.sx * p.u - rx * h), z: p.z - rz * h }, R = { u: lay.sx * (lay.sx * p.u + rx * h), z: p.z + rz * h };
  return lay.sx < 0 ? { O: L, I: R } : { O: R, I: L };
}

/**
 * Getting out: the door-side hand pushes the door open, the body turns, the outside leg goes
 * over the sill to the ground, then the other, the driver stands up between the door and the
 * body, steps back out of the door's sweep leading the door round by its top, and lets it shut.
 * Ends standing at lay.end, in the standing idle, where the walker takes over.
 */
export function exitKeys(lay) {
  const S = side(lay), A = lay.stand, E = lay.end, sill = lay.sillY, uB = lay.uBody, zs = lay.zs;
  const AF = { O: { u: A.u + 0.015, z: A.z + 0.11 }, I: { u: A.u - 0.02, z: A.z - 0.11 } };
  const EF = stanceOf(lay, E, E.out), P1 = mix(A, E, 0.45);
  const lead = lay.far ? TIMING.slide : 0;
  const k = (t, o) => ({ t: t + lead, ...o });
  const main = [
    k(0, { phase: 'seated', hips: S.seat(), yaw: 0, lean: 0, side: 0, twist: 0, nod: 0, look: 0, seat: 1, exact: lay.far ? 0 : 1, splay: 1,
      feet: S.feet(S.sf(), S.sf()), hands: S.hands(IDLE, IDLE) }),
    k(0.12, { exact: 0, look: S.toward(0.4), hands: S.hands(hand(0.5, 'pushOpen', 0.2)) }),
    // the door-side hand on the door card: it unlatches (EXIT.latch) and pushes the door away
    k(0.24, { phase: 'open-door', side: S.toward(0.08), twist: S.toward(0.14), hands: S.hands(hand(1, 'pushOpen', 0.4)) }),
    k(0.32, { hips: S.seat(0.04), yaw: S.yaw(0.2), hands: S.hands(hand(1, 'pushOpen', 0.2)) }),
    // the door swings on by itself: the hand lets it go before it is out of reach, and the
    // outside leg starts for the opening
    k(0.44, { phase: 'leg-out', hips: S.seat(0.06, 0, -0.01), yaw: S.yaw(0.34), toes: S.yaw(0.4),
      feet: S.feet(S.bf(lay.seatU + 0.2, sill + 0.17, zs - 0.52)), hands: S.hands(hand(0, 'pushOpen', 0)) }),
    // the body turns to the door; the leg lifts over the sill
    k(0.54, { hips: S.seat(0.09, 0, -0.01), yaw: S.yaw(0.5), lean: 0.1, side: 0, twist: S.toward(0.1), toes: S.yaw(0.9),
      feet: S.feet(S.bf(uB - 0.09, sill + 0.18, zs - 0.46)) }),
    k(0.72, { hips: S.seat(0.17, 0.01, -0.02), yaw: S.yaw(1.0), lean: 0.22, twist: 0, seat: 0.9, toes: S.yaw(1.3),
      feet: S.feet(S.gf(AF.O.u, AF.O.z)), hands: S.hands(hand(0.8, 'knee', 0.2), hand(0.6, 'knee', 0.2)) }),
    // the other leg follows it over the sill
    k(0.92, { phase: 'second-leg', hips: S.seat(0.22, 0.02, -0.04), yaw: S.yaw(1.35), lean: 0.42, nod: 0.22, look: 0, seat: 0.75, toes: null,
      feet: S.feet(null, S.bf(uB - 0.07, sill + 0.19, A.z - 0.16)), hands: S.hands(hand(0.7, 'knee', 0.2), hand(1, 'knee', 0.3)) }),
    // both shoes down: lean over them and push up off the thighs (EXIT.weightOff)
    k(1.1, { phase: 'stand', hips: S.g(A, 0.36, 0.48), yaw: S.yaw(1.47), lean: 0.6, nod: 0.28, seat: 0.45, splay: 0.6,
      feet: S.feet(null, S.gf(AF.I.u, AF.I.z)) }),
    k(1.42, { phase: 'step-clear', hips: S.g(A, 0.02), yaw: S.yaw(1.5), lean: 0.08, nod: 0.04, seat: 0, splay: 1,
      hands: S.hands(IDLE, IDLE) }),
    // step back out of the door's sweep, turning to it; the hand on its top leads it round
    k(1.64, { hips: S.g(P1), yaw: S.yaw(1.05), look: S.toward(0.2), feet: S.feet(S.gf(P1.u + 0.07, P1.z + 0.13, 0.07)),
      hands: S.hands(null, hand(1, 'topSlide', 0.4)) }),
    k(1.9, { phase: 'shut-door', hips: S.g(E, 0.03), yaw: S.yaw(0.3), lean: 0.12, feet: S.feet(null, S.gf(EF.I.u, EF.I.z, 0.07)) }),
    // the last push at about 12 degrees; the door swings shut by itself
    k(2.04, { yaw: S.yaw(E.out), look: 0, feet: S.feet(S.gf(EF.O.u, EF.O.z, 0.05)), hands: S.hands(null, hand(1, 'topSlide', 0.2)) }),
    k(2.2, { lean: 0.03, hands: S.hands(null, hand(0, 'topSlide', 0)) }),
    k(TIMING.exit, { phase: 'walk', hips: S.g(E), yaw: S.yaw(E.out), lean: 0, feet: S.feet(STAND, STAND), hands: S.hands(IDLE, IDLE) }),
  ];
  const slide = !lay.far ? [] : [
    { t: 0, phase: 'slide', hips: S.own(), yaw: 0, lean: 0, side: 0, twist: 0, nod: 0, look: 0, seat: 1, exact: 1, splay: 1,
      feet: S.feet({ ref: 'seat', dx: 0, dz: 0 }, { ref: 'seat', dx: 0, dz: 0 }), hands: S.hands(IDLE, IDLE) },
    { t: 0.12, exact: 0, look: S.toward(0.4), hands: S.hands(hand(1, 'knee', 0.2), hand(1, 'knee', 0.2)) },
    { t: 0.26, hips: S.own(lay.shift / 2, 0.06), lean: 0.12, feet: S.feet(S.sf(-lay.shift * 0.35, 0.03, 0.04), S.sf(-lay.shift * 0.6, 0.03, 0.04)) },
    // (the main keys follow: their first one has both hands idle again)
  ];
  return fill([...slide, ...main]);
}

/**
 * Getting in from `start` ({u, z, out}: where the walker stands, near lay.end): the car-side
 * hand pulls the door open by its rear edge, the driver walks into the gap, turns the back to
 * the seat and sits, takes the legs in one at a time and pulls the door shut by its armrest.
 * Ends in the occupants' exact seated pose, hands on the wheel.
 */
export function enterKeys(lay, start = lay.end) {
  const S = side(lay), A = lay.stand, sill = lay.sillY, uB = lay.uBody, zs = lay.zs;
  const B = { u: start.u, z: start.z }, out0 = start.out ?? lay.end.out;
  const AF = { O: { u: A.u + 0.015, z: A.z + 0.11 }, I: { u: A.u - 0.02, z: A.z - 0.11 } };
  const P1 = mix(B, A, 0.5);
  const main = [
    { t: 0, phase: 'reach-door', hips: S.g(B), yaw: S.yaw(out0), lean: 0, side: 0, twist: 0, nod: 0, look: 0, seat: 0, exact: 0, splay: 1,
      feet: S.feet(STAND, STAND), hands: S.hands(IDLE, IDLE) },
    // the car-side hand takes the door's rear edge; the door does not move before ENTER.latch
    { t: 0.28, hips: S.g(B, 0.03, 0.02), lean: 0.14, nod: 0.1, twist: S.toward(-0.12), look: S.toward(-0.2), hands: S.hands(null, hand(1, 'pullOpen', 0.7)) },
    { t: 0.34, phase: 'open-door', hands: S.hands(null, hand(1, 'pullOpen', 0.6)) },
    // (a pull, then the door swings on by itself: the hand lets go before it is out of reach)
    { t: 0.46, hands: S.hands(null, hand(0, 'pullOpen', 0)) },
    { t: 0.54, phase: 'step-in', hips: S.g(B), lean: 0.04, twist: 0, nod: 0, look: 0 },
    // into the gap between the door and the body, turning the back to the seat
    { t: 0.74, hips: S.g(P1), yaw: S.yaw(0.1), feet: S.feet(null, S.gf(P1.u - 0.09, P1.z - 0.1, 0.07)), hands: S.hands(null, hand(0.25, 'top', 0.2)) },
    { t: 0.94, hips: S.g(mix(B, A, 0.86)), yaw: S.yaw(0.9), feet: S.feet(S.gf(AF.O.u, AF.O.z, 0.07)), hands: S.hands(null, hand(0.7, 'top', 0.3)) },
    { t: 1.1, phase: 'sit', hips: S.g(A, 0.03), yaw: S.yaw(1.45), lean: 0.1, feet: S.feet(null, S.gf(AF.I.u, AF.I.z, 0.05)),
      hands: S.hands(null, hand(0.9, 'top', 0.4)) },
    // sit back onto the seat's edge (ENTER.weightOn); the hand on the door's top brings it part way
    { t: 1.32, hips: S.g(A, 0.36, 0.48), yaw: S.yaw(1.47), lean: 0.58, nod: 0.25, seat: 0.45, splay: 0.6,
      hands: S.hands(hand(0.9, 'knee', 0.2), hand(1, 'top', 0.4)) },
    // the inside leg comes in over the sill first
    { t: 1.46, phase: 'leg-in', hips: S.seat(0.22, 0.02, -0.04), yaw: S.yaw(1.35), lean: 0.4, nod: 0.2, seat: 0.75, splay: 1,
      feet: S.feet(null, S.bf(uB - 0.07, sill + 0.19, A.z - 0.16)), hands: S.hands(null, hand(0.8, 'top', 0.3)) },
    { t: 1.6, hips: S.seat(0.17, 0.01, -0.02), yaw: S.yaw(1.0), lean: 0.22, nod: 0.1, seat: 0.9, toes: S.yaw(1.3),
      feet: S.feet(null, S.sf()), hands: S.hands(IDLE, IDLE) },
    // then the outside leg; the door-side hand takes the armrest
    { t: 1.76, phase: 'second-leg', hips: S.seat(0.09, 0, -0.01), yaw: S.yaw(0.5), lean: 0.1, nod: 0, toes: S.yaw(0.9), side: S.toward(0.12),
      feet: S.feet(S.bf(uB - 0.09, sill + 0.18, zs - 0.46)), hands: S.hands(hand(0.8, 'pullShut', 0.5)) },
    { t: 1.92, phase: 'shut-door', hips: S.seat(0.03), yaw: S.yaw(0.12), lean: 0.04, seat: 1, toes: null, side: S.toward(0.16), look: S.toward(0.3),
      feet: S.feet(S.sf()), hands: S.hands(hand(1, 'pullShut', 0.7)) },
    { t: 2.02, side: S.toward(0.1), hands: S.hands(hand(1, 'pullShut', 0.6)) },
    { t: 2.2, side: 0, look: 0, hands: S.hands(hand(0, 'pullShut', 0)) },
    { t: TIMING.enter, phase: 'drive', hips: S.seat(), yaw: 0, lean: 0, exact: lay.far ? 0 : 1, hands: S.hands(IDLE, IDLE) },
  ];
  const T = TIMING.enter;
  const slide = !lay.far ? [] : [
    { t: T + 0.2, phase: 'slide', hips: S.own(lay.shift / 2, 0.06), lean: 0.12, look: S.toward(-0.3),
      feet: S.feet(S.sf(-lay.shift * 0.6, 0.03, 0.04), S.sf(-lay.shift * 0.35, 0.03, 0.04)) },
    { t: T + TIMING.slide, phase: 'drive', hips: S.own(), lean: 0, look: 0, exact: 1,
      feet: S.feet({ ref: 'seat', dx: 0, dz: 0 }, { ref: 'seat', dx: 0, dz: 0 }) },
  ];
  return fill([...main, ...slide]);
}

/** The keys of a plan: kind 'exit' | 'enter', lay a layout, start the walker's stance for 'enter'. */
export function keysOf(kind, lay, start) {
  return kind === 'exit' ? exitKeys(lay) : enterKeys(lay, start);
}

// ---------------------------------------------------------------- grips on the door
/**
 * A grip on the door at `fraction` of its open angle, in the car frame: {p, x, y} (the palm's
 * centre, the hand's direction wrist to knuckles, and the palm's normal), as plain arrays.
 * - pushOpen / pullShut: the door card's armrest, from the seat (the palm on its inner face).
 * - top: the door's top edge near the hinge, from inside its swing (a steadying hand).
 * - topSlide: the same hand sliding back along the top as the door closes and the driver backs
 *   away: it stays within an arm of the driver and ends at the rear corner.
 * - pullOpen: the rear edge at belt height, from outside, the fingers round it.
 * - topEnd: the top edge at the rear corner (the fare, who is already past the door).
 * - cushion: the seat beside the hip, not on the door (needs lay.seatY).
 * - handle: the outer skin near the rear edge, from outside (the fare: boarding/door-move.mjs).
 */
export function gripAt(lay, name, fraction) {
  if (name === 'cushion') return { p: [lay.sx * (lay.seatU + 0.07), lay.seatY - 0.065, lay.zs - 0.1], x: [-0.75 * lay.sx, 0, -0.66], y: [0, -1, 0] };
  const sx = lay.sx, L = lay.length, top = lay.beltY - lay.hinge[1], inner = -sx * (lay.thickness + 0.016);
  let p, x, y;
  if (name === 'pushOpen' || name === 'pullShut') { p = [inner, top * 0.5, L * (name === 'pushOpen' ? 0.56 : 0.34)]; x = [0, 0.3, -0.954]; y = [sx, 0, 0]; }
  else if (name === 'top') { p = [-sx * 0.07, top + 0.012, L * 0.45]; x = [sx, 0, 0]; y = [0, -1, 0]; }
  else if (name === 'topSlide') { p = [-sx * 0.07, top + 0.012, L * (0.45 + 0.52 * smooth((1 - fraction / (lay.swing || 1)) / 0.6))]; x = [sx * 0.8, 0, -0.6]; y = [0, -1, 0]; }
  else if (name === 'topEnd') { p = [-sx * 0.07, top + 0.012, L * 0.95]; x = [sx * 0.8, 0, -0.6]; y = [0, -1, 0]; }
  else if (name === 'pullOpen') { p = [-sx * 0.05, top - 0.1, L + 0.005]; x = [-sx, 0, 0]; y = [0, 0, -1]; }
  else if (name === 'handle') { p = [sx * 0.02, top * 0.88, L * 0.8]; x = [0, -0.1, -0.995]; y = [-sx, 0, 0]; }
  else return null;
  // A hand that sets the door going follows it for the first part of its swing only, then stays
  // where it let go: the door swings on faster than an arm should.
  const led = name === 'pushOpen' ? Math.min(fraction, 0.2) : name === 'pullOpen' ? Math.min(fraction, 0.24) : name === 'handle' ? Math.min(fraction, 0.16) : fraction;
  const a = Math.sign(sx) * lay.angle * led, c = Math.cos(a), s = Math.sin(a);
  // three.js rotation.y: (x, z) -> (x cos + z sin, -x sin + z cos)
  const turn = (v) => [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
  const q = turn(p);
  return { p: [lay.hinge[0] + q[0], lay.hinge[1] + q[1], lay.hinge[2] + q[2]], x: turn(x), y: turn(y) };
}

// ---------------------------------------------------------------- sampling
/** The flat ground under the car: a ground-frame point is the same point of the car frame. */
export const FLAT = (x, h, z) => [x, h, z];

/**
 * The hips of key `k` for body `m`, as [x, y, z]. `m` (the driver's own measures, car frame):
 * {hipH, ankleH, hipXZ: [x, z] (the standing hips from the feet centre, facing -z), standFeet:
 * {L: [x, y, z], R} (the standing ankles from the feet centre), seatHip: [x, y, z], seatFeet:
 * {L: [x, y, z], R}}. `ground(x, h, z)` turns a ground-frame point (car x, height over the
 * ground, car z) into the frame the pose is solved in.
 */
export function hipsOf(k, m, ground = FLAT) {
  const h = k.hips;
  if (h.ref === 'ground') {
    const c = Math.cos(k.yaw), s = Math.sin(k.yaw), hx = m.hipXZ[0], hz = m.hipXZ[1] + (h.back ?? 0);
    return ground(h.x + c * hx - s * hz, m.hipH - (h.drop ?? 0), h.z + s * hx + c * hz);
  }
  if (h.ref === 'seat') return [m.seatHip[0] + (h.dx ?? 0), m.seatHip[1] + (h.dy ?? 0), m.seatHip[2] + (h.dz ?? 0)];
  return [h.x, h.y, h.z];
}
/** The ankle of foot `s` ('L' | 'R') of key `k`. */
export function footOf(k, s, m, ground = FLAT) {
  const f = k.feet[s];
  if (f.ref === 'ground') return ground(f.x, m.ankleH, f.z);
  if (f.ref === 'stand') {
    // (at: the shoes stay where the body stood, while the hips move)
    const from = f.at ?? { x: k.hips.x, z: k.hips.z, yaw: k.yaw }, c = Math.cos(from.yaw), sn = Math.sin(from.yaw), a = m.standFeet[s];
    return ground(from.x + c * a[0] - sn * a[2], a[1], from.z + sn * a[0] + c * a[2]);
  }
  if (f.ref === 'seat') return [m.seatFeet[s][0] + (f.dx ?? 0), m.seatFeet[s][1], m.seatFeet[s][2] + (f.dz ?? 0)];
  return [f.x, f.y, f.z];
}

/**
 * The targets at time t: {hips: [x, y, z], yaw, lean, side, twist, nod, look, seat, exact, splay,
 * phase, feet: {L: {ankle: [x, y, z], yaw, planted}, R}, hands: {L: {w, curl, at, to, blend}, R}}.
 * A hand's grip is `at`, moving to `to` by `blend` (0 to 1) inside a segment that changes grip.
 */
export function sample(keys, t, m, ground = FLAT) {
  const seg = segment(keys, t), n = keys.length;
  const cubic = (vs) => [0, 1, 2].map((c) => monotone(keys, vs.map((v) => v[c]), seg.i, seg.s));
  const out = { phase: keys[seg.i].phase, hips: cubic(keys.map((k) => hipsOf(k, m, ground))), feet: {}, hands: {} };
  for (const c of ['yaw', 'lean', 'side', 'twist', 'nod', 'look', 'seat', 'exact', 'splay']) out[c] = scalar(keys, c, t, seg);
  const k0 = keys[seg.i], k1 = keys[Math.min(n - 1, seg.i + 1)], toes = toesAt(keys, t, seg);
  for (const s of ['L', 'R']) {
    const at = keys.map((k) => footOf(k, s, m, ground)), ankle = cubic(at);
    // a step arcs over the ground (or the sill) between its keys
    const a0 = at[seg.i], a1 = at[Math.min(n - 1, seg.i + 1)];
    const lift = k1.feet[s].lift ?? 0, moving = Math.hypot(a1[0] - a0[0], a1[1] - a0[1], a1[2] - a0[2]) > 1e-6 && seg.s > 0 && seg.s < 1;
    if (lift > 0 && moving) ankle[1] += lift * Math.sin(Math.PI * seg.s);
    out.feet[s] = { ankle, yaw: toes, planted: !moving && k0.feet[s].ref !== 'body' && k0.feet[s].ref !== 'seat' };
    const a = k0.hands[s], b = k1.hands[s];
    out.hands[s] = {
      w: monotone(keys, keys.map((k) => k.hands[s].w), seg.i, seg.s),
      curl: monotone(keys, keys.map((k) => k.hands[s].curl), seg.i, seg.s),
      // an idle hand starts its reach for the next key's grip; a hand letting go keeps its own
      at: (a.w > 0 ? a.at ?? b.at : b.at ?? a.at) ?? null,
      to: a.w > 0 && b.w > 0 && a.at && b.at && a.at !== b.at ? b.at : null,
      blend: smooth(seg.s),
    };
  }
  return out;
}
