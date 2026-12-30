// The nearest park-life adults as the game's skinned crowd bodies (public/models/crowd, Microsoft
// Rocketbox, MIT), posed from the same rig.mjs joints as the instanced figures: the pelvis, chest
// and head take the solved frames as rotations, and each limb bone is turned so its child joint
// lies along the solved limb. The outfit files are loaded once for the whole page, and before people are
// close (ahead()); somebody close whose file is not there yet wears one that is, until the player looks away.
import * as T from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { createGltfLoader } from '../../src/render/gltf-loader.ts';
import { CROWD_FILES } from '../../src/render/crowd-humans.ts';
import { crowdPrototype } from '../../src/render/crowd-prototypes.ts';
import { compactCrowdAvatar, onlyRead } from '../../src/render/crowd-avatar-compact.ts';
import { HumanFeet } from '../../src/render/human-feet.ts';
import { HAIR_ALPHA_CUT } from '../../src/render/player-body.ts';
import { discoLook, discoWardrobe } from '../promenade/disco.mjs';
import { heldSkeleton } from './held-skeleton.mjs';
import { headphoneMount, pressHair } from './headphones.js';
import { lookFor } from './figures.js';
import { outfitLook } from './outfit-looks.mjs';
import { hideBones } from '../../src/render/bone-walk.ts';
import { createStandIns } from '../air-perf/hand-over.js';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';

export const NEAR_MAX = 10;
/** [from m, seconds between two poses]: far bodies take a new pose less often, but they stand and turn where they must in every frame. */
const POSE_EVERY = [[40, 0.095], [24, 0.06], [12, 0.03]];
const FORGET_S = 8;
/** Nobody stands closer than this as an instanced figure while any outfit is loaded (m). */
export const CLOSE_M = 12;
/** How far away people already have their outfit fetched (m), and how many files at the same time. */
export const AHEAD_M = 150;
const AHEAD_FILES = 2, TRIES = 3, RETRY_MS = 4000;
const BONES = ['Pelvis', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'MJaw',
  ...['L', 'R'].flatMap((s) => ['Clavicle', 'UpperArm', 'Forearm', 'Hand', 'Thigh', 'Calf', 'Foot', 'Toe0'].map((n) => s + '_' + n))];
const FINGERS = [1, 2, 3, 4], CURL = [['', 0.45], ['1', 0.9], ['2', 0.6]];
const GRIP_TURN = 1.7, GRIP_LEAN = 0.6; // how far a forearm and hand turn to hold a cup upright, and how far the cup may lean (rad)
const CUP_R = 0.038, CUP_OUT = 0.058; // a cup and half a finger; its middle in front of the knuckles (m)

const LIMBS = ['Pelvis', 'L_UpperArm', 'R_UpperArm', 'L_Forearm', 'R_Forearm', 'L_Hand', 'R_Hand', 'L_Thigh', 'R_Thigh', 'L_Calf', 'R_Calf', 'L_Foot', 'R_Foot'];
/** The file a member wears: its own `file` when it has one (the riders at the top of Hawk Hill wear the runners' kit), else one of the crowd's by its seed. */
export const outfitOf = (m) => m.file ?? CROWD_FILES[(m.seed >>> 3) % CROWD_FILES.length];

export function parkPrint(m) {
  if (m.kind !== 'adult' || m.sport || m.vest || m.skates || m.role === 'runner' || m.role === 'skater') return null;
  // the Haight's drummers and dancers always wear the 1970s prints
  return discoLook(m.seed, outfitOf(m), m.role === 'dancer' || m.hippie === true);
}

// One set of outfits for every place in the city: url -> { state, tries, at, gltf, height }.
const templates = new Map();
let loader = null, wardrobe = null, dancers = null;

