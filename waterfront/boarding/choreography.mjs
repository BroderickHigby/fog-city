// The boarding and alighting choreography: keyed targets for the rider's hips, feet, hands, spine
// and head, in the cab frame (see script.mjs). Pure data and interpolation; pose.mjs turns a sample
// into bone rotations on the Rocketbox skeleton. No three.js, DOM, clock or Math.random.
//
// A key lists only what changes; every other channel holds the previous key's value. Each scalar
// channel is a monotone cubic through its keys (it eases where a channel starts or stops and never
// overshoots), so a motion that runs through several keys does not stop at each one.
//
// Channels:
// - hips: the hip-joint centre. {ref:'ground', x, z, drop, back}: standing, (x, z) is the feet
//   centre on the ground (the walker's position), drop how far the hips sink from the character's
//   own standing height and back how far they sit behind the feet (a counterweight to a lean). {ref:'seat', dx, dy, dz}: from the occupants' seated hip (each character's
//   own). {ref:'body', x, y, z}: absolute, cab frame.
// - yaw: the body's facing, relative to the cab (compass: 0 forward, +PI/2 the curb side).
// - lean: forward bend of the spine (rad); side: bend to the right; twist: the chest turned right.
// - nod: the head and neck bent forward (a duck); look: the head turned right.
// - seat: the base pose, 0 the character's standing idle, 1 the occupants' seated pose.
// - toes: the shoes' facing (like yaw), or null to follow the body (the default).
// - splay: how far the knees turn out (1 apart, 0 together, below 0 toward the rear: the knees
//   stay behind the open door while the legs swing in).
// - exact: the weight of the occupants' exact seated pose over everything (1 = seated, no IK).
// - feet L/R: {ref:'ground', x, z} on the ground; {ref:'body', x, y, z} the ankle in the cab;
//   {ref:'seat', dx, dz} from the seated ankle; {ref:'stand'} the standing idle's own foot at the
//   hips' feet centre. `lift` (m) arcs the step that arrives at the key.
// - hands L/R: {w, at, curl}: w the weight of the reach (0 = the base pose's arm), at a grip of
//   script.mjs GRIPS (on the door, moving with it) or 'seatEdge'; curl closes the fingers.
import { BOARD, ALIGHT, VAULT, VAULT_OUT } from './script.mjs';

const H = Math.PI / 2;

/** The walker's stance and the facing at the handle (script.mjs BOARD). */
const S = { x: BOARD.stance[0], z: BOARD.stance[2] };
/** Where the rider steps back to, clear of the open door's sweep (1.2 m from the hinge). */
const S2 = { x: 1.55, z: 1.38 };
/** Between the body side and the open door (cab.glb door_RR extras.boardPoint), facing the curb. */
const W = { x: 1.185, z: 0.957 };
/** The alighting rider's last stance (script.mjs ALIGHT.exit), behind the open door's sweep. */
const C = { x: ALIGHT.exit[0], z: ALIGHT.exit[2] };

const g = (x, z, drop = 0, back = 0) => ({ ref: 'ground', x, z, drop, back });
const seat = (dx = 0, dy = 0, dz = 0) => ({ ref: 'seat', dx, dy, dz });
const gf = (x, z, lift) => ({ ref: 'ground', x, z, lift });
const bf = (x, y, z, lift) => ({ ref: 'body', x, y, z, lift });
const sf = (dx = 0, dz = 0, lift) => ({ ref: 'seat', dx, dz, lift });
const STAND = { ref: 'stand' };
const hand = (w, at = null, curl = 0) => ({ w, at, curl });
const IDLE = hand(0);

/** Feet at a stance centred on (x, z), facing yaw, `spread` apart; `ahead` moves the right foot forward. */
function stance(x, z, yaw, spread = 0.2, ahead = 0) {
  const dx = Math.sin(yaw), dz = -Math.cos(yaw), rx = Math.cos(yaw), rz = Math.sin(yaw);
  return {
    L: gf(x - rx * spread / 2, z - rz * spread / 2),
    R: gf(x + rx * spread / 2 + dx * ahead, z + rz * spread / 2 + dz * ahead),
  };
}

