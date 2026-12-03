// Dax in the wreck, render side (timeline: wreck-driver.mjs). Through the roll his seated body is a child of the
// car's sprung body (race/index.js stages it there while he is pinned), with a lap and shoulder belt drawn across
// it. After rest the body is taken out of the seat (driver-takeover claim(): the promenade's own Rocketbox body,
// its seated and standing poses and its idle clip; no new mesh or clip) and posed in the world: the drop onto
// the roof lining, the crawl out of the window, up onto his feet, the fist at the taxi, then his idle.
import * as T from 'three';
import { boneList, rocketboxBones } from '../boarding/pose.mjs';
import { climbPlan, climbAt, exitSide, exitPoint, toExit } from './wreck-driver.mjs';

const UP = new T.Vector3(0, 1, 0);
const _a = new T.Vector3(), _b = new T.Vector3(), _c = new T.Vector3(), _d = new T.Vector3();
const _q = new T.Quaternion(), _q2 = new T.Quaternion(), _q3 = new T.Quaternion();
const wpos = (o, v) => v.setFromMatrixPosition(o.matrixWorld);
const CONTACT = [['L_Hand', .035], ['R_Hand', .035], ['L_Forearm', .05], ['R_Forearm', .05], ['L_UpperArm', .08], ['R_UpperArm', .08],
  ['L_Toe0', .03], ['R_Toe0', .03], ['L_Foot', .075], ['R_Foot', .075], ['L_Calf', .06], ['R_Calf', .06], ['L_Thigh', .1], ['R_Thigh', .1],
  ['Pelvis', .12], ['Spine2', .13], ['Head', .11]];
