// The near pedestrians as real people: the Rocketbox adult crowd (assets/imports/rocketbox-crowd,
// MIT) drawn with the same skinned bodies, materials and idle/walk/run clips as the player's
// avatar (player-body.ts), for the CROWD_NEAR_MAX nearest people. Farther people stay on the
// instanced procedural rig (agent-layer.ts). Render-only: poses come from the sim.
//
// Each person keeps one character (picked from its agent id) for as long as it lives. A body
// unseen for CROWD_FORGET_S is disposed, so memory follows the people near the camera. On a phone
// (crowd-avatar-compact.ts saveCrowdMemory) a character nobody near wears goes too, after a while.
//
// Optional (`{ activities: true }`): contextual clips per person (crowd-activities.ts), given to
// add() as an ActivityRequest. The game's own crowd does not ask for them and loads nothing more.
import * as THREE from "three";
import type { DodgeState } from "../sim/contract.ts";
import { crowdMemory } from "./crowd-avatar-compact.ts";
import { PlayerBodies, type BodyRenderCost } from "./player-body.ts";
import type { HumanSupportHeight } from "./human-feet.ts";
import { activityPhase, loadActivityBank, type ActivityBank, type ActivityRequest } from "./crowd-activities.ts";

export interface CrowdHumansOptions {
  /** Request each rig when its person approaches. Other callers can continue preloading the full cast. */
  readonly stream?: boolean;
  /** Load the shared activity bank so add() can take an ActivityRequest. Off by default. */
  readonly activities?: boolean;
  /** Stable model selection when a population has assigned outfits. */
  readonly characterIndex?: (id: number) => number;
}

export const CROWD_FILES: readonly string[] = [
  "Female_Adult_01", "Female_Adult_03", "Female_Adult_05", "Female_Adult_07", "Female_Adult_09", "Female_Adult_11",
  "Male_Adult_02", "Male_Adult_04", "Male_Adult_06", "Male_Adult_08", "Male_Adult_10", "Male_Adult_12",
  "Female_Adult_02", "Male_Adult_03",
].map((name) => `models/crowd/${name}.glb`);
/** Skinned people drawn at once (the nearest; the agent layer's near tier hands them over). */
export const CROWD_NEAR_MAX = 24;
/** A body not drawn for this long is disposed. */
export const CROWD_FORGET_S = 6;

/** The character a person wears: stable for its id, spread evenly over the crowd. */
export function characterFor(id: number, characters: number = CROWD_FILES.length): number {
  // Companions often spawn with consecutive ids. Deal the roster once per block,
  // shuffling small groups within it. Even across a block boundary, copies of a
  // character stay at least (characters - 2) ids apart for a full-size roster.
  const index = id >>> 0;
  const slot = index % characters;
  const start = slot - slot % 3;
  let h = index - slot + start;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  const width = Math.min(3, characters - start);
  const shift = (h ^ (h >>> 16)) >>> 0;
  const pick = start + (slot - start + shift) % width;
  // Interleave the two halves of the roster (female and male runs in CROWD_FILES).
  return (pick >> 1) + (pick % 2) * Math.ceil(characters / 2);
}

export class CrowdHumans {
  readonly group = new THREE.Group();
  private readonly characterIndex: (id: number) => number;
  private readonly kinds: (PlayerBodies | null)[];
  private readonly requestKind: (index: number) => Promise<void> | undefined;
  private readonly requested = new Map<number, Promise<void>>();
  /** When each character was last asked for (preload or add). */
  private readonly asked: number[];
  private readonly seen = new Map<number, number>();
  private time = 0;
  private lastSweep = 0;
  private drawnCount = 0;
  private drawBudget = Infinity;
  private calls = 0;
  private tris = 0;
  private disposed = false;
  private supportHeight: HumanSupportHeight | undefined;
  private activityBank: ActivityBank | null = null;
  private readonly play = { request: null as unknown as ActivityRequest, clock: 0, phase: 0 };

  constructor(bytes: (path: string) => Promise<Uint8Array>, shadows: boolean, files: readonly string[] = CROWD_FILES, options: CrowdHumansOptions = {}) {
    this.group.name = "crowd:humans";
    this.kinds = files.map(() => null);
    this.asked = files.map(() => 0);
    this.characterIndex = options.characterIndex ?? ((id) => characterFor(id, files.length));
    if (options.activities) {
      // One fetch and parse for every character; without it, activities play the plain motion.
      void loadActivityBank(bytes).then(bank => {
        if (this.disposed || !bank) return;
        this.activityBank = bank;
        for (const k of this.kinds) k?.useActivities(bank);
      });
    }
    this.requestKind = (i: number) => {
      const file = files[i];
      if (!file || this.disposed) return;
      this.asked[i] = this.time;
      const existing = this.requested.get(i);
      if (existing) return existing;
      const pending = PlayerBodies.load(bytes, shadows, file, { compactCrowd: true }).then((bodies) => {
        if (this.disposed) { bodies.dispose(); return; }
        if (this.supportHeight) bodies.setSupportHeight(this.supportHeight);
        if (this.activityBank) bodies.useActivities(this.activityBank);
        bodies.group.name = `crowd:${i}`;
        this.kinds[i] = bodies;
        this.group.add(bodies.group);
      }).catch((error: unknown) => {
        console.warn(`[fog-city] crowd model ${file}: ${error instanceof Error ? error.message : String(error)}`);
      });
      this.requested.set(i, pending);
      return pending;
    };
    if (!options.stream) files.forEach((_, i) => this.requestKind(i));
  }

