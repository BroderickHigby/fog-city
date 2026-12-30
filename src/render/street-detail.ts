// Street detail placed by the pipeline (pipeline/build-street-detail.ts): junction patches,
// crosswalks and stop bars; traffic signals and stop signs; street-name blades, one-way and
// kerbside parking signs; real street trees to the foliage layer and palms here; icon-only
// storefront signs. Render-only: nothing here touches
// the sim (the signal lamps only read the sim tick).
//
// The world's street-detail.json lists the layer files. They load once, after boot, and never
// block it (a world or a build without them simply has no street detail). Records are
// bucketed into CELL_M cells; cells within NEAR_M of the camera are built, nearest first,
// under a per-frame time budget, and cells beyond NEAR_M + HYSTERESIS_M are disposed.
//
// Every cell's instanced furniture, signs, storefront parts and palms go into one shared
// instance pool (instance-pool.ts): one draw per kind for the whole layer, whose shaders are
// built once, instead of ~20 new InstancedMeshes (each its own shader build) per cell. The pool
// culls per cell block to the view set with setView() (and to where its shadows can reach), so
// a pooled draw holds only what is in view, as the per-cell meshes' frustum culling did.

import * as THREE from "three";
import ferryStations from "../../assets/blender/data/north-passage-stations.json" with { type: "json" };
import { disposeRenderObjects } from "./gpu-instance-ownership.ts";
import type { SharedMaterials } from "./materials.ts";
import { InstancePool, poolView, type InstanceBlock, type PoolView } from "./instance-pool.ts";
import type { PassCulled, PassViews } from "./pass-cull.ts";
import { geometryFromMeshData } from "./props.ts";
import { FurnitureCell, type SignalRecord, type StopSignRecord } from "./street-furniture.ts";
import { addPalms, buildPalms, countPalms, foliagePlacements, foliageSpecies, palmModelsAreDue, palmModelVersion, palmTierKey, type TreePlacement, type RenderTreeRecord as TreeRecord } from "./street-trees.ts";
import { BladeAtlas, SignCell, namedCorner, type CornerRecord, type CurbRecord } from "./street-signs.ts";
import { StorefrontCell, type StorefrontRecord } from "./storefront-signs.ts";
import { STREET_DETAIL_INDEX, buildMarkingMeshes, decodeJunction, isJunction, type MarkingJunction, type RawJunction } from "./street-markings.ts";
import type { GroundFn } from "./types.ts";
import type { RoadGraph } from "./types.ts";
import type { TileCollider } from "../sim/world.ts";
import { GrassLayer } from "./grass.ts";
import type { TrafficSignalControls } from "../sim/traffic-signals.ts";
import { supplementalSignalsSteps } from "./signal-placement.ts";

// Measure along the surveyed street face from the south corner of the central pavilion.
// Tenants reached through a modeled arcade do not need another shop at the curb.
function onFerryMarketArcade(shop: StorefrontRecord & { buildingId?: string }): boolean {
  if (shop.buildingId !== "201006.0000058") return false;
  const dx = shop.x - 18.49, dz = shop.z - 26.95;
  // Unit direction along the surveyed Embarcadero face (143.8 degrees).
  const along = dx * 0.5906 + dz * 0.8070;
  const across = dz * 0.5906 - dx * 0.8070;
  // The south arcade retains all twelve original bays. Its recessed glass
  // and displays extend to the end pier, including the last seven tenants.
  const southEnd = ferryStations.oldAxes.at(-1)! - ferryStations.oldAxes[0]!;
  const facesStreet = Math.cos(shop.heading - 4.08) > 0.98;
  if (along >= 0 && along <= southEnd && Math.abs(across) <= 0.75 && facesStreet) return true;
  // The reference corner lies at Ferry-local x = -22.52. Its north street wall
  // comprises the arcade, the public passage and six bays of the same dining room.
  const northStation = -22.52 - along;
  if (Math.abs(across) <= 0.75 && facesStreet &&
    northStation >= ferryStations.axes[0]! - 0.05 && northStation <= ferryStations.northEndAxes.at(-1)!) return true;
  // The five west entrances project 9.1 m in front of the two street wings.
  if (along >= -45.04 && along <= 0 && Math.abs(across - 9.1) <= .75 && facesStreet) return true;

  // The public passage is on the perpendicular 9.1 m side wall of the pavilion.
  // A registration on the adjoining west face can be within a metre of the corner.
  return Math.abs(along) <= 0.75 && across >= 0 && across <= 9.1 &&
    Math.cos(shop.heading - 2.51) > 0.98;
}