const fwdOf = (h, out = new T.Vector3()) => out.set(Math.sin(h), 0, -Math.cos(h));
const facing = (h, out = new T.Quaternion()) => out.setFromAxisAngle(UP, -h);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Bones (a snapshot's order) at seated * k + standing * (1 - k); `kUpper` for the bones that are not legs. */
export function mixPose(bones, seated, stand, kLegs, kUpper = kLegs, isLeg = null) {
  bones.forEach((b, i) => {
    if (!b) return;
    const k = isLeg && !isLeg[i] ? kUpper : kLegs;
    _q.fromArray(stand.quat, i * 4); _q2.fromArray(seated.quat, i * 4);
    b.quaternion.slerpQuaternions(_q, _q2, k);
    for (let j = 0; j < 3; j++) b.position.setComponent(j, stand.pos[i * 3 + j] + (seated.pos[i * 3 + j] - stand.pos[i * 3 + j]) * k);
  });
}
/** Swing `bone` so its line to `child` points along world `dir`, by weight w. */
export function aim(bone, child, dir, w = 1) {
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
 * scene; race (race.test({ daxSeat: true }) gives his car's view and seated body); sim (wreck.mjs); restCar: the
 * car's drawn chassis at rest ({ x, z, heading }); groundAt(x, z); look: the compass heading he shakes his fist
 * along (where the taxi went).
 */
export function createWreckDriver({ scene, race, sim, restCar, groundAt = () => 0, look = 0, climb = null, toward = null }) {
  // (stunt take: `climb` CLIMB overrides (stunt/wreck-dress.mjs STUNT_CLIMB); `toward` { x, z }: he gets out on the side of
  // the car that faces this point (the camera), through the far window if his own is on the other side)
  const plan = climbPlan(sim, climb ?? {});
  const belt = new T.Mesh(new T.BoxGeometry(.055, .006, 1), new T.MeshStandardMaterial({ color: 0x1b1d22, roughness: .8 }));
  belt.name = 'trailer:dax-belt'; belt.visible = false; belt.frustumCulled = false;
  let r = null, last = 0, phase = 'belted', upY = null, minUpY = 1, errors = [];

  function hipCentre(B, out) { return wpos(B.L_Thigh, out).add(wpos(B.R_Thigh, _d)).multiplyScalar(.5); }
  function lowest(B) { let low = Infinity; for (const [n, rad] of CONTACT) low = Math.min(low, wpos(B[n], _a).y - rad); return low; }

  /** The belt across his chest, from the outboard shoulder to the far hip, while he sits in the car. */
  function drawBelt(seat) {
    const body = seat?.body, carBody = seat?.view?.body;
    if (!body || !carBody) { belt.visible = false; return; }
    if (belt.parent !== carBody) carBody.add(belt);
    const B = body.B ??= rocketboxBones(body.root);
    body.root.updateWorldMatrix(true, true);
    // (the chest's front: the car's forward; the belt lies 0.12 m in front of the bones)
    const front = _c.set(0, 0, -1).applyQuaternion(carBody.getWorldQuaternion(_q3));
    const a = wpos(B.L_UpperArm, new T.Vector3()).lerp(wpos(B.L_Clavicle ?? B.Neck, _b), .4).addScaledVector(front, .1);
    const b = wpos(B.R_Thigh, new T.Vector3()).addScaledVector(front, .13);
    carBody.worldToLocal(a); carBody.worldToLocal(b);
    belt.position.copy(a).add(b).multiplyScalar(.5);
    belt.scale.set(1, 1, a.distanceTo(b));
    belt.lookAt(carBody.localToWorld(b.clone()));
    belt.visible = true;
    // the seated figure's up, for the take's check (he turns with the car: upside down on the roof)
    upY = UP.clone().applyQuaternion(body.root.getWorldQuaternion(_q2)).y;
    minUpY = Math.min(minUpY, upY);
  }

  /** Take the body out of the seat at the moment he unbuckles. */
  function claim(seat) {
    const body = seat.claim?.();
    if (!body) return null;
    body.root.updateWorldMatrix(true, true);
    const B = rocketboxBones(body.root);
    const hip = hipCentre(B, new T.Vector3());
    const car = restCar;
    const sx = toward ? ((toward.x - car.x) * Math.cos(car.heading) + (toward.z - car.z) * Math.sin(car.heading) >= 0 ? 1 : -1) : exitSide(car, hip);
    const e = toExit(car, sx, hip.x, hip.z);
    const g0 = groundAt(hip.x, hip.z);
    scene.attach(body.root);
    body.mesh.frustumCulled = false;
    const bones = boneList(body.root, body.poses.seated);
    const idle = body.clips?.find((c) => c.name === 'idle') ?? null;
    return { body, root: body.root, B, bones, isLeg: bones.map((b) => !!b && /Thigh|Calf|Foot|Toe/.test(b.name)), car, sx,
      seatAt: { u: e.u, w: e.w, y: hip.y - g0 }, q0: body.root.quaternion.clone(), mixer: idle ? new T.AnimationMixer(body.root) : null, idle, idleFrom: null };
  }

  function pose(s, t) {
    const { root, B, car, sx } = r, body = r.body;
    const out = new T.Vector3(Math.cos(car.heading) * sx, 0, Math.sin(car.heading) * sx);
    const hOut = Math.atan2(out.x, -out.z);
    const h = hOut + wrap(look - hOut) * s.turn;
    const fwd = fwdOf(h, new T.Vector3());
    // 1. the bones: seated to standing; in his idle at the end
    mixPose(r.bones, body.poses.seated, body.poses.stand, s.seat, s.upper, r.isLeg);
    if (s.phase === 'stand' && r.mixer) {
      if (r.idleFrom === null) { r.idleFrom = t; r.mixer.clipAction(r.idle).play(); }
      const saved = r.bones.map((b) => b && b.quaternion.clone());
      r.mixer.setTime(t - r.idleFrom);
      // (blend in over 0.4 s from the standing pose; the clip's own hips travel is not used: the hips are placed below)
      const k = Math.min(1, (t - r.idleFrom) / .4);
      r.bones.forEach((b, i) => { if (b && saved[i]) b.quaternion.copy(saved[i].slerp(b.quaternion, k)); });
    }
    // 2. the body's turn: lean of the spine along the facing (face down on his belly), turned to the heading
    const spine = new T.Vector3().copy(UP).multiplyScalar(Math.cos(s.tilt)).addScaledVector(fwd, Math.sin(s.tilt)).normalize();
    const q = new T.Quaternion().setFromUnitVectors(UP, spine).multiply(facing(h, _q3));
    // (the drop: from hanging in his seat to face down, inside the car)
    if (s.phase === 'drop') root.quaternion.copy(r.q0).slerp(q, Math.min(1, (t - plan.t0) / (plan.c.drop * .8)));
    else root.quaternion.copy(q);
    root.updateMatrixWorld(true);
    // 3. the hips on their path
    const p = exitPoint(car, sx, s.hips.u, s.hips.w), g = groundAt(p.x, p.z);
    root.position.add(_a.set(p.x, g + s.hips.y, p.z).sub(hipCentre(B, _b)));
    root.updateMatrixWorld(true);
    // 4. the arms: hand over hand out of the window; then the fist at the taxi
    if (s.phase === 'crawl') {
      for (const [S, off] of [['L', 0], ['R', Math.PI]]) {
        const c = Math.sin(s.crawl + off);
        const d = new T.Vector3().copy(fwd).multiplyScalar(.55 + .35 * c).addScaledVector(UP, -1).addScaledVector(out, S === 'L' ? .12 * sx : -.12 * sx);
        aim(B[S + '_UpperArm'], B[S + '_Forearm'], d, .75);
        aim(B[S + '_Forearm'], B[S + '_Hand'], d, .75);
      }
    }
    if (s.hands > 0) {
      // both hands thrown up, a little out and forward, palms open: "what was that?"
      const toward = fwdOf(look, new T.Vector3()), side = new T.Vector3(-toward.z, 0, toward.x);
      for (const [S, k] of [['L', -1], ['R', 1]]) {
        aim(B[S + '_UpperArm'], B[S + '_Forearm'], new T.Vector3().copy(UP).multiplyScalar(.75).addScaledVector(side, .55 * k).addScaledVector(toward, .25), s.hands);
        aim(B[S + '_Forearm'], B[S + '_Hand'], new T.Vector3().copy(UP).multiplyScalar(1).addScaledVector(side, .25 * k).addScaledVector(toward, .1 + .12 * s.shake), s.hands);
      }
    }
    if (s.fist > 0) {
      const toward = fwdOf(look, new T.Vector3()), side = new T.Vector3(-toward.z, 0, toward.x);
      aim(B.R_UpperArm, B.R_Forearm, new T.Vector3().copy(UP).multiplyScalar(.55).addScaledVector(toward, .8).addScaledVector(side, .25), s.fist);
      aim(B.R_Forearm, B.R_Hand, new T.Vector3().copy(UP).multiplyScalar(.9).addScaledVector(toward, .35 + .3 * s.shake).addScaledVector(side, -.2), s.fist);
    }
    // 5. the ground: his lowest point lies on it (on the roof lining the road's height is near enough)
    const gap = g - lowest(B);
    if (s.phase === 'drop') { if (gap > 0) root.position.y += gap; } else root.position.y += gap;
    root.updateMatrixWorld(true);
  }

  /** Where he is at wreck time t (his hips, world): for the stunt take's Dax camera. Before he is out: his seat at rest. */
  function manAt(t) {
    const s = climbAt(plan, t, r?.seatAt);
    if (!r || s.parented) { const g = groundAt(restCar.x, restCar.z); return { x: restCar.x, y: g + .45, z: restCar.z, phase: s.phase }; }
    const p = exitPoint(r.car, r.sx, s.hips.u, s.hips.w);
    return { x: p.x, y: groundAt(p.x, p.z) + s.hips.y, z: p.z, phase: s.phase };
  }

  return {
    plan,
    manAt,
    update(t) {
      try {
        const seat = race.test({ daxSeat: true });
        const s = climbAt(plan, t, r?.seatAt);
        phase = s.phase;
        if (s.parented) { drawBelt(seat); last = t; return; }
        belt.visible = false;
        if (!r) { r = claim(seat); if (!r) return; }
        pose(climbAt(plan, t, r.seatAt), t);
        last = t;
      } catch (error) { if (errors.length < 3) errors.push(String(error.message ?? error)); }
    },
    info: () => ({ phase, side: r?.sx ?? null, seatAt: r?.seatAt ?? null, upY: upY === null ? null : +upY.toFixed(3), minUpY: +minUpY.toFixed(3), hips: r ? hipCentre(r.B, new T.Vector3()).toArray().map((v) => +v.toFixed(2)) : null,
      plan: { t0: +plan.t0.toFixed(2), tRise: +plan.tRise.toFixed(2), tStand: +plan.tStand.toFixed(2), end: +plan.end.toFixed(2) }, last, errors: errors.slice() }),
  };
}