// The sitting rider faces the curb and a little rearward (FACE_OUT): the open door's front
// third stands out from the hinge across the front of the opening, so the hips sit on the
// cushion's edge toward its middle (z 0.66) and the feet stay behind the door's card.
const FACE_OUT = 1.92;
const SIT_FEET = { L: gf(1.26, 0.775), R: gf(1.2, 0.945) };
// The legs come in behind the door: the hips scoot back across the cushion first (so the knees
// stay inside the opening), then the shoes lift over the sill (y 0.27) between z 0.6 and 0.9,
// and reach forward to the mats inside. Ankle points in the cab, by facing.
const SWING = [
  // [yaw, hips (seat dx, dy, dz), left ankle, right ankle, toes (the shoes' facing)]
  [1.6, [0.14, 0.02, -0.08], [1.09, 0.41, 0.79], [1.20, 0.26, 0.945], 1.3],
  [1.2, [0.13, 0.015, -0.06], [0.92, 0.47, 0.68], [1.065, 0.43, 0.875], 0.5],
  // over the sill, the shoes go forward between the cushion's end and the door's front, then in
  [0.6, [0.12, 0.01, -0.06], [0.80, 0.45, 0.44], [0.85, 0.50, 0.60], -0.1],
];
const swingKey = (t, [yaw, h, l, r, toes], extra = {}) => ({ t, yaw, toes, hips: seat(...h), feet: { L: bf(...l), R: bf(...r) }, ...extra });

