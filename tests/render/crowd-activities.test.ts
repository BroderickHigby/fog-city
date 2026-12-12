// Contextual crowd motion (src/render/crowd-activities.ts) on the shipped rigs: the eight
// waterfront characters play the activity clips with their own bone lengths, both shoes on the
// ground, facing their heading, looping without a jump, and the walks at their stance-foot
// speed. The plain paths (no activity, or a failed bank) are unchanged.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import * as THREE from "three";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ACTIVITY_SPECS, CROWD_ACTIVITIES, CROWD_CLIPS_FILE, GAIT_SCALE_MAX, GAIT_SCALE_MIN, HAIL_REST_CLIP, HAIL_REST_S, HAIL_WAVE_CLIP, HAIL_WAVE_S, HAIL_WAVE_SCALE,
  MIXAMO_CROWD_FILE, activityPhase, loadActivityBank, pickActivity, type ActivityBank, type CrowdActivity,
} from "../../src/render/crowd-activities.ts";
import { CROWD_FILES, CrowdHumans } from "../../src/render/crowd-humans.ts";
import { PlayerBodies } from "../../src/render/player-body.ts";
import type { DodgeState } from "../../src/sim/contract.ts";

/** The promenade's near characters (waterfront/promenade/view.js NEAR_FILES). */
const NEAR = CROWD_FILES.filter((_, i) => [0, 2, 3, 5, 6, 7, 9, 11].includes(i));
const disk = (path: string): Uint8Array => new Uint8Array(readFileSync(new URL(`../../public/${path}`, import.meta.url)));
const OUT = process.env.FOG_MOTION_OUT;
const DT = 1 / 30;