  /** Warm this person’s assigned body before crossing from the instanced tier to the skinned tier. */
  preload(id: number): Promise<void> | undefined {
    return this.requestKind(this.characterIndex(id));
  }

  /**
   * Make this person's body ahead of its first frame, hidden, and keep it while the caller asks each frame.
   * True when it was made now (a few ms: one a frame is enough), so the caller can dress it.
   */
  prepare(id: number): boolean {
    if (this.disposed) return false;
    const index = this.characterIndex(id), bodies = this.kinds[index];
    if (!bodies) { void this.requestKind(index); return false; }
    this.seen.set(id, this.time);
    return bodies.prepare(String(id));
  }

  /** Apply actual road/ground support to current characters and ones still loading. */
  setSupportHeight(height: HumanSupportHeight): void {
    this.supportHeight = height;
    for (const bodies of this.kinds) bodies?.setSupportHeight(height);
  }

  /** True once the activity clips loaded (only with `{ activities: true }`). */
  get activitiesReady(): boolean { return this.activityBank !== null; }

  /** Characters loaded so far. */
  get loaded(): number { return this.kinds.filter(Boolean).length; }
  /** People drawn as skinned bodies last frame. */
  get drawn(): number { return this.drawnCount; }
  /** The posed near body, so a carried prop can follow its hand this frame. */
  rootOf(id: number): THREE.Object3D | null {
    return this.kinds[this.characterIndex(id)]?.rootOf(String(id)) ?? null;
  }
  /** Actual colour-pass primitives/triangles of the accepted bodies this frame. */
  get drawCalls(): number { return this.calls; }
  get triangles(): number { return this.tris; }

  /** Cost of this person's loaded character, or null while it needs the procedural fallback. */
  costFor(id: number): Readonly<BodyRenderCost> | null {
    return this.kinds[this.characterIndex(id)]?.renderCost ?? null;
  }

  begin(dt: number, drawBudget = Infinity): void {
    this.time += Math.max(0, dt);
    this.drawnCount = 0;
    this.calls = 0;
    this.tris = 0;
    this.drawBudget = Math.max(0, drawBudget);
    for (const k of this.kinds) k?.begin();
  }

  /**
   * Draw person `id` this frame. False when its character has not loaded yet or the crowd is
   * full: the caller draws the procedural person instead.
   */
  /**
   * `dodge`: the agent's (sim/dodge.ts) while it gets out of a car's way, else null: picks the dodge clips (human-motion.ts).
   * `activity`: what the person is doing (crowd-activities.ts); a dodge, jog or run keeps priority.
   */
  add(id: number, x: number, y: number, z: number, heading: number, speed: number, dt: number, dodge: Readonly<DodgeState> | null = null, activity: ActivityRequest | null = null): boolean {
    if (this.disposed || this.drawnCount >= CROWD_NEAR_MAX) return false;
    const index = this.characterIndex(id);
    const bodies = this.kinds[index];
    if (!bodies) { this.requestKind(index); return false; }
    this.asked[index] = this.time;
    const cost = bodies.renderCost;
    if (this.calls + cost.drawCalls > this.drawBudget) return false;
    let play = null;
    if (activity && this.activityBank) {
      this.play.request = activity;
      this.play.clock = this.time;
      this.play.phase = activityPhase(id);
      play = this.play;
    }
    bodies.add(String(id), x, y, z, heading, speed, dt, undefined, dodge, play);
    this.seen.set(id, this.time);
    this.drawnCount++;
    this.calls += cost.drawCalls;
    this.tris += cost.triangles;
    return true;
  }

  end(): void {
    for (const k of this.kinds) k?.end();
    if (this.time - this.lastSweep < 1) return;
    this.lastSweep = this.time;
    const keep = this.kinds.map(() => new Set<string>());
    for (const [id, at] of this.seen) {
      if (this.time - at > CROWD_FORGET_S) { this.seen.delete(id); continue; }
      keep[this.characterIndex(id)]!.add(String(id));
    }
    this.kinds.forEach((k, i) => {
      k?.remove(keep[i]!);
      if (!k || keep[i]!.size > 0 || this.time - this.asked[i]! <= crowdMemory().keepS) return;
      k.dispose({ keepPrograms: true });
      this.kinds[i] = null;
      this.requested.delete(i);
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const k of this.kinds) k?.dispose();
    this.kinds.fill(null);
    this.seen.clear();
    this.group.removeFromParent();
  }
}