/** Boarding keys (BOARD.duration). */
export const BOARD_KEYS = Object.freeze([
  { t: 0, phase: 'settle', hips: g(S.x, S.z), yaw: BOARD.heading, lean: 0, side: 0, twist: 0, nod: 0, look: 0,
    seat: 0, exact: 0, splay: 1, feet: { L: STAND, R: STAND }, hands: { L: IDLE, R: IDLE } },
  { t: 0.3, feet: stance(S.x, S.z, BOARD.heading, 0.26, -0.02) },
  // reach the handle: knees bent, a lean over it, the eyes on it; the door is still shut
  { t: 1.0, phase: 'grip', hips: g(S.x, S.z, 0.17, 0.06), lean: 0.3, twist: -0.25, nod: 0.36, look: 0.12,
    hands: { L: IDLE, R: hand(1, 'handle', 0) } },
  { t: 1.15, phase: 'pull', hands: { L: IDLE, R: hand(1, 'handle', 1) } },
  // the pull cracks it open 12 degrees and the rider gives way to it, then lets it swing on
  { t: 1.55, phase: 'swing', hips: g(S.x + 0.07, S.z + 0.03, 0.16, 0.07), lean: 0.28, twist: -0.2, nod: 0.3,
    hands: { L: IDLE, R: hand(1, 'handle', 1) } },
  // the right foot (nearest the door's swing) steps back first, then the left; the eyes on the door
  { t: 1.85, hips: g(S.x + 0.13, S.z + 0.07, 0.08, 0.04), lean: 0.22, twist: 0, nod: 0.12, look: 0.25,
    feet: { R: gf(1.5, 1.13, 0.07) }, hands: { L: IDLE, R: hand(0, 'handle', 0.2) } },
  { t: 2.1, hips: g(1.5, 1.22, 0.02), yaw: -1.2, lean: 0.1, nod: 0.05, hands: { L: IDLE, R: IDLE } },
  { t: 2.35, phase: 'step-in', hips: g(S2.x, S2.z), yaw: -0.9, lean: 0, look: 0.15, feet: { L: gf(S2.x - 0.12, S2.z + 0.08, 0.07) } },
  { t: 2.55, feet: { R: gf(S2.x + 0.1, S2.z - 0.1, 0.05) } },
  // round the open door's rear edge into the gap between the body and the door, turning to the curb
  { t: 2.95, hips: g(1.33, 1.19), yaw: -0.4, feet: { L: gf(1.27, 1.17, 0.09) }, look: -0.1 },
  { t: 3.25, hips: g(1.24, 1.03), yaw: 0.5, feet: { R: gf(1.3, 1.04, 0.08) } },
  { t: 3.55, hips: g(W.x, W.z), yaw: 1.45, feet: { L: { ...SIT_FEET.L, lift: 0.06 } }, look: 0 },
  { t: 3.8, phase: 'sit', yaw: FACE_OUT, feet: { R: { ...SIT_FEET.R, lift: 0.06 } }, lean: 0, nod: 0, splay: 0.5 },
  // sit: knees bend, the head ducks under the roof rail, a hand behind on the cushion and one on
  // the knee, the hips reach back onto the cushion's edge
  { t: 4.02, hips: g(1.17, 0.92, 0.11, 0.035), lean: 0.29, nod: 0.22, hands: { L: hand(0.42, 'seatEdge', 0), R: hand(0.25, 'knee', 0.15) } },
  { t: 4.25, hips: g(1.15, 0.89, 0.27, 0.04), lean: 0.62, nod: 0.5, seat: 0.2, splay: 0,
    hands: { L: hand(0.83, 'seatEdge', 0), R: hand(0.6, 'knee', 0.3) } },
  // the hips pass the opening's rear edge (z 0.92 below the belt) forward of it, then sit
  { t: 4.5, hips: seat(0.47, 0.16, -0.01), lean: 0.55 },
  { t: 4.75, phase: 'swing-in', hips: seat(0.27, 0.02, -0.12), lean: 0.5, nod: 0.6, seat: 0.4, splay: 0,
    hands: { L: hand(1, 'seatEdge', 0.2), R: hand(1, 'knee', 0.4) } },
  // scoot back, then the pivot: the knees fold, the shoes cross the sill behind the door, then the mats
  swingKey(5.05, SWING[0], { lean: 0.38, nod: 0.55, seat: 0.5, splay: -0.6 }),
  swingKey(5.35, SWING[1], { lean: 0.26, nod: 0.45, seat: 0.55, hands: { L: hand(1, 'seatEdge', 0.2), R: hand(0.6, 'knee', 0.3) } }),
  swingKey(5.65, SWING[2], { lean: 0.16, nod: 0.32, seat: 0.65, hands: { L: hand(0.4, 'seatEdge', 0), R: hand(0, 'knee', 0) } }),
  { t: 6.0, phase: 'slide', hips: seat(0.1, 0, -0.03), yaw: 0.08, toes: null, lean: 0.05, nod: 0.1, seat: 0.8, splay: 1,
    feet: { L: sf(0.1, 0.03, 0.05), R: sf(0.12, 0.03, 0.05) }, hands: { L: IDLE, R: IDLE } },
  { t: 6.3, phase: 'close', hips: seat(0.08), yaw: 0, lean: 0, nod: 0.05, seat: 0.85, feet: { L: sf(0.08), R: sf(0.08) }, look: 0.35 },
  // the right hand takes the open door's armrest and pulls it round, lets go and comes away
  { t: 6.7, side: 0.2, twist: 0.18, lean: 0.12, hands: { L: IDLE, R: hand(1, 'armrest', 0.8) } },
  { t: 7.13, phase: 'settle-seat', side: 0.06, twist: 0.06, lean: 0.03, hands: { L: IDLE, R: hand(1, 'armrest', 0.8) } },
  { t: 7.36, side: 0, twist: 0, lean: 0, look: 0.1, hands: { L: IDLE, R: hand(0, 'armrest', 0) }, seat: 0.95 },
  { t: BOARD.duration, hips: seat(0), look: 0, nod: 0, seat: 1, exact: 1, feet: { L: sf(0), R: sf(0) } },
]);