function load(url) {
  let rec = templates.get(url);
  if (!rec) templates.set(url, rec = { state: 'new', tries: 0, at: 0 });
  if (rec.state === 'failed' && rec.tries < TRIES && performance.now() - rec.at > RETRY_MS) rec.state = 'new';
  if (rec.state !== 'new') return rec;
  rec.state = 'loading'; rec.tries++;
  // (the sidewalk crowd wears the same files: one parsed copy for the whole page, never given back)
  const read = async () => {
    // (a crowd file by its name under the city's assets; a member's own file by its full address)
    const r = await fetch(/^(\/|[a-z]+:)/i.test(url) ? url : CITY_ASSET_ROOT + url);
    if (!r.ok) throw Error(url + ' ' + r.status);
    return new Uint8Array(await r.arrayBuffer());
  };
  crowdPrototype(url, read, async (bytes) => {
    loader ??= createGltfLoader().register(onlyRead);
    const gltf = await loader.parseAsync(bytes.buffer, '');
    try { await compactCrowdAvatar(gltf.scene, { alphaTest: HAIR_ALPHA_CUT, side: T.FrontSide }); } catch { /* keep the authored primitives */ }
    return gltf;
  }).then(({ gltf }) => {
    const box = new T.Box3().setFromObject(gltf.scene);
    rec.gltf = gltf; rec.height = box.max.y - box.min.y;
    // park-fun: a body whose limb bones cannot be found would stand in its bind pose (a T-pose): keep the instanced figure
    rec.state = LIMBS.every((n) => gltf.scene.getObjectByName('Bip01_' + n)) ? 'ready' : 'failed';
  }).catch(() => { rec.state = 'failed'; }).finally(() => { rec.at = performance.now(); });
  return rec;
}

/** A loaded outfit for somebody whose own is not there yet: a woman's for a woman where there is one. */
export function standIn(url, seed, ready) {
  const kind = (u) => u.split('/').pop().split('_')[0], same = ready.filter((u) => kind(u) === kind(url));
  const from = same.length ? same : ready;
  return from.length ? from[(seed >>> 3) % from.length] : null;
}

/** The figure's look of somebody whose real body is outfitOf(m): the same clothes, hair and skin from far away. */
export function lookLike(m) {
  const plain = m.kind === 'adult' && !(m.sport || m.vest || m.skates || m.role === 'runner' || m.role === 'skater');
  const body = plain ? outfitLook(outfitOf(m)) : null, print = plain ? parkPrint(m) : null;
  if (!body) return lookFor(m, print);
  return print ? { ...lookFor(m, print), skin: body.skin } : body;
}

