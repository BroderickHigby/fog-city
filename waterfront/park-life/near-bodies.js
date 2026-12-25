// The nearest park-life adults as the game's skinned crowd bodies (public/models/crowd, Microsoft
// Rocketbox, MIT), posed from the same rig.mjs joints as the instanced figures: the pelvis, chest
// and head take the solved frames as rotations, and each limb bone is turned so its child joint
// lies along the solved limb. Outfits load only when someone is near; until then, and if a file
// fails, the instanced figure stays. Parks, race fans, the baths and the two jumps share one copy of
// each outfit. On a phone (crowd-avatar-compact.ts saveCrowdMemory) an outfit nobody wears for a
// while goes, and is read again when it is next wanted.
import * as T from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { createGltfLoader } from '../../src/render/gltf-loader.ts';
import { compactCrowdAvatar, crowdMemory } from '../../src/render/crowd-avatar-compact.ts';
import { HumanFeet } from '../../src/render/human-feet.ts';
import { HAIR_ALPHA_CUT, disposeBodyPrototype } from '../../src/render/player-body.ts';
import { CAST } from '../occupants/roster.mjs';
import { discoLook, discoWardrobe } from '../promenade/disco.mjs';
import { headphoneMount, pressHair } from './headphones.js';
import { createStandIns } from '../air-perf/hand-over.js';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';

export const NEAR_MAX = 10;
const FORGET_S = 8;
const BONES = ['Pelvis', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'MJaw',
  ...['L', 'R'].flatMap((s) => ['Clavicle', 'UpperArm', 'Forearm', 'Hand', 'Thigh', 'Calf', 'Foot', 'Toe0'].map((n) => s + '_' + n))];

const LIMBS = ['Pelvis', 'L_UpperArm', 'R_UpperArm', 'L_Forearm', 'R_Forearm', 'L_Hand', 'R_Hand', 'L_Thigh', 'R_Thigh', 'L_Calf', 'R_Calf', 'L_Foot', 'R_Foot'];
export const outfitOf = (m) => CAST[(m.seed >>> 3) % CAST.length];

export function parkPrint(m) {
  if (m.kind !== 'adult' || m.sport || m.vest || m.skates || m.role === 'runner' || m.role === 'skater') return null;
  return discoLook(m.seed, outfitOf(m), m.role === 'dancer');
}

const templates = new Map(); // url -> { state, gltf, height, worn: the bodies made from it, asked: when it was last wanted (ms) }
const wardrobe = discoWardrobe(), dancers = discoWardrobe();
let loader = null, sweeper = null;

function request(url) {
  let rec = templates.get(url);
  if (!rec) {
    rec = { state: 'loading', worn: 0 };
    templates.set(url, rec);
    loader ??= createGltfLoader();
    loader.loadAsync(CITY_ASSET_ROOT + url).then(async (gltf) => {
      try { await compactCrowdAvatar(gltf.scene, { alphaTest: HAIR_ALPHA_CUT }); } catch { /* keep the authored primitives */ }
      const box = new T.Box3().setFromObject(gltf.scene);
      rec.gltf = gltf; rec.height = box.max.y - box.min.y;
      // park-fun: a body whose limb bones cannot be found would stand in its bind pose (a T-pose): keep the instanced figure
      rec.state = LIMBS.every((n) => gltf.scene.getObjectByName('Bip01_' + n)) ? 'ready' : 'failed';
    }).catch(() => { rec.state = 'failed'; });
    // (a timer: a park that falls asleep does not call end() any more)
    if (crowdMemory().keepS < Infinity && !sweeper) { sweeper = setInterval(sweepOutfits, 2000); sweeper.unref?.(); }
  }
  rec.asked = performance.now();
  return rec;
}
/** Lets the outfits go that nobody has worn or wanted for the time a phone keeps them. */
export function sweepOutfits(now = performance.now(), keepS = crowdMemory().keepS) {
  for (const [url, rec] of templates) {
    if (rec.state !== 'ready' || rec.worn || now - rec.asked <= keepS * 1000) continue;
    templates.delete(url);
    disposeBodyPrototype(rec.gltf.scene, { keepPrograms: true });
  }
  if (!templates.size) { clearInterval(sweeper); sweeper = null; }
}