/** Alighting keys (ALIGHT.duration): the same path out, by the inside lever, and the door shut by its rear edge. */
export const ALIGHT_KEYS = Object.freeze([
  { t: 0, phase: 'reach-lever', hips: seat(0), yaw: 0, lean: 0, side: 0, twist: 0, nod: 0, look: 0,
    seat: 1, exact: 1, splay: 1, feet: { L: sf(0), R: sf(0) }, hands: { L: IDLE, R: IDLE } },
  { t: 0.3, exact: 0, look: 0.45 },
  { t: 0.6, phase: 'unlatch', hips: seat(0.07), side: 0.12, twist: 0.14, lean: 0.12, feet: { L: sf(0.06), R: sf(0.06) },
    hands: { L: IDLE, R: hand(1, 'lever', 0.6) } },
  { t: 0.75, phase: 'push', hands: { L: IDLE, R: hand(1, 'lever', 1) } },
  { t: 1.0, hands: { L: IDLE, R: hand(1, 'armrest', 0.6) } },
  { t: 1.3, side: 0.18, hands: { L: IDLE, R: hand(1, 'armrest', 0.6) } },
  { t: 1.35, phase: 'slide' },
  { t: 1.75, side: 0, twist: 0, hands: { L: IDLE, R: hand(0, 'armrest', 0) }, seat: 0.9 },
  { t: 1.95, phase: 'swing-out', hips: seat(0.1, 0, -0.03), yaw: 0.08, toes: null, lean: 0.05, nod: 0.15, seat: 0.8, look: 0.05, splay: 1,
    feet: { L: sf(0.1, 0.03), R: sf(0.12, 0.03) }, hands: { L: hand(0.4, 'seatEdge', 0), R: IDLE } },
  swingKey(2.15, SWING[2], { lean: 0.16, nod: 0.32, seat: 0.65, hands: { L: hand(1, 'seatEdge', 0.2), R: hand(0.6, 'knee', 0.3) } }),
  swingKey(2.45, SWING[1], { lean: 0.26, nod: 0.45, seat: 0.55 }),
  swingKey(2.75, SWING[0], { lean: 0.38, nod: 0.55, seat: 0.5, splay: -0.6, hands: { L: hand(1, 'seatEdge', 0.2), R: hand(1, 'knee', 0.4) } }),
  { t: 3.05, phase: 'stand', hips: seat(0.27, 0.02, -0.12), yaw: FACE_OUT, toes: null, lean: 0.6, nod: 0.55, seat: 0.4, splay: 0,
    feet: { L: { ...SIT_FEET.L, lift: 0.08 }, R: { ...SIT_FEET.R, lift: 0.08 } } },
  // stand up: lean over the feet, push off the cushion and the knee, the head ducked under the rail
  { t: 3.35, hips: seat(0.47, 0.16, -0.01), lean: 0.58 },
  { t: 3.6, hips: g(1.15, 0.89, 0.27, 0.04), lean: 0.65, nod: 0.5, seat: 0.2, splay: 0,
    hands: { L: hand(0.83, 'seatEdge', 0), R: hand(0.6, 'knee', 0.3) } },
  { t: 3.85, hands: { L: hand(0.15, 'seatEdge', 0), R: hand(0.3, 'knee', 0.1) } },
  { t: 4.15, phase: 'step-out', hips: g(W.x + 0.03, W.z + 0.06), lean: 0.05, nod: 0.05, seat: 0, splay: 1, hands: { L: IDLE, R: IDLE } },
  // straight out of the gap, past the open door's rear edge, then a turn back to face it
  { t: 4.45, hips: g(1.42, 1.02), yaw: 1.75, feet: { R: gf(1.46, 1.1, 0.08) }, look: -0.1 },
  { t: 4.75, hips: g(1.65, 1.06), yaw: 1.2, feet: { L: gf(1.7, 0.96, 0.09) } },
  { t: 5.05, phase: 'reach-door', hips: g(C.x, C.z), yaw: -0.62, feet: stance(C.x, C.z, -0.62, 0.24), look: 0 },
  { t: 5.4, phase: 'close', hips: g(C.x, C.z, 0.06, 0.03), lean: 0.3, twist: 0.15, nod: 0.2,
    hands: { L: hand(1, 'edge', 0.9), R: IDLE } },
  // pull the door round by its rear edge to 45 degrees, turning with it, and let it swing shut
  { t: 5.95, hips: g(C.x - 0.03, C.z + 0.03, 0.04), yaw: -0.85, lean: 0.25, twist: 0.05, nod: 0.15,
    hands: { L: hand(1, 'edge', 0.9), R: IDLE } },
  { t: 6.2, phase: 'turn', lean: 0.05, twist: 0, nod: 0, look: 0.2, hands: { L: hand(0, 'edge', 0), R: IDLE } },
  { t: 6.5, hips: g(C.x, C.z), yaw: 0.6, feet: { R: gf(C.x + 0.1, C.z + 0.02, 0.06) }, look: 0 },
  { t: ALIGHT.duration, hips: g(C.x, C.z), yaw: ALIGHT.heading, lean: 0, feet: { L: STAND, R: STAND } },
]);