beforeEach(() => {
  vi.stubGlobal("self", globalThis);
  vi.spyOn(THREE.TextureLoader.prototype, "load").mockImplementation((_url, loaded) => {
    const texture = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1) as unknown as THREE.Texture<HTMLImageElement>;
    queueMicrotask(() => loaded?.(texture));
    return texture;
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

interface Rig { file: string; bodies: PlayerBodies }
let bank: ActivityBank;
const rigs: Rig[] = [];
const fetched: string[] = [];
const loader = async (path: string): Promise<Uint8Array> => { fetched.push(path); return disk(path); };

beforeAll(async () => {
  vi.stubGlobal("self", globalThis);
  vi.spyOn(THREE.TextureLoader.prototype, "load").mockImplementation((_url, loaded) => {
    const texture = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1) as unknown as THREE.Texture<HTMLImageElement>;
    queueMicrotask(() => loaded?.(texture));
    return texture;
  });
  bank = (await loadActivityBank(loader))!;
  for (const file of NEAR) {
    const bodies = await PlayerBodies.load(loader, false, file, { compactCrowd: true });
    bodies.useActivities(bank);
    rigs.push({ file, bodies });
  }
}, 120_000);

/** Shoe-weighted vertices of a posed body, per side (as human-feet.ts finds them). */
function shoes(root: THREE.Object3D): Array<{ mesh: THREE.SkinnedMesh; vertices: number[] }[]> {
  const sides: Array<{ mesh: THREE.SkinnedMesh; vertices: number[] }[]> = [[], []];
  root.traverse(object => {
    const mesh = object as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const idx = mesh.geometry.getAttribute("skinIndex"), w = mesh.geometry.getAttribute("skinWeight");
    ["L", "R"].forEach((side, s) => {
      const bones = new Set(mesh.skeleton.bones.flatMap((b, i) => b.name.startsWith(`Bip01_${side}_`) && /_Foot$|_Toe/.test(b.name) ? [i] : []));
      const vertices: number[] = [];
      for (let i = 0; i < idx.count; i += 2) {
        let weight = 0;
        for (let k = 0; k < 4; k++) if (bones.has(idx.getComponent(i, k))) weight += w.getComponent(i, k);
        if (weight >= 0.5) vertices.push(i);
      }
      if (vertices.length) sides[s]!.push({ mesh, vertices });
    });
  });
  return sides;
}
const point = new THREE.Vector3();
/** Lowest shoe vertex per side, world y, and that foot's toe position. */
function soles(sides: ReturnType<typeof shoes>): Array<{ low: number; x: number; z: number }> {
  return sides.map(parts => {
    let low = Infinity, x = 0, z = 0;
    for (const { mesh, vertices } of parts) for (const i of vertices) {
      mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld);
      if (point.y < low) { low = point.y; x = point.x; z = point.z; }
    }
    return { low, x, z };
  });
}
const world = (root: THREE.Object3D, name: string): THREE.Vector3 => root.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
/** Body facing from the hips and shoulders (compass, radians): +x of the left-to-right line turned a quarter. */
function facing(root: THREE.Object3D): number {
  const l = world(root, "Bip01_L_Thigh").add(world(root, "Bip01_L_UpperArm")), r = world(root, "Bip01_R_Thigh").add(world(root, "Bip01_R_UpperArm"));
  const side = r.sub(l);
  // Facing -z (north) with +x to the right: forward = (side.z, -side.x) rotated; compass = atan2(fx, -fz).
  const fx = -side.z, fz = side.x;
  return Math.atan2(fx, -fz);
}
const angle = (a: number, b: number): number => Math.abs(((b - a + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
const segment = (root: THREE.Object3D, a: string, b: string): number => world(root, a).distanceTo(world(root, b));
const LEG = [["Bip01_L_Thigh", "Bip01_L_Calf"], ["Bip01_L_Calf", "Bip01_L_Foot"], ["Bip01_R_Thigh", "Bip01_R_Calf"], ["Bip01_R_Calf", "Bip01_R_Foot"], ["Bip01_Pelvis", "Bip01_Spine2"], ["Bip01_R_UpperArm", "Bip01_R_Forearm"]] as const;

interface Sample { t: number; low: [number, number]; lift: number; facing: number; legs: number[]; hand: number; head: number; skate: number; bones: Record<string, [number, number, number]> }
const DRAWN = ["Bip01_Head", "Bip01_Neck", "Bip01_Spine2", "Bip01_Pelvis", "Bip01_L_Thigh", "Bip01_L_Calf", "Bip01_L_Foot", "Bip01_L_Toe0", "Bip01_R_Thigh", "Bip01_R_Calf", "Bip01_R_Foot", "Bip01_R_Toe0",
  "Bip01_L_UpperArm", "Bip01_L_Forearm", "Bip01_L_Hand", "Bip01_R_UpperArm", "Bip01_R_Forearm", "Bip01_R_Hand"];

/** Drive one body through an activity for `seconds`, walking north at `speed`, and measure every frame. */
function run(rig: Rig, id: string, activity: CrowdActivity | null, speed: number, seconds: number, t0 = 0): Sample[] {
  const samples: Sample[] = [];
  let z = 0;
  let prev: Array<{ low: number; x: number; z: number }> | null = null;
  let sides: ReturnType<typeof shoes> | null = null;
  for (let f = 0; f * DT < seconds; f++) {
    rig.bodies.begin();
    z -= speed * DT;
    const play = activity ? { request: { activity, t: t0 + f * DT }, clock: f * DT, phase: 0.3 } : null;
    rig.bodies.add(id, 0, 0, z, 0, speed, DT, undefined, null, play);
    rig.bodies.end();
    const root = rig.bodies.rootOf(id)!;
    root.updateMatrixWorld(true);
    sides ??= shoes(root);
    const s = soles(sides);
    // The planted foot: the lower one, tracked by its toe joint (the lowest sole vertex rolls heel to toe).
    const toes = (["L", "R"] as const).map(side => { const t = world(root, `Bip01_${side}_Toe0`), f = world(root, `Bip01_${side}_Foot`); return { low: Math.min(t.y, f.y), x: t.x, z: t.z }; });
    const stance = toes[0]!.low <= toes[1]!.low ? 0 : 1;
    const skate = prev ? (toes[stance]!.z - prev[stance]!.z) / DT : NaN;
    prev = toes;
    const content = root.children[0]!;
    const bones: Record<string, [number, number, number]> = {};
    for (const b of DRAWN) { const p = world(root, b); bones[b] = [p.x, p.y, p.z - z]; }
    samples.push({ t: f * DT, low: [s[0]!.low, s[1]!.low], lift: content.position.y, facing: facing(root), legs: LEG.map(([a, b]) => segment(root, a, b)),
      hand: Math.max(world(root, "Bip01_R_Hand").y, world(root, "Bip01_L_Hand").y), head: world(root, "Bip01_Head").y, skate, bones });
  }
  return samples;
}

/** Rest bone lengths of a character, from a fresh body in its own idle. */
function restLegs(rig: Rig): number[] {
  const samples = run(rig, "rest", null, 0, DT);
  return samples[0]!.legs;
}

const STANDING: CrowdActivity[] = ["hail", "wait", "lookAround", "chat"];
const GAITS: CrowdActivity[] = ["stroll", "casual", "slow", "brisk"];
const report: Record<string, unknown> = {};

describe("activity bank", () => {
  it("loads both shipped banks once per loader, shared by every character, with only the clips an activity names", async () => {
    expect(fetched.filter(p => p === CROWD_CLIPS_FILE)).toHaveLength(1);
    expect(fetched.filter(p => p === MIXAMO_CROWD_FILE)).toHaveLength(1);
    expect(await loadActivityBank(loader)).toBe(bank);
    expect([...bank.clips.keys()].sort()).toEqual(["hailRest", "hailWave", "idleHappy", "idleLookAround", "idleWaiting", "walkCasual", "walkFast", "walkSlow", "walkStroll"]);
    // One re-based copy per character and clip, made on first use and reused.
    const a = bank.clipFor("walkStroll", new THREE.Group()), b = bank.clipFor("walkStroll", new THREE.Group());
    expect(a).not.toBe(b);
  });

  it("every used clip loops without a jump and moves (no held single frame)", () => {
    const loops: Record<string, number> = {};
    for (const [name, clip] of bank.clips) {
      const pingPong = bank.loopOf(name) === THREE.LoopPingPong;
      let jump = 0, range = 0;
      for (const track of clip.tracks) {
        if (!track.name.endsWith(".quaternion") || /Finger|Eye|Lip|Mouth|Cheek|brow|Jaw|Tongue|Masseter|Caninus|Nose|Blink/i.test(track.name)) continue;
        const v = track.values, n = v.length / 4;
        const ang = (i: number, j: number): number => 2 * Math.acos(Math.min(1, Math.abs(v[i * 4]! * v[j * 4]! + v[i * 4 + 1]! * v[j * 4 + 1]! + v[i * 4 + 2]! * v[j * 4 + 2]! + v[i * 4 + 3]! * v[j * 4 + 3]!)));
        jump = Math.max(jump, ang(0, n - 1));
        for (let i = 1; i < n; i++) range = Math.max(range, ang(0, i));
      }
      loops[name] = +(jump * 180 / Math.PI).toFixed(1);
      // A trimmed window plays forward then back, so its ends never meet.
      if (!pingPong) expect(jump * 180 / Math.PI, `${name} loop jump`).toBeLessThan(8);
      expect(range * 180 / Math.PI, `${name} movement`).toBeGreaterThan(5);
    }
    report.loopJumpDeg = loops;
  });
});

describe("activities on the eight waterfront characters", () => {
  it.each(NEAR)("%s keeps its own bone lengths (no stretching) in every activity", (file) => {
    const rig = rigs.find(r => r.file === file)!;
    const rest = restLegs(rig);
    for (const activity of CROWD_ACTIVITIES) {
      const speed = GAITS.includes(activity) ? (ACTIVITY_SPECS as Record<string, { speedMps?: number }>)[activity]!.speedMps! : 0;
      // Limbs exactly their own length; the spine flexes a few millimetres in the source motion itself.
      for (const s of run(rig, `len-${activity}`, activity, speed, 2)) s.legs.forEach((len, i) => expect(Math.abs(len - rest[i]!), `${file} ${activity} segment ${i}`).toBeLessThan(i === 4 ? 0.006 : 0.002));
    }
  });

  it("without re-basing, the male-baked Rocketbox clips would shorten the women's legs (why each character gets its own copy)", () => {
    const rig = rigs.find(r => r.file.includes("Female_Adult_01"))!;
    const raw = bank.clips.get("walkStroll")!;
    const proto = new THREE.Group();
    const calf = raw.tracks.find(t => t.name === "Bip01_L_Calf.position")!;
    expect(calf.values[0]).toBeCloseTo(39.9, 1);
    const own = bank.clipFor("walkStroll", (rig.bodies as unknown as { gltf: { scene: THREE.Object3D } }).gltf.scene)!;
    expect(own.tracks.find(t => t.name === "Bip01_L_Calf.position")!.values[0]).toBeCloseTo(42.61, 1);
    expect(proto).toBeTruthy();
  });

  it.each(NEAR)("%s: standing activities keep a shoe on the ground, never hover or sink, and face the heading", (file) => {
    const rig = rigs.find(r => r.file === file)!;
    const idle = run(rig, "idle-ref", null, 0, 1);
    const idleFacing = idle[0]!.facing;
    const out: Record<string, unknown> = {};
    for (const activity of STANDING) {
      const samples = run(rig, `stand-${activity}`, activity, 0, 7);
      const settled = samples.filter(s => s.t > 0.5);
      const lowest = settled.map(s => Math.min(...s.low));
      const hover = Math.max(...lowest), lift = Math.max(...settled.map(s => s.lift - samples[0]!.lift + 0));
      const turn = Math.max(...settled.map(s => angle(s.facing, idleFacing)));
      out[activity] = { hoverM: +hover.toFixed(3), maxFacingOffDeg: +(turn * 180 / Math.PI).toFixed(1) };
      expect(hover, `${file} ${activity} hover`).toBeLessThan(0.02);
      expect(Math.min(...lowest), `${file} ${activity} sink`).toBeGreaterThan(-0.001);
      expect(lift, `${file} ${activity} correction`).toBeLessThan(0.05);
      // Looking around turns the hips up to 47 degrees and the shoulders 57 to one side and back; the rest stay square.
      expect(turn * 180 / Math.PI, `${file} ${activity} facing`).toBeLessThan(activity === "lookAround" ? 60 : 20);
      // Feet stay where they stand: no shuffle or slide while the upper body moves.
      for (const toe of ["Bip01_L_Toe0", "Bip01_R_Toe0"]) {
        const xs = settled.map(s => s.bones[toe]![0]), zs = settled.map(s => s.bones[toe]![2]);
        const drift = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
        (out[activity] as Record<string, number>)[`${toe.slice(6, 7)}ToeDriftM`] = +drift.toFixed(3);
        expect(drift, `${file} ${activity} ${toe} drift`).toBeLessThan(0.12);
      }
      if (OUT) writeFileSync(`${OUT}/${file.split("/").pop()!.replace(".glb", "")}-${activity}.json`, JSON.stringify(samples.filter((_, i) => i % 3 === 0).map(s => ({ t: +s.t.toFixed(2), low: s.low.map(v => +v.toFixed(4)), bones: s.bones }))));
    }
    report[file] = { ...(report[file] as object ?? {}), standing: out };
  }, 60_000);

  it.each(NEAR)("%s: gaits plant the stance foot (no skating) at their own speed and face the heading", (file) => {
    const rig = rigs.find(r => r.file === file)!;
    const idleFacing = run(rig, "idle-ref", null, 0, DT)[0]!.facing;
    const out: Record<string, unknown> = {};
    for (const activity of GAITS) {
      const speed = (ACTIVITY_SPECS as Record<string, { speedMps?: number }>)[activity]!.speedMps!;
      const samples = run(rig, `gait-${activity}`, activity, speed, 4);
      const settled = samples.filter(s => s.t > 0.6);
      expect(settled.every(s => (rig.bodies.rootOf(`gait-${activity}`)!.userData.activity as string) === (ACTIVITY_SPECS as Record<string, { clip: string }>)[activity]!.clip)).toBe(true);
      // Mean world speed of the planted foot along the walk: zero when the stride matches the body's speed.
      const skates = settled.map(s => s.skate).filter(Number.isFinite);
      const skate = Math.abs(skates.reduce((a, b) => a + b, 0) / skates.length);
      const hover = Math.max(...settled.map(s => Math.min(...s.low)));
      const turn = Math.max(...settled.map(s => angle(s.facing, idleFacing)));
      out[activity] = { speedMps: speed, stanceSlipMps: +skate.toFixed(3), hoverM: +hover.toFixed(3), maxFacingOffDeg: +(turn * 180 / Math.PI).toFixed(1) };
      expect(skate, `${file} ${activity} stance slip`).toBeLessThan(0.08 * speed);
      expect(hover, `${file} ${activity} hover`).toBeLessThan(0.03);
      expect(turn * 180 / Math.PI, `${file} ${activity} facing`).toBeLessThan(35);
      if (OUT) writeFileSync(`${OUT}/${file.split("/").pop()!.replace(".glb", "")}-${activity}.json`, JSON.stringify(samples.filter((_, i) => i % 3 === 0).map(s => ({ t: +s.t.toFixed(2), low: s.low.map(v => +v.toFixed(4)), bones: s.bones }))));
    }
    report[file] = { ...(report[file] as object ?? {}), gaits: out };
    if (OUT) { mkdirSync(OUT, { recursive: true }); writeFileSync(`${OUT}/measurements.json`, JSON.stringify(report, null, 1)); }
  }, 60_000);

  it.each(NEAR)("%s: the planted foot stays put through changes of pace and a slow queue", (file) => {
    const { bodies } = rigs.find(r => r.file === file)!;
    const id = "changing-pace";
    let z = 0, previous: { side: number; toe: THREE.Vector3 } | undefined;
    const drift: number[] = [];
    for (let frame = 0; frame <= 180; frame++) {
      const t = frame * DT;
      // Accelerate from rest, then slow to a shuffle below the activity bank's minimum rate.
      const speed = Math.min(1.4 * t, 1.78, Math.max(0.32, 2.4 * (4 - t)));
      const activity: CrowdActivity = speed < 0.2 ? "wait" : speed < 0.85 ? "stroll" : speed < 1.13 ? "slow" : speed < 1.35 ? "casual" : "brisk";
      z -= speed * DT;
      bodies.begin();
      bodies.add(id, 0, 0, z, 0, speed, DT, undefined, null, { request: { activity }, clock: t, phase: 0.38 });
      bodies.end();
      const root = bodies.rootOf(id)!;
      const l = world(root, "Bip01_L_Toe0"), r = world(root, "Bip01_R_Toe0");
      const side = l.y < r.y ? 0 : 1, toe = side === 0 ? l : r;
      // Count only consecutive contacts of the same foot. Absolute distances
      // keep opposite slips from cancelling across a clip change.
      if (previous?.side === side && speed > 0.2) drift.push(Math.hypot(toe.x - previous.toe.x, toe.z - previous.toe.z));
      previous = { side, toe };
    }
    expect(drift.length).toBeGreaterThan(150);
    expect(Math.max(...drift)).toBeLessThan(0.08);
    expect(drift.reduce((sum, d) => sum + d, 0) / drift.length).toBeLessThan(0.012);
  });

  it("a hail waves with the hand above the head in bursts with rests, never a nonstop 0.5 s flap", () => {
    const rig = rigs[0]!;
    const samples = run(rig, "hailer", "hail", 0, HAIL_WAVE_S + HAIL_REST_S + 1);
    const root = rig.bodies.rootOf("hailer")!;
    expect(root.userData.activity).toBe(HAIL_WAVE_CLIP);
    const waving = samples.filter(s => s.t > 0.6 && s.t < HAIL_WAVE_S);
    const resting = samples.filter(s => s.t > HAIL_WAVE_S + 0.8 && s.t < HAIL_WAVE_S + HAIL_REST_S);
    // The hand (wrist joint) at head height while waving, down at the side resting; the rest still moves.
    expect(waving.every(s => s.hand > s.head - 0.1)).toBe(true);
    expect(resting.every(s => s.hand < s.head - 0.4)).toBe(true);
    const restHands = resting.map(s => s.bones.Bip01_R_Hand!);
    expect(Math.max(...restHands.map(p => Math.hypot(p[0] - restHands[0]![0], p[1] - restHands[0]![1], p[2] - restHands[0]![2])))).toBeGreaterThan(0.01);
    expect(bank.duration(HAIL_WAVE_CLIP)! / HAIL_WAVE_SCALE).toBeGreaterThan(0.8);
    report.hail = { waveCycleS: +(bank.duration(HAIL_WAVE_CLIP)! / HAIL_WAVE_SCALE).toFixed(2), burstS: HAIL_WAVE_S, restS: HAIL_REST_S, restClip: HAIL_REST_CLIP };
  });
});

describe("priority, phases and fallbacks", () => {
  const dive: DodgeState = { phase: "dive", sx: 0, sz: 0, tx: 4, tz: 0, t: 30, dur: 70, peak: 0, hop: 0, leap: false, vx: 4, vz: 0, vmax: 4.8 };
  const durations = { duration: (name: string): number | null => bank.duration(name), loopOf: (name: string) => bank.loopOf(name) };

  it("dodges, jogs and runs keep priority; mismatched speeds and unknown activities play the plain motion", () => {
    expect(pickActivity({ activity: "hail" }, "idle", 0, dive, 0, 0, durations)).toBeNull();
    expect(pickActivity({ activity: "brisk" }, "jog", 3, null, 0, 0, durations)).toBeNull();
    expect(pickActivity({ activity: "wait" }, "walk", 1.2, null, 0, 0, durations)).toBeNull();
    expect(pickActivity({ activity: "stroll" }, "idle", 0, null, 0, 0, durations)).toBeNull();
    expect(pickActivity({ activity: "stroll" }, "walk", 1.4, null, 0, 0, durations)).toBeNull();
    expect(pickActivity({ activity: "stroll" }, "walk", 0.7, null, 0, 0, durations)?.clip).toBe("walkStroll");
    expect(pickActivity({ activity: "phone" as CrowdActivity }, "idle", 0, null, 0, 0, durations)).toBeNull();
    expect(pickActivity({ activity: "wait" }, "idle", 0, null, 0, 0, { duration: () => null, loopOf: () => THREE.LoopRepeat })).toBeNull();
    const gait = pickActivity({ activity: "slow" }, "walk", 0.9, null, 0, 0, durations)!;
    expect(gait.timeScale).toBeGreaterThanOrEqual(GAIT_SCALE_MIN);
    expect(gait.timeScale).toBeLessThanOrEqual(GAIT_SCALE_MAX);
  });

  it("the phase follows the activity's own clock, so a person handed between tiers resumes where it was", () => {
    const a = pickActivity({ activity: "wait", t: 4.2 }, "idle", 0, null, 0, 0.5, durations)!;
    const b = pickActivity({ activity: "wait", t: 4.2 }, "idle", 0, null, 99, 0.5, durations)!;
    expect(a).toEqual(b);
    // A hail with its clock starts on the wave; neighbours without a clock are out of step.
    expect(pickActivity({ activity: "hail", t: 0 }, "idle", 0, null, 0, 0.9, durations)!.clip).toBe(HAIL_WAVE_CLIP);
    expect(pickActivity({ activity: "hail", t: HAIL_WAVE_S + 0.1 }, "idle", 0, null, 0, 0.9, durations)!.clip).toBe(HAIL_REST_CLIP);
    expect(activityPhase(1)).not.toBe(activityPhase(2));
    // A body shown again with the same activity clock gets the same pose as one drawn throughout.
    const rig = rigs[1]!;
    const steady = run(rig, "steady", "lookAround", 0, 3);
    rig.bodies.begin(); rig.bodies.end(); // hidden one frame (the far tier had it)
    const back = run(rig, "steady", "lookAround", 0, DT, 3);
    const later = run(rigs[1]!, "fresh-body", "lookAround", 0, DT, 3);
    expect(back[0]!.bones.Bip01_R_Hand![1]).toBeCloseTo(later[0]!.bones.Bip01_R_Hand![1], 2);
    expect(steady.length).toBeGreaterThan(0);
  });

  it("dodging out of an activity blends straight to the dodge clips, then back", () => {
    const rig = rigs[2]!;
    run(rig, "dodger", "chat", 0, 1);
    const root = rig.bodies.rootOf("dodger")!;
    expect(root.userData.activity).toBe("idleHappy");
    rig.bodies.begin();
    rig.bodies.add("dodger", 0, 0, 0, 0, 4, DT, undefined, dive, { request: { activity: "chat" }, clock: 1, phase: 0 });
    rig.bodies.end();
    expect(root.userData.activity).toBeNull();
    expect(["sprint", "run", "jog", "runStart"]).toContain(root.userData.motion);
    run(rig, "dodger", "chat", 0, 1);
    expect(root.userData.activity).toBe("idleHappy");
  });

  it("makes an activity action only for bodies that play it", () => {
    const rig = rigs[3]!;
    run(rig, "lazy-a", "wait", 0, 0.2);
    run(rig, "lazy-b", null, 1.2, 0.2);
    const bodies = (rig.bodies as unknown as { bodies: Map<string, { extra: Map<string, unknown> | null }> }).bodies;
    expect([...bodies.get("lazy-a")!.extra!.keys()]).toEqual(["idleWaiting"]);
    expect(bodies.get("lazy-b")!.extra).toBeNull();
  });

  it("CrowdHumans: off by default (no extra fetch, plain motion); on, one shared bank; a failed bank falls back", async () => {
    const paths: string[] = [];
    const plain = new CrowdHumans(async p => { paths.push(p); return disk(p); }, false, NEAR.slice(0, 2));
    await vi.waitFor(() => expect(plain.loaded).toBe(2), { timeout: 30_000 });
    expect(paths).not.toContain(CROWD_CLIPS_FILE);
    expect(paths).not.toContain(MIXAMO_CROWD_FILE);
    plain.begin(DT);
    expect(plain.add(1, 0, 0, 0, 0, 0, DT, null, { activity: "hail" })).toBe(true);
    plain.end();
    expect(plain.activitiesReady).toBe(false);
    plain.dispose();

    const shared: string[] = [];
    const on = new CrowdHumans(async p => { shared.push(p); return disk(p); }, false, NEAR.slice(0, 3), { activities: true });
    await vi.waitFor(() => { expect(on.loaded).toBe(3); expect(on.activitiesReady).toBe(true); }, { timeout: 30_000 });
    expect(shared.filter(p => p === CROWD_CLIPS_FILE)).toHaveLength(1);
    expect(shared.filter(p => p === MIXAMO_CROWD_FILE)).toHaveLength(1);
    on.dispose();

    const broken = new CrowdHumans(async p => { if (p === CROWD_CLIPS_FILE || p === MIXAMO_CROWD_FILE) throw new Error("offline"); return disk(p); }, false, NEAR.slice(0, 1), { activities: true });
    await vi.waitFor(() => expect(broken.loaded).toBe(1), { timeout: 30_000 });
    await new Promise(r => setTimeout(r, 20));
    expect(broken.activitiesReady).toBe(false);
    broken.begin(DT);
    for (let id = 1; id < 40; id++) broken.add(id, 0, 0, 0, 0, 0, DT, null, { activity: "chat" });
    broken.end();
    expect(broken.drawn).toBeGreaterThan(0);
    broken.dispose();
  }, 90_000);
});
