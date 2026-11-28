// The fare getting into and out of the cab at the curb, drawn on the occupants' own rider body so
// the person who walks up, the person who climbs in and the person in the seat are one mesh.
// Render-only; owns waterfront/boarding/. The timeline (script.mjs) is pure and shared with the
// passenger's state machine, so the door the sim waits for is the door the hand pulls.
//
//   import {createBoarding} from './boarding/index.js';             // vehicle.js creates it:
//   const boarding=createBoarding({occupants,door});               // cab.boarding
//   // each frame, after promenade.draw(...) and before cab.occupants.update(...):
//   cab.boarding.update(dt,{id,mode,t,groundY,handoff});
//
// mode: 'board' | 'alight' | null; t: seconds into it (the state machine's sim time); groundY: the
// world height of the ground under the rider (optional; default the cab's tyre plane); handoff: the
// promenade's passenger handoff (promenade.group.userData.passengerHandoff), so the walker's last
// pose flows into the boarding and the alighting's last pose flows back into the walker.
// No network use, no new asset, no clock (time comes in), no Math.random.
import * as T from 'three';
import { BOARD, ALIGHT, DOOR, GRIPS, doorPoint, doorDirection, doorFor, boardPhase, alightPhase } from './script.mjs';
import { keysFor, segment, monotone, scalar, toesAt } from './choreography.mjs';
import { createRiderRig, solveFrame, readPose, palmPoint } from './pose.mjs';

export { BOARD, ALIGHT, DOOR, GRIPS, boardDoor, alightDoor, doorFor, boardPhase, alightPhase, crossed } from './script.mjs';