// ---------------------------------------------------------------- filling and sampling
const CHANNELS = ['hips', 'yaw', 'lean', 'side', 'twist', 'nod', 'look', 'seat', 'exact', 'splay'];
/** Keys with every channel filled in from the previous key (and each foot and hand separately). */
export function fill(keys) {
  const out = [];
  let prev = null;
  for (const k of keys) {
    const f = { t: k.t, phase: k.phase ?? prev?.phase };
    for (const c of CHANNELS) f[c] = k[c] ?? prev?.[c];
    f.toes = k.toes !== undefined ? k.toes : prev?.toes ?? null;
    f.feet = { L: k.feet?.L ?? prev?.feet.L, R: k.feet?.R ?? prev?.feet.R };
    f.hands = { L: k.hands?.L ?? prev?.hands.L, R: k.hands?.R ?? prev?.hands.R };
    // A foot's lift belongs to the step arriving at its key only.
    for (const s of ['L', 'R']) if (!k.feet?.[s] && f.feet[s]?.lift) f.feet[s] = { ...f.feet[s], lift: 0 };
    out.push(f);
    prev = f;
  }
  for (let i = 1; i < out.length; i++) if (!(out[i].t > out[i - 1].t)) throw Error('keys out of order at ' + out[i].t);
  return Object.freeze(out);
}
// The open taxi has a 94 cm belt. Lift each shoe outside the door before it
// crosses the belt, then let the seat absorb the landing as the torso unwinds.
const vaultHip = (x, y, z) => ({ ref: 'body', x, y, z });
// The last stride ends with the outer shoe behind the left. Hold that placement
// through the dip, then pivot the outer heel around its toe to finish the push.
const vaultPlant = stance(1.30, 1.01, BOARD.heading, .24, -.10);
const VAULT_KEYS = [
  BOARD_KEYS[0],
  { t: .26, phase: 'plant-hand', hips: g(1.30, 1.02, .07), feet: vaultPlant,
    lean: .22, twist: .12, nod: .14, look: .19, hands: { R: hand(.76, 'belt', .16) } },
  { t: .48, phase: 'load', hips: g(1.28, 1.01, .23, .045), lean: .46, side: .13,
    twist: .19, nod: .22, hands: { R: hand(1, 'belt', .34) } },
  { t: .64, phase: 'push-off', hips: g(1.22, .96, .105), yaw: -1.12, toes: BOARD.heading,
    lean: .64, side: .20, twist: .24, nod: .14,
    feet: { L: bf(1.31, .56, .79), R: { ...vaultPlant.R, toeDown: .48 } },
    hands: { L: hand(.32, 'counterbalance') } },
  { t: .82, hips: vaultHip(1.13, 1.28, .90), yaw: -.78, toes: -.65, seat: .19, lean: .60,
    feet: { L: bf(1.25, 1.18, .54), R: { ...bf(1.38, .51, .90), toeDown: .34 } },
    hands: { R: hand(.86, 'belt', .25), L: hand(.65, 'counterbalance') } },
  { t: .98, phase: 'clear-door', hips: vaultHip(.98, 1.43, .84), yaw: -.45, toes: -.23,
    seat: .37, lean: .52, side: .24, twist: .16, nod: .08,
    feet: { L: bf(.91, 1.22, .41), R: bf(1.19, 1.12, .70) },
    hands: { R: hand(.48, 'belt', .12), L: hand(.86, 'counterbalance') } },
  { t: 1.12, hips: vaultHip(.80, 1.47, .80), yaw: -.22, toes: -.11,
    lean: .37, side: .18, seat: .49, twist: .10, look: .05,
    feet: { L: bf(.68, 1.02, .35), R: bf(1.03, 1.18, .60) },
    hands: { R: IDLE, L: hand(.82, 'counterbalance') } },
  { t: 1.28, hips: vaultHip(.64, 1.36, .79), yaw: -.06, toes: 0, seat: .61,
    lean: .26, side: .10, twist: .04,
    feet: { L: bf(.46, .76, .32), R: bf(.74, 1.14, .48) },
    hands: { L: hand(.53, 'counterbalance') } },
  { t: 1.47, phase: 'land', hips: seat(.08, .43, .03), yaw: 0, toes: null,
    seat: .72, lean: .24, side: .06, twist: 0,
    feet: { L: sf(.015, .035), R: bf(.60, .68, .40) }, hands: { L: IDLE } },
  { t: 1.70, phase: 'seat-contact', hips: seat(.025, .015, .02), seat: .85,
    lean: .39, nod: .24, feet: { R: sf(.025, .035) } },
  { t: 1.80, phase: 'absorb', hips: seat(.018, -.045, .008), seat: .89,
    lean: .46, nod: .27, side: .035 },
  { t: 2.04, phase: 'settle-seat', hips: seat(.004, .012, -.006), seat: .95,
    lean: .16, nod: .10, side: 0, look: 0, feet: { L: sf(), R: sf() } },
  { t: VAULT.duration, hips: seat(), seat: 1, exact: 1, lean: 0, nod: 0 },
];
// The outside foot lands first. The knees absorb the drop while that sole stays
// planted, then the other foot steps out into the promenade walker's stance.
const VAULT_OUT_KEYS = [
  { ...ALIGHT_KEYS[0], phase: 'seated' },
  { t:.24, phase:'brace', exact:0, hips:seat(.04,.015), lean:.32, side:.14, twist:.22, look:.5,
    hands:{ R:hand(.85,'belt',.25), L:hand(.65,'seatEdge',.15) } },
  { t:.48, phase:'push-off', hips:vaultHip(.57,.92,.77), yaw:.24, seat:.7, lean:.46, side:.16,
    feet:{ L:bf(.37,.43,.34), R:bf(.57,.56,.45) }, hands:{ R:hand(1,'belt',.25), L:IDLE } },
  { t:.68, hips:vaultHip(.72,1.36,.79), yaw:.68, seat:.44, twist:.37, lean:.55, hands:{ L:hand(.8,'counterbalance') },
    feet:{ L:bf(.57,.89,.48), R:bf(.79,1.13,.62) } },
  { t:.84, phase:'clear-door', hips:vaultHip(1.01,1.48,.79), yaw:1.08, seat:.32, side:.26, lean:.47,
    feet:{ L:bf(.81,1.17,.63), R:bf(1.18,1.2,.77) }, hands:{ R:hand(.76,'belt',.12), L:hand(1,'counterbalance') } },
  { t:1.00, hips:vaultHip(1.30,1.40,.84), yaw:1.38, lean:.16, seat:.18, twist:.12,
    feet:{ L:bf(1.15,1.16,.80), R:bf(1.53,.88,1.00) }, hands:{ R:IDLE } },
  { t:1.20, phase:'land', hips:g(1.63,.98,.03), yaw:ALIGHT.heading, seat:0, lean:.20, side:0, twist:0, look:.12,
    feet:{ L:bf(1.38,.45,.82), R:gf(1.77,1.12) } },
  { t:1.35, phase:'absorb', hips:g(1.71,1.01,.20), nod:.19, lean:.33, hands:{ L:IDLE }, feet:{ L:gf(1.56,.91) } },
  { t:1.60, hips:g(1.82,C.z,.055), nod:.06, lean:.13, feet:{ L:gf(C.x,.94,.06) } },
  { t:VAULT_OUT.duration, phase:'walk-away', hips:g(C.x,C.z), yaw:ALIGHT.heading, lean:0, nod:0, look:0,
    feet:{ L:STAND, R:STAND } },
];
export const KEYS = Object.freeze({ board: fill(BOARD_KEYS), vault: fill(VAULT_KEYS), 'vault-out':fill(VAULT_OUT_KEYS), alight: fill(ALIGHT_KEYS) });

