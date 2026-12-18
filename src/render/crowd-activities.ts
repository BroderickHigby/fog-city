// Optional contextual motion for the skinned near crowd (crowd-humans.ts, player-body.ts): a
// caller says what a person is doing (hailing a cab, waiting, chatting, strolling) and the body
// plays a matching shipped clip instead of the plain idle or walk. Render-only and opt-in: a body
// given no activity, or whose activity clips did not load, moves exactly as before.
//
// Clips come from two shipped banks on the Rocketbox Bip01 skeleton:
//  - CROWD_CLIPS_FILE (assets/imports/rocketbox/clips.py --set crowd): Rocketbox walks and idles,
//    baked on Male_Adult_01's skeleton. Their bone-offset tracks hold that skeleton's bone lengths,
//    so each character gets a copy re-based on its own rest offsets (no shortened legs or hovering).
//  - MIXAMO_CROWD_FILE (assets/imports/mixamo/build.ts --set crowd): rotations plus a hip offset
//    from rest, which applies to every character as it is.
// Each bank is fetched and parsed once per byte loader and shared by every character. A clip is
// re-based for a character the first time someone wearing it needs that clip, and an action is
// made for a body only when that body first plays it.
//
// Measured on the shipped rigs (tests/render/crowd-activities.test.ts): the clips below keep both
// shoes on the ground, face the body's heading, loop without a jump, and the walks' speeds match
// their stance feet. Two idles end far from where they start (idleWaiting's arm, 77 degrees;
// idleLookAround turns the hips 90 degrees at 4 s): each plays a trimmed window back and forth
// (CLIP_WINDOWS). Not used: idlePhone and idleTexting/walkTexting (no handset to hold),
// idleArguing and idlePhone (their loops jump), clap (not asked for).
import * as THREE from "three";
import { createGltfLoader } from "./gltf-loader.ts";
import type { DodgeState } from "../sim/contract.ts";
import type { Motion } from "./human-motion.ts";

export const CROWD_CLIPS_FILE = "models/anim/crowd-clips.glb";
export const MIXAMO_CROWD_FILE = "models/anim/mixamo-crowd.json";

/** What a person is doing. Standing activities need the body standing; gaits need it walking. */
export type CrowdActivity = "hail" | "wait" | "lookAround" | "chat" | "stroll" | "casual" | "slow" | "brisk";
export const CROWD_ACTIVITIES: readonly CrowdActivity[] = ["hail", "wait", "lookAround", "chat", "stroll", "casual", "slow", "brisk"];

/** A caller's activity for one person this frame. `t`: seconds since it began (optional; gives the same phase after a tier handoff). */
export interface ActivityRequest { readonly activity: CrowdActivity; readonly t?: number }

interface StandSpec { kind: "stand"; clip: string; timeScale: number }
interface GaitSpec { kind: "gait"; clip: string; speedMps: number }
type Spec = StandSpec | GaitSpec;

/**
 * Clip per activity. Gait speeds are the clips' stance-foot speeds on the shipped rigs (the
 * Rocketbox sourceSpeedMps; walkCasual measured): the clip plays at body speed over this.
 */
export const ACTIVITY_SPECS: Readonly<Record<Exclude<CrowdActivity, "hail">, Spec>> = {
  wait: { kind: "stand", clip: "idleWaiting", timeScale: 1 },
  lookAround: { kind: "stand", clip: "idleLookAround", timeScale: 1 },
  chat: { kind: "stand", clip: "idleHappy", timeScale: 0.85 },
  stroll: { kind: "gait", clip: "walkStroll", speedMps: 0.6932 },
  casual: { kind: "gait", clip: "walkCasual", speedMps: 1.56 },
  slow: { kind: "gait", clip: "walkSlow", speedMps: 0.821 },
  brisk: { kind: "gait", clip: "walkFast", speedMps: 1.4954 },
};
/**
 * Hailing: waves in bursts, resting between them, never a nonstop 0.5 s flap. The shipped wave is
 * one 0.53 s side-to-side cycle with the arm up; it plays slowed to HAIL_WAVE_SCALE (0.86 s a
 * cycle), for HAIL_WAVE_S, then the arm comes down for HAIL_REST_S of waiting. The Mixamo wave
 * stands on a different stance from the Rocketbox wait (a foot 15 cm away), so both hail clips
 * stand on the wait's first-frame legs: HAIL_WAVE_CLIP is the wave's upper body on them,
 * HAIL_REST_CLIP the wait's moving upper body on them. The feet never slide between the two.
 */
