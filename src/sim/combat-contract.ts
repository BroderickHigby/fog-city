import type { RngState } from "./contract.ts";

/** Shared combat adapter and persisted state contract. Implementations live in combat/. */
export type CombatWave = 2 | 3 | 4 | 5;
export type RobotModel = "footman" | "trundle" | "robotaxi" | "patrol" | "drone" | "sign-spinner" | "tidy" | "walker";
export interface Vec3 { x: number; y: number; z: number }
export interface CombatActor extends Vec3 {
  id: string;
  kind: "robot" | "person" | "animal" | "player";
  radius: number;
  height: number;
  heading: number;
  speed: number;
  firmware: "good" | "bad" | "none";
  model?: RobotModel;
  playerId?: string;
  robotBody?: boolean;
  child?: boolean;
  protected?: boolean;
  posture?: "standing" | "seated" | "lying";
  mobilityAid?: boolean;
  subtlety?: number;
  obeysTraffic?: boolean;
  occupied?: boolean;
  sheltered?: boolean;
  pursuing?: boolean;
  inFidelity?: boolean;
  /** Optional model resistance multiplier, finite and greater than 0 through 1. */
  rustScale?: number;
}
export type Mount = "foot" | "vehicle" | "running-board" | "roof";
export interface CombatPlayer extends Vec3 {
  id: string;
  heading: number;
  speed: number;
  mount: Mount;
  tankTier: 0 | 1 | 2;
  flowTier: 0 | 1;
  scannerTier: 1 | 2 | 3 | 4;
  nozzle?: "standard" | "pressure" | "wide";
  gear?: "boots" | "airplane" | "microclimate" | "none";
  gadget?: "balloon" | "sprinkler" | "speaker";
  /** SIM21 validated profile rank and ownership; missing fails closed for new gadgets. */
  gadgetEnabled?: boolean;
  perks?: readonly ("quiet" | "stealth" | "marine" | "brackish" | "whisperer" | "lean")[];
  trunk?: boolean;
  roofCannon?: boolean;
}
export interface Wall {
  id: string; minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number;
  /** Optional exact world footprint; bounds remain the broad phase. Context only, never saved. */
  footprint?: readonly (readonly [number, number])[];
}
export interface RefillSource extends Vec3 { id: string; kind: "hydrant" | "fountain" | "bay" | "puddle" | "trunk"; radius: number; salt: boolean; ownerId?: string }
export type AttackKind = "shove" | "snatch" | "ad-blast" | "phone-hack" | "handshake" | "forced-update";
export interface AttackRequest { id: string; sequence: number; attackerId: string; targetId: string; kind: AttackKind;
  /** v29: a staged mission pusher's longer forced update (agents/runtime.ts STAGE_UPDATE_TICKS); never shorter than the spec. */
  windupTicks?: number }
