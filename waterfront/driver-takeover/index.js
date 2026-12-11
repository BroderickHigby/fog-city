// Taking an occupied parked sports car. Render-side: the civilian seated in a parked sports car
// (the occupants module's own seated body, a crowd character, never the taxi driver), and that
// body pulled out through the open door by the player, down on the pavement, up again, one angry
// arm at the car, and away along the parked row. script.mjs holds the timeline; main.js runs the
// player's side with the ride view's own driver-door module (the walk to the door, the door, the
// get-in, the springs' kick).
//
//   const takeover=createDriverTakeover({scene,renderer,assetRoot,groundAt});
//   takeover.seat(v,view.cabin);                 // a parked occupied car near the viewer
//   takeover.stage(v,view);                      // E: the ride view now draws the car
//   takeover.begin(v,{view,car,plan,space});     // the door sequence starts (the car is `car` now)
//   // each sim tick:  const {events,hold}=takeover.tick(DT,fast);  driverDoor.tick(DT,fast,hold)
//   // each frame:     driverDoor.setReach(takeover.reach()); driverDoor.update(); takeover.frame(dt,{fast,camera})
// No new mesh, texture or clip: the body and its `run` clip are the promenade's.
import * as T from 'three';
import { createOccupants } from '../occupants/index.js';
import { DRIVER_FILE, RIDER_FILES } from '../occupants/roster.mjs';
import { boneList, rocketboxBones } from '../boarding/pose.mjs';
import { fleetDrawLift } from '../family-models.js';
import { worldXZ, localXZ } from '../driver-door/script.mjs';
import { TAKE, PATH, pullPath, bodyAt, holding, reachWeight, controlAt, runPath, runStep, advance, smooth01 } from './script.mjs';
import { gaitRate, clipGroundSpeed, followGround } from './gait.mjs';
import { HumanFeet } from '../../src/render/human-feet.ts';
import { ContactShadows } from '../../src/render/contact-shadows.ts';
import { easeYaw } from '../../src/render/player-body.ts';

export * from './script.mjs';
export * from './gait.mjs';

const UP = new T.Vector3(0, 1, 0);
const _a = new T.Vector3(), _b = new T.Vector3(), _c = new T.Vector3(), _d = new T.Vector3();
const _q = new T.Quaternion(), _q2 = new T.Quaternion(), _q3 = new T.Quaternion();
const wpos = (o, v) => v.setFromMatrixPosition(o.matrixWorld);

/** The points of the body that can touch the ground, with their radius (m). */
const CONTACT = [['L_Hand', 0.035], ['R_Hand', 0.035], ['L_Forearm', 0.05], ['R_Forearm', 0.05], ['L_UpperArm', 0.08], ['R_UpperArm', 0.08],
  ['L_Toe0', 0.03], ['R_Toe0', 0.03], ['L_Foot', 0.075], ['R_Foot', 0.075], ['L_Calf', 0.06], ['R_Calf', 0.06], ['L_Thigh', 0.1], ['R_Thigh', 0.1],
  ['Pelvis', 0.12], ['Spine2', 0.13], ['Head', 0.11]];

/**
 * The civilian's character file for a parked car: stable for its seed, never the taxi driver's body.
 * A record may name its own body (`v.body`: Race Dax's, DAX_FILE): seat() takes that instead.
 */
export function civilianFile(seed) {
  const files = RIDER_FILES.filter((f) => f !== DRIVER_FILE);
  return files[((seed >>> 3) % files.length + files.length) % files.length];
}