/** The segment of `keys` holding time t: {i, s} with keys[i].t <= t <= keys[i+1].t, s in [0, 1]. */
export function segment(keys, t) {
  if (t <= keys[0].t) return { i: 0, s: 0 };
  const last = keys.length - 1;
  if (t >= keys[last].t) return { i: last - 1, s: 1 };
  let i = 0;
  while (keys[i + 1].t < t) i++;
  return { i, s: (t - keys[i].t) / (keys[i + 1].t - keys[i].t) };
}

/**
 * A monotone cubic (Fritsch-Carlson) through the values v[k] at times keys[k].t, at segment
 * (i, s). It eases in and out where the value holds, passes through each key, never overshoots.
 */
export function monotone(keys, v, i, s) {
  const n = keys.length;
  const t0 = keys[i].t, t1 = keys[Math.min(n - 1, i + 1)].t, h = t1 - t0;
  const y0 = v[i], y1 = v[Math.min(n - 1, i + 1)];
  if (!(h > 0)) return y0;
  const slope = (a, b) => (v[b] - v[a]) / (keys[b].t - keys[a].t);
  const tangent = (k) => {
    if (k <= 0 || k >= n - 1) return 0;
    const d0 = slope(k - 1, k), d1 = slope(k, k + 1);
    if (d0 * d1 <= 0) return 0;
    const w0 = 2 * (keys[k + 1].t - keys[k].t) + (keys[k].t - keys[k - 1].t);
    const w1 = (keys[k + 1].t - keys[k].t) + 2 * (keys[k].t - keys[k - 1].t);
    return (w0 + w1) / (w0 / d0 + w1 / d1);
  };
  const m0 = tangent(i), m1 = tangent(i + 1);
  const s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * y0 + (s3 - 2 * s2 + s) * h * m0 + (-2 * s3 + 3 * s2) * y1 + (s3 - s2) * h * m1;
}

/** The shoes' facing at t: the `toes` channel, where a null key follows that key's body yaw. */
export function toesAt(keys, t, seg = segment(keys, t)) {
  return monotone(keys, keys.map((k) => k.toes ?? k.yaw), seg.i, seg.s);
}
/** Scalar channel `name` of `keys` at time t. */
export function scalar(keys, name, t, seg = segment(keys, t)) {
  return monotone(keys, keys.map((k) => k[name]), seg.i, seg.s);
}
/** A vector channel at t, from per-key vectors `vs` (each [x, y, z], already in one frame). */
export function vector(keys, vs, seg, out = [0, 0, 0]) {
  for (let c = 0; c < 3; c++) out[c] = monotone(keys, vs.map((v) => v[c]), seg.i, seg.s);
  return out;
}
/** The keys for a mode ('board' | 'alight'). */
export function keysFor(mode) {
  const k = KEYS[mode];
  if (!k) throw Error('unknown boarding mode ' + mode);
  return k;
}
