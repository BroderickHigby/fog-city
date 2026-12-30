// The player's authored human model is independent of world quality settings. Geometry,
// clips and base materials are shared; every player owns a skeleton and animation mixer.
// The player moves with the Mixamo locomotion bank (MIXAMO_MOTION_FILE: idle, walk, jog, run) when
// it loads, else the model's own baked clips. Getting out of a car's way (the sim's dodge) plays
// real clips on the same skeleton: Rocketbox's from PLAYER_DODGE_FILE (assets/imports/rocketbox/
// clips.py: a startled push-off, a sprint, pulling up, brushing off once clear) and Mixamo's from
// MIXAMO_DODGE_FILE (assets/imports/mixamo/build.ts: a stumble back for the override, a flinch on
// a sidestep), between the jog or run matched to the body's speed (human-motion.ts).
import * as THREE from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { createGltfLoader } from "./gltf-loader.ts";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";
import type { DodgeState } from "../sim/contract.ts";
import { MOTIONS, ONCE, motionFor, type Motion } from "./human-motion.ts";
import { HumanFeet, type HumanSupportHeight } from "./human-feet.ts";
import { disposeRenderObjects } from "./gpu-instance-ownership.ts";
import { crowdPrototype, type CrowdPrototype } from "./crowd-prototypes.ts";
import { compactCrowdAvatar, onlyRead } from "./crowd-avatar-compact.ts";
import { retireRenderTree } from "./renderer-warmup.ts";
import { ACTIVITY_FADE_S, pickActivity, type ActivityBank, type ActivityPlay } from "./crowd-activities.ts";
import { straightenTangents } from "./crowd-avatar-compact.ts";

export const PLAYER_BODY_FILE = "models/generic-player.glb";
/** The dodge clips (no mesh), shared by every human on the Rocketbox skeleton (assets/imports/rocketbox/README.md). */
export const PLAYER_DODGE_FILE = "models/anim/dodge-clips.glb";
export { motionFor };
/** Blend between clips, seconds (a dodge's clips change faster than a walk's). */
const FADE_S = 0.25;
const DODGE_FADE_S = 0.12;
const JOG_FADE_S = 0.1;
// A shopper accelerating through several gaits can leave a 0.4 s gesture
// blend before it finishes. Keep the leg blend shorter than a step.
const STEP_FADE_S = 0.18;
/** The Mixamo locomotion's own speeds (mixamo-motion.json: jog, and run as the Shift sprint), m/s. */
const MIXAMO_JOG_MPS = 3;
const MIXAMO_RUN_MPS = 7;
/** Drawn yaw closes on the sim heading at this rate (1/s); a turn over TURN_SNAP_RAD snaps. */
export const TURN_RATE = 14;
export const TURN_SNAP_RAD = 2.6;
/** Hair cards are cut out at this alpha rather than blended: no sorting against the head, and they shadow. */
export const HAIR_ALPHA_CUT = 0.45;
/**
 * Hair cards have no normal map, so at the model's roughness each flat card mirrors the sky as a sheet. Matte them.
 * They are drawn front side only: a card's back face is lit as if it faced the scalp and shows as grey streaks.
 * Shadows stay two-sided, so a card that faces the sun still casts one.
 */
export const HAIR_ROUGHNESS = 0.95;
export const HAIR_ENV_INTENSITY = 0.3;
export const MIXAMO_MOTION_FILE = "models/mixamo-motion.json";
/** The Mixamo dodge clips (stumble, flinch) on the same rig: assets/imports/mixamo/build.ts --set dodge. */
export const MIXAMO_DODGE_FILE = "models/anim/mixamo-dodge.json";
type ByteLoader = (path: string) => Promise<Uint8Array>;
const motionBanks = new WeakMap<ByteLoader, Map<string, Promise<THREE.AnimationClip[]>>>();

// The left toe reaches furthest forward at ~21% of walk, Slow and Casual,
// but at ~70% of Stroll and Fast on every shipped Rocketbox character.
// Match the supporting leg across clips with different stride lengths.
function stepOffset(name: string): number | undefined {
  switch (name) {
    case "walk": case "activity:walkSlow": case "activity:walkCasual": return 0;
    case "activity:walkStroll": case "activity:walkFast": return 0.5;
  }
}

/** The part of a walk clip in which the left toe is furthest forward. */
const LEFT_FORWARD = 0.21;

/** Clip time of a walk at `step` of its cycle (0: the left toe is furthest forward), or null for a clip that is no walk. */
function timeAtStep(clip: THREE.AnimationClip, step: number): number | null {
  const offset = stepOffset(clip.name);
  return offset === undefined ? null : (((step + LEFT_FORWARD + offset) % 1) + 1) % 1 * clip.duration;
}

function blendActivity(from: THREE.AnimationAction, to: THREE.AnimationAction, fade: number): void {
  const a = from.getClip(), b = to.getClip();
  const start = stepOffset(a.name), end = stepOffset(b.name);
  if (start !== undefined && end !== undefined) {
    to.time = (from.time / a.duration + Math.abs(start - end)) % 1 * b.duration;
    fade = STEP_FADE_S;
  }
  to.crossFadeFrom(from, fade, false);
}