const CELL_M = 200;
const NEAR_M = 450;
const HYSTERESIS_M = 120;
export const TREES_NEAR_M = 1300;
/** Camera travel between two checks of the palm distance tiers, metres. */
const PALM_RETIER_M = 8;
/**
 * Main-thread time per frame for the whole layer: building cells (a part at a time), placing
 * trees, then the grass with what is left. Each starts at most one piece of work after the
 * budget is spent (one cell part, one tree cell, one grass step), so a slow device still makes
 * progress and no frame does more than the budget plus those pieces.
 */
export const STREET_DETAIL_BUDGET_MS = 4;

export interface StreetDetailInfo {
  /** Layers loaded from street-detail.json. */
  layers: string[];
  junctions: number;
  cellsBuilt: number;
  /** Junction patches, crosswalks, stop bars, signal poles and stop signs in the built cells. */
  patches: number;
  crosswalks: number;
  stopBars: number;
  signals: number;
  stopSigns: number;
  signPosts: number;
  blades: number;
  curbSigns: number;
  trees: number;
  palms: number;
  storefronts: number;
  namedStorefronts: number;
}

interface Built {
  meshes: THREE.Object3D[];
  furniture: FurnitureCell | null;
  signs: SignCell | null;
  shops: StorefrontCell | null;
  crosswalks: number;
  stopBars: number;
  /** The id its junction asphalt and paint are registered under with opts.surfaces, if they were. */
  surface?: string;
}

interface Cell {
  key: string;
  cx: number;
  cz: number;
  /** As they came: they are decoded when the cell is built. (Decoded, the city's 7,400 junctions take 10 MB for good.) */
  junctions: RawJunction[];
  signals: SignalRecord[];
  stopSigns: StopSignRecord[];
  corners: CornerRecord[];
  curb: CurbRecord[];
  trees: TreeRecord[];
  shops: StorefrontRecord[];
  /** The cell's palm instances once its trees are placed (empty without palms); false before. */
  treesPlaced: InstanceBlock[] | false;
  /** The height of what stands in the cell is known (seat()); its trees stood on the ground until then. */
  seated?: boolean;
  /** Palms placed, and the distance tier of each (GLB palms) when they were placed. */
  palmCount?: number;
  palmKey?: string;
  /** Its palms from before, which stand there until the better ones are drawn. */
  palmsLeaving?: InstanceBlock[];
  built: Built | null;
}

export interface StreetDetailOptions {
  grassDetail?: THREE.Texture;
  /** Optional site finish for paint cells. The caller owns the returned material. */
  paintForCell?: (junctions: readonly MarkingJunction[], base: THREE.MeshStandardMaterial) => THREE.Material;
  base: string;
  customShopIds?: ReadonlySet<string>;
  /** Names for storefront records the storefrontNames layer leaves unnamed, merged over it (waterfront/arguello/site.mjs). */
  extraNames?: Readonly<Record<string, { name: string }>>;
  /** Reads a JSON file under the site root (the asset layer), rejecting when it is absent. */
  json: <T>(path: string) => Promise<T>;
  ground: GroundFn;
  /** What trees, signs and signals stand on where that is not the ground: a raised sidewalk's top. Default `ground`. */
  standing?: GroundFn;
  materials: SharedMaterials;
  roads?: RoadGraph | null;
  signals?: TrafficSignalControls;
  colliders?: ReadonlyMap<string, TileCollider>;
  /** Signal poles taken out of the road: no head is filled in for them (signal-placement.ts `takenOut`). */
  takenOut?: ReadonlySet<string>;
  foliage?: {
    setOverride?(pose: ((x: number, z: number, matrix: THREE.Matrix4) => THREE.Matrix4 | null) | null): void;
    setPlacements(key: string, list: readonly TreePlacement[]): void;
    removePlacements(key: string): void;
  };
  /** Per-pass culling (pass-cull.ts passCullFor(scene)): the pool is flushed at each screen render, per instance and per pass, instead of in update(). */
  passCull?: { add(entry: PassCulled): void; remove(entry: PassCulled): void };
  /** Calls `leave` once these objects, new in the scene, are drawn: palms stay until their better version is. Without it: at once. */
  whenDrawn?: (roots: THREE.Object3D[], leave: () => void) => void;
  /** Between two parts of the layers' loading, while nobody waits for the city yet: a promise of the browser's next pause, or undefined to go on. */
  rest?: () => Promise<unknown> | undefined;
  /** Told about each cell's junction asphalt and paint, which people stand on (avatar-ground.ts). */
  surfaces?: {
    add(id: string, roots: readonly THREE.Object3D[]): void;
    remove(id: string): void;
  };
}

