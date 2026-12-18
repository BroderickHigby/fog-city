// The driver getting out of a parked car to walk, and back in: one continuous motion on the
// occupants' own driver body, through a hinged front door. Render-side, plus a timeline the
// simulation step reads (script.mjs). Vehicle-agnostic: the door's hinge, swing, length and top,
// the sill and the seat come from the GLB (readVehicle), so the four-door cab and a two-seat
// roadster with door_FL and door_FR use the same code. See README.md for the API.
//
//   const driverDoor=createDriverDoor({occupants,model,cabin});      // vehicle.js: cab.driverDoor
//   const plan=driverDoor.plan('exit',car,walking);                  // null: no door has room
//   driverDoor.start('exit',plan,{car});                             // then, each sim tick:
//   const {events,done}=driverDoor.tick(DT,fast);                    // 'latch','shut','weight-off',...
//   suspension=driverDoor.kick(suspension,events);
//   // each frame: driverDoor.setAlpha(a); cab.update(...) poses the doors; driverDoor.update();
//   // before cab.occupants.update(...). When done: walking.begin(plan.end); driverDoor.finish(handoff).
// No network use, no new asset, no clock (time comes in), no Math.random.
import * as T from 'three';
import { createRiderRig, solveFrame, readPose } from '../boarding/pose.mjs';
import { keysOf, sample, gripAt } from './choreography.mjs';
import { DRIVER_ID, TIMING, choosePlan, durationOf, doorAt, eventsIn, suspensionKick, cameraWeight, cameraSubject, worldXZ, localXZ, approachPath, carXZ, smooth } from './script.mjs';

export * from './script.mjs';
export { keysOf, exitKeys, enterKeys, sample, gripAt } from './choreography.mjs';

/** While the body waits (tick's `hold`), the door's own time runs on to here: on its stop, before it starts to close. */
export const HOLD_DOOR_CAP = 1.15;
/** The driver's own pose blends into the sequence over this long (s). */
export const BLEND_IN_S = 0.25;

const DOOR_NODES = Object.freeze({ L: 'door_FL', R: 'door_FR' });
const _v = new T.Vector3(), _m = new T.Matrix4(), _box = new T.Box3(), _b = new T.Box3();

/**
 * A vehicle's doors for this module, read from its GLB scene (`model`, at the identity of the
 * car frame): for door_FL and door_FR the node's position is the hinge, extras.openAngle the
 * swing (rad, + for a right door), and the shut door's own bounds give its length, top and
 * thickness. extras.sillY (optional) is the sill's top; the default is the hinge's height.
 * A door hinged at its rear edge, or without extras.openAngle, is left out.
 */
export function readDoors(model) {
  const doors = {};
  model.updateWorldMatrix(true, true);
  const toModel = new T.Matrix4().copy(model.matrixWorld).invert();
  for (const [side, name] of Object.entries(DOOR_NODES)) {
    const node = model.getObjectByName(name), x = node?.userData;
    if (!node || !Number.isFinite(x.openAngle) || x.openAngle === 0) continue;
    if (x.hingeAxis && !(Math.abs(x.hingeAxis[1]) > 0.9)) continue;
    const keep = node.rotation.y;
    node.rotation.y = 0; node.updateWorldMatrix(true, true);
    const hinge = _v.setFromMatrixPosition(_m.multiplyMatrices(toModel, node.matrixWorld)).toArray().map((n) => Math.round(n * 1e6) / 1e6);
    const inv = new T.Matrix4().copy(node.matrixWorld).invert();
    _box.makeEmpty();
    node.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry.boundingBox ?? o.geometry.computeBoundingBox();
      _box.union(_b.copy(o.geometry.boundingBox).applyMatrix4(_m.multiplyMatrices(inv, o.matrixWorld)));
    });
    node.rotation.y = keep; node.updateWorldMatrix(true, true);
    if (_box.isEmpty() || !(_box.max.z > -_box.min.z)) continue; // hinged at the rear: not handled
    doors[side] = { node, hinge, openAngle: x.openAngle, length: _box.max.z, beltY: hinge[1] + _box.max.y,
      thickness: hinge[0] < 0 ? _box.max.x : -_box.min.x, sillY: Number.isFinite(x.sillY) ? x.sillY : hinge[1] };
  }
  return doors;
}