/** A Mixamo motion bank (assets/imports/mixamo/build.ts) holding at least `needs`: shared per loader; [] when missing or unsupported. */
function mixamoBank(bytes: ByteLoader, file: string, needs: readonly string[]): Promise<THREE.AnimationClip[]> {
  let banks = motionBanks.get(bytes);
  if (!banks) motionBanks.set(bytes, banks = new Map());
  let bank = banks.get(file);
  if (!bank) {
    bank = bytes(file).then(data => {
      const json = JSON.parse(new TextDecoder().decode(data));
      if (json.version !== 1 || json.rig !== "rocketbox" || !Array.isArray(json.clips)) throw new Error("Unsupported Mixamo motion bank");
      const clips: THREE.AnimationClip[] = json.clips.map((clip: Parameters<typeof THREE.AnimationClip.parse>[0]) => THREE.AnimationClip.parse(clip));
      if (!needs.every(name => clips.some(clip => clip.name === name && clip.duration > 0 && clip.validate()))) throw new Error("Incomplete Mixamo motion bank");
      return clips;
    }).catch(() => {
      banks.delete(file);
      return [];
    });
    banks.set(file, bank);
  }
  return bank;
}

/** One shared bank for player clones; older/offline asset sets retain their baked motions. */
function mixamoMotions(bytes: ByteLoader): Promise<THREE.AnimationClip[]> {
  return mixamoBank(bytes, MIXAMO_MOTION_FILE, ["idle", "walk", "jog", "run"]);
}

/**
 * The dodge bank's clips for a body loaded from `file`. Its hip height is the player's
 * (generic-player.glb): another character keeps the rotations and its own hip height.
 */
async function mixamoDodge(bytes: ByteLoader, file: string): Promise<THREE.AnimationClip[]> {
  const clips = await mixamoBank(bytes, MIXAMO_DODGE_FILE, ["stumble", "flinch"]);
  if (file === PLAYER_BODY_FILE) return clips;
  return clips.map(clip => new THREE.AnimationClip(clip.name, clip.duration, clip.tracks.filter(track => track.name !== "Bip01_Pelvis.position")));
}
export interface BodyRenderCost { drawCalls: number; triangles: number }

/** Colour-pass primitives and triangles, including material groups and clipped draw ranges. */
export function bodyRenderCost(root: THREE.Object3D): BodyRenderCost {
  const cost = { drawCalls: 0, triangles: 0 };
  root.traverseVisible(object => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const geometry = mesh.geometry;
    const total = geometry.index?.count ?? geometry.getAttribute("position").count;
    const range = geometry.drawRange;
    const count = (material: THREE.Material | undefined, start: number, size: number): void => {
      if (!material?.visible) return;
      const end = Math.min(total, range.start + range.count, start + size);
      const triangles = Math.max(0, Math.floor((end - Math.max(range.start, start)) / 3));
      if (triangles === 0) return;
      const passes = material.transparent && material.side === THREE.DoubleSide && !material.forceSinglePass ? 2 : 1;
      cost.drawCalls += passes;
      cost.triangles += triangles * passes;
    };
    if (Array.isArray(mesh.material)) {
      for (const group of geometry.groups) count(mesh.material[group.materialIndex ?? 0], group.start, group.count);
    } else count(mesh.material, 0, total);
  });
  return cost;
}

interface Body {
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  feet: HumanFeet;
  actions: Record<Motion, THREE.AnimationAction | null>;
  current: Motion;
  materials: THREE.Material[];
  skeletons: Set<THREE.Skeleton>;
  seen: boolean;
  /** Drawn compass heading; NaN until first placed. */
  yaw: number;
  /** The activity clip playing over the plain motion (crowd-activities.ts), or null. */
  activity: string | null;
  /** Activity actions, made the first time this body plays each one. */
  extra: Map<string, THREE.AnimationAction> | null;
  /** The skinned content under root (HumanFeet's), and its limbs for posed moves (found on first use). */
  content: THREE.Object3D;
  rig: Rig | null | undefined;
  /**
   * The posed bones' clip values before a pose moved them, put back before the next frame's clip:
   * a bone the clip does not animate would otherwise keep each frame's pose on top of the last.
   */
  saved: { pelvis: THREE.Vector3; turns: Array<[THREE.Object3D, THREE.Quaternion]> } | null;
  /** The driver: each foot's own ground over or under the body's, m (applyFooting). */
  footing?: number[];
}

/**
 * A pose over the clip for a move beyond walking (waterfront/foot-moves): `drop` lowers the hips
 * with the feet kept where the clip put them (the knees bend), `tuck` lifts the feet under the
 * body (0..1), `arms` places the hands ('back' | 'up' | 'side' | 'grip' at `grip`, a world point
 * | 'push'), blended by `armsAmount`, `lean` pitches the upper body forward and `roll` turns the
 * whole body forward about the hips (radians); `freeze` holds the clip still.
 */
export interface BodyPose {
  drop: number;
  tuck: number;
  arms: "back" | "up" | "side" | "grip" | "push";
  armsAmount: number;
  lean: number;
  roll: number;
  freeze: boolean;
  grip?: { x: number; y: number; z: number } | null;
}

interface Limb { upper: THREE.Object3D; lower: THREE.Object3D; end: THREE.Object3D }
interface Rig { pelvis: THREE.Object3D; spine: THREE.Object3D; legs: Limb[]; arms: Limb[] }