const isPlaced = (r: unknown): r is { id: string; x: number; z: number } =>
  !!r && typeof (r as { id?: unknown }).id === "string" && typeof (r as { x?: unknown }).x === "number" && typeof (r as { z?: unknown }).z === "number";

export class StreetDetailLayer {
  readonly group = new THREE.Group();
  readonly grass: GrassLayer;
  private readonly opts: StreetDetailOptions;
  private readonly cells = new Map<string, Cell>();
  /** Cells built now, and cells whose trees are placed: the only ones a frame has to visit. */
  private readonly builtCells = new Set<Cell>();
  private readonly treeCells = new Set<Cell>();
  private readonly pool = new InstancePool("street-detail instances");
  /** The street-name rows every sign cell of this layer shares; disposed with the layer. */
  private readonly atlas = new BladeAtlas();
  /** The cell being built now, a part per step; its parts show as they are made. */
  private job: { cell: Cell; steps: Generator<void> } | null = null;
  private readonly paint: THREE.MeshStandardMaterial;
  private layers: string[] = [];
  private junctions = 0;
  private lastX = Number.NaN;
  private lastZ = Number.NaN;
  /** reload() is reading the layers again: the cells near the car are not re-queued meanwhile. */
  private reloading = false;
  /** While the missing signals are placed no cell is built: it would lack them. */
  private placing = false;
  /** The load under way, if any: reload() waits for it, so no record is read into the cells twice. */
  private loadingNow: Promise<void> | null = null;
  private queue: Cell[] = [];
  private treeQueue: Cell[] = [];
  private treeClasses: string[] = [];
  private view: PoolView | null = null;
  /** palmModelVersion() when the palm cells were last placed. */
  private palmVersion = palmModelVersion();
  /** The camera's ground position (setView), and where the palm tiers were last worked out from it. */
  private eyeX = Number.NaN;
  private eyeZ = Number.NaN;
  private tierX = Number.NaN;
  private tierZ = Number.NaN;

  private readonly standing: GroundFn;