/** Bones (a snapshot's order) at seated * k + standing * (1 - k). */
function mixPose(bones, seated, stand, kLegs, kUpper = kLegs, isLeg = null) {
  bones.forEach((b, i) => {
    if (!b) return;
    const k = isLeg && !isLeg[i] ? kUpper : kLegs;
    _q.fromArray(stand.quat, i * 4); _q2.fromArray(seated.quat, i * 4);
    b.quaternion.slerpQuaternions(_q, _q2, k);
    b.position.set(stand.pos[i * 3] + (seated.pos[i * 3] - stand.pos[i * 3]) * k, stand.pos[i * 3 + 1] + (seated.pos[i * 3 + 1] - stand.pos[i * 3 + 1]) * k,
      stand.pos[i * 3 + 2] + (seated.pos[i * 3 + 2] - stand.pos[i * 3 + 2]) * k);
  });
}
/** Swing `bone` so its line to `child` points along world `dir`, by weight w. */
function aim(bone, child, dir, w = 1) {
  if (!(w > 0)) return;
  wpos(child, _a).sub(wpos(bone, _b));
  if (_a.lengthSq() < 1e-12 || dir.lengthSq() < 1e-12) return;
  _q.setFromUnitVectors(_a.normalize(), _c.copy(dir).normalize());
  bone.getWorldQuaternion(_q2).premultiply(_q);
  bone.parent.getWorldQuaternion(_q).invert();
  _q3.copy(_q.multiply(_q2));
  bone.quaternion.slerp(_q3, Math.min(1, w));
  bone.updateWorldMatrix(false, true);
}

/**
 * The ground speed (m/s) of gait `clip` on `root`'s skeleton, from its planted toe (gait.mjs).
 * Poses the bones with a mixer of its own and leaves them where the clip ends.
 */
function measureGait(root, clip) {
  if (!clip) return undefined;
  const mixer = new T.AnimationMixer(root), act = mixer.clipAction(clip);
  act.play();
  const L = root.getObjectByName('Bip01_L_Toe0'), R = root.getObjectByName('Bip01_R_Toe0');
  if (!L || !R) { mixer.stopAllAction(); mixer.uncacheRoot(root); return undefined; }
  const inv = new T.Matrix4(), toes = [], N = 32;
  for (let i = 0; i <= N; i++) {
    mixer.setTime(clip.duration * i / N);
    root.updateMatrixWorld(true);
    inv.copy(root.matrixWorld).invert();
    const l = wpos(L, _a).applyMatrix4(inv), r = wpos(R, _b).applyMatrix4(inv);
    toes.push([[l.y, l.z], [r.y, r.z]]);
  }
  mixer.stopAllAction(); mixer.uncacheRoot(root);
  return clipGroundSpeed(toes, clip.duration);
}

/**
 * Options: scene; renderer and assetRoot (as createOccupants); groundAt(x, z, nearY): the height
 * a walker's shoes rest on at a world point (main.js footSupportHeight), or null; curbAt(x, z):
 * the curb stone's top at a world point, or null (it tells which side of a parked car the sidewalk is).
 */