/** The ground frame under the car (as waterfront/boarding): upright, on the ground's height, turned with the car. */
function groundFrame(group, groundY, out) {
  group.updateWorldMatrix(true, false);
  const m = group.matrixWorld, e = m.elements, heading = Math.atan2(-e[8], e[10]);
  out.heading = heading;
  out.origin.set(e[12], Number.isFinite(groundY) ? groundY : _v.set(0, 0, 0).applyMatrix4(m).y, e[14]);
  out.inv.copy(m).invert();
  group.getWorldQuaternion(out.groupQ);
  out.upright.setFromAxisAngle(_up, -heading).premultiply(_qi.copy(out.groupQ).invert());
  return out;
}
const _up = new T.Vector3(0, 1, 0), _qi = new T.Quaternion();

/** A pose in another bone order (`names`) mapped onto `bones` (as waterfront/boarding). */
function remap(pose, names, bones) {
  const index = new Map(names.map((n, i) => [n, i])), n = bones.length;
  const out = { pos: new Float32Array(n * 3), quat: new Float32Array(n * 4), scale: new Float32Array(n * 3), rootPos: pose.rootPos, rootQuat: pose.rootQuat };
  bones.forEach((b, i) => {
    const j = b ? index.get(b.name) : undefined;
    if (j === undefined) { if (b) { b.position.toArray(out.pos, i * 3); b.quaternion.toArray(out.quat, i * 4); b.scale.toArray(out.scale, i * 3); } return; }
    for (let c = 0; c < 3; c++) { out.pos[i * 3 + c] = pose.pos[j * 3 + c]; out.scale[i * 3 + c] = pose.scale[j * 3 + c]; }
    for (let c = 0; c < 4; c++) out.quat[i * 4 + c] = pose.quat[j * 4 + c];
  });
  return out;
}

/**
 * Options: occupants (createOccupants' result, with claimDriver / releaseDriver; required),
 * model (the vehicle's GLB scene under the sprung body; required), cabin (its extras.cabin).
 */