export function createNearBodies(parent, max = NEAR_MAX, { shoeContact = false } = {}) {
  const pool = [], standsIn = createStandIns();
  const group = new T.Group(); group.name = 'park-life near bodies'; parent.add(group);
  const q = new T.Quaternion(), q2 = new T.Quaternion(), pq = new T.Quaternion(), aq = new T.Quaternion(), aqi = new T.Quaternion();
  const v1 = new T.Vector3(), v2 = new T.Vector3(), v3 = new T.Vector3(), m3 = new T.Matrix4();
  let clock = 0;

  function makeBody(url, print, phones) {
    const rec = templates.get(url);
    rec.worn++;
    const body = clone(rec.gltf.scene);
    const anchor = new T.Group();
    group.add(anchor);
    const stance = shoeContact ? new T.Group() : anchor;
    if (shoeContact) anchor.add(stance);
    stance.add(body);
    const restY = body.position.y;
    body.traverse((o) => { if (o.isSkinnedMesh) { o.frustumCulled = false; o.castShadow = false; } });
    if (print) body.traverse(o => {
      if (!o.userData.crowdCompact) return;
      // The dancer and ordinary walker may share a print but wear their hair differently.
      const start = o.geometry.attributes.position.count;
      (phones ? dancers : wardrobe).fit(o, print, url);
      if (phones) pressHair(o, start);
    });
    const bones = {};
    for (const n of BONES) bones[n] = body.getObjectByName('Bip01_' + n) ?? null;
    bones.root = body.getObjectByName('Bip01');
    // rest: the idle clip's first frame
    const idle = rec.gltf.animations.find((a) => a.name === 'idle');
    if (idle) { const mixer = new T.AnimationMixer(body); mixer.clipAction(idle).play(); mixer.update(0); mixer.stopAllAction(); }
    const base = new Map();
    body.traverse((o) => { if (o.isBone) base.set(o, [o.quaternion.clone(), o.position.clone()]); });
    anchor.updateMatrixWorld(true);
    const left = bones.L_UpperArm ? anchor.worldToLocal(bones.L_UpperArm.getWorldPosition(new T.Vector3())).x : -1;
    const feet = shoeContact ? new HumanFeet(anchor, stance) : null;
    // The authored ankle-to-toe bone slopes down about 36 degrees with
    // a flat sole. The stick rig points at the shoe tip, much farther out.
    // Store each shoe's neutral rotation with its bind toe-out removed.
    const soles = {};
    if (feet) for (const side of ['L', 'R']) {
      const foot = bones[side + '_Foot'], toe = bones[side + '_Toe0'];
      if (!foot || !toe) continue;
      anchor.getWorldQuaternion(aqi).invert();
      toe.getWorldPosition(v1).sub(foot.getWorldPosition(v2)).applyQuaternion(aqi);
      const yaw = Math.atan2(v1.x, -v1.z);
      soles[side] = foot.getWorldQuaternion(new T.Quaternion()).premultiply(aqi)
        .premultiply(q.setFromAxisAngle(up, yaw));
    }
    return { url, rec, print, phones, anchor, body, bones, base, feet, soles, stance, restY, height: rec.height, flip: left > 0, member: null, seen: 0 };
  }

  // Rotate a bone by dq (a rotation in the anchor's frame), keeping its children attached.
  function rotate(bone, dq) {
    if (!bone) return;
    bone.parent.getWorldQuaternion(pq);
    bone.getWorldQuaternion(q2);
    q.copy(aq).multiply(dq).multiply(aqi); // anchor frame -> world
    q2.premultiply(q);
    bone.quaternion.copy(pq.invert().multiply(q2));
    bone.updateMatrixWorld(true);
  }
  // Turn `bone` so that `child` lies along direction dir (anchor frame).
  function aim(bone, child, dir) {
    if (!bone || !child) return;
    bone.getWorldPosition(v1); child.getWorldPosition(v2);
    v2.sub(v1).normalize();
    v3.set(dir[0], dir[1], dir[2]).normalize().applyQuaternion(aq);
    q.setFromUnitVectors(v2, v3);
    bone.parent.getWorldQuaternion(pq);
    bone.getWorldQuaternion(q2);
    q2.premultiply(q);
    bone.quaternion.copy(pq.invert().multiply(q2));
    bone.updateMatrixWorld(true);
  }
  const up = new T.Vector3(0, 1, 0);
  const rotQ = (R, out) => { m3.set(R[0], R[1], R[2], 0, R[3], R[4], R[5], 0, R[6], R[7], R[8], 0, 0, 0, 0, 1); return out.setFromRotationMatrix(m3); };
  const qa = new T.Quaternion(), qb = new T.Quaternion(), qc = new T.Quaternion();
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

  function pose(b, e, j) {
    const { anchor, bones } = b, s = e.m.d.H / b.height;
    if (b.feet) {
      b.body.position.y = b.restY;
      b.stance.position.y = 0;
    }
    anchor.position.set(e.wx, e.wy, e.wz); anchor.rotation.set(0, -e.wh, 0); anchor.scale.setScalar(s);
    for (const [bone, [bq, bp]] of b.base) { bone.quaternion.copy(bq); bone.position.copy(bp); }
    anchor.updateMatrixWorld(true);
    anchor.getWorldQuaternion(aq); aqi.copy(aq).invert();
    // pelvis to the solved hip centre
    const pel = bones.Pelvis ?? bones.root;
    if (bones.root && pel) {
      pel.getWorldPosition(v1); anchor.worldToLocal(v1);
      const want = v2.set(j.P[0] / s, j.P[1] / s, j.P[2] / s);
      const delta = want.sub(v1);
      // move the biped root by delta (anchor frame -> root parent frame)
      v3.copy(delta).applyQuaternion(aq).multiplyScalar(s);
      bones.root.parent.getWorldQuaternion(pq); bones.root.parent.getWorldScale(v1);
      v3.applyQuaternion(pq.invert()).divide(v1);
      bones.root.position.add(v3);
      bones.root.updateMatrixWorld(true);
    }
    rotQ(j.Rp, qa); rotate(pel, qa);
    // chest relative to the pelvis, split over two spine bones
    rotQ(j.Rc, qb); qc.copy(qa).invert().premultiply(qb); // qb * qa^-1
    const half = new T.Quaternion().slerp(qc, 0.5);
    rotate(bones.Spine1, half); rotate(bones.Spine2, half);
    rotQ(j.Rh, qa); qc.copy(qb).invert().premultiply(qa);
    const part = new T.Quaternion().slerp(qc, 0.4); rotate(bones.Neck, part); rotate(bones.Head, new T.Quaternion().slerp(qc, 0.6));
    if (bones.MJaw && j.mouth > 0.01) rotate(bones.MJaw, new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), 0.22 * j.mouth));
    const upright = (e.m.role === 'dancer' || e.m.role === 'visitor') && !e.pose.ground;
    const L = b.flip ? 'R' : 'L', R = b.flip ? 'L' : 'R';
    for (const [side, sh, el, wr, hip, kn, an, to] of [[L, j.shL, j.elL, j.wrL, j.hipL, j.knL, j.anL, j.toL], [R, j.shR, j.elR, j.wrR, j.hipR, j.knR, j.anR, j.toR]]) {
      aim(bones[side + '_UpperArm'], bones[side + '_Forearm'], sub(el, sh));
      aim(bones[side + '_Forearm'], bones[side + '_Hand'], sub(wr, el));
      aim(bones[side + '_Thigh'], bones[side + '_Calf'], sub(kn, hip));
      aim(bones[side + '_Calf'], bones[side + '_Foot'], sub(an, kn));
      const foot = bones[side + '_Foot'];
      if (upright && b.soles[side] && !(side === L ? e.pose.pointL : e.pose.pointR)) {
        // Turn the whole shoe with the step, without importing shin roll.
        const yaw = Math.atan2(to[0] - an[0], an[2] - to[2]);
        foot.parent.getWorldQuaternion(pq).invert();
        foot.quaternion.copy(pq).multiply(aq).multiply(q.setFromAxisAngle(up, -yaw)).multiply(b.soles[side]);
        foot.updateMatrixWorld(true);
      } else if (bones[side + '_Toe0']) aim(foot, bones[side + '_Toe0'], sub(to, an));
    }
    // stand on the ground: put the lower foot where the solved lower ankle is
    if (!e.pose.ground && bones.L_Foot && bones.R_Foot && bones.root) {
      const fl = anchor.worldToLocal(bones.L_Foot.getWorldPosition(v1)).y, fr = anchor.worldToLocal(bones.R_Foot.getWorldPosition(v2)).y;
      const want = Math.min(j.anL[1], j.anR[1]) / s, have = Math.min(fl, fr);
      if (b.feet) {
        // Keep the support frame at the actual deck, even while the ankle
        // target moves. Contact uses the posed sole, including the toe.
        b.body.position.y += want - have;
        b.feet.update(false);
      } else anchor.position.y += (want - have) * s;
    }
    anchor.visible = true;
    return b.feet ? b.stance.position.y * s : 0;
  }

  function release(b) {
    b.anchor.removeFromParent();
    const skeletons = new Set(); b.body.traverse((o) => { if (o.isSkinnedMesh) skeletons.add(o.skeleton); });
    for (const s of skeletons) s.dispose();
    b.rec.worn--; b.rec.asked = performance.now();
  }

  return {
    group,
    /** Of the candidates (nearest first), those that get a skinned body this frame. */
    choose(list) {
      const chosen = new Set();
      for (const e of list) {
        if (chosen.size >= max) break;
        const rec = request(outfitOf(e.m));
        if (rec.state === 'ready') chosen.add(e);
      }
      return chosen;
    },
    begin() { for (const b of pool) b.used = false; },
    draw(e, j) {
      const url = outfitOf(e.m), print = e.m.look?.print, phones = !!e.m.phones;
      let b = pool.find((p) => p.member === e.m && p.url === url);
      if (!b) b = pool.find((p) => !p.used && p.url === url && p.print === print && p.phones === phones && clock - p.seen > 0.5);
      if (!b) { b = makeBody(url, print, phones); pool.push(b); }
      b.member = e.m; b.used = true; b.seen = clock;
      return pose(b, e, j);
    },
    /** Must the instanced figure be drawn as well? The programs and pictures of its new body are not ready then. */
    coming(member) {
      const b = pool.find((p) => p.used && p.member === member);
      return b !== undefined && standsIn(b.anchor);
    },
    headphones(member, out) {
      const b = pool.find(p => p.used && p.member === member);
      if (!b) return null;
      if (b.mount === undefined) b.mount = headphoneMount(b.body);
      return b.mount?.(parent, out) ?? null;
    },
    end(dt) {
      clock += dt;
      for (let i = pool.length - 1; i >= 0; i--) {
        const b = pool[i];
        if (!b.used) b.anchor.visible = false;
        if (!b.used && clock - b.seen > FORGET_S) { release(b); pool.splice(i, 1); }
      }
    },
    /** The place falls asleep: its bodies go now, since end() will not be called. */
    rest() { for (const b of pool) release(b); pool.length = 0; },
    info: () => ({ pool: pool.length, templates: [...templates.values()].map((r) => r.state) }),
  };
}