  constructor(opts: StreetDetailOptions) {
    this.opts = opts;
    this.standing = opts.standing ?? opts.ground;
    this.group.name = "street-detail";
    this.grass = new GrassLayer(opts);
    this.group.add(this.grass.group, this.pool.group);
    this.paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0, name: "fc:road-paint" });
    this.paint.polygonOffset = true;
    this.paint.polygonOffsetFactor = -2;
    this.paint.polygonOffsetUnits = -4;
    opts.passCull?.add(this.passEntry);
  }

  private readonly passEntry: PassCulled = { flush: (views: PassViews) => this.pool.flush(views) };

  private cellAt(x: number, z: number): Cell {
    const cx = Math.floor(x / CELL_M), cz = Math.floor(z / CELL_M);
    const key = `${cx},${cz}`;
    let cell = this.cells.get(key);
    if (!cell) this.cells.set(key, (cell = { key, cx, cz, junctions: [], signals: [], stopSigns: [], corners: [], curb: [], trees: [], shops: [], treesPlaced: false, built: null }));
    return cell;
  }

  private readonly knocked = new Map<string, { cell: Cell; root: THREE.Group; axis: THREE.Vector3; age: number; dispose: () => void }>();
  private readonly knockedTrees = new Map<string, THREE.Group>();
  private treePoseTime = 0;

  /** Move the actual surveyed instance into a falling pose about its ground contact. */
  topple(prop: { id: string; x: number; z: number }, dx: number, dz: number): boolean {
    if (this.knocked.has(prop.id)) return true;
    const cell = this.cellAt(prop.x, prop.z);
    const tree = cell.trees.find(t => 'tree:' + t[0] === prop.id);
    const corner = cell.corners.find(r => r.id === prop.id);
    const curb = cell.curb.find(r => r.id === prop.id);
    const stop = cell.stopSigns.find(r => r.id === prop.id);
    // (a signal pole falls as a stop sign does: first-race polish 2026-12-03, a pole at a corner's kerb stopped a car dead)
    const signal = cell.signals.find(r => r.id === prop.id);
    if (!tree && !corner && !curb && !stop && !signal) return false;
    const root = new THREE.Group();
    let dispose = () => {};
    if (tree) {
      const name = this.treeClasses[tree[3]];
      if (foliageSpecies(name) !== undefined) {
        this.knockedTrees.set(tree[1] + ',' + tree[2], root);
        this.opts.foliage?.setOverride?.(this.fallenTreeMatrix);
      } else {
        const local: TreeRecord = [...tree];
        local[1] = local[2] = 0;
        const palm = buildPalms([local], this.treeClasses, () => 0, { x: 0, z: 0 });
        if (!palm) return false;
        root.add(palm);
        dispose = () => disposeRenderObjects(palm);
        this.dropTrees(cell);
      }
    } else {
      const owner = signal ? new FurnitureCell([{...signal, x:0, z:0}], [], () => 0) : stop ? new FurnitureCell([], [{...stop, x:0, z:0}], () => 0) :
        new SignCell(corner ? [{...corner,x:0,z:0}] : [], curb ? [{...curb,x:0,z:0}] : [], () => 0, undefined, this.atlas);
      root.add(owner.group);
      dispose = () => owner.dispose();
      this.drop(cell);
    }
    root.position.set(prop.x, this.standing(prop.x, prop.z), prop.z);
    this.group.add(root);
    this.knocked.set(prop.id, {cell, root, axis:new THREE.Vector3(dz,0,-dx).normalize(), age:0, dispose});
    this.lastX = NaN;
    return true;
  }

  private readonly fallenTreeMatrix = (x: number, z: number, original: THREE.Matrix4): THREE.Matrix4 | null => {
    const root = this.knockedTrees.get(x + ',' + z);
    if (!root) return null;
    const pivot = new THREE.Matrix4().makeTranslation(-x,-root.position.y,-z);
    return root.matrix.clone().multiply(pivot).multiply(original);
  };

  stepFallen(dt: number, x: number, z: number): void {
    let moving = false;
    for (const part of this.knocked.values()) {
      part.root.visible = Math.hypot(x-part.root.position.x,z-part.root.position.z) < NEAR_M;
      if (part.age >= 0.75) continue;
      part.age = Math.min(.75, part.age + dt);
      const t = part.age / .75;
      part.root.quaternion.setFromAxisAngle(part.axis, 1.49 * t * (.35 + .65*t));
      part.root.updateMatrix();
      moving = true;
      if (part.age === .75) this.treePoseTime = 0;
    }
    this.treePoseTime -= dt;
    if (moving && this.knockedTrees.size && this.treePoseTime <= 0) {
      this.opts.foliage?.setOverride?.(this.fallenTreeMatrix);
      this.treePoseTime = .08;
    }
  }

  resetFallen(): void {
    if (!this.knocked.size) return;
    for (const p of this.knocked.values()) {
      // reload() may have replaced the cell since the fall: the cell there now builds again with the prop.
      const cell = this.cells.get(p.cell.key) ?? p.cell;
      this.drop(cell); this.dropTrees(cell);
      if (cell !== p.cell) { this.drop(p.cell); this.dropTrees(p.cell); }
      p.dispose(); p.root.removeFromParent();
    }
    this.knocked.clear();
    if (this.knockedTrees.size) this.opts.foliage?.setOverride?.(null);
    this.knockedTrees.clear();
    this.lastX = NaN;
  }

  /**
   * Read the layers again (the citywide street tables after the start-area ones:
   * waterfront/load-time/start-area.mjs). A built cell whose records did not change stays
   * as it is; the others are dropped and build again. The grass is not read again.
   */
  async reload(): Promise<void> {
    if (this.loadingNow) await this.loadingNow;
    const old = new Map(this.cells);
    const grass = this.layers.includes("grass");
    this.reloading = true;
    this.cells.clear();
    this.layers = [];
    this.junctions = 0;
    try {
      await this.load(false);
    } finally {
      if (grass) this.layers.push("grass");
      for (const was of old.values()) {
        if (!was.built && was.treesPlaced === false) continue;
        const now = this.cells.get(was.key);
        if (now && sameRecords(was, now)) this.cells.set(was.key, was);
        else { this.drop(was); this.dropTrees(was); }
      }
      this.reloading = false;
      this.lastX = Number.NaN;
    }
  }

  /** Load the layers; resolves when done (or when there are none). Never rejects. */
  load(grass = true): Promise<void> {
    const run = this.loadLayers(grass).finally(() => { if (this.loadingNow === run) this.loadingNow = null; });
    this.loadingNow = run;
    return run;
  }

  private async loadLayers(grass: boolean): Promise<void> {
    const { base, json } = this.opts;
    let index: { layers?: Record<string, string> };
    try {
      index = await json<{ layers?: Record<string, string> }>(base + STREET_DETAIL_INDEX);
    } catch {
      await this.addMissingSignals();
      return;
    }
    const layer = async (name: string, read: (doc: Record<string, unknown>) => void): Promise<void> => {
      const file = index.layers?.[name];
      if (!file) return;
      try {
        read(await json<Record<string, unknown>>(base + file));
        this.layers.push(name);
      } catch (err) {
        console.warn(`[fog-city] street detail ${file}: ${err instanceof Error ? err.message : String(err)}`);
      }
    };
    await layer("markings", (doc) => {
      for (const r of (doc.junctions as unknown[] | undefined) ?? []) {
        if (!isJunction(r)) continue;
        this.cellAt(r.x, r.z).junctions.push(r);
        this.junctions++;
      }
    });
    await layer("furniture", (doc) => {
      for (const r of (doc.signals as unknown[] | undefined) ?? []) if (isPlaced(r)) this.cellAt(r.x, r.z).signals.push(r as SignalRecord);
      for (const r of (doc.stopSigns as unknown[] | undefined) ?? []) if (isPlaced(r)) this.cellAt(r.x, r.z).stopSigns.push(r as StopSignRecord);
    });
    await this.addMissingSignals();
    await layer("signs", (doc) => {
      for (const r of (doc.corners as unknown[] | undefined) ?? []) {
        const corner = isPlaced(r) && Array.isArray((r as CornerRecord).blades) ? namedCorner(r as CornerRecord) : null;
        if (corner) this.cellAt(corner.x, corner.z).corners.push(corner);
      }
      for (const r of (doc.curb as unknown[] | undefined) ?? []) if (isPlaced(r)) this.cellAt(r.x, r.z).curb.push(r as CurbRecord);
    });
    await layer("trees", (doc) => {
      this.treeClasses = Array.isArray(doc.classes) ? (doc.classes as string[]) : [];
      for (const t of (doc.trees as TreeRecord[] | undefined) ?? []) if (Array.isArray(t) && t.length >= 5) this.cellAt(t[1], t[2]).trees.push(t);
    });
    let names: Record<string, { name: string }> = { ...this.opts.extraNames };
    await layer("storefrontNames", (doc) => { names = { ...(doc.names ?? {}) as typeof names, ...this.opts.extraNames }; });
    await layer("storefronts", (doc) => {
      for (const r of (doc.storefronts as unknown[] | undefined) ?? []) {
        if (!isPlaced(r) || typeof (r as StorefrontRecord).heading !== "number" || this.opts.customShopIds?.has(r.id)) continue;
        const shop = r as StorefrontRecord;
        if (onFerryMarketArcade(shop)) continue;
        this.cellAt(shop.x, shop.z).shops.push({ ...shop, name: names[shop.id]?.name });
      }
    });
    if (grass) await layer("grass", doc => this.grass.setData(doc));
    this.lastX = Number.NaN;
  }

  private async addMissingSignals(): Promise<void> {
    const existing = [...this.cells.values()].flatMap(cell => cell.signals);
    const steps = supplementalSignalsSteps(existing, { roads: this.opts.roads, controls: this.opts.signals,
      ground: this.opts.ground, colliders: this.opts.colliders, takenOut: this.opts.takenOut });
    const result = await this.inPieces(steps);
    for (const signal of result.signals) this.cellAt(signal.x, signal.z).signals.push(signal);
    if (result.signals.length && !this.layers.includes("furniture")) this.layers.push("furniture");
    if (result.unplaced.length) console.warn(`[fog-city] ${result.unplaced.length} signal approaches have no safe supplemental pole: ` +
      result.unplaced.slice(0, 8).map(p => `${p.node}/${p.edge} (${p.reason})`).join(", "));
    this.lastX = Number.NaN;
  }

  private async inPieces<T>(steps: Generator<void, T, void>): Promise<T> {
    this.placing = true;
    try {
      for (;;) {
        const step = steps.next();
        if (step.done) return step.value;
        const rest = this.opts.rest?.();
        if (rest) await rest;
      }
    } finally { this.placing = false; }
  }

  /**
   * Cull the pooled draws to this camera from the next update() on (null: draw everything).
   * `sunDir` points toward the sun; give it when the instances cast shadows, so a block out of
   * view whose shadow falls in view is still drawn.
   */
  setView(camera: THREE.Camera | null, sunDir: THREE.Vector3 | null = null): void {
    this.view = camera ? poolView(camera, sunDir, this.view ?? undefined) : null;
    // poolView() has updated the camera's world matrix: its translation is the eye.
    if (camera) { this.eyeX = camera.matrixWorld.elements[12]!; this.eyeZ = camera.matrixWorld.elements[14]!; }
  }

  /** What the last update() spent on building (ms): the rest of it is every frame's. */
  builtMs = 0;

  /** Is a part of the street near the viewer still to be built? */
  building(): boolean { return this.job !== null || this.queue.length > 0 || this.treeQueue.length > 0 || !this.grass.settled(); }

  /** Build the cells near (x, z) under a time budget (null: none in this frame); drop the far ones; light the signals for `tick`. */
  update(x: number, z: number, tick = 0, budgetMs: number | null = STREET_DETAIL_BUDGET_MS): void {
    const start = performance.now();
    if (this.placing) budgetMs = null;
    if (!this.reloading && !this.placing && !(Math.abs(x - this.lastX) < 25 && Math.abs(z - this.lastZ) < 25)) {
      this.lastX = x;
      this.lastZ = z;
      for (const cell of [...this.builtCells]) if (distToCell(cell, x, z) > NEAR_M + HYSTERESIS_M) this.drop(cell);
      this.queue = this.near(x, z, NEAR_M, (cell) => !cell.built);
      for (const cell of [...this.treeCells]) if (distToCell(cell, x, z) > TREES_NEAR_M + HYSTERESIS_M) this.dropTrees(cell);
      this.treeQueue = this.near(x, z, TREES_NEAR_M, (cell) => cell.trees.length > 0 && cell.treesPlaced === false);
    }
    // Nearest first; at least one step of each per frame, then only while the budget lasts.
    for (let k = 0; budgetMs !== null && (this.job || this.queue.length) && (k === 0 || performance.now() - start < budgetMs); k++) {
      if (!this.job) {
        const cell = this.queue.shift()!;
        if (cell.built) continue;
        this.job = { cell, steps: this.build(cell) };
      }
      if (this.job.steps.next().done) this.job = null;
    }
    for (let k = 0; budgetMs !== null && this.treeQueue.length && (k === 0 || performance.now() - start < budgetMs); k++) this.placeTrees(this.treeQueue.shift()!);
    this.builtMs = performance.now() - start;
    // Palm models arrived (or changed): re-place every placed palm cell once. GLB palms also change
    // tier with distance from the camera (not from the car: a free or cinematic camera can stand far
    // from it), so a cell's palms are re-placed when one of them crosses a tier; checked each time
    // the camera has moved PALM_RETIER_M.
    const eye = this.palmView();
    const fresh = this.palmVersion !== palmModelVersion();
    if (fresh || (eye && !(Math.abs(eye.x - this.tierX) < PALM_RETIER_M && Math.abs(eye.z - this.tierZ) < PALM_RETIER_M))) {
      this.palmVersion = palmModelVersion();
      if (eye) { this.tierX = eye.x; this.tierZ = eye.z; }
      for (const cell of this.treeCells) if (cell.palmCount && (fresh || cell.palmKey !== this.palmKey(cell))) this.placePalms(cell, true);
    }
    if (budgetMs !== null) {
      const from = performance.now();
      this.grass.update(x, z, Math.max(0, budgetMs - (from - start)));
      this.builtMs += performance.now() - from;
    }
    for (const cell of this.builtCells) cell.built?.furniture?.update(tick);
    if (!this.opts.passCull) this.pool.flush(this.view);
  }

  /** The loaded cells within `radius` of (x, z) that pass `keep`, nearest first. */
  private near(x: number, z: number, radius: number, keep: (cell: Cell) => boolean): Cell[] {
    const want: Array<{ cell: Cell; d: number }> = [];
    // A cell whose far edge is exactly `radius` away is in reach (distance <= radius), so the
    // low end is ceil(..) - 1: floor(..) would miss it when (x - radius) lands on a cell edge.
    const x0 = Math.ceil((x - radius) / CELL_M) - 1, x1 = Math.floor((x + radius) / CELL_M);
    const z0 = Math.ceil((z - radius) / CELL_M) - 1, z1 = Math.floor((z + radius) / CELL_M);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const cell = this.cells.get(`${cx},${cz}`);
      if (!cell || !keep(cell)) continue;
      const d = distToCell(cell, x, z);
      if (d <= radius) want.push({ cell, d });
    }
    want.sort((a, b) => a.d - b.d || (a.cell.key < b.cell.key ? -1 : 1));
    return want.map((w) => w.cell);
  }

  /**
   * True when every cell near the camera is built. Records that are still being read are missing too, and so are cells that
   * update() has not looked for yet. (While the layers are read again, everything that stood still stands.)
   */
  settled(): boolean {
    const looked = this.reloading || (!this.loadingNow && Number.isFinite(this.lastX));
    return looked && !this.job && this.queue.length === 0 && this.treeQueue.length === 0 && this.palmVersion === palmModelVersion() && this.grass.settled();
  }

  info(): StreetDetailInfo {
    const out: StreetDetailInfo = { layers: [...this.layers], junctions: this.junctions, cellsBuilt: 0, patches: 0, crosswalks: 0, stopBars: 0, signals: 0, stopSigns: 0, signPosts: 0, blades: 0, curbSigns: 0, trees: 0, palms: 0, storefronts: 0, namedStorefronts: 0 };
    for (const c of this.treeCells) {
      if (c.treesPlaced === false) continue;
      out.trees += c.trees.length;
      out.palms += c.palmCount ?? 0;
    }
    for (const c of this.builtCells) {
      if (!c.built) continue;
      out.cellsBuilt++;
      out.patches += c.junctions.length;
      out.crosswalks += c.built.crosswalks;
      out.stopBars += c.built.stopBars;
      out.signals += c.built.furniture?.signals ?? 0;
      out.stopSigns += c.built.furniture?.stopSigns ?? 0;
      out.signPosts += c.built.signs?.posts ?? 0;
      out.blades += c.built.signs?.blades ?? 0;
      out.curbSigns += c.built.signs?.curbSigns ?? 0;
      out.namedStorefronts += c.built.shops?.namedSigns ?? 0;
      out.storefronts += c.built.shops?.signs ?? 0;
    }
    return out;
  }

  /** The shared instance pool's draws and instances (instance-pool.ts). */
  poolInfo(): ReturnType<InstancePool["info"]> {
    return this.pool.info();
  }

  dispose(): void {
    this.opts.passCull?.remove(this.passEntry);
    this.resetFallen();
    for (const c of this.cells.values()) { this.drop(c); this.dropTrees(c); }
    this.pool.dispose();
    this.atlas.dispose();
    this.paint.dispose();
    this.grass.dispose();
  }

  /**
   * Build a cell a part per step (paint, furniture, signs, storefronts). The cell counts as built
   * from the first step, so dropping it mid-build retires the parts made so far.
   */
  private *build(cell: Cell): Generator<void> {
    if (cell.built) return;
    const built: Built = { meshes: [], furniture: null, signs: null, shops: null, crosswalks: 0, stopBars: 0 };
    cell.built = built;
    this.builtCells.add(cell);
    yield* this.seat(cell);
    const show = (o: THREE.Object3D): void => { built.meshes.push(o); this.group.add(o); };
    if (cell.junctions.length) {
      const floor: THREE.Mesh[] = [], junctions = cell.junctions.map(r => decodeJunction(r));
      const m = buildMarkingMeshes(junctions, this.opts.ground);
      const patch = new THREE.Mesh(geometryFromMeshData(m.patch), this.opts.materials.road);
      patch.name = `junctions ${cell.key}`;
      const paint = new THREE.Mesh(geometryFromMeshData(m.paint), this.opts.paintForCell?.(junctions, this.paint) ?? this.paint);
      paint.name = `road paint ${cell.key}`;
      floor.push(patch, paint);
      for (const mesh of floor) {
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        show(mesh);
      }
      built.crosswalks = m.crosswalks;
      built.stopBars = m.stopBars;
      if (this.opts.surfaces) {
        built.surface = surfaceId(cell);
        this.opts.surfaces.add(built.surface, floor);
      }
      yield;
    }
    if (cell.signals.length || cell.stopSigns.length) {
      built.furniture = new FurnitureCell(cell.signals.filter(r => !this.knocked.has(r.id)), cell.stopSigns.filter(r => !this.knocked.has(r.id)), this.standing, this.opts.signals, this.pool);
      built.furniture.group.name = `street furniture ${cell.key}`;
      show(built.furniture.group);
      yield;
    }
    if (cell.corners.length || cell.curb.length) {
      built.signs = new SignCell(cell.corners.filter(r => !this.knocked.has(r.id)), cell.curb.filter(r => !this.knocked.has(r.id)), this.standing, this.pool, this.atlas);
      built.signs.group.name = `street signs ${cell.key}`;
      show(built.signs.group);
      yield;
    }
    if (cell.shops.length) {
      built.shops = new StorefrontCell(cell.shops, this.opts.ground, this.pool);
      built.shops.group.name = `storefront signs ${cell.key}`;
      show(built.shops.group);
    }
  }

  /**
   * Work out what the things of a cell stand on, a few per step: a place whose sidewalk is not drawn yet can take
   * half a millisecond. The trees are seen from farther off than the cell is built, so they are there already, on
   * the ground, and are put on the sidewalk here.
   */
  private *seat(cell: Cell): Generator<void> {
    if (cell.seated || this.standing === this.opts.ground) return;
    const places = [...cell.signals, ...cell.stopSigns, ...cell.corners, ...cell.curb].map(({ x, z }) => ({ x, z }));
    for (const t of cell.trees) places.push({ x: t[1], z: t[2] });
    // Neighbours one after the other: they share the sidewalk that has to be worked out.
    const block = (v: number): number => Math.floor(v / 64);
    places.sort((a, b) => block(a.x) - block(b.x) || block(a.z) - block(b.z));
    for (let i = 0; i < places.length; i++) {
      this.standing(places[i]!.x, places[i]!.z);
      if (i % 6 === 5) yield;
    }
    cell.seated = true;
    if (cell.treesPlaced === false || !cell.trees.length) return;
    this.placeFoliage(cell);
    this.placePalms(cell);
    yield;
  }

  private treeHeight(cell: Cell): GroundFn {
    return cell.seated ? this.standing : this.opts.ground;
  }

  private placeFoliage(cell: Cell): void {
    this.opts.foliage?.setPlacements(cell.key, foliagePlacements(cell.trees, this.treeClasses, this.treeHeight(cell)));
  }

  private placeTrees(cell: Cell): void {
    if (cell.treesPlaced !== false) return;
    this.placeFoliage(cell);
    this.placePalms(cell);
    this.treeCells.add(cell);
  }

  /** The viewpoint palms pick their distance tier from: the camera (setView), else the last update position. */
  private palmView(): { x: number; z: number } | undefined {
    if (Number.isFinite(this.eyeX) && Number.isFinite(this.eyeZ)) return { x: this.eyeX, z: this.eyeZ };
    return Number.isFinite(this.lastX) && Number.isFinite(this.lastZ) ? { x: this.lastX, z: this.lastZ } : undefined;
  }

  private palmKey(cell: Cell): string {
    const view = this.palmView();
    return view ? palmTierKey(cell.trees.filter(t => !this.knocked.has('tree:' + t[0])), this.treeClasses, view) : "";
  }

  /** (Re)place a cell's palms in the pool; the foliage placements are left alone. `better`: another version of the same palms. */
  private placePalms(cell: Cell, better = false): void {
    const old = [...(cell.palmsLeaving ?? []), ...(cell.treesPlaced || [])];
    const leave = (): void => {
      for (const block of old) this.pool.release(block);
      if (cell.palmsLeaving === old) cell.palmsLeaving = undefined;
    };
    const trees = cell.trees.filter(t => !this.knocked.has('tree:' + t[0]));
    const due = palmModelsAreDue();
    cell.treesPlaced = due ? [] : addPalms(trees, this.treeClasses, this.treeHeight(cell), this.pool, this.palmView());
    cell.palmCount = countPalms(trees, this.treeClasses); // (those of a species that is on its way, too)
    cell.palmKey = this.palmKey(cell);
    if (!better || !this.opts.whenDrawn) { leave(); return; }
    cell.palmsLeaving = old;
    this.opts.whenDrawn(cell.treesPlaced.map(block => block.mesh), leave);
  }

  private dropTrees(cell: Cell): void {
    if (cell.treesPlaced === false) return;
    this.opts.foliage?.removePlacements(cell.key);
    for (const block of [...(cell.palmsLeaving ?? []), ...cell.treesPlaced]) this.pool.release(block);
    cell.treesPlaced = false;
    cell.palmsLeaving = undefined;
    cell.palmCount = 0;
    cell.palmKey = undefined;
    this.treeCells.delete(cell);
  }

  private drop(cell: Cell): void {
    if (!cell.built) return;
    // A cell dropped mid-build stops building: its later parts are never made.
    if (this.job?.cell === cell) this.job = null;
    if (cell.built.surface) this.opts.surfaces?.remove(cell.built.surface);
    // Owner groups currently also appear in meshes. Make their retirement explicit
    // without dispatching duplicate disposal events on the same subtree.
    const roots = new Set(cell.built.meshes);
    for (const owner of [cell.built.furniture, cell.built.signs, cell.built.shops]) if (owner) roots.add(owner.group);
    for (const o of roots) {
      this.group.remove(o);
      disposeRenderObjects(o);
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    }
    cell.built.furniture?.dispose();
    cell.built.signs?.dispose();
    cell.built.shops?.dispose();
    cell.built = null;
    this.builtCells?.delete(cell);
  }
}

const surfaceId = (cell: Cell): string => `street-detail:${cell.key}`;

function distToCell(c: { cx: number; cz: number }, x: number, z: number): number {
  const x0 = c.cx * CELL_M, z0 = c.cz * CELL_M;
  const dx = Math.max(x0 - x, 0, x - (x0 + CELL_M));
  const dz = Math.max(z0 - z, 0, z - (z0 + CELL_M));
  return Math.hypot(dx, dz);
}

/** True when two cells hold the same records (StreetDetailLayer.reload). */
function sameRecords(a: Cell, b: Cell): boolean {
  const parts = (c: Cell) => [c.junctions, c.signals, c.stopSigns, c.corners, c.curb, c.trees, c.shops];
  return JSON.stringify(parts(a)) === JSON.stringify(parts(b));
}
