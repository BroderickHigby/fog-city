// The fare getting into and out of the cab at the curb, drawn on the occupants' own rider body so
// the person who walks up, the person who climbs in and the person in the seat are one mesh.
// Render-only; owns waterfront/boarding/. The timeline (script.mjs) is pure and shared with the
// passenger's state machine, so the door the sim waits for is the door the hand pulls.
//
//   import {createBoarding} from './boarding/index.js';             // vehicle.js creates it:
//   const move=readDoorMove(model,cabin);                          // an open car: its own door
//   const boarding=createBoarding({occupants,door,move});          // cab.boarding
//   // each frame, after promenade.draw(...) and before cab.occupants.update(...):
//   cab.boarding.update(dt,{id,mode,t,groundY,handoff});
//
// mode: 'door-in' | 'door-out' (door-move.mjs), 'board' | 'alight' (the sedan) or null; t: seconds into it (the state machine's sim time); groundY: the
// world height of the ground under the rider (optional; default the cab's tyre plane); handoff: the
// promenade's passenger handoff (promenade.group.userData.passengerHandoff), so the walker's last
// pose flows into the boarding and the alighting's last pose flows back into the walker.
// No network use, no new asset, no clock (time comes in), no Math.random.
import * as T from 'three';
import { BOARD, ALIGHT, DOOR, GRIPS, doorPoint, doorDirection, doorFor, boardPhase, alightPhase } from './script.mjs';
import { keysFor, segment, monotone, scalar, toesAt } from './choreography.mjs';
import { doorInKeys, doorOutKeys, doorMove } from './door-move.mjs';
import { readDoors } from '../driver-door/index.js';
import { sample } from '../driver-door/choreography.mjs';
import { createFrame, applySample } from '../driver-door/frame.mjs';
import { createRiderRig, solveFrame, readPose, palmPoint } from './pose.mjs';

export { BOARD, ALIGHT, DOOR, GRIPS, boardDoor, alightDoor, doorFor, boardPhase, alightPhase, crossed } from './script.mjs';

/** The walker's pose blends into the boarding over this long (s). */
export const BLEND_IN_S = 0.3;
/** The support point on the cushion for the hand behind the sitting rider (cab frame, palm down). */
const SEAT_EDGE = Object.freeze({ p: [0.5, 0.418, 0.62], x: [-0.75, 0, -0.66], y: [0, -1, 0] });
/** Suggested chase-camera orbit (the `look` argument of chase.js) while boarding or alighting. */
export const CAMERA_HINT = Object.freeze({ yaw: -0.55, pitch: -0.06 });
// Beside an open car: side-on and a little high, so the door, both feet and the seat stay in view.
const DOOR_CAMERA = Object.freeze({ yaw: -1.15, pitch: 0.095, subject: Object.freeze([0.83, 0.90, 0.78]) });
/** The same view from above a car that is parked between the eye and the door. */
const DOOR_CAMERA_OVER = Object.freeze({ ...DOOR_CAMERA, pitch: 0.62 });
/** Where the eye of DOOR_CAMERA stands beside the car: metres right of its center and behind it, and the points on the way there. */
const EYE_PATH = Object.freeze([[5.0, 2.2], [3.9, 1.8], [2.8, 1.45]]);

const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const V = (a) => new T.Vector3(a[0], a[1], a[2]);

/**
 * The ground frame under the cab: its origin on the cab's centre at the ground's height, turned
 * with the cab's heading but kept upright (the walker's frame: passenger-door.mjs
 * curbsideDoorPoint). Built from the occupants group's world matrix.
 */
function groundFrame(group, groundY, out) {
  group.updateWorldMatrix(true, false);
  const m = group.matrixWorld, e = m.elements;
  // the cab's forward (-Z) on the ground plane gives the compass heading
  const heading = Math.atan2(-e[8], e[10]);
  out.heading = heading;
  out.origin.set(e[12], Number.isFinite(groundY) ? groundY : _o.set(0, 0, 0).applyMatrix4(m).y, e[14]);
  out.inv.copy(m).invert();
  group.getWorldQuaternion(out.groupQ);
  out.upright.setFromAxisAngle(_up, -heading).premultiply(_qi.copy(out.groupQ).invert());
  return out;
}
const _o = new T.Vector3(), _up = new T.Vector3(0, 1, 0), _qi = new T.Quaternion();
/** A ground-frame point (cab x, height over the ground, cab z) in the occupants group's frame. */
function fromGround(G, x, h, z, out) {
  const c = Math.cos(G.heading), s = Math.sin(G.heading);
  return out.set(G.origin.x + c * x - s * z, G.origin.y + h, G.origin.z + s * x + c * z).applyMatrix4(G.inv);
}