function findRig(content: THREE.Object3D): Rig | null {
  const get = (name: string): THREE.Object3D | undefined => content.getObjectByName(name);
  const limb = (a: string, b: string, c: string): Limb | null => {
    const upper = get(a), lower = get(b), end = get(c);
    return upper && lower && end ? { upper, lower, end } : null;
  };
  const pelvis = get("Bip01_Pelvis"), spine = get("Bip01_Spine1") ?? get("Bip01_Spine");
  const legs = [limb("Bip01_L_Thigh", "Bip01_L_Calf", "Bip01_L_Foot"), limb("Bip01_R_Thigh", "Bip01_R_Calf", "Bip01_R_Foot")];
  const arms = [limb("Bip01_L_UpperArm", "Bip01_L_Forearm", "Bip01_L_Hand"), limb("Bip01_R_UpperArm", "Bip01_R_Forearm", "Bip01_R_Hand")];
  if (!pelvis || !spine || legs.some(l => !l) || arms.some(l => !l)) return null;
  return { pelvis, spine, legs: legs as Limb[], arms: arms as Limb[] };
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _t = new THREE.Vector3();
const _d = new THREE.Vector3(), _p = new THREE.Vector3(), _w = new THREE.Vector3(), _u = new THREE.Vector3();
const _q = new THREE.Quaternion(), _qa = new THREE.Quaternion(), _qp = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

/** Turn a bone by a world-space rotation q (its children follow). */
function rotateWorld(bone: THREE.Object3D, q: THREE.Quaternion): void {
  bone.getWorldQuaternion(_qa);
  bone.parent!.getWorldQuaternion(_qp);
  bone.quaternion.copy(_qp.invert().multiply(q.clone().multiply(_qa)));
  bone.updateMatrixWorld(true);
}

/** Two-bone reach: the limb's end goes to `target` (as near as it reaches), its middle joint toward `pole`. */
function reach(limb: Limb, target: THREE.Vector3, pole: THREE.Vector3): void {
  limb.upper.getWorldPosition(_a);
  limb.lower.getWorldPosition(_b);
  limb.end.getWorldPosition(_c);
  const la = _a.distanceTo(_b), lb = _b.distanceTo(_c);
  if (!(la > 1e-4 && lb > 1e-4)) return;
  _d.subVectors(target, _a);
  const dist = Math.min(Math.max(_d.length(), Math.abs(la - lb) + 1e-3), la + lb - 1e-3);
  _d.normalize();
  _p.copy(pole).addScaledVector(_d, -pole.dot(_d));
  if (_p.lengthSq() < 1e-8) _p.set(0, 0, 1).addScaledVector(_d, -_d.z);
  _p.normalize();
  const cosA = Math.min(1, Math.max(-1, (la * la + dist * dist - lb * lb) / (2 * la * dist)));
  _w.copy(_a).addScaledVector(_d, la * cosA).addScaledVector(_p, la * Math.sqrt(1 - cosA * cosA));
  _u.subVectors(_b, _a).normalize();
  _t.subVectors(_w, _a).normalize();
  rotateWorld(limb.upper, _q.setFromUnitVectors(_u, _t));
  limb.lower.getWorldPosition(_b);
  limb.end.getWorldPosition(_c);
  _u.subVectors(_c, _b).normalize();
  _t.subVectors(target, _b).normalize();
  rotateWorld(limb.lower, _q.setFromUnitVectors(_u, _t));
}

const _ankles = [new THREE.Vector3(), new THREE.Vector3()];
const _soles = [new THREE.Quaternion(), new THREE.Quaternion()];
const _fwd = new THREE.Vector3(), _right = new THREE.Vector3(), _pole = new THREE.Vector3(), _hand = new THREE.Vector3();

/** The driver's sprint: the clip's own leg and arm swing, made this much wider at full pace, and the chest forward (rad). */
export const SPRINT = Object.freeze({ from: 5.5, full: 9.5, legs: 0.42, arms: 0.35, lean: 0.17, clip: 5.01 });

/** How much of the full sprint a body at `speed` (m/s) shows, 0 to 1. */
export function sprintShare(speed: number): number {
  const u = Math.max(0, Math.min(1, (speed - SPRINT.from) / (SPRINT.full - SPRINT.from)));
  return u * u * (3 - 2 * u);
}

/**
 * Open the sprint clip up into a full-out sprint: longer strides (each thigh swings further from under the hips, so the
 * same steps cover more ground and the feet need not whirl), arms that drive, the chest forward and the eyes ahead.
 */
function applySprint(body: Body, k: number): void {
  if (body.rig === undefined) body.rig = findRig(body.content);
  const rig = body.rig;
  if (!rig || k <= 0) return;
  const head = body.content.getObjectByName("Bip01_Head");
  const bones = [rig.spine, ...(head ? [head] : []), ...rig.legs.flatMap(l => [l.upper, l.end]), ...rig.arms.map(l => l.upper)];
  body.saved = { pelvis: rig.pelvis.position.clone(), turns: bones.map(b => [b, b.quaternion.clone()] as [THREE.Object3D, THREE.Quaternion]) };
  _fwd.set(Math.sin(body.yaw), 0, -Math.cos(body.yaw));
  _right.crossVectors(_fwd, UP).normalize();
  body.root.updateMatrixWorld(true);
  rotateWorld(rig.spine, _q.setFromAxisAngle(_right, -SPRINT.lean * k));
  if (head) rotateWorld(head, _q.setFromAxisAngle(_right, SPRINT.lean * 0.7 * k));
  const swing = (limb: Limb, more: number): void => {
    limb.upper.getWorldPosition(_a);
    limb.lower.getWorldPosition(_b);
    _u.subVectors(_b, _a);
    const ahead = Math.atan2(_u.dot(_fwd), -_u.y);
    if (Math.abs(ahead) < 1.9) rotateWorld(limb.upper, _q.setFromAxisAngle(_right, ahead * more * k));
  };
  for (const leg of rig.legs) {
    leg.end.getWorldQuaternion(_soles[0]!);
    swing(leg, SPRINT.legs);
    leg.end.parent!.getWorldQuaternion(_qp);
    leg.end.quaternion.copy(_qp.invert().multiply(_soles[0]!));
    leg.end.updateMatrixWorld(true);
  }
  for (const arm of rig.arms) swing(arm, SPRINT.arms);
}

/** Each foot takes the height of its own ground over this time (s); within these limits (m). */
const FOOTING = Object.freeze({ ease: 0.045, up: 0.45, down: 0.16, clear: 0.006 });

/**
 * Each foot on its own ground: on a slope, a curb or stairs the leg bends or reaches for the height under that shoe, and
 * the body keeps its smooth path. Without it a stride uphill went into the street, and the whole body jumped at a step.
 */
function applyFooting(body: Body, support: HumanSupportHeight, dt: number): void {
  if (body.rig === undefined) body.rig = findRig(body.content);
  const rig = body.rig;
  if (!rig) return;
  const footing = body.footing ??= [0, 0], ease = 1 - Math.exp(-dt / FOOTING.ease), at = body.root.position.y;
  body.saved ??= { pelvis: rig.pelvis.position.clone(), turns: [] };
  body.saved.turns.push(...rig.legs.flatMap(l => [l.upper, l.lower, l.end]).map(b => [b, b.quaternion.clone()] as [THREE.Object3D, THREE.Quaternion]));
  _fwd.set(Math.sin(body.yaw), 0, -Math.cos(body.yaw));
  _pole.copy(_fwd).addScaledVector(UP, 0.1);
  body.content.position.y = body.feet.standY;
  body.root.updateMatrixWorld(true);
  const shift = (leg: Limb, by: number): void => {
    leg.end.getWorldQuaternion(_soles[0]!);
    leg.end.getWorldPosition(_hand);
    _hand.y += by;
    reach(leg, _hand, _pole);
    leg.end.parent!.getWorldQuaternion(_qp);
    leg.end.quaternion.copy(_qp.invert().multiply(_soles[0]!));
    leg.end.updateMatrixWorld(true);
  };
  rig.legs.forEach((leg, i) => {
    leg.end.getWorldPosition(_hand);
    const floor = support(_hand.x + _fwd.x * 0.08, at, _hand.z + _fwd.z * 0.08);
    const want = floor === undefined ? 0 : Math.max(-FOOTING.down, Math.min(FOOTING.up, floor - at));
    footing[i]! += (want - footing[i]!) * ease;
    if (Math.abs(footing[i]!) > 0.002) shift(leg, footing[i]!);
  });
  const gaps = body.feet.gaps(support);
  if (gaps.length === 2) rig.legs.forEach((leg, i) => { if (gaps[i]! < FOOTING.clear) shift(leg, Math.min(FOOTING.up, FOOTING.clear - gaps[i]!)); });
}

/** Lay a move's pose over the clip's (after the mixer, before the shoes' contact correction). */
function applyPose(body: Body, pose: Readonly<BodyPose>): void {
  if (body.rig === undefined) body.rig = findRig(body.content);
  const rig = body.rig;
  if (!rig) return;
  const root = body.root;
  const bones = [rig.pelvis, rig.spine, ...rig.legs.flatMap(l => [l.upper, l.lower, l.end]), ...rig.arms.flatMap(l => [l.upper, l.lower, l.end])];
  body.saved = { pelvis: rig.pelvis.position.clone(), turns: bones.map(b => [b, b.quaternion.clone()] as [THREE.Object3D, THREE.Quaternion]) };
  _fwd.set(Math.sin(body.yaw), 0, -Math.cos(body.yaw));
  _right.crossVectors(_fwd, UP).normalize();
  if (pose.roll) {
    // Forward over the hips (about 0.55 m up): the root turns about its right axis.
    const pivot = 0.55;
    _q.setFromAxisAngle(_right, -pose.roll);
    _a.set(0, pivot, 0);
    _b.copy(_a).applyQuaternion(_q);
    root.quaternion.premultiply(_q);
    root.position.add(_a.sub(_b));
  }
  root.updateMatrixWorld(true);
  rig.legs.forEach((leg, i) => {
    leg.end.getWorldPosition(_ankles[i]!);
    leg.end.getWorldQuaternion(_soles[i]!);
  });
  if (pose.drop > 0) {
    rig.pelvis.getWorldPosition(_a);
    _a.y -= pose.drop;
    rig.pelvis.parent!.worldToLocal(_a);
    rig.pelvis.position.copy(_a);
    rig.pelvis.updateMatrixWorld(true);
  }
  if (pose.lean) rotateWorld(rig.spine, _q.setFromAxisAngle(_right, -pose.lean));
  rig.legs.forEach((leg, i) => {
    const target = _t.copy(_ankles[i]!);
    if (pose.tuck > 0) {
      // In the air or hanging: both feet under the hips (whatever stride the clip was in), lifted
      // by the tuck with the knees forward, one foot a little ahead of the other.
      leg.upper.getWorldPosition(_c);
      leg.lower.getWorldPosition(_a);
      leg.end.getWorldPosition(_b);
      const length = _c.distanceTo(_a) + _a.distanceTo(_b);
      target.copy(_c).addScaledVector(UP, -(length - 0.06 - pose.tuck * 0.42)).addScaledVector(_fwd, (i === 0 ? 0.06 : -0.04) - 0.05 * pose.tuck);
    }
    _pole.copy(_fwd).addScaledVector(UP, 0.1);
    reach(leg, target.clone(), _pole);
    if (pose.roll === 0) {
      // Soles keep the clip's world angle (flat on the ground, no tipping with the shin).
      leg.end.getWorldQuaternion(_qa);
      leg.end.parent!.getWorldQuaternion(_qp);
      leg.end.quaternion.copy(_qp.invert().multiply(_soles[i]!));
      leg.end.updateMatrixWorld(true);
    }
  });
  const k = Math.max(0, Math.min(1, pose.armsAmount));
  if (k <= 0) return;
  rig.arms.forEach((arm, i) => {
    const side = i === 0 ? -1 : 1;
    arm.upper.getWorldPosition(_a);
    arm.end.getWorldPosition(_hand);
    const want = _b.copy(_a);
    switch (pose.arms) {
      case "back": want.addScaledVector(_fwd, -0.32).addScaledVector(UP, -0.42).addScaledVector(_right, side * 0.12); break;
      case "up": want.addScaledVector(_fwd, 0.3).addScaledVector(UP, 0.42).addScaledVector(_right, side * 0.08); break;
      case "side": want.addScaledVector(_fwd, 0.18).addScaledVector(UP, -0.35).addScaledVector(_right, side * 0.32); break;
      case "push": want.addScaledVector(_fwd, 0.28).addScaledVector(UP, -0.5).addScaledVector(_right, side * 0.1); break;
      case "grip":
        if (pose.grip) want.set(pose.grip.x, pose.grip.y, pose.grip.z).addScaledVector(_right, side * 0.24);
        else want.addScaledVector(UP, 0.6);
        break;
    }
    _hand.lerp(want, k);
    _pole.copy(_fwd).multiplyScalar(-1).addScaledVector(UP, -0.4).addScaledVector(_right, side * 0.4);
    reach(arm, _hand.clone(), _pole);
  });
}

/** Shortest signed turn from a to b, in (-pi, pi]. */
function turn(a: number, b: number): number {
  const d = (b - a) % (2 * Math.PI);
  return d > Math.PI ? d - 2 * Math.PI : d <= -Math.PI ? d + 2 * Math.PI : d;
}

/** Drawn heading for the frame: eases toward the sim heading, snapping on the first frame or a reversal. */
export function easeYaw(drawn: number, target: number, dt: number): number {
  if (!Number.isFinite(drawn) || !(dt > 0)) return target;
  const d = turn(drawn, target);
  if (Math.abs(d) > TURN_SNAP_RAD) return target;
  const next = drawn + d * (1 - Math.exp(-TURN_RATE * dt));
  return Math.abs(turn(next, target)) < 1e-4 ? target : next;
}

export class PlayerBodies {
  readonly group = new THREE.Group();
  /** Each clone has the prototype's same geometry/material colour-pass cost. */
  readonly renderCost: Readonly<BodyRenderCost>;
  private readonly bodies = new Map<string, Body>();
  private readonly walkSpeed: number;
  private readonly runSpeed: number;
  private readonly sprintSpeed: number;
  private readonly driverGait: boolean;
  private readonly gltf: Pick<GLTF, "scene" | "animations">;
  /** True when no other crowd uses the prototype any more: only then it is freed. */
  private readonly release: () => boolean;
  private readonly clips: THREE.AnimationClip[];
  private readonly shadows: boolean;
  private drawnCount = 0;
  private disposed = false;
  private readonly retirements = new Set<Promise<void>>();
  private supportHeight: HumanSupportHeight | undefined;
  private activityBank: ActivityBank | null = null;

  private constructor(prototype: CrowdPrototype, shadows: boolean, dodge: GLTF | null, mixamoDodge: THREE.AnimationClip[], driverGait: boolean) {
    this.driverGait = driverGait;
    const gltf = prototype.gltf;
    this.release = prototype.release;
    // Parser dependency caches retain superseded primitive maps after crowd compaction.
    this.gltf = { scene: gltf.scene, animations: gltf.animations };
    this.clips = [...gltf.animations, ...(dodge?.animations ?? []), ...mixamoDodge];
    let sprint = 5.8;
    dodge?.scene.traverse(object => {
      const raw: unknown = object.userData.clips;
      if (typeof raw !== "string") return;
      try {
        for (const c of JSON.parse(raw) as Array<{ name?: unknown; sourceSpeed?: unknown }>) {
          if (c.name === "sprint" && typeof c.sourceSpeed === "number" && c.sourceSpeed > 0) sprint = c.sourceSpeed;
        }
      } catch {
        // (No clip notes: the default.)
      }
    });
    this.sprintSpeed = sprint;
    this.shadows = shadows;
    let speed = 1.39, runSpeed = 3.2;
    gltf.scene.traverse(object => {
      const value: unknown = object.userData.walkSpeedMps;
      if (typeof value === "number" && Number.isFinite(value) && value > 0) speed = value;
      const run: unknown = object.userData.runSpeedMps;
      if (typeof run === "number" && Number.isFinite(run) && run > 0) runSpeed = run;
    });
    this.walkSpeed = speed;
    this.runSpeed = runSpeed;
    this.group.name = "players:bodies";
    gltf.scene.traverse(object => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if (!material.name.endsWith("_hair") || !material.transparent) continue;
        material.transparent = false;
        material.depthWrite = true;
        material.alphaTest = HAIR_ALPHA_CUT;
        material.side = THREE.FrontSide;
        material.shadowSide = THREE.DoubleSide;
        if (material instanceof THREE.MeshStandardMaterial) {
          material.roughness = HAIR_ROUGHNESS;
          material.envMapIntensity = HAIR_ENV_INTENSITY;
        }
        material.needsUpdate = true;
      }
    });
    this.renderCost = Object.freeze(bodyRenderCost(gltf.scene));
  }

  /** Load a body model: the player's by default, or another Rocketbox-rigged file (the crowd's). */
  static async load(bytes: (path: string) => Promise<Uint8Array>, shadows: boolean, file: string = PLAYER_BODY_FILE, options: Readonly<{ compactCrowd?: boolean; driverGait?: boolean }> = {}): Promise<PlayerBodies> {
    const read = (): Promise<Uint8Array> => bytes(file);
    const parse = async (buffer: Uint8Array): Promise<GLTF> => {
      const loader = createGltfLoader();
      if (options.compactCrowd) loader.register(onlyRead);
      const parsed = await loader.parseAsync(buffer.slice().buffer as ArrayBuffer, "");
      try {
        if (options.compactCrowd) await compactCrowdAvatar(parsed.scene, { alphaTest: HAIR_ALPHA_CUT, side: THREE.FrontSide });
        else parsed.scene.traverse(object => { if ((object as THREE.Mesh).isMesh) straightenTangents((object as THREE.Mesh).geometry); });
      } catch (error) {
        disposeBodyPrototype(parsed.scene);
        throw error;
      }
      return parsed;
    };
    // Park people wear the same crowd files (waterfront/park-life/near-bodies.js): one parsed copy for all.
    const [body, motions] = await Promise.all([options.compactCrowd ? crowdPrototype(file, read, parse) : read().then(parse).then(gltf => ({ gltf, release: () => true })), file === PLAYER_BODY_FILE ? mixamoMotions(bytes) : Promise.resolve([] as THREE.AnimationClip[])]);
    const gltf = body.gltf;
    if (motions.length) {
      gltf.animations = motions;
      gltf.scene.userData.motionSource = "mixamo";
    }
    // The dodge clips are optional: without them a dodge plays the plain locomotion.
    let dodge: GLTF | null = null;
    try {
      const clips = await bytes(PLAYER_DODGE_FILE);
      dodge = await createGltfLoader().parseAsync(clips.slice().buffer as ArrayBuffer, "");
    } catch {
      dodge = null;
    }
    return new PlayerBodies(body, shadows, dodge, await mixamoDodge(bytes, file), Boolean(options.driverGait));
  }

  private body(id: string, tint?: THREE.Color): Body {
    const existing = this.bodies.get(id);
    if (existing) return existing;
    const content = cloneSkinned(this.gltf.scene);
    const root = new THREE.Group();
    root.userData = { ...content.userData };
    root.add(content);
    const materials: THREE.Material[] = [];
    const skeletons = new Set<THREE.Skeleton>();
    const tinted = new Map<THREE.Material, THREE.Material>();
    root.name = `player-body:${id}`;
    root.traverse(object => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = this.shadows;
      mesh.receiveShadow = this.shadows;
      mesh.frustumCulled = false;
      const skinned = object as THREE.SkinnedMesh;
      if (skinned.isSkinnedMesh) skeletons.add(skinned.skeleton);
      if (!tint) return;
      const materialFor = (material: THREE.Material): THREE.Material => {
        if (material.userData.tintSlot !== "outer") return material;
        let clone = tinted.get(material);
        if (!clone) {
          clone = material.clone();
          (clone as THREE.MeshStandardMaterial).color.copy(tint);
          tinted.set(material, clone);
          materials.push(clone);
        }
        return clone;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(materialFor) : materialFor(mesh.material);
    });
    const mixer = new THREE.AnimationMixer(root);
    const action = (name: Motion): THREE.AnimationAction | null => {
      const clip = this.clips.find(candidate => candidate.name === name);
      if (!clip) return null;
      const a = mixer.clipAction(clip);
      if (ONCE.has(name)) {
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
      }
      return a;
    };
    const actions = {} as Record<Motion, THREE.AnimationAction | null>;
    for (const m of MOTIONS) actions[m] = action(m);
    const body: Body = { root, mixer, feet: new HumanFeet(root, content), actions, current: "idle", materials, skeletons, seen: false, yaw: Number.NaN, activity: null, extra: null, content, rig: undefined, saved: null };
    body.actions.idle?.play();
    this.group.add(root);
    this.bodies.set(id, body);
    return body;
  }

  /** Make a body ahead of its first frame, hidden. True when it was made now (a few ms), false when it was there. */
  prepare(id: string): boolean {
    if (this.disposed || this.bodies.has(id)) return false;
    this.body(id).root.visible = false;
    return true;
  }

  /** Optional contextual clips (crowd-activities.ts) for add()'s `activity`; null turns them off. */
  useActivities(bank: ActivityBank | null): void { this.activityBank = bank; }

  /** This body's action for an activity clip, made on first use; null when the clip is missing. */
  private activityAction(body: Body, name: string): THREE.AnimationAction | null {
    const existing = body.extra?.get(name);
    if (existing) return existing;
    const clip = this.activityBank?.clipFor(name, this.gltf.scene);
    if (!clip) return null;
    const action = body.mixer.clipAction(clip);
    action.setLoop(this.activityBank!.loopOf(name), Infinity);
    (body.extra ??= new Map()).set(name, action);
    return action;
  }

  /** Actual rendered support under each posed shoe; optional for previews and unloaded tiles. */
  setSupportHeight(height: HumanSupportHeight): void { this.supportHeight = height; }

  begin(): void {
    for (const body of this.bodies.values()) body.seen = false;
    this.drawnCount = 0;
  }

  /**
   * One player on foot this frame: `speed` along their facing, `dodge` the sim's (null: walking).
   * `activity` (optional, crowd-activities.ts): a contextual clip over the plain idle or walk; a
   * dodge, jog or run, or a clip that did not load, keeps the plain motion.
   * `step` (optional): where in the walk's cycle a body starts that was not drawn last frame (see stepOf).
   */
  add(id: string, x: number, y: number, z: number, heading: number, speed: number, dt: number, tint?: THREE.Color, dodge: Readonly<DodgeState> | null = null, activity: Readonly<ActivityPlay> | null = null, pose: Readonly<BodyPose> | null = null, step: number | null = null): void {
    if (this.disposed) return;
    const body = this.body(id, tint);
    if (body.saved && body.rig) {
      body.rig.pelvis.position.copy(body.saved.pelvis);
      for (const [bone, q] of body.saved.turns) bone.quaternion.copy(q);
      body.saved = null;
    }
    const fresh = !Number.isFinite(body.yaw);
    body.seen = true;
    body.root.visible = true;
    body.root.position.set(x, y, z);
    body.yaw = easeYaw(body.yaw, heading, dt);
    body.root.rotation.set(0, -body.yaw, 0);
    const velocity = Math.abs(speed);
    const wanted = motionFor(velocity, dodge, m => body.actions[m] !== null);
    body.root.userData.motion = wanted;
    const bank = activity ? this.activityBank : null;
    const pick = bank ? pickActivity(activity!.request, wanted, velocity, dodge, activity!.clock, activity!.phase, bank) : null;
    const chosen = pick ? this.activityAction(body, pick.clip) : null;
    if (pick && chosen) {
      body.root.userData.activity = pick.clip;
      if (body.activity !== pick.clip) {
        const from = body.activity ? body.extra?.get(body.activity) ?? null : body.actions[body.current];
        chosen.reset();
        chosen.time = pick.time;
        chosen.play();
        // A body just shown starts in the pose its phase gives; one already drawn blends.
        if (from && !fresh) blendActivity(from, chosen, ACTIVITY_FADE_S);
        else if (from) from.stop();
        body.activity = pick.clip;
      }
      // A standing activity's pose follows its clock (the same after any handoff); a gait runs at the body's speed.
      if (pick.driven) chosen.time = pick.time;
      else if (fresh && step !== null) chosen.time = timeAtStep(chosen.getClip(), step) ?? chosen.time;
      chosen.timeScale = pick.driven ? 0 : pick.timeScale;
      body.mixer.update(Math.max(0, dt));
      body.feet.update(false, this.supportHeight);
      this.drawnCount++;
      return;
    }
    if (body.activity) {
      // Carry the step into the plain walk if the new pace is outside the activity bank.
      const from = body.extra?.get(body.activity) ?? null;
      body.activity = null;
      body.root.userData.activity = null;
      const to = body.actions[wanted];
      if (to) {
        to.reset().play();
        if (from && !fresh) blendActivity(from, to, dodge ? DODGE_FADE_S : wanted === "jog" ? JOG_FADE_S : ACTIVITY_FADE_S);
        else from?.stop();
        body.current = wanted;
      } else from?.stop();
    }
    if (wanted !== body.current) {
      const from = body.actions[body.current];
      const to = body.actions[wanted];
      if (to) {
        to.reset().play();
        // Enter the imported jog promptly (a longer blend from idle folds the shoes into the
        // ground); a dodge's clips change faster than a walk's.
        if (from && fresh && step !== null) from.stop(); // (it goes on with a walk: no blend from standing)
        else if (from) to.crossFadeFrom(from, wanted === "jog" ? JOG_FADE_S : dodge || ONCE.has(body.current) ? DODGE_FADE_S : FADE_S, false);
        body.current = wanted;
      }
    }
    const action = body.actions[body.current];
    // Locomotion plays at the body's speed over the clip's own (no foot sliding).
    if (action && this.driverGait && !pose && !dodge && (body.current === "walk" || body.current === "run" || body.current === "sprint")) {
      // The taxi driver's Rocketbox clips are in place. Median toe speed in the
      // lowest 35 mm of a stance is 1.40 / 3.20 / 5.01 m/s, measured after
      // retargeting. Reverse the walk cycle as the driver steps backwards.
      const pace = body.current === "walk" ? 1.40 : body.current === "run" ? 3.20 : SPRINT.clip * (1 + SPRINT.legs * sprintShare(velocity));
      action.timeScale = Math.sign(speed) * THREE.MathUtils.clamp(velocity / pace, 0.35, 1.85);
    } else if (action && this.activityBank && body.current === "walk" && !dodge) {
      // Once below the slowest gait, queueing pedestrians still advance at their actual pace.
      action.timeScale = Math.min(2, velocity / this.walkSpeed);
    } else if (action) action.timeScale = body.current === "walk" ? Math.max(0.6, Math.min(2, velocity / this.walkSpeed))
      : body.current === "jog" ? Math.max(0.7, Math.min(2, velocity / MIXAMO_JOG_MPS))
      : body.current === "run" ? Math.max(0.7, Math.min(2, velocity / (body.actions.jog ? MIXAMO_RUN_MPS : this.runSpeed)))
      : body.current === "sprint" ? Math.max(0.7, Math.min(1.5, velocity / this.sprintSpeed)) : 1;
    if (action && speed < 0 && !dodge && !pose && action.timeScale > 0) action.timeScale *= -1; // (a body that steps backwards: the cycle runs in reverse)
    if (action && fresh && step !== null) action.time = timeAtStep(action.getClip(), step) ?? action.time;
    body.mixer.update(pose?.freeze ? 0 : Math.max(0, dt));
    if (pose) applyPose(body, pose);
    else if (this.driverGait && !dodge && body.current === "sprint") applySprint(body, sprintShare(velocity) * action!.getEffectiveWeight());
    if (this.driverGait && !pose && !dodge && this.supportHeight) applyFooting(body, this.supportHeight, dt);
    const running = Boolean(body.actions.jog) && (wanted === "jog" || wanted === "run")
      || this.driverGait && (wanted === "run" || wanted === "sprint");
    body.feet.update(!pose && running, this.supportHeight);
    this.drawnCount++;
  }

  end(): void {
    for (const body of this.bodies.values()) if (!body.seen) {
      body.root.visible = false;
      body.yaw = Number.NaN; // Reappearing (out of the car, back in view) faces the sim heading at once.
    }
  }

  get drawn(): number { return this.drawnCount; }

  /** Player `id`'s posed body root, once it has been drawn. */
  rootOf(id: string): THREE.Object3D | null { return this.bodies.get(id)?.root ?? null; }

  /** Where body `id` is in its walk: 0 when the left toe is furthest forward, 0.5 for the right one. Null when it does not walk. */
  stepOf(id: string): number | null {
    const body = this.bodies.get(id);
    const action = !body ? null : body.activity ? body.extra?.get(body.activity) : body.actions[body.current];
    const clip = action?.getClip(), offset = clip ? stepOffset(clip.name) : undefined;
    return offset === undefined ? null : (action!.time / clip!.duration + 2 - LEFT_FORWARD - offset) % 1;
  }

  remove(keep: ReadonlySet<string>): void {
    for (const [id, body] of this.bodies) {
      if (keep.has(id)) continue;
      // (nothing else holds the mixer: it goes with the body, so its bindings need no taking apart one by one)
      body.mixer.stopAllAction();
      // Crowd clones share prototype geometry/materials, so those resource owners
      // cannot release this clone's renderer objects and bone-matrix UBOs for it.
      this.bodies.delete(id);
      const retirement=retireRenderTree(body.root,()=>{
        disposeRenderObjects(body.root);
        for (const skeleton of body.skeletons) skeleton.dispose();
        for (const material of body.materials) material.dispose();
      });
      if(retirement){this.retirements.add(retirement);void retirement.then(()=>this.retirements.delete(retirement));}
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.remove(new Set());
    this.drawnCount = 0;
    const release=():void=>{if(this.release())disposeBodyPrototype(this.gltf.scene);};
    if(this.retirements.size)void Promise.all(this.retirements).then(release,release);else release();
    this.group.removeFromParent();
  }
}


/** The loader owns a prototype's geometry, materials, maps and embedded decoded images. */
function disposeBodyPrototype(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>(), materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>(), skeletons = new Set<THREE.Skeleton>(), images = new Set<unknown>();
  root.traverse(object => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    geometries.add(mesh.geometry);
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      materials.add(material);
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) textures.add(value);
    }
    if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) skeletons.add((mesh as THREE.SkinnedMesh).skeleton);
  });
  for (const skeleton of skeletons) skeleton.dispose();
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
  for (const texture of textures) { images.add(texture.image); texture.dispose(); }
  for (const image of images) if (image && typeof (image as { close?: unknown }).close === "function") (image as ImageBitmap).close();
}