export function createDriverTakeover({ scene, renderer = null, assetRoot = '/', groundAt = () => null, curbAt = () => null } = {}) {
  const figures = new Map();
  let run = null, lastInfo = null;
  // (a soft shadow under the figure on the ground: it reads as standing on the pavement, not over it)
  const contact = new ContactShadows(1);
  contact.mesh.name = 'takeover:contact-shadow';
  scene.add(contact.mesh);
  contact.begin(); contact.end();

  function figureOf(v) { return figures.get(v) ?? null; }
  function place(fig) {
    const c = fig.v.state;
    fig.holder.position.set(c.x, c.y + fleetDrawLift(c.x, c.z), c.z);
    fig.holder.rotation.set(c.pitch ?? 0, -c.heading, -(c.roll ?? 0), 'YXZ');
  }
  function dispose(fig) {
    fig.mixer?.stopAllAction();
    fig.occ.dispose();
    fig.body?.root.removeFromParent();
    fig.holder.removeFromParent();
    figures.delete(fig.v);
  }
  const floor = (x, z, near) => groundAt(x, z, near + 0.3) ?? near;

  /** Detach the body from the car: from here it is posed in the world. */
  function free(r) {
    const fig = r.fig, body = fig.occ.claimDriver();
    if (!body) return false;
    fig.body = body;
    body.root.updateWorldMatrix(true, true);
    scene.attach(body.root);
    body.mesh.frustumCulled = false;
    // (out of the car the figure casts its shadow, as the walking player's body does)
    body.mesh.castShadow = true;
    // The skeleton and skin go under one `lift` group: HumanFeet raises only that, by the clearance
    // the drawn shoes need over the pavement or a curb top, never the body root itself.
    const lift = new T.Group(); lift.name = 'takeover:lift';
    for (const child of [...body.root.children]) lift.add(child);
    body.root.add(lift);
    r.lift = lift;
    r.root = body.root;
    r.seatQ = body.root.quaternion.clone();
    r.bones = boneList(body.root, body.poses.seated);
    r.isLeg = r.bones.map((b) => !!b && /Thigh|Calf|Foot|Toe/.test(b.name));
    r.B = rocketboxBones(body.root);
    return true;
  }
  const hipCentre = (r, out) => wpos(r.B.L_Thigh, out).add(wpos(r.B.R_Thigh, _d)).multiplyScalar(0.5);
  function lowest(r) {
    let low = Infinity, name = null;
    for (const [n, rad] of CONTACT) { const y = wpos(r.B[n], _a).y - rad; if (y < low) { low = y; name = n; } }
    r.lowName = name;
    return low;
  }
  const facing = (heading) => _q.setFromAxisAngle(UP, -heading);

  /** Pose the freed body for draw time r.Td. */
  function pose(r, dt, camera) {
    const { root, car, sx, path } = r;
    const s = bodyAt(path, r.Td), body = r.fig.body;
    r.phase = s.phase;
    const O = sx < 0 ? 'L' : 'R', I = sx < 0 ? 'R' : 'L';
    const fwd = _b.set(Math.sin(car.heading), 0, -Math.cos(car.heading)).clone(), out = new T.Vector3(Math.cos(car.heading) * sx, 0, Math.sin(car.heading) * sx);
    if (s.phase === 'run') {
      // away along the parked row (or to the player's taxi), on the body's own run clip
      if (!r.runner) {
        const clip = body.clips?.find((c) => c.name === 'run') ?? body.clips?.find((c) => c.name === 'walk');
        // (the stand pose the run blends from: the bones as the angry phase left them, kept before the measure moves them)
        r.fromPose = r.bones.map((b) => b?.quaternion.clone() ?? null);
        r.fromPelvis = r.B.Pelvis.position.clone();
        // (the clip's own ground speed, measured once from its planted toe: the legs play at the run's speed over it)
        r.clipMps = clip ? measureGait(root, clip) : undefined;
        r.fig.mixer = clip ? new T.AnimationMixer(root) : null;
        r.fig.mixer?.clipAction(clip).play();
        r.runner = { x: root.position.x, z: root.position.z, heading: r.heading, speed: 0, at: 0, y: root.position.y };
        r.runFrom = r.Td;
        r.drawYaw = r.heading; r.vy = 0;
        r.feet = new HumanFeet(root, r.lift);
      }
      // (a stride ahead must be free of walls, vehicles, street furniture and people: the game's walking test)
      const from = { x: r.runner.x, y: r.ground ?? r.groundY, z: r.runner.z, heading: r.runner.heading };
      const free = r.space ? (h) => r.space.clearAt(from, from.x + Math.sin(h) * 1.25, from.z - Math.cos(h) * 1.25, 0.3) : null;
      r.runner = { ...runStep(r.runner, r.target ? [r.target] : r.runPoints, dt, free), y: r.runner.y };
      // the legs: the clip at the run's ground speed over the clip's own, so the planted shoe stays put
      r.rate = gaitRate(r.runner.speed, r.clipMps);
      r.fig.mixer?.update(dt * r.rate);
      // (the clip starts from the standing pose: a short blend, so the first stride does not pop)
      const k = 1 - smooth01((r.Td - r.runFrom) / 0.3);
      if (k > 0) {
        r.bones.forEach((b, i) => { if (b && r.fromPose[i]) b.quaternion.slerp(r.fromPose[i], k); });
        r.B.Pelvis.position.lerp(r.fromPelvis, k);
      }
      // the body: turned smoothly to the run's heading, its root on the ground under it
      r.drawYaw = easeYaw(r.drawYaw, r.runner.heading, dt);
      root.quaternion.copy(facing(r.drawYaw));
      const g = floor(r.runner.x, r.runner.z, r.runner.y);
      const h = followGround(r.runner.y, r.vy, g, dt);
      r.runner.y = h.y; r.vy = h.vy;
      root.position.set(r.runner.x, r.runner.y, r.runner.z);
      // the shoes: never into the pavement or a curb (the drawn shoe vertices over the ground at each)
      r.feet.update(true, (x, y, z) => groundAt(x, z, y + 0.3) ?? undefined);
      root.updateMatrixWorld(true);
      r.lowAbove = 0; r.ground = g; r.heading = r.runner.heading;
      r.hips = hipCentre(r, new T.Vector3()).toArray();
      return;
    }
    // 0. where the shoes are in the footwell (the seated pose on the seat): the legs trail to
    // here while the hips go out
    if (!r.feet0) {
      mixPose(r.bones, body.poses.seated, body.poses.stand, 1);
      root.quaternion.copy(r.seatQ); root.updateMatrixWorld(true);
      const p0 = worldXZ(car, sx * path.seat.u, path.seat.z), off = new T.Vector3(p0.x, r.groundY + path.seat.y, p0.z).sub(hipCentre(r, new T.Vector3()));
      r.feet0 = { L: wpos(r.B.L_Foot, new T.Vector3()).add(off), R: wpos(r.B.R_Foot, new T.Vector3()).add(off) };
    }
    // 1. the bones: between the seated pose and the standing one
    mixPose(r.bones, body.poses.seated, body.poses.stand, s.seat, s.upper ?? s.seat, r.isLeg);
    // 2. the body's turn about its hips: yaw to the door's side, tilt along the facing, roll about the spine
    const dir = _c.copy(fwd).multiplyScalar(Math.cos(s.yaw)).addScaledVector(out, Math.sin(s.yaw)).clone();
    // (`lean`: to the door's side, whatever the facing)
    const spine = new T.Vector3().copy(UP).multiplyScalar(Math.cos(s.tilt)).addScaledVector(dir, Math.sin(s.tilt)).addScaledVector(out, Math.sin(s.lean ?? 0)).normalize();
    const q = new T.Quaternion().setFromAxisAngle(spine, s.roll * -sx)
      .multiply(_q.setFromUnitVectors(UP, spine)).multiply(_q2.setFromAxisAngle(UP, -sx * s.yaw)).multiply(r.seatQ);
    const at = worldXZ(car, sx * s.hips.u, s.hips.z);
    if (s.stand > 0) {
      // standing up: turn to face the car
      r.heading = Math.atan2(car.x - at.x, -(car.z - at.z));
      q.slerp(facing(r.heading), s.stand);
    }
    root.quaternion.copy(q);
    root.updateMatrixWorld(true);
    // 3. the hips on their path
    const hip = hipCentre(r, new T.Vector3());
    root.position.add(_a.set(at.x, r.groundY + s.hips.y, at.z).sub(hip));
    root.updateMatrixWorld(true);
    // 3b. the legs trail: first toward the footwell they came from, then in line with the body,
    // so the shoes go out through the door opening above the sill and not through the body side
    if (s.trail > 0 && r.feet0) {
      const m = smooth01((s.hips.u - path.lean.u) / (path.crest.u + 0.3 - path.lean.u));
      for (const S of ['L', 'R']) {
        // (the straight leg is longer than the bent one: its aim is above the shoe's old place, so the shoe stays above the floor)
        const d = r.feet0[S].clone().sub(wpos(r.B[S + '_Thigh'], _a)).addScaledVector(UP, 0.24).multiplyScalar(1 - m).addScaledVector(spine, -0.85 * m);
        aim(r.B[S + '_Thigh'], r.B[S + '_Calf'], d, s.trail);
        aim(r.B[S + '_Calf'], r.B[S + '_Foot'], d, s.trail);
      }
    }
    // 4. the door-side arm: held out to the hand that has it; later one arm up at the car
    if (s.arm > 0 && r.shoulder) {
      const to = wpos(r.shoulder, new T.Vector3()); to.y -= 0.22;
      const from = wpos(r.B[O + '_UpperArm'], new T.Vector3());
      const gap = to.distanceTo(from), w = s.arm * Math.min(1, Math.max(0, (gap - 0.3) / 0.25));
      const d = to.sub(from);
      aim(r.B[O + '_UpperArm'], r.B[O + '_Forearm'], d, w);
      aim(r.B[O + '_Forearm'], r.B[O + '_Hand'], d, w);
    }
    if (s.fist > 0) {
      const toCar = new T.Vector3(car.x - at.x, 0, car.z - at.z).normalize(), side = new T.Vector3(-toCar.z, 0, toCar.x);
      aim(r.B.R_UpperArm, r.B.R_Forearm, new T.Vector3().copy(UP).multiplyScalar(0.55).addScaledVector(toCar, 0.8).addScaledVector(side, 0.25), s.fist);
      aim(r.B.R_Forearm, r.B.R_Hand, new T.Vector3().copy(UP).multiplyScalar(0.9).addScaledVector(toCar, 0.35 + 0.3 * s.shake).addScaledVector(side, -0.2), s.fist);
    }
    // 5. the ground: at rest the lowest point lies on it; in the air nothing goes below it
    const g = floor(at.x, at.z, r.groundY);
    if (s.ground || s.air) {
      const low = lowest(r), gap = g - low;
      if (gap > 0) root.position.y += gap;
      else if (s.ground) root.position.y += gap * Math.min(1, Math.max(0, (r.Td - path.tLand) / 0.09));
      root.updateMatrixWorld(true);
    }
    r.ground = g;
    r.lowAbove = lowest(r) - g;
    r.hips = hipCentre(r, new T.Vector3()).toArray();
    // the point of this body the player's hand has: the door-side arm above the wrist
    r.held = wpos(r.B[O + '_Forearm'], r.held ?? new T.Vector3()).lerp(wpos(r.B[O + '_Hand'], _a), 0.45);
    r.side = I;
    // diagnostics: the hips' height over the sill as they cross it
    if (Math.abs(s.hips.u - r.lay.uBody) < 0.12 && (s.phase === 'hauled' || s.phase === 'thrown')) r.sillClear = Math.min(r.sillClear ?? Infinity, s.hips.y - path.sill);
    void camera;
  }

  return {
    /** True from begin() until the player has control (the simulation holds the car). */
    get active() { return !!run && !run.simDone; },
    /** A figure is out of its car (pulled, down, getting up or running). */
    get busy() { return !!run; },
    has(v) { return figures.has(v); },
    /**
     * Seat a civilian in parked sports car `v` (a createParked record with `occupied`): `cabin` is
     * the model's extras.cabin (the ride view's). The body loads in the background.
     */
    seat(v, cabin) {
      if (figures.has(v) || !v.occupied) return figureOf(v);
      // Race records name a model. Nearby parked cars store a physics object
      // in the same field, which can change after the driver takes a seat.
      const file = typeof v.body === 'string' && v.body ? v.body : civilianFile(v.seed);
      const occ = createOccupants({ assetRoot, renderer, cabin, driver: file });
      const holder = new T.Group(); holder.name = 'takeover:seated:' + v.id;
      const fig = { v, occ, holder, file, body: null, mixer: null, staged: null };
      holder.add(occ.group); scene.add(holder); place(fig);
      figures.set(v, fig);
      return fig;
    },
    /** Put the seated figure of `v` on the parked car's present pose (a parked car can be pushed). */
    place(v) { const fig = figureOf(v); if (fig && !fig.staged && run?.fig !== fig) place(fig); },
    /** Remove the seated figure of `v` (the car is far away, or no longer occupied). */
    unseat(v) { const fig = figureOf(v); if (fig && run?.fig !== fig) dispose(fig); },
    /** The seated figures: [{id, loaded}]. */
    seated() { return [...figures.values()].map((f) => ({ id: f.v.id, loaded: !!f.occ.driverBody(), staged: !!f.staged, file: f.file })); },
    /**
     * Is there room to pull the driver of parked car `v` out by the driver-door `plan` (the
     * driver's own door, and a clear landing beside it)? Ask before stage(): the figure is then
     * on the parked car's own pose. `car`: the car's sim state; `space`: as begin().
     */
    canPull(v, car, plan, space) {
      const fig = figureOf(v), body = fig?.occ.driverBody(), lay = plan?.layout;
      if (!body || !lay || lay.far || fig.staged) return false;
      body.root.updateWorldMatrix(true, true);
      const B = rocketboxBones(body.root), hip = wpos(B.L_Thigh, new T.Vector3()).add(wpos(B.R_Thigh, _d)).multiplyScalar(0.5);
      const [lx, lz] = localXZ(car, hip.x, hip.z), sx = lay.sx;
      const seat = { u: sx * lx, y: hip.y - plan.end.y, z: lz };
      if (!(seat.u > 0)) return false;
      return !!pullPath(lay, seat, (u, z, rad) => { const p = worldXZ(car, sx * u, z); return space.clearAt(car, p.x, p.z, rad); });
    },
    /** Has the seated body of `v` loaded? */
    ready(v) { return !!figureOf(v)?.occ.driverBody(); },
    /** The seated body of `v` ({root, mesh, poses, clips}) or null; claim(v) takes it to pose it out of the seat (trailer/wreck-driver.js). */
    body(v) { return figureOf(v)?.occ.driverBody() ?? null; },
    claim(v) { return figureOf(v)?.occ.claimDriver() ?? null; },
    /** The ride view now draws car `v`: the figure sits in that view's sprung body. */
    stage(v, view) {
      const fig = figureOf(v);
      if (!fig || fig.staged) return;
      fig.staged = view; view.body.add(fig.occ.group);
    },
    /** The car is the parked instance again (the walk to the door was called off). */
    unstage(v) {
      const fig = figureOf(v);
      if (!fig?.staged || run?.fig === fig) return;
      fig.staged = null; fig.holder.add(fig.occ.group); place(fig);
    },
    /**
     * The door sequence starts on occupied car `v`. `view`: its ride view (createCab); `car`: its
     * sim state; `plan`: the driver-door plan in use; `space`: {clearAt(car, x, z, r), standAt(car,
     * x, z, heading)} (waterfront/on-foot.js). Ask canPull() first: there is no version with no
     * room. Returns {short: false, gone}: `gone` is true when the body had not loaded (the figure is removed).
     */
    begin(v, { view, car, plan, space }) {
      const fig = figureOf(v);
      if (!fig || (run && !run.simDone)) return null;
      // (the driver of the car taken before this one may still be on the run: that figure goes)
      if (run) { dispose(run.fig); run = null; }
      this.stage(v, view);
      const lay = plan.layout, sx = lay.sx, body = fig.occ.driverBody();
      const c = { x: car.x, y: car.y, z: car.z, heading: car.heading };
      const groundY = plan.end.y;
      v.occupied = false;
      const r = run = { fig, v, view, car: c, lay, sx, space, T: 0, Td: 0, groundY, short: true, simDone: false, phase: 'seated', path: null, heading: car.heading };
      if (!body) { dispose(fig); run = null; return { short: true, gone: true }; }
      body.root.updateWorldMatrix(true, true);
      const B = rocketboxBones(body.root), hip = wpos(B.L_Thigh, new T.Vector3()).add(wpos(B.R_Thigh, _d)).multiplyScalar(0.5);
      const [lx, lz] = localXZ(c, hip.x, hip.z);
      const seat = { u: sx * lx, y: hip.y - groundY, z: lz };
      const clear = (u, z, rad) => { const p = worldXZ(c, sx * u, z); return space.clearAt(car, p.x, p.z, rad); };
      // canPull() said yes when E was pressed. If a walker has since come into the landing, the
      // first landing is used all the same: the driver is never put somewhere with no motion.
      r.path = pullPath(lay, seat, clear) ?? pullPath(lay, seat);
      r.short = false;
      // The run: along the sidewalk. When the door is on the street side, round the end of the
      // car (the rear first) to the sidewalk on the other side; with no clear way round, or no
      // sidewalk, beside the parked row on the door's side.
      const heightAt = (u, z) => { const p = worldXZ(c, sx * u, z); return floor(p.x, p.z, groundY); };
      // (the side with the curb stone nearer the car's side, or the higher ground, has the sidewalk)
      const stone = (side) => { for (let d = 0.05; d <= 1.85; d += 0.1) { const p = worldXZ(c, side * (lay.uBody + d), 0); if (curbAt(p.x, p.z) != null) return d; } return null; };
      const farCurb = stone(-sx), nearCurb = stone(sx);
      const half = v.model?.dimensions?.halfLength ?? 2.3, zr = r.path.rest.z, uFar = -(lay.uBody + (farCurb ?? 0.45) + 0.8);
      // With no curb data on either side the sidewalk is taken to be on the car's other side: a
      // parked car's driver's door is on the roadway's side (the ground heights do not tell: a
      // street's cross fall is more than a curb's step in the walking ground).
      const sidewalkFar = farCurb != null ? nearCurb == null || farCurb < nearCurb : nearCurb == null;
      void heightAt;
      r.curb = { far: farCurb, near: nearCurb };
      let points = null;
      if (sidewalkFar) for (const dir of [1, -1]) {
        const zc = dir * (half + 0.75);
        // (the way round the end of the car must be clear; further on the run steers round things itself)
        const way = [[lay.uBody + PATH.runOut, zc - dir * 0.5], [0.5, zc + dir * 0.2], [-0.5, zc + dir * 0.2], [uFar, zc + dir * 1.6]];
        const stop = way.findIndex(([u, z]) => !clear(u, z, 0.26));
        (r.crossTest ??= []).push([dir, stop]);
        if (stop < 0) { points = runPath(r.path, lay, dir, { cross: { z: zc, u: uFar } }); r.sidewalk = 'far'; break; }
      }
      if (!points) {
        const pick = [1, -1].find((dir) => [2.5, 5].every((m) => clear(lay.uBody + PATH.runOut, zr + dir * m, 0.3))) ?? 1;
        points = runPath(r.path, lay, pick);
        r.sidewalk = sidewalkFar ? 'blocked' : 'door-side';
      }
      r.runPoints = points.map((p) => worldXZ(c, sx * p.u, p.z));
      r.shoulder = view.occupants.driverBody()?.root.getObjectByName('Bip01_' + (sx < 0 ? 'R' : 'L') + '_UpperArm') ?? null;
      return { short: r.short, gone: false };
    },
    /**
     * One simulation tick. Returns {events, hold}: 'weight-off' when the driver's weight leaves
     * the seat; `hold` while the player's own get-in waits (driverDoor.tick(dt, fast, hold)).
     */
    tick(dt, fast = false) {
      if (!run || run.simDone) return { events: [], hold: false };
      const t0 = run.T;
      run.T = advance(run.T, dt, fast);
      const events = [];
      if (t0 < TAKE.weightOff && run.T >= TAKE.weightOff) events.push('weight-off');
      return { events, hold: holding(run.T) };
    },
    /**
     * Send the driver pulled out of `v` to world point `point` ({ x, z }) when the run starts, instead
     * of along the sidewalk (Race Dax: he runs for the player's taxi). Returns true when that run is `v`'s.
     */
    runTo(v, point) {
      if (!run || run.v !== v) return false;
      run.target = { x: point.x, z: point.z };
      return true;
    },
    /** The player has control: the rest (getting up, the arm, the run) plays at normal speed. */
    release() { if (run) run.simDone = true; },
    /** The player's reaching hand for driverDoor.setReach(): {side, p, x, y, w, lean} in the car frame, or null. */
    reach() {
      const r = run;
      if (!r || !r.held || !r.root) return null;
      const w = reachWeight(r.Td);
      if (!(w > 0)) return null;
      const group = r.view.occupants.group; group.updateWorldMatrix(true, false);
      const p = group.worldToLocal(_a.copy(r.held)).toArray();
      return { side: r.side, p, x: [-r.sx * 0.8, -0.5, -0.33], y: [0, -1, 0], w, lean: 0.3, twist: -r.sx * 0.25 };
    },
    /** Each frame, after driverDoor.update(): pose the figure. `fast`: a move key is held. */
    frame(dt, { fast = false, camera = null } = {}) {
      const r = run;
      if (!r) return;
      r.Td = advance(r.Td, dt, fast && !r.simDone);
      if (!r.root) {
        if (r.Td < TAKE.reach) return;
        if (!free(r)) { dispose(r.fig); run = null; return; }
      }
      pose(r, dt, camera);
      // the contact shadow: under the figure while it is down on the pavement, getting up, or running
      contact.begin();
      if (r.root && r.ground != null && r.hips && (r.phase === 'run' || r.phase === 'slide' || r.phase === 'down' || r.phase === 'rise' || r.phase === 'angry')) {
        const lying = r.phase === 'slide' || r.phase === 'down';
        contact.add(r.hips[0], r.ground, r.hips[2], r.heading ?? 0, lying ? 0.9 : 0.62, lying ? 1.3 : 0.5);
      }
      contact.end();
      lastInfo = this.info();
      // gone: far from the car or from the viewer, or after long enough
      if (r.phase === 'run') {
        const far = Math.hypot(r.runner.x - r.car.x, r.runner.z - r.car.z);
        const seen = camera ? Math.hypot(r.runner.x - camera.position.x, r.runner.z - camera.position.z) : far;
        // (a run sent somewhere (runTo) goes on until its caller ends it, or the longest run)
        if ((!r.target && (far > 70 || seen > PATH.far)) || r.Td - r.runFrom > PATH.maxS) { dispose(r.fig); run = null; contact.begin(); contact.end(); }
      }
    },
    /** Drop everything in flight (a reset): the figure goes. */
    cancel() { if (run) { dispose(run.fig); run = null; } contact.begin(); contact.end(); },
    /** Read-only state for tests. */
    info() {
      const r = run;
      if (!r) return { active: false, busy: false, last: lastInfo && { ...lastInfo, last: undefined } };
      return { active: !r.simDone, busy: true, car: r.v.id, short: r.short, phase: r.phase, t: r.T, drawT: r.Td, controlAt: controlAt(),
        hips: r.hips ?? null, lowAbove: r.lowAbove ?? null, lowest: r.lowName ?? null, ground: r.ground ?? null, sillClear: r.sillClear ?? null,
        landing: r.path && !r.short ? worldXZ(r.car, r.sx * r.path.land.u, r.path.land.z) : null, side: r.lay.side,
        sidewalk: r.sidewalk ?? null, curb: r.curb ?? null, crossTest: r.crossTest ?? null, runner: r.runner ? { x: r.runner.x, y: r.runner.y, z: r.runner.z, speed: r.runner.speed, rate: r.rate ?? null, clipMps: r.clipMps ?? null, lift: r.lift?.position.y ?? 0 } : null };
    },
    dispose() { this.cancel(); for (const fig of [...figures.values()]) dispose(fig); contact.mesh.removeFromParent(); contact.dispose(); },
  };
}