/**
 * The door move of a car model (`model`: its GLB scene, `cabin`: its extras.cabin), or null: a car
 * with a roof keeps the sedan's sequence below, which ducks under it.
 */
export function readDoorMove(model, cabin) {
  if (cabin?.bodyStyle !== 'convertible') return null;
  const seat = cabin.frontRight ?? cabin.rearRight;
  return doorMove(readDoors(model, { R: cabin.frontRight ? 'door_FR' : 'door_RR' }).R, seat?.hip);
}

/**
 * Options: occupants (createOccupants' result; required), door (cab.glb's door_RR node: the hand
 * follows the door as drawn; optional, else the script's fraction), move (readDoorMove(): the modes
 * 'door-in' and 'door-out').
 */
export function createBoarding({ occupants, door = null, move = null } = {}) {
  if (!occupants?.claimRider) throw TypeError('createBoarding needs the occupants module (claimRider)');
  let claimed = null, claimedId = null, claimedMode = null, rig = null, from = null, lastT = 0, lastFrame = null, disposed = false, doorView = null, doorViewOut = false;
  const G = { heading: 0, origin: new T.Vector3(), inv: new T.Matrix4(), groupQ: new T.Quaternion(), upright: new T.Quaternion() };
  const tmp = { hips: [], feet: { L: [], R: [] } };
  const frame = {
    hips: new T.Vector3(), yaw: 0, upright: G.upright, lean: 0, side: 0, twist: 0, nod: 0, look: 0, seat: 0, exact: 0, splay: 1,
    feet: { L: { ankle: new T.Vector3(), yaw: 0 }, R: { ankle: new T.Vector3(), yaw: 0 } },
    hands: { L: { w: 0, curl: 0, p: new T.Vector3(), x: new T.Vector3(), y: new T.Vector3() }, R: { w: 0, curl: 0, p: new T.Vector3(), x: new T.Vector3(), y: new T.Vector3() } },
  };
  const _p = new T.Vector3(), _q = new T.Vector3(), _inv = new T.Matrix4(), arr = [0, 0, 0], arr2 = [0, 0, 0];
  // The move through an open car's own door: its keys and the claimed rider's measures.
  const doorFrame = createFrame(G.upright), NO_OFFSET = new T.Vector3();
  let moveKeys = null, metrics = null;
  const ground = (x, h, z) => fromGround(G, x, h, z, _p).toArray();
  function measure() {
    const sp = rig.standParams, st = rig.seatParams;
    return { hipH: sp.hipH, ankleH: sp.ankleH, hipXZ: [sp.hipXZ.x, sp.hipXZ.y], standFeet: { L: sp.feet.L.toArray(), R: sp.feet.R.toArray() },
      seatHip: st.hip.toArray(), seatFeet: { L: st.feet.L.toArray(), R: st.feet.R.toArray() } };
  }
  /** Where the walker stands beside the car now (the move starts from that very point), as a side-frame stance. */
  function walkerStance(last) {
    if (!last) return undefined;
    const e = last.matrixWorld.elements, dx = e[12] - G.origin.x, dz = e[14] - G.origin.z, c = Math.cos(G.heading), s = Math.sin(G.heading);
    const lay = move.layout, turn = Math.atan2(-e[8], e[10]) - G.heading;
    return { u: lay.sx * (dx * c + dz * s), z: -dx * s + dz * c, out: lay.sx * Math.atan2(Math.sin(turn), Math.cos(turn)) };
  }
  const isDoorMove = (mode) => mode === 'door-in' || mode === 'door-out';

  /** The door fraction as drawn (the node), or the script's. */
  function doorNow(mode, t) {
    if (door && Number.isFinite(door.rotation.y)) return door.rotation.y / (door.userData.openAngle || DOOR.openAngle);
    return doorFor(mode, t) ?? 0;
  }
  function hipsOf(k, out) {
    const h = k.hips, sp = rig.standParams;
    if (h.ref === 'ground') {
      // the hips over the feet centre, as in the standing idle, turned to the key's facing
      // (the idle faces -Z: its hip offset turns with the facing; `back` moves them against it)
      const c = Math.cos(k.yaw), s = Math.sin(k.yaw), back = h.back ?? 0;
      const hx = sp.hipXZ.x, hz = sp.hipXZ.y + back;
      return fromGround(G, h.x + c * hx - s * hz, sp.hipH - (h.drop ?? 0), h.z + s * hx + c * hz, out);
    }
    if (h.ref === 'seat') return out.copy(rig.seatParams.hip).add(_q.set(h.dx ?? 0, h.dy ?? 0, h.dz ?? 0));
    return out.set(h.x, h.y, h.z);
  }
  function footOf(k, s, out) {
    const f = k.feet[s], sp = rig.standParams;
    if (f.ref === 'ground') {
      return fromGround(G, f.x, sp.ankleH, f.z, out);
    }
    if (f.ref === 'stand') {
      const c = Math.cos(k.yaw), sn = Math.sin(k.yaw), a = sp.feet[s];
      return fromGround(G, k.hips.x + c * a.x - sn * a.z, a.y, k.hips.z + sn * a.x + c * a.z, out);
    }
    if (f.ref === 'seat') return out.copy(rig.seatParams.feet[s]).add(_q.set(f.dx ?? 0, 0, f.dz ?? 0));
    return out.set(f.x, f.y, f.z);
  }
  /** A hand's grip in the cab frame now: {p, x, y} into `h`, or false for none. */
  function gripOf(at, fraction, h, k) {
    // the knee: the solver puts the palm on the posed knee (pose.mjs)
    if (at === 'knee') { if (k == null) h.knee = true; return true; }
    if (k == null) h.knee = false;
    if (at === 'seatEdge') {
      const sp = SEAT_EDGE;
      if (k == null) { h.p.set(...sp.p); h.x.set(...sp.x); h.y.set(...sp.y); }
      else { h.p.lerp(_p.set(...sp.p), k); h.x.lerp(_q.set(...sp.x), k); h.y.lerp(_q.set(...sp.y), k); }
      return true;
    }
    const g = GRIPS[at];
    if (!g) return false;
    doorPoint(g.p, fraction, arr); doorDirection(g.x, fraction, arr2);
    const p = _p.set(...arr), x = _q.set(...arr2), y = new T.Vector3(...doorDirection(g.y, fraction, arr));
    if (k == null) { h.p.copy(p); h.x.copy(x); h.y.copy(y); }
    else { h.p.lerp(p, k); h.x.lerp(x, k); h.y.lerp(y, k); }
    return true;
  }

  /** The targets of `mode` at time t, in the occupants group's frame. */
  function targets(mode, t) {
    if (isDoorMove(mode)) {
      moveKeys ??= mode === 'door-in' ? doorInKeys(move.layout) : doorOutKeys(move.layout);
      return applySample(doorFrame, sample(moveKeys, t, metrics ??= measure(), ground), move.layout, doorNow(mode, t), NO_OFFSET);
    }
    const keys = keysFor(mode), seg = segment(keys, t), n = keys.length;
    while (tmp.hips.length < n) { tmp.hips.push(new T.Vector3()); tmp.feet.L.push(new T.Vector3()); tmp.feet.R.push(new T.Vector3()); }
    for (let i = 0; i < n; i++) { hipsOf(keys[i], tmp.hips[i]); footOf(keys[i], 'L', tmp.feet.L[i]); footOf(keys[i], 'R', tmp.feet.R[i]); }
    const cubic = (vs, out) => out.set(monotone(keys, vs.map((v) => v.x), seg.i, seg.s), monotone(keys, vs.map((v) => v.y), seg.i, seg.s), monotone(keys, vs.map((v) => v.z), seg.i, seg.s));
    cubic(tmp.hips, frame.hips);
    for (const c of ['yaw', 'lean', 'side', 'twist', 'nod', 'look', 'seat', 'exact', 'splay']) frame[c] = scalar(keys, c, t, seg);
    const k0 = keys[seg.i], k1 = keys[Math.min(n - 1, seg.i + 1)], toes = toesAt(keys, t, seg);
    for (const s of ['L', 'R']) {
      const foot = frame.feet[s];
      cubic(tmp.feet[s], foot.ankle);
      // a step arcs over the ground (or the sill) between its keys
      const lift = k1.feet[s].lift ?? 0;
      if (lift > 0 && seg.s > 0 && seg.s < 1) foot.ankle.y += lift * Math.sin(Math.PI * seg.s);
      foot.yaw = toes;
    }
    // The sedan passenger clears the roof first, then hops through the open
    // doorway. Both soles and the pelvis travel along the same short arc.
    if (mode === 'alight' && t > 4.15 && t < 5.05) {
      const elapsed = (t-4.15)/.90;
      const rise = .16*4*elapsed*(1-elapsed);
      frame.hips.y += rise;
      frame.feet.L.ankle.y += rise;
      frame.feet.R.ankle.y += rise;
    }
    const fraction = doorNow(mode, t);
    for (const s of ['L', 'R']) {
      const h = frame.hands[s], a = k0.hands[s], b = k1.hands[s];
      h.w = monotone(keys, keys.map((k) => k.hands[s].w), seg.i, seg.s);
      h.curl = monotone(keys, keys.map((k) => k.hands[s].curl), seg.i, seg.s);
      const atA = a.at, atB = b.at;
      h.at = (h.w > 0 && (seg.s < 0.5 ? atA : atB)) || atA || atB || null;
      let ok = false;
      if (atA && gripOf(atA, fraction, h)) { ok = true; if (atB && atB !== atA) gripOf(atB, fraction, h, smooth(seg.s)); }
      else if (atB) ok = gripOf(atB, fraction, h);
      if (!ok) h.w = 0;
    }
    frame.upright = G.upright;
    return frame;
  }

  function release() {
    if (!claimed) return;
    occupants.releaseRider();
    claimed = null; claimedId = null; claimedMode = null; rig = null; from = null; lastFrame = null; moveKeys = metrics = null;
  }

  return {
    /** True once the rider body for passenger `id` is loaded and can board (gate the 'boarding' state on it). */
    /** The move through this car's own door (door-move.mjs), or null. */
    move,
    ready(id) { return !disposed && id != null && occupants.riderReady(id); },
    /** Each frame, after promenade.draw(...) and before cab.occupants.update(...). */
    update(dt, { id = null, mode = null, t = 0, groundY, handoff = null } = {}) {
      if (disposed) return;
      if (!mode || id == null) { release(); return; }
      if (claimed && (claimedId !== id || claimedMode !== mode)) release();
      const parent = occupants.group;
      groundFrame(parent, groundY, G);
      if (!claimed) {
        const body = occupants.claimRider(id);
        if (!body) return;
        claimed = body; claimedId = id; claimedMode = mode;
        rig = createRiderRig(body.root, body.poses);
        from = null;
        if (mode === 'board' || mode === 'door-in') {
          // the walker's last drawn pose, carried into this frame
          const last = handoff?.lastWalker(id);
          if (mode === 'door-in') moveKeys = doorInKeys(move.layout, walkerStance(last));
          if (last) {
            const m = new T.Matrix4().copy(G.inv).multiply(last.matrixWorld), p = new T.Vector3(), q = new T.Quaternion(), s = new T.Vector3();
            m.decompose(p, q, s);
            from = { pose: { pos: last.pose.pos, quat: last.pose.quat, scale: last.pose.scale, rootPos: p, rootQuat: q }, w: 1 };
            // bones are matched by name: map the walker's order onto the rider's
            from.pose = remap(from.pose, last.pose.names, rig.list);
          }
        } else if (handoff) {
          // the alighting's last pose, for the walker that takes over at the exit
          solveFrame(rig, targets(mode, isDoorMove(mode) ? move.leave.duration : keysFor(mode).at(-1).t));
          const pose = readPose(rig.list, rig.root.position, rig.root.quaternion);
          const world = new T.Matrix4().compose(pose.rootPos, pose.rootQuat, new T.Vector3(1, 1, 1)).premultiply(parent.matrixWorld);
          handoff.seedWalker(id, { names: rig.list.map((b) => b?.name ?? ''), pos: pose.pos, quat: pose.quat, scale: pose.scale, matrixWorld: world });
        }
      }
      const time = Math.max(0, t);
      const f = targets(mode, time);
      const fromW = from ? 1 - smooth(time / BLEND_IN_S) : 0;
      solveFrame(rig, f, from && fromW > 0 ? { pose: from.pose, w: fromW } : null);
      lastT = time; lastFrame = f;
    },
    /**
     * The suggested chase orbit while active ({yaw, pitch}, the `look` of chase.js), else null.
     * occupied(right, back): whether a parked car covers that point beside the car; asked once for each view.
     */
    cameraHint(passenger, atDrop = false, occupied = null) {
      if (move && (claimed || atDrop || ['approaching', 'boarding', 'exiting', 'alighting'].includes(passenger?.state))) {
        // (asked again when the rider starts to get out: the car has stopped by then)
        const out = ['exiting', 'alighting'].includes(passenger?.state);
        if (out && !doorViewOut) doorView = null;
        doorViewOut = out;
        doorView ??= occupied && EYE_PATH.some(([right, back]) => occupied(right, back)) ? DOOR_CAMERA_OVER : DOOR_CAMERA;
        return doorView;
      }
      doorView = null; doorViewOut = false;
      if (passenger && (atDrop || ['approaching', 'exiting', 'alighting'].includes(passenger.state))) return CAMERA_HINT;
      return claimed ? CAMERA_HINT : null;
    },
    /** Read-only state for tests and the perf overlay. */
    info() {
      const out = { mode: claimedMode, id: claimedId, t: lastT, active: !!claimed,
        phase: isDoorMove(claimedMode) ? moveKeys?.findLast((k) => k.t <= lastT)?.phase ?? null : claimedMode === 'board' ? boardPhase(lastT) : claimedMode === 'alight' ? alightPhase(lastT) : null,
        doorFraction: claimedMode ? doorFor(claimedMode, lastT) : null, doorDrawn: door ? doorNow(claimedMode, lastT) : null,
        palmGapM: null, handOnHandle: false, assist: rig?.assist ?? null, duck: rig?.duck ?? null };
      if (claimed && lastFrame) {
        out.palmGapM = {};
        for (const s of ['L', 'R']) {
          const h = lastFrame.hands[s];
          // (the palm in the occupants group's frame, where the grip is)
          out.palmGapM[s] = h.w > 0.99 ? palmPoint(rig.bones[s + '_Hand'], _p).applyMatrix4(_inv.copy(occupants.group.matrixWorld).invert()).distanceTo(h.p) : null;
        }
        if (claimedMode === 'door-in') out.handOnHandle = lastT >= move.enter.contact && lastT < 0.6 && (out.palmGapM.L ?? 1) < 0.02;
        else out.handOnHandle = claimedMode === 'board' && lastT >= BOARD.events.contact && lastT < 1.8 && (out.palmGapM.R ?? 1) < 0.02;
      }
      return out;
    },
    /** For tests: the solved frame targets of a mode at t, without a body. */
    targets,
    dispose() { if (disposed) return; release(); disposed = true; },
  };
}

/** A pose in another bone order (`names`) mapped onto `bones` (missing bones keep a zero quaternion out). */
function remap(pose, names, bones) {
  const index = new Map(names.map((n, i) => [n, i]));
  const n = bones.length, out = { pos: new Float32Array(n * 3), quat: new Float32Array(n * 4), scale: new Float32Array(n * 3), rootPos: pose.rootPos, rootQuat: pose.rootQuat };
  bones.forEach((b, i) => {
    const j = b ? index.get(b.name) : undefined;
    if (j === undefined) { if (b) { b.position.toArray(out.pos, i * 3); b.quaternion.toArray(out.quat, i * 4); b.scale.toArray(out.scale, i * 3); } return; }
    for (let c = 0; c < 3; c++) { out.pos[i * 3 + c] = pose.pos[j * 3 + c]; out.scale[i * 3 + c] = pose.scale[j * 3 + c]; }
    for (let c = 0; c < 4; c++) out.quat[i * 4 + c] = pose.quat[j * 4 + c];
  });
  return out;
}