export function createDriverDoor({ occupants, model, cabin = null } = {}) {
  if (!occupants?.claimDriver) throw TypeError('createDriverDoor needs the occupants module (claimDriver)');
  const doors = readDoors(model);
  const driverSide = (cabin?.driver?.seatX ?? -1) < 0 ? 'L' : 'R';
  let seq = null, rig = null, rigRoot = null, metrics = null, alpha = 1, disposed = false, lastInfo = null;
  // A hand taken off the keyed motion for a moment (waterfront/driver-takeover): {side, p, x, y, w, lean, twist}.
  let reaching = null;
  const G = { heading: 0, origin: new T.Vector3(), inv: new T.Matrix4(), groupQ: new T.Quaternion(), upright: new T.Quaternion() };
  const frame = {
    hips: new T.Vector3(), yaw: 0, upright: G.upright, lean: 0, side: 0, twist: 0, nod: 0, look: 0, seat: 0, exact: 0, splay: 1,
    openTop: true, vaultEntry: false,
    feet: { L: { ankle: new T.Vector3(), yaw: 0, toeDown: 0 }, R: { ankle: new T.Vector3(), yaw: 0, toeDown: 0 } },
    hands: { L: { w: 0, curl: 0, at: null, knee: false, p: null, x: null, y: null, own: [new T.Vector3(), new T.Vector3(), new T.Vector3()] },
      R: { w: 0, curl: 0, at: null, knee: false, p: null, x: null, y: null, own: [new T.Vector3(), new T.Vector3(), new T.Vector3()] } },
  };
  const off = new T.Vector3(), _p = new T.Vector3(), _q = new T.Vector3();

  /** The driver's body and its measures (once it has loaded): the rig, and `metrics` in the car frame. */
  function body() {
    const b = occupants.driverBody?.();
    if (!b) return null;
    if (rigRoot !== b.root) {
      rig = createRiderRig(b.root, b.poses); rigRoot = b.root;
      // the driver's frame is the occupants group, or a group offset from it (a roadster's driverOffset)
      off.set(0, 0, 0);
      for (let o = b.root.parent; o && o !== occupants.group; o = o.parent) off.add(o.position);
      const sp = rig.standParams, st = rig.seatParams, at = (v) => [v.x + off.x, v.y + off.y, v.z + off.z];
      metrics = { hipH: sp.hipH, ankleH: sp.ankleH, hipXZ: [sp.hipXZ.x, sp.hipXZ.y],
        standFeet: { L: sp.feet.L.toArray(), R: sp.feet.R.toArray() },
        seatHip: at(st.hip), seatFeet: { L: at(st.feet.L), R: at(st.feet.R) } };
    }
    return b;
  }
  /** The vehicle's numbers (script.mjs layout()): the doors, the driver's side and seated hip. */
  function spec() {
    if (!body()) return null;
    const far = doors[driverSide === 'L' ? 'R' : 'L'];
    return { doors, driverSide, seat: metrics.seatHip,
      farSeatX: cabin?.[driverSide === 'L' ? 'frontRight' : 'frontLeft']?.seatX ?? far?.node.userData.seatPoint?.[0] ?? -metrics.seatHip[0] };
  }
  const ground = (x, h, z) => {
    const c = Math.cos(G.heading), s = Math.sin(G.heading);
    return _p.set(G.origin.x + c * x - s * z, G.origin.y + h, G.origin.z + s * x + c * z).applyMatrix4(G.inv).toArray();
  };
  /** The door's fraction as drawn (the node), else the script's. */
  function drawn(side, t) {
    const node = doors[side]?.node;
    if (node && Number.isFinite(node.rotation.y) && node.userData.openAngle) return node.rotation.y / node.userData.openAngle;
    return seq ? doorAt(seq.kind, seq.plan, t) : 0;
  }
  function grip(h, name, fraction, k) {
    const g = gripAt(seq.plan.layout, name, fraction);
    if (!g) return false;
    if (k == null) { h.p.fromArray(g.p).sub(off); h.x.fromArray(g.x); h.y.fromArray(g.y); }
    else { h.p.lerp(_q.fromArray(g.p).sub(off), k); h.x.lerp(_q.fromArray(g.x), k); h.y.lerp(_q.fromArray(g.y), k); }
    return true;
  }
  /** The solver's targets at sequence time t, in the driver root's parent frame. */
  function targets(t) {
    const s = sample(seq.keys, t, metrics, ground);
    frame.hips.fromArray(s.hips).sub(off);
    for (const c of ['yaw', 'lean', 'side', 'twist', 'nod', 'look', 'seat', 'exact', 'splay']) frame[c] = s[c];
    frame.upright = G.upright;
    const fraction = drawn(seq.plan.side, t);
    for (const side of ['L', 'R']) {
      frame.feet[side].ankle.fromArray(s.feet[side].ankle).sub(off);
      frame.feet[side].yaw = s.feet[side].yaw;
      const h = frame.hands[side], k = s.hands[side];
      h.w = k.w; h.curl = k.curl; h.knee = false;
      // (the solver keeps its own vectors for a hand on the thigh: these are this module's)
      [h.p, h.x, h.y] = h.own;
      // (the solver's elbow rule: a hand on the card from the seat keeps the elbow down and in)
      const elbow = (name) => (name === 'pushOpen' || name === 'pullShut' ? 'armrest' : name);
      h.at = elbow(k.at);
      if (!k.at) h.w = 0;
      else if (k.at === 'knee') h.knee = true; // (a change to or from the thigh always passes through an idle key)
      else if (grip(h, k.at, fraction)) { if (k.to && k.to !== 'knee') grip(h, k.to, fraction, k.blend); }
      else h.w = 0;
    }
    if (reaching && reaching.w > 0) {
      // the hand goes to a point of the car frame instead (blended from the key's own grip, if it has one)
      const h = frame.hands[reaching.side], w = Math.min(1, reaching.w);
      [h.p, h.x, h.y] = h.own;
      if (h.w > 0 && !h.knee) { h.p.lerp(_q.fromArray(reaching.p).sub(off), w); h.x.lerp(_q.fromArray(reaching.x), w); h.y.lerp(_q.fromArray(reaching.y), w); h.w += (1 - h.w) * w; }
      else { h.p.fromArray(reaching.p).sub(off); h.x.fromArray(reaching.x); h.y.fromArray(reaching.y); h.w = w; }
      h.knee = false; h.at = 'reach'; h.curl = Math.max(h.curl, 0.75 * w);
      frame.lean += (reaching.lean ?? 0) * w; frame.twist += (reaching.twist ?? 0) * w;
    }
    seq.phase = s.phase;
    return frame;
  }
  /** Pose the claimed body at sequence time t. */
  function solve(t) {
    groundFrame(occupants.group, seq.groundY, G);
    const f = targets(Math.max(0, Math.min(seq.duration, t)));
    const w = seq.from ? 1 - smooth(t / BLEND_IN_S) : 0;
    solveFrame(rig, f, w > 0 ? { pose: seq.from, w } : null);
  }
  function release(steer) {
    if (seq?.claimed) occupants.releaseDriver(steer ?? 0);
    seq = null; reaching = null;
  }

  return {
    doors,
    driverSide,
    /** True between start() and finish() / cancel(): the simulation holds the car and the player's input. */
    get active() { return !!seq; },
    get kind() { return seq?.kind ?? null; },
    get t() { return seq?.t ?? 0; },
    get duration() { return seq?.duration ?? 0; },
    spec,
    /**
     * Choose the door, its swing and where walking begins or ends, or null when no door has room
     * (the caller then falls back to the old switch). `car`: the parked car's sim state.
     * `space`: {clearAt(car, x, z, r), standAt(car, x, z, heading)} in world coordinates
     * (waterfront/on-foot.js: the game's own walking test). `from`: the walker, for 'enter' (the
     * door on the walker's side is tried first). `prefer`: 'L' | 'R' | 'far' to force a side.
     */
    plan(kind, car, space, { from = null, prefer = null } = {}) {
      const v = disposed ? null : spec();
      if (!v || !Object.keys(doors).length) return null;
      let first = prefer === 'far' ? (driverSide === 'L' ? 'R' : 'L') : prefer;
      if (!first && kind === 'enter' && from) {
        const [lx] = localXZ(car, from.x, from.z);
        if (Math.abs(lx) > 0.5) first = lx < 0 ? 'L' : 'R';
      }
      const plan = choosePlan(v, {
        prefer: first,
        clear: (x, z, r) => { const p = worldXZ(car, x, z); return space.clearAt(car, p.x, p.z, r); },
        stand: (x, z) => { const p = worldXZ(car, x, z); return space.standAt(car, p.x, p.z, car.heading); },
      });
      if (!plan) return null;
      plan.end = { ...plan.end, heading: car.heading + plan.layout.sx * plan.layout.end.out };
      plan.seatX = v.seat[0] + plan.layout.sx * plan.layout.shift;
      plan.seatZ = v.seat[2];
      if (kind === 'enter' && from) {
        const [lx, lz] = localXZ(car, from.x, from.z);
        plan.path = approachPath(lx, lz, ...carXZ(plan.layout, plan.layout.end));
      }
      return plan;
    },
    /** Is the world point `at` (a walker) outside the plan's door sweep, with room for a body? */
    outsideSweep(plan, car, at) {
      const lay = plan.layout, [lx, lz] = localXZ(car, at.x, at.z);
      return Math.hypot(lay.sx * lx - lay.uBody, lz - lay.zh) >= lay.length + 0.3 && lay.sx * lx >= lay.uBody + 0.36;
    },
    /**
     * Begin. 'exit': {car, groundY} (groundY: the ground's world height where the driver steps
     * out; default plan.end.y). 'enter': also {foot} (the walker where it stands now: the motion
     * starts from that very point) and {handoff} (the walking body's last drawn pose).
     */
    start(kind, plan, { car, groundY, foot = null, handoff = null } = {}) {
      if (disposed || !plan || !body()) return false;
      release();
      const lay = plan.layout;
      let startAt = null;
      if (kind === 'enter' && foot) {
        const [lx, lz] = localXZ(car, foot.x, foot.z), turn = foot.heading - car.heading;
        startAt = { u: lay.sx * lx, z: lz, out: lay.sx * Math.atan2(Math.sin(turn), Math.cos(turn)) };
      }
      const claimed = occupants.claimDriver();
      if (!claimed) return false;
      seq = { kind, plan, keys: keysOf(kind, lay, startAt), duration: durationOf(kind, plan), t: 0, before: 0, elapsed: 0, claimed: true,
        groundY: groundY ?? (kind === 'enter' && foot ? foot.y : plan.end.y), from: null, phase: null,
        foot: kind === 'enter' && foot ? { x: foot.x, y: foot.y, z: foot.z, heading: foot.heading } : plan.end };
      groundFrame(occupants.group, seq.groundY, G);
      if (kind === 'exit') seq.from = readPose(rig.list, rig.root.position, rig.root.quaternion);
      else {
        const last = handoff?.lastWalker(DRIVER_ID);
        if (last) {
          const parent = rig.root.parent; parent.updateWorldMatrix(true, false);
          const m = new T.Matrix4().copy(parent.matrixWorld).invert().multiply(last.matrixWorld), p = new T.Vector3(), q = new T.Quaternion(), s = new T.Vector3();
          m.decompose(p, q, s);
          seq.from = remap({ pos: last.pose.pos, quat: last.pose.quat, scale: last.pose.scale, rootPos: p, rootQuat: q }, last.pose.names, rig.list);
        }
      }
      alpha = 1;
      solve(0);
      return true;
    },
    /**
     * One simulation tick of `dt` s; `fast`: a move key is held (TIMING.fastRate). Returns
     * {events, done, overdue}: events crossed this tick ('latch', 'shut', 'weight-off',
     * 'weight-on'); done once the motion has played; overdue once TIMING.maxLock has passed.
     */
    tick(dt, fast = false, hold = false) {
      if (!seq) return { events: [], done: false, overdue: false };
      if (hold) {
        // The body waits (waterfront/driver-takeover: the seat is not free yet). The door's own
        // time runs on, so it settles on its stop instead of freezing in its swing.
        seq.before = seq.t; seq.elapsed += dt;
        seq.doorT = Math.min(HOLD_DOOR_CAP, Math.max(seq.doorT ?? seq.t, seq.t) + dt * (fast ? TIMING.fastRate : 1));
        return { events: [], done: false, overdue: false };
      }
      seq.before = seq.t; seq.elapsed += dt;
      seq.t = Math.min(seq.duration, seq.t + dt * (fast ? TIMING.fastRate : 1));
      return { events: eventsIn(seq.kind, seq.plan, seq.before, seq.t), done: seq.t >= seq.duration, overdue: seq.elapsed >= TIMING.maxLock };
    },
    /** The share of the current tick that the frame about to be drawn has reached (0 to 1). */
    setAlpha(a) { alpha = Math.max(0, Math.min(1, a)); },
    /** The sequence time of the frame being drawn. */
    get drawTime() { return seq ? seq.before + (seq.t - seq.before) * alpha : 0; },
    /** The door fraction of `side` ('L' | 'R') now, as a share of the node's open angle. */
    fraction(side) { return seq && seq.plan.side === side ? doorAt(seq.kind, seq.plan, Math.max(this.drawTime, seq.doorT ?? 0)) : 0; },
    /**
     * Take one hand off the keyed motion to a point of the car frame, or give it back (null):
     * {side: 'L' | 'R', p, x, y (as a grip: palm centre, wrist-to-knuckles, palm normal), w: 0 to 1,
     * lean, twist (added to the torso, times w)}. Cleared when the sequence ends.
     */
    setReach(r) { reaching = seq && r ? r : null; },
    /**
     * vehicle.js, each frame after it has posed the fare's door: set the front doors' angles.
     * A door the fare also uses (a roadster's door_FR) takes the wider of the two.
     */
    poseDoors(fareDoor = null, fareFraction = 0) {
      for (const side of ['L', 'R']) {
        const node = doors[side]?.node;
        if (node) node.rotation.y = node.userData.openAngle * Math.max(this.fraction(side), node === fareDoor ? fareFraction : 0) || 0;
      }
    },
    /** Each frame, after cab.update(...) and before cab.occupants.update(...): pose the driver. */
    update() {
      if (!seq || disposed) return;
      solve(this.drawTime);
    },
    /** The springs' kicks for a tick's events (script.mjs suspensionKick), on the seat this plan uses. */
    kick(suspension, events) {
      if (!seq) return suspension;
      let s = suspension;
      for (const e of events) s = suspensionKick(s, e, seq.plan.seatX, seq.plan.seatZ);
      return s;
    },
    /** The chase camera's subject for the frame being drawn: {pose, lift} for chase.js. */
    camera(car, carLift = 0, footLift = 0.25) {
      if (!seq) return { pose: car, lift: carLift };
      return cameraSubject(car, carLift, seq.foot, footLift, cameraWeight(seq.kind, this.drawTime, seq.duration));
    },
    /**
     * End the sequence. 'exit': pass the walking body's handoff so the walker starts in the
     * driver's last pose; the driver's seat is then empty (occupants.update driverSeated false).
     * 'enter': the driver is in the occupants' exact seated pose at `steer`.
     */
    finish(handoff = null, steer = 0) {
      if (!seq) return;
      if (seq.kind === 'exit' && handoff) {
        seq.from = null;
        solve(seq.duration);
        const pose = readPose(rig.list, rig.root.position, rig.root.quaternion), parent = rig.root.parent;
        parent.updateWorldMatrix(true, false);
        const world = new T.Matrix4().compose(pose.rootPos, pose.rootQuat, new T.Vector3(1, 1, 1)).premultiply(parent.matrixWorld);
        handoff.seedWalker(DRIVER_ID, { names: rig.list.map((b) => b?.name ?? ''), pos: pose.pos, quat: pose.quat, scale: pose.scale, matrixWorld: world });
      }
      lastInfo = { kind: seq.kind, side: seq.plan.side, swing: seq.plan.swing, tight: seq.plan.tight, elapsed: seq.elapsed };
      release(steer);
    },
    /** Drop the sequence at once (a recovery or a reset): the driver is back in the seat. */
    cancel(steer = 0) { release(steer); },
    /** Read-only state for tests and the perf overlay. */
    info() {
      return { active: !!seq, kind: seq?.kind ?? null, side: seq?.plan.side ?? null, swing: seq?.plan.swing ?? null, tight: seq?.plan.tight ?? null,
        t: seq?.t ?? 0, duration: seq?.duration ?? 0, elapsed: seq?.elapsed ?? 0, phase: seq?.phase ?? null,
        door: { L: doors.L ? doors.L.node.rotation.y / doors.L.node.userData.openAngle : null, R: doors.R ? doors.R.node.rotation.y / doors.R.node.userData.openAngle : null },
        doors: Object.keys(doors), driverSide, last: lastInfo };
    },
    /** For tests: the solver's targets at sequence time t. */
    targets,
    dispose() { if (disposed) return; release(); disposed = true; },
  };
}