export const HAIL_WAVE_CLIP = "hailWave";
export const HAIL_REST_CLIP = "hailRest";
const WAVE_SOURCE = "wave";
const WAIT_SOURCE = "idleWaiting";
/** Bones the hail's legs take from the wait (the rest of the body waves). The biped's thighs hang from its first spine bone. */
const LEGS = /^Bip01_(Pelvis|Spine|[LR]_(Thigh|Calf|Foot|Toe0))\./;
export const HAIL_WAVE_SCALE = 0.62;
export const HAIL_WAVE_S = 2.6;
export const HAIL_REST_S = 3.4;
/** A gait clip plays only within this factor of its own speed; outside it the plain walk does (no skating). */
export const GAIT_SCALE_MIN = 0.7;
export const GAIT_SCALE_MAX = 1.45;
/** Blends into and out of an activity clip, seconds (a lowered arm needs longer than a step). */
export const ACTIVITY_FADE_S = 0.4;

/** What PlayerBodies.add takes: the request, the renderer's clock (s) and the person's activityPhase. */
export interface ActivityPlay { readonly request: ActivityRequest; readonly clock: number; readonly phase: number }

/**
 * The clip, its speed and the phase a body plays for an activity, or null for the plain motion.
 * `driven`: the clip's time is set from the activity clock every frame (standing activities: the
 * same pose after any handoff); otherwise `time` is the entry phase and the clip runs at `timeScale`.
 */
export interface ActivityPick { clip: string; timeScale: number; time: number; driven: boolean }

/** What pickActivity needs to know of the loaded clips (an ActivityBank). */
export interface ActivityClips { duration(name: string): number | null; loopOf(name: string): THREE.AnimationActionLoopStyles }

/** Clip time for `x` seconds of play: wrapped, or folded back and forth for a ping-pong clip. */
function clipTime(x: number, duration: number, pingPong: boolean): number {
  if (!pingPong) return mod(x, duration);
  const u = mod(x, 2 * duration);
  return u <= duration ? u : 2 * duration - u;
}