export function createNearBodies(parent, max = NEAR_MAX, { shoeContact = false } = {}) {
  wardrobe ??= discoWardrobe(); dancers ??= discoWardrobe();
  const borrowed = new Map(); // member -> { url, seen }: the outfit worn while the own file loads
  const standsIn = createStandIns();
  const pool = [];
  const group = new T.Group(); group.name = 'park-life near bodies'; parent.add(group);
  const q = new T.Quaternion(), q2 = new T.Quaternion(), pq = new T.Quaternion(), aq = new T.Quaternion(), aqi = new T.Quaternion();
  const v1 = new T.Vector3(), v2 = new T.Vector3(), v3 = new T.Vector3(), m3 = new T.Matrix4();
  let clock = 0;

  function wears(m) {
    const own = outfitOf(m), b = borrowed.get(m);
    if (!b) return own;
    if (clock - b.seen > 0.5 && load(own).state === 'ready') { borrowed.delete(m); return own; }
    return b.url;
  }
  function outfitFor(e) {
    const url = wears(e.m);
    if (load(url).state === 'ready') return url;
    if (e.dist > CLOSE_M) return null;
    const other = standIn(url, e.m.seed, CROWD_FILES.filter((f) => templates.get(f)?.state === 'ready'));
    if (other) borrowed.set(e.m, { url: other, seen: clock });
    return other;
  }

  function makeBody(url, print, phones) {
    const rec = templates.get(url);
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
    // (one walk for all names: a search for each of them reads the whole body fifty times)
    const byName = new Map();
    body.traverse((o) => { if (!byName.has(o.name)) byName.set(o.name, o); });
    const bones = {}, named = (n) => byName.get('Bip01_' + n) ?? null;
    for (const n of BONES) bones[n] = named(n);
    for (const s of ['L', 'R']) for (const f of FINGERS) for (const [n] of CURL) bones[`${s}_Finger${f}${n}`] = named(`${s}_Finger${f}${n}`);
    bones.root = byName.get('Bip01');
    hideBones(body);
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
    return { url, print, phones, anchor, body, bones, base, feet, soles, stance, restY, bonesHeld: heldSkeleton(body), height: rec.height, flip: left > 0, member: null, seen: 0 };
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

  const turnBone = (bone, axis, angle) => {
    q.setFromAxisAngle(axis, angle); bone.parent.getWorldQuaternion(pq); bone.getWorldQuaternion(q2);
    bone.quaternion.copy(pq.invert().multiply(q2.premultiply(q)));
    bone.updateMatrixWorld(true);
  };
  const gh = new T.Vector3(), gk = new T.Vector3(), g1 = new T.Vector3(), g4 = new T.Vector3(), along = new T.Vector3(), across = new T.Vector3(), palmward = new T.Vector3(), wanted = new T.Vector3();
  // The hand's own frame: along the fingers, across from the little finger to the index finger, and out of the palm.
  function handFrame(b, side, right) {
    b.bones[side + '_Hand'].getWorldPosition(gh); b.bones[side + '_Finger1'].getWorldPosition(g1); b.bones[side + '_Finger4'].getWorldPosition(g4);
    gk.addVectors(g1, g4).multiplyScalar(0.5);
    along.subVectors(gk, gh).normalize(); across.subVectors(g1, g4); across.addScaledVector(along, -across.dot(along)).normalize();
    palmward.crossVectors(across, along); if (!right) palmward.negate();
  }
  const cupAt = new T.Vector3(), cupUp = new T.Vector3();
  function cupPlace(at, upward) {
    const lean = Math.acos(Math.max(-1, Math.min(1, across.y)));
    upward.copy(across); if (lean > GRIP_LEAN) upward.lerp(up, 1 - GRIP_LEAN / lean).normalize();
    at.copy(gk).addScaledVector(palmward, CUP_OUT).addScaledVector(along, 0.012);
  }
  const sideOf = (b, joint) => ((joint === 'wrL') !== b.flip ? 'L' : 'R');
  const hasHand = (b, side) => FINGERS.every((f) => CURL.every(([n]) => b.bones[`${side}_Finger${f}${n}`])) && b.bones[side + '_Hand'] && b.bones[side + '_Forearm'];
  /** Close a hand around something upright: thumb side up, the fingers round it. */
  function grip(b, joint) {
    const side = sideOf(b, joint), right = joint === 'wrR';
    if (!hasHand(b, side)) return;
    handFrame(b, side, right);
    wanted.copy(up).addScaledVector(along, -along.y);
    if (wanted.length() > 0.25) {
      wanted.normalize();
      const turn = Math.max(-GRIP_TURN, Math.min(GRIP_TURN, Math.atan2(v1.crossVectors(across, wanted).dot(along), across.dot(wanted))));
      v3.copy(along);
      turnBone(b.bones[side + '_Forearm'], v3, turn * 0.5); // half in the forearm, as an arm does
      turnBone(b.bones[side + '_Hand'], v3, turn * 0.5);
      handFrame(b, side, right);
    }
    cupPlace(cupAt, cupUp);
    v3.crossVectors(along, palmward).normalize();
    // each finger closes as far as the cup lets it
    for (const f of FINGERS) {
      const joints = CURL.map(([n]) => b.bones[`${side}_Finger${f}${n}`]), tip = joints[2];
      for (const part of [0.25, 0.15, 0.15, 0.15, 0.15, 0.15]) {
        for (const [i, [, a]] of CURL.entries()) turnBone(joints[i], v3, a * part);
        tip.getWorldPosition(v1).sub(cupAt); v1.addScaledVector(cupUp, -v1.dot(cupUp));
        if (v1.length() < CUP_R + 0.006) break;
      }
    }
  }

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
    if (e.m.holds) grip(b, e.m.holds);
    anchor.visible = true;
    return b.feet ? b.stance.position.y * s : 0;
  }

  return {
    group,
    /** Of the candidates (nearest first), those that get a skinned body this frame. */
    choose(list) {
      const chosen = new Set();
      for (const e of list) {
        if (chosen.size >= max) break;
        if (outfitFor(e)) chosen.add(e);
      }
      return chosen;
    },
    /** Fetch the outfits of people who are not near yet (nearest first), a few files at a time. */
    ahead(list) {
      let busy = 0;
      for (const rec of templates.values()) if (rec.state === 'loading') busy++;
      for (const e of list) {
        if (busy >= AHEAD_FILES) return;
        const url = outfitOf(e.m), was = templates.get(url)?.tries ?? 0;
        if (load(url).tries > was) busy++;
      }
    },
    begin() { for (const b of pool) b.used = false; },
    draw(e, j) {
      const url = wears(e.m), print = e.m.look?.print, phones = !!e.m.phones;
      if (borrowed.has(e.m)) borrowed.get(e.m).seen = clock;
      let b = pool.find((p) => p.member === e.m && p.url === url);
      if (!b) b = pool.find((p) => !p.used && p.url === url && p.print === print && p.phones === phones && clock - p.seen > 0.5);
      if (!b) { b = makeBody(url, print, phones); pool.push(b); }
      const kept = b.member === e.m && b.anchor.visible;
      b.member = e.m; b.used = true; b.seen = clock;
      const every = POSE_EVERY.find(([m]) => e.dist > m)?.[1] ?? 0;
      if (kept && clock - b.posed < every) {
        b.bonesHeld.keep();
        b.anchor.position.set(e.wx, e.wy + b.sunk, e.wz); b.anchor.rotation.set(0, -e.wh, 0);
        return b.lift;
      }
      b.posed = clock; b.bonesHeld.pose();
      b.lift = pose(b, e, j);
      b.sunk = b.anchor.position.y - e.wy;
      return b.lift;
    },
    /** The palm ('wrL' or 'wrR') of somebody drawn as a real body in this frame, in the parent's frame: [x, y, z] or null. */
    palm(member, joint) {
      const b = pool.find((p) => p.used && p.member === member);
      if (!b) return null;
      const side = sideOf(b, joint), hand = b.bones[side + '_Hand'], elbow = b.bones[side + '_Forearm'];
      if (!hand || !elbow) return null;
      hand.getWorldPosition(v1); elbow.getWorldPosition(v2);
      v2.sub(v1).normalize(); v1.addScaledVector(v2, -0.08);
      parent.worldToLocal(v1);
      return [v1.x, v1.y, v1.z];
    },
    /** The place of a cup in a hand that `holds` one: its middle and which way is up for it, in the parent's frame; null if this body has none. */
    held(member, joint, at, upward) {
      const b = pool.find((p) => p.used && p.member === member);
      if (!b || member.holds !== joint || !hasHand(b, sideOf(b, joint))) return false;
      handFrame(b, sideOf(b, joint), joint === 'wrR');
      cupPlace(at, upward);
      parent.worldToLocal(at);
      return true;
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
        if (!b.used && clock - b.seen > FORGET_S) {
          b.anchor.removeFromParent();
          const skeletons = new Set(); b.body.traverse((o) => { if (o.isSkinnedMesh) skeletons.add(o.skeleton); });
          for (const s of skeletons) s.dispose();
          pool.splice(i, 1);
        }
      }
    },
    info: () => ({ pool: pool.length, templates: [...templates.values()].map((r) => r.state) }),
  };
}