export interface MaintenanceRequest { id: string; sequence: number; kind: "collect-heap" | "restore"; actorId: string; workerId: string; kioskId?: string }
export interface MaintenanceChannel extends MaintenanceRequest { startedTick: number; lastTick: number }
export interface StreakGrant { sequence: number; playerId: string; kind: StreakKind }
export type StreakKind = "confidence" | "parrots" | "tensor" | "blimp" | "hydrants" | "agi";
export interface CombatInput {
  fire?: boolean;
  scan?: boolean;
  refill?: string;
  cone?: boolean;
  altFire?: boolean;
  aimYaw?: number;
  aimPitch?: number;
  gadget?: "balloon" | "sprinkler" | "speaker";
  gear?: boolean;
  breakFree?: boolean;
  closeAd?: boolean;
  /** Recorded UI clicks address exact live popups; these are pulses, not held controls. */
  closeAdIds?: readonly string[];
  streak?: StreakKind;
  placementBlocked?:boolean;
  targetX?: number;
  targetZ?: number;
  boost?: "salt" | "pressure" | "wide";
}
export type CombatInputs = Readonly<Record<string, Readonly<CombatInput>>>;
export interface CombatContext {
  /** Simulation behavior boundary. The world adapter supplies authoritative SimState.version. */
  simVersion?: number;
  /** Trusted previous progression world.agi-achieved event cursor. */
  worldAgiSequence?:number;
  /** Trusted immutable world placement validation; context only, never serialized. */
  devicePlacementAllowed?: (point:Vec3,clearance:number)=>boolean;
  /** Recorded aim becomes a desired point on accepted world support, never a completion fact. */
  aimPlacement?:(player:Readonly<CombatPlayer>,input:Readonly<CombatInput>,range:number)=>Vec3|null;
  /** Light effects share human/protected-area exclusions without treating the target as a new body. */
  deviceEffectAllowed?:(point:Vec3,clearance:number)=>boolean;
  wave?: CombatWave;
  actors: readonly CombatActor[];
  players: readonly CombatPlayer[];
  refills: readonly RefillSource[];
  walls: readonly Wall[];
  attacks?: readonly AttackRequest[];
  maintenance?: readonly MaintenanceRequest[];
  maintenanceKiosks?: readonly (Vec3 & { id: string })[];
  groundHeight?: (x: number, z: number) => number;
  safeLots?: readonly (Vec3 & { id: string; radius: number })[];
  streaks?: readonly StreakGrant[];
  night?: boolean;
  fog?: number;
  /** Spatial fog sample supplied by the world; the scalar is a legacy fallback. */
  fogAt?: (x: number, z: number) => number;
  rain?: number;
  conversionCap?: number;
  rivalPlayerIds?: Readonly<Record<string, readonly string[]>>;
  mode?: "bot-sweep" | "free-roam" | "clean-streets" | "fog-royale" | "other-pvp";
}
export interface ScanResult { targetId: string; bad: boolean; confidence: number; tick: number }
export interface PlayerCombat {
  water: number;
  salt: boolean;
  reserve: number;
  cones: number;
  balloons: number;
  nextWaterTick: number;
  nextConeTick: number;
  nextFlowerTick: number;
  nextGadgetTick: number;
  nextGearTick: number;
  gearUntil: number;
  gear: "boots" | "airplane" | "microclimate" | "none";
  refillId: string;
  refillTicks: number;
  scanId: string;
  scanTicks: number;
  nextScanTick: number;
  scan: ScanResult | null;
  previousMount: Mount;
  held: string[];
  boost: "none" | "salt" | "pressure" | "wide";
  boostUntil: number;
  lastParrotsTick: number;
  streakSequence: Partial<Record<StreakKind, number>>;
  marks: { targetId: string; untilTick: number; confidence: number; hallucination: boolean }[];
}
export interface TargetCombat {
  /** SIM21 true only after an accepted windup; absent legacy targets infer conservatively. */
  hasAttacked?:boolean;
  rust: number;
  phase: "active" | "seized" | "slumping" | "heap" | "disabled" | "cleared";
  phaseTick: number;
  lastWaterTick: number;
  /** Direct spray only; optional for saves made before this distinction existed. */
  lastDirectWaterTick?: number;
  heightScale: number;
  puddle: boolean;
  repair: boolean;
  /** Set by a completed forced update; maintenance may restore converted helpers. */
  converted?: boolean;
  penalized: boolean;
  wetHits: number[];
  wetUntil: number;
  blindUntil: number;
  waryUntil: number;
  alerted: boolean;
  pullOverTick: number;
  pullOverSpeed: number;
  stoppedUntil: number;
  flowersUntil: number;
  slowUntil: number;
  distractedUntil: number;
  sourceId: string;
  movementScale: number;
  windupScale: number;
}
export interface Projectile extends Vec3 {
  id: number;
  kind: "water" | "cone" | "balloon" | "flower";
  ownerId: string;
  vx: number;
  vy: number;
  vz: number;
  distance: number;
  range: number;
  bornTick: number;
  volume: number;
  salt: boolean;
  vehicle: boolean;
  rustRate: number;
}
export interface Gadget extends Vec3 {
  id: number;
  kind: "sprinkler" | "speaker" | "parrots" | "tensor" | "blimp" | "hydrants" | "microclimate";
  ownerId: string;
  untilTick: number;
  targetId: string;
  radius: number;
  progress: number;
  boost: "salt" | "pressure" | "wide";
}
export interface PendingAttack { id: string; kind: AttackKind; attackerId: string; targetId: string; startTick: number; resolveTick: number; endTick: number; presses: number; active: boolean }
export interface CombatEvent { id: number; tick: number; kind: string; sourceId: string; targetId: string; amount: number; detail: string }
export interface FlowerReceipt { projectileId:number;ownerId:string;untilTick:number }
export interface CombatState {
  version: 1;
  tick: number;
  rng: RngState;
  nextId: number;
  players: Record<string, PlayerCombat>;
  targets: Record<string, TargetCombat>;
  projectiles: Projectile[];
  gadgets: Gadget[];
  attacks: PendingAttack[];
  attackSequence: Record<string, number>;
  /** Absent in earlier combat saves; an empty cursor map until first maintenance. */
  maintenanceSequence?: Record<string, number>;
  maintenanceChannels?: Record<string, MaintenanceChannel>;
  events: CombatEvent[];
  pauseUntil: number;
  worldAgiSequence?:number;
  /** SIM21 bounded contact receipts; absent in older saves and until the first valid flower hit. */
  flowerReceipts?: FlowerReceipt[];
}