/** The walker's pose blends into the boarding over this long (s). */
export const BLEND_IN_S = 0.3;
/** The support point on the cushion for the hand behind the sitting rider (cab frame, palm down). */
const SEAT_EDGE = Object.freeze({ p: [0.5, 0.418, 0.62], x: [-0.75, 0, -0.66], y: [0, -1, 0] });
/** Suggested chase-camera orbit (the `look` argument of chase.js) while boarding or alighting. */
export const CAMERA_HINT = Object.freeze({ yaw: -0.55, pitch: -0.06 });
// A side-on, slightly elevated view keeps both feet and the closed door in silhouette.
const VAULT_CAMERA = Object.freeze({ yaw:-1.15, pitch:.095, subject:Object.freeze([.83, .90, .78]) });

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
 * Options: occupants (createOccupants' result; required), door (cab.glb's door_RR node: the hand
 * follows the door as drawn; optional, else the script's fraction).
 */
export function createBoarding({ occupants, door = null } = {}) {
  if (!occupants?.claimRider) throw TypeError('createBoarding needs the occupants module (claimRider)');
  let claimed = null, claimedId = null, claimedMode = null, rig = null, from = null, lastT = 0, lastFrame = null, disposed = false;
  const G = { heading: 0, origin: new T.Vector3(), inv: new T.Matrix4(), groupQ: new T.Quaternion(), upright: new T.Quaternion() };
  const tmp = { hips: [], feet: { L: [], R: [] } };
  const frame = {
    hips: new T.Vector3(), yaw: 0, upright: G.upright, lean: 0, side: 0, twist: 0, nod: 0, look: 0, seat: 0, exact: 0, splay: 1,
    feet: { L: { ankle: new T.Vector3(), yaw: 0 }, R: { ankle: new T.Vector3(), yaw: 0 } },
    hands: { L: { w: 0, curl: 0, p: new T.Vector3(), x: new T.Vector3(), y: new T.Vector3() }, R: { w: 0, curl: 0, p: new T.Vector3(), x: new T.Vector3(), y: new T.Vector3() } },
  };
  const _p = new T.Vector3(), _q = new T.Vector3(), _inv = new T.Matrix4(), arr = [0, 0, 0], arr2 = [0, 0, 0];

  /** The door fraction as drawn (the node), or the script's. */
  function doorNow(mode, t) {
    if (door && Number.isFinite(door.rotation.y)) return door.rotation.y / DOOR.openAngle;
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
      if (!f.toeDown) return fromGround(G, f.x, sp.ankleH, f.z, out);
      // Pivot about the planted toe. Each rig's ankle rises and travels forward
      // by its own shoe length as its heel peels away from the pavement.
      const pitch = sp.toePitch - f.toeDown;
      const forward = sp.toeLength * (Math.cos(sp.toePitch) - Math.cos(pitch));
      const rise = sp.toeLength * (Math.sin(sp.toePitch) - Math.sin(pitch));
      const yaw = (k.toes ?? k.yaw) + (s === 'R' ? .12 : -.12);
      return fromGround(G, f.x + forward * Math.sin(yaw), sp.ankleH + rise, f.z - forward * Math.cos(yaw), out);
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
    if (at === 'counterbalance') {
      // The free left arm swings away from the planted palm as the hips turn.
      const angle = frame.yaw, sn = Math.sin(angle), cs = Math.cos(angle);
      _p.set(.30*sn - .53*cs, .53, -.30*cs - .53*sn).add(frame.hips);
      _q.set(sn, -.25, -cs).normalize();
      if (k == null) { h.p.copy(_p); h.x.copy(_q); h.y.set(0,-1,0); }
      else { h.p.lerp(_p,k); h.x.lerp(_q,k); h.y.lerp(_p.set(0,-1,0),k); }
      return true;
    }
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
      foot.toeDown = mode === 'vault' ? monotone(keys, keys.map(k => k.feet[s].toeDown ?? 0), seg.i, seg.s) : 0;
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
    frame.vaultEntry = mode === 'vault';
    frame.openTop = frame.vaultEntry || mode === 'vault-out';
    frame.upright = G.upright;
    return frame;
  }

  function release() {
    if (!claimed) return;
    occupants.releaseRider();
    claimed = null; claimedId = null; claimedMode = null; rig = null; from = null; lastFrame = null;
  }

  return {
    /** True once the rider body for passenger `id` is loaded and can board (gate the 'boarding' state on it). */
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
        if (mode === 'board' || mode === 'vault') {
          // the walker's last drawn pose, carried into this frame
          const last = handoff?.lastWalker(id);
          if (last) {
            const m = new T.Matrix4().copy(G.inv).multiply(last.matrixWorld), p = new T.Vector3(), q = new T.Quaternion(), s = new T.Vector3();
            m.decompose(p, q, s);
            from = { pose: { pos: last.pose.pos, quat: last.pose.quat, scale: last.pose.scale, rootPos: p, rootQuat: q }, w: 1 };
            // bones are matched by name: map the walker's order onto the rider's
            from.pose = remap(from.pose, last.pose.names, rig.list);
          }
        } else if (handoff) {
          // the alighting's last pose, for the walker that takes over at the exit
          solveFrame(rig, targets(mode, keysFor(mode).at(-1).t));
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
    /** The suggested chase orbit while active ({yaw, pitch}, the `look` of chase.js), else null. */
    cameraHint(passenger, atDrop = false) {
      if (passenger?.exitMode === 'vault-out' && (atDrop || passenger.state === 'alighting')) return VAULT_CAMERA;
      if (claimedMode === 'vault-out') return VAULT_CAMERA;
      if (claimedMode === 'vault' || passenger?.entryMode === 'vault' && (passenger.state === 'approaching' || passenger.state === 'boarding')) return VAULT_CAMERA;
      if (passenger && (atDrop || ['approaching', 'exiting', 'alighting'].includes(passenger.state))) return CAMERA_HINT;
      return claimed ? CAMERA_HINT : null;
    },
    /** Read-only state for tests and the perf overlay. */
    info() {
      const out = { mode: claimedMode, id: claimedId, t: lastT, active: !!claimed,
        phase: claimedMode?.startsWith('vault') ? keysFor(claimedMode)[segment(keysFor(claimedMode), lastT).i].phase : claimedMode === 'board' ? boardPhase(lastT) : claimedMode === 'alight' ? alightPhase(lastT) : null,
        doorFraction: claimedMode ? doorFor(claimedMode, lastT) : null, doorDrawn: door ? door.rotation.y / DOOR.openAngle : null,
        palmGapM: null, handOnHandle: false, assist: rig?.assist ?? null, duck: rig?.duck ?? null };
      if (claimed && lastFrame) {
        out.palmGapM = {};
        for (const s of ['L', 'R']) {
          const h = lastFrame.hands[s];
          // (the palm in the occupants group's frame, where the grip is)
          out.palmGapM[s] = h.w > 0.99 ? palmPoint(rig.bones[s + '_Hand'], _p).applyMatrix4(_inv.copy(occupants.group.matrixWorld).invert()).distanceTo(h.p) : null;
        }
        out.handOnHandle = claimedMode === 'board' && lastT >= BOARD.events.contact && lastT < 1.8 && (out.palmGapM.R ?? 1) < 0.02;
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