/** A per-person offset in [0, 1): neighbours are not in step. */
export function activityPhase(id: number): number {
  let h = (id ^ 0x5bd1e995) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function mod(a: number, b: number): number { return ((a % b) + b) % b; }

/**
 * Which activity clip plays, or null when the plain motion keeps priority: any dodge, any jog or
 * run, a standing activity while walking, a gait while standing or outside its speed range, an
 * unknown activity or a clip that did not load. `clock` is the renderer's seconds (used when the
 * request has no `t`), `phase` the person's activityPhase.
 */
export function pickActivity(request: ActivityRequest | null | undefined, base: Motion, speed: number, dodge: Readonly<DodgeState> | null,
  clock: number, phase: number, clips: ActivityClips): ActivityPick | null {
  if (!request || dodge) return null;
  const elapsed = request.t !== undefined && Number.isFinite(request.t) ? Math.max(0, request.t) : clock + phase * 60;
  if (request.activity === "hail") {
    if (base !== "idle") return null;
    const cycle = HAIL_WAVE_S + HAIL_REST_S;
    // With the caller's clock a hail starts with a wave; without it, each person is somewhere in its cycle.
    const at = mod(elapsed, cycle);
    const waving = at < HAIL_WAVE_S;
    const clip = waving ? HAIL_WAVE_CLIP : HAIL_REST_CLIP;
    const duration = clips.duration(clip);
    if (!duration) return null;
    const scale = waving ? HAIL_WAVE_SCALE : 1;
    const time = waving ? mod(at * scale, duration) : clipTime(at - HAIL_WAVE_S + phase * duration, duration, true);
    return { clip, timeScale: scale, time, driven: true };
  }
  const spec = (ACTIVITY_SPECS as Record<string, Spec | undefined>)[request.activity];
  if (!spec) return null;
  const duration = clips.duration(spec.clip);
  if (!duration) return null;
  if (spec.kind === "stand") {
    if (base !== "idle") return null;
    return { clip: spec.clip, timeScale: spec.timeScale, time: clipTime(elapsed * spec.timeScale + phase * duration, duration, clips.loopOf(spec.clip) === THREE.LoopPingPong), driven: true };
  }
  if (base !== "walk") return null;
  const scale = Math.abs(speed) / spec.speedMps;
  if (!(scale >= GAIT_SCALE_MIN && scale <= GAIT_SCALE_MAX)) return null;
  return { clip: spec.clip, timeScale: scale, time: mod(phase * duration, duration), driven: false };
}

type ByteLoader = (path: string) => Promise<Uint8Array>;
const banks = new WeakMap<ByteLoader, Promise<ActivityBank | null>>();

/**
 * Source frames (30 fps) kept of a clip, played forward then back (no jump where a loop would
 * restart): idleWaiting before its closing turn; idleLookAround's first look left and right,
 * hips within 47 degrees of the heading.
 */
export const CLIP_WINDOWS: Readonly<Record<string, readonly [number, number]>> = {
  idleWaiting: [0, 235],
  idleLookAround: [15, 93],
};

/** Every clip an activity can name. */
const NEEDED = new Set<string>([WAVE_SOURCE, WAIT_SOURCE, ...Object.values(ACTIVITY_SPECS).map(s => s.clip)]);

/** The shared, parsed activity clips (both banks). Character copies are made by `clipFor`. */
export class ActivityBank implements ActivityClips {
  /** Source clips by name, only those an activity uses. */
  readonly clips: ReadonlyMap<string, THREE.AnimationClip>;
  /** Rest offsets (glTF node translation) of the skeleton the Rocketbox clips were baked on, by bone. */
  private readonly sourceRest: ReadonlyMap<string, THREE.Vector3>;
  /** Bone-offset tracks baked on the source skeleton (Rocketbox), re-based per character. */
  private readonly rebased: WeakSet<THREE.KeyframeTrack>;
  private readonly copies = new WeakMap<THREE.Object3D, Map<string, THREE.AnimationClip>>();

  constructor(clips: ReadonlyMap<string, THREE.AnimationClip>, sourceRest: ReadonlyMap<string, THREE.Vector3>, rebased: WeakSet<THREE.KeyframeTrack>) {
    this.clips = clips;
    this.sourceRest = sourceRest;
    this.rebased = rebased;
  }

  /** Clip length, or null when it did not load. */
  duration(name: string): number | null { return this.clips.get(name)?.duration ?? null; }

  /** How the clip repeats: forward and back for a trimmed window, else from the start. */
  loopOf(name: string): THREE.AnimationActionLoopStyles { return CLIP_WINDOWS[name] || name === HAIL_REST_CLIP ? THREE.LoopPingPong : THREE.LoopRepeat; }

  /**
   * The clip for a character whose prototype is `prototype` (its rest pose), made once per
   * character and clip: bone-offset tracks re-based from the source skeleton's rest to the
   * character's own, scale tracks dropped, tracks for bones the character lacks dropped.
   */
  clipFor(name: string, prototype: THREE.Object3D): THREE.AnimationClip | null {
    const source = this.clips.get(name);
    if (!source) return null;
    let mine = this.copies.get(prototype);
    if (!mine) this.copies.set(prototype, mine = new Map());
    const cached = mine.get(name);
    if (cached) return cached;
    const bones = new Map<string, THREE.Object3D>();
    prototype.traverse(object => { if (object.name.startsWith("Bip01")) bones.set(object.name, object); });
    const tracks: THREE.KeyframeTrack[] = [];
    for (const track of source.tracks) {
      const dot = track.name.lastIndexOf(".");
      const bone = track.name.slice(0, dot), property = track.name.slice(dot + 1);
      const target = bones.get(bone);
      if (!target || property === "scale") continue;
      if (property === "position" && this.rebased.has(track)) {
        const from = this.sourceRest.get(bone);
        if (!from) continue;
        const values = Float32Array.from(track.values);
        const to = target.position;
        for (let i = 0; i < values.length; i += 3) {
          values[i] = values[i]! + to.x - from.x;
          values[i + 1] = values[i + 1]! + to.y - from.y;
          values[i + 2] = values[i + 2]! + to.z - from.z;
        }
        tracks.push(new THREE.VectorKeyframeTrack(track.name, Array.from(track.times), Array.from(values)));
        continue;
      }
      tracks.push(track);
    }
    const clip = new THREE.AnimationClip(`activity:${name}`, source.duration, tracks);
    mine.set(name, clip);
    return clip;
  }
}

async function rocketboxClips(bytes: ByteLoader): Promise<{ clips: THREE.AnimationClip[]; rest: Map<string, THREE.Vector3> }> {
  const data = await bytes(CROWD_CLIPS_FILE);
  const gltf = await createGltfLoader().parseAsync(data.slice().buffer as ArrayBuffer, "");
  const rest = new Map<string, THREE.Vector3>();
  gltf.scene.traverse(object => { if (object.name.startsWith("Bip01")) rest.set(object.name, object.position.clone()); });
  return { clips: gltf.animations, rest };
}

async function mixamoClips(bytes: ByteLoader): Promise<THREE.AnimationClip[]> {
  const json = JSON.parse(new TextDecoder().decode(await bytes(MIXAMO_CROWD_FILE)));
  if (json.version !== 1 || json.rig !== "rocketbox" || !Array.isArray(json.clips)) throw new Error("Unsupported Mixamo crowd bank");
  return json.clips.map((clip: Parameters<typeof THREE.AnimationClip.parse>[0]) => THREE.AnimationClip.parse(clip));
}

/** A usable clip: real length, valid tracks and visible movement (not one held frame). */
function usable(clip: THREE.AnimationClip): boolean {
  if (!(clip.duration > 0.2) || !clip.validate()) return false;
  return clip.tracks.some(track => track.times.length > 2 && track.name.endsWith(".quaternion") && (() => {
    const v = track.values;
    for (let i = 4; i < v.length; i += 4) if (Math.abs(v[i]! * v[0]! + v[i + 1]! * v[1]! + v[i + 2]! * v[2]! + v[i + 3]! * v[3]!) < 0.9994) return true;
    return false;
  })());
}

/** `upper`'s upper body over the wait's first-frame legs, held still (see HAIL_WAVE_CLIP). */
function onWaitLegs(name: string, upper: THREE.AnimationClip, wait: THREE.AnimationClip, rebased: WeakSet<THREE.KeyframeTrack>): THREE.AnimationClip {
  const tracks = upper.tracks.filter(track => !LEGS.test(track.name));
  for (const track of wait.tracks) {
    if (!LEGS.test(track.name)) continue;
    const size = track.getValueSize(), first = Array.from(track.values.slice(0, size));
    const held = track.name.endsWith(".quaternion")
      ? new THREE.QuaternionKeyframeTrack(track.name, [0, upper.duration], [...first, ...first])
      : new THREE.VectorKeyframeTrack(track.name, [0, upper.duration], [...first, ...first]);
    if (rebased.has(track)) rebased.add(held);
    tracks.push(held);
  }
  return new THREE.AnimationClip(name, upper.duration, tracks);
}

/**
 * The activity bank for a byte loader: fetched and parsed once and shared; null when neither file
 * loads (a failed load is retried on the next call). A clip that fails its checks is left out, and
 * activities naming it play the plain motion.
 */
export function loadActivityBank(bytes: ByteLoader): Promise<ActivityBank | null> {
  let bank = banks.get(bytes);
  if (!bank) {
    bank = Promise.all([rocketboxClips(bytes).catch(() => null), mixamoClips(bytes).catch(() => null)]).then(([rocketbox, mixamo]) => {
      const clips = new Map<string, THREE.AnimationClip>();
      const rebased = new WeakSet<THREE.KeyframeTrack>();
      const trim = (clip: THREE.AnimationClip): THREE.AnimationClip => {
        const window = CLIP_WINDOWS[clip.name];
        return window ? THREE.AnimationUtils.subclip(clip, clip.name, window[0], window[1], 30) : clip;
      };
      for (const raw of rocketbox?.clips ?? []) {
        if (!NEEDED.has(raw.name)) continue;
        const clip = trim(raw);
        if (usable(clip)) { clips.set(clip.name, clip); for (const track of clip.tracks) rebased.add(track); }
      }
      for (const raw of mixamo ?? []) {
        if (!NEEDED.has(raw.name) || clips.has(raw.name)) continue;
        const clip = trim(raw);
        if (usable(clip)) clips.set(clip.name, clip);
      }
      const wave = clips.get(WAVE_SOURCE), wait = clips.get(WAIT_SOURCE);
      clips.delete(WAVE_SOURCE);
      if (wave && wait) {
        clips.set(HAIL_WAVE_CLIP, onWaitLegs(HAIL_WAVE_CLIP, wave, wait, rebased));
        clips.set(HAIL_REST_CLIP, onWaitLegs(HAIL_REST_CLIP, wait, wait, rebased));
      }
      if (!clips.size) { banks.delete(bytes); return null; }
      return new ActivityBank(clips, rocketbox?.rest ?? new Map(), rebased);
    });
    banks.set(bytes, bank);
  }
  return bank;
}
