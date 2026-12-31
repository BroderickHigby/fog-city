// Streams world tiles in and out around the camera.
//
//  - Which tiles: tile-select.ts (distance from the camera to each tile's rectangle, with
//    hysteresis). Re-evaluated when the camera has moved 20 m or a load finished.
//  - glb tiles load with the tile loader (gltf-loader.ts: GLTFLoader with the meshopt decoder,
//    since the pipeline's tiles are meshopt-compressed and quantised), a few at a time. Meshes
//    are classified by material or
//    node name (materials.ts: tileLayer) and get the shared materials; unknown meshes keep
//    their own. Layers the glb lacks (e.g. roads) are built from collider data and the road
//    graph. Ground triangles lying on the water plane are dropped so the Bay shows through.
//  - glb: null tiles are built from collider data by a generator pumped under a per-frame
//    time budget, so a big tile never stalls the sim loop.
//  - A glb that fails to load is fetched once more after a short backoff (a transient network
//    error); if that fails too, the tile is built from its collider. A tile with nothing to
//    show (no glb, or its glb failed twice, and no collider) ends "failed", never "ready", so
//    renderInfo().tilesFailed counts it. It stays failed until the camera leaves and returns.
//  - Every tile also gets runtime street props (lamps, trees) from the road graph.
//  - Unload disposes every per-tile geometry, texture and instance buffer.

import * as THREE from "three";
import { freezeStaticRoot } from "./static-scene.ts";
import { dropGeometry } from "./drop-geometry.ts";
import { disposeRenderObjects } from "./gpu-instance-ownership.ts";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { createTileLoader } from "./gltf-loader.ts";
import { BuildingDetailLayer, characterizeSteps, type BuildingCharacter, type BuildingDetailStats } from "./building-character.ts";
import { heightOnField, type Heightfield, type TileCollider } from "../sim/world.ts";
import { drapeSteps } from "./pavement-drape.ts";
import { makeTerrainGroundFn } from "./ground.ts";
import { materialFor, tileLayer, type SharedMaterials } from "./materials.ts";
import { buildTileProps, geometryFromMeshData, type NightMaterials, type TileProps } from "./props.ts";
import {
  assignEdgesToTiles,
  nodeClearance,
  nodeDegrees,
  nodeElevations,
  nodeHalfWidth,
  streetTreeSpots,
  streetlightSpots,
} from "./roads.ts";
import { buildTileMeshes, type TileMeshes } from "./tile-build.ts";
import type { RoadContext } from "./tile-geometry.ts";
import { DEFAULT_HYSTERESIS_M, DEFAULT_RADIUS_M, distanceToBounds, selectTiles, tileBounds, type TileBounds } from "./tile-select.ts";
import type { GroundFn, Manifest, ManifestTile, RoadEdge, RoadGraph } from "./types.ts";
import { cutStreetSpans } from "./street-spans.ts";
import type { LandmarkWorldReplacement } from "../io/landmark-world.ts";

export interface StreamerOptions {
  parent: THREE.Object3D;
  manifest: Manifest;
  /** URL prefix of the world directory, ending in "/". */
  base: string;
  colliders: ReadonlyMap<string, TileCollider>;
  roads: RoadGraph | null;
  ground: GroundFn;
  materials: SharedMaterials;
  night: NightMaterials;
  radius?: number;
  hysteresis?: number;
  /** glb downloads in flight at once (three times as many while the game waits for the city, or a place is expected: startLoads). */
  maxConcurrent?: number;
  /** A failed glb is fetched once more after this many ms; 0 = no retry. Default GLB_RETRY_MS. */
  glbRetryMs?: number;
  /** Test seam: replaces the tile loader (createTileLoader().loadAsync). */
  loadGltf?: (url: string) => Promise<GLTF>;
  /**
   * Adjust registered building faces before the baked or fallback geometry generates its near relief.
   * It may return its work as steps (a generator): a tile glb being built a step at a time runs them inside
   * its own frame budget, and every other caller runs them at once.
   */
  prepareBuildingGeometry?: (id: string, geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, group: THREE.Group,
    detailSources: Map<string, TileCollider["buildings"][number]>) => void | Iterable<void>;
  /** Called with each tile's group when it becomes visible (e.g. to set shadow flags). */
  onReady?: (group: THREE.Group) => void;
  /**
   * Last work on a finished tile before it is drawn (fronts, conforming, shadow flags), as steps: the group is in the
   * scene but hidden, and they run inside the frame budget, so a tile's arrival is not one long stop. onReady still follows, in one go.
   */
  readySteps?: (group: THREE.Group) => Iterable<void>;
  /** Retire renderer-owned static/proxy work before tile resources are disposed. */
  onUnload?: (group: THREE.Group) => void | Promise<void>;
  /** Called when a tile enters (true) or leaves (false) the scene, e.g. to hide the far layer under it. */
  onTileVisible?: (id: string, visible: boolean) => void;
  /** Adjusts a ground mesh's vertex colours once when its tile loads (parks.ts). */
  tintGround?: (geo: THREE.BufferGeometry, matrixWorld: THREE.Matrix4) => void;
  /** The same as steps, run inside the frame budget (instead of tintGround). */
  tintSteps?: (geo: THREE.BufferGeometry, matrixWorld: THREE.Matrix4) => Iterable<void>;
  /**
   * When a tile's glb fails for good: that tile's own collider, fetched lazily, with the
   * building meta (use, year, stories) the fallback look reads; null when there is none (the
   * hosted build ships no per-tile colliders), and the tile is built from `colliders`.
   */
  fallbackCollider?: (id: string) => Promise<TileCollider | null>;
  /** Footprint records the world cut into podium and street decks (src/io/street-spans.ts); their baked ranges are redrawn as those pieces. */
  streetSpans?: readonly LandmarkWorldReplacement[];
  /** Lift window sills that rising ground would bury. Costs four bytes a wall vertex, so phones leave it off. */
  hillWindows?: boolean;
}

type TileState = "loading" | "building" | "ready" | "failed";

interface TileRecord {
  id: string;
  spec: ManifestTile;
  state: TileState;
  group: THREE.Group;
  gen: Generator<void, TileMeshes, void> | null;
  /** The tile's last steps before it is drawn (finishSteps). */
  last: Generator<void, void, void> | null;
  /** The glb's meshes being prepared a step at a time (gltfSteps), and the glb's root until it joins the group. */
  glb: Generator<void, void, void> | null;
  glbRoot: THREE.Object3D | null;
  props: TileProps | null;
  geometries: THREE.BufferGeometry[];
  ownedMaterials: THREE.Material[];
  textures: THREE.Texture[];
  /** Index buffers whose building ranges can be hidden. */
  hideable: THREE.BufferGeometry[];
  hidden: Set<string>;
  dropped: boolean;
  /** The glb loaded: the tile has something to show even without a collider. */
  glbLoaded: boolean;
  glbAttempts: number;
  /** The backoff before the glb's second fetch; cleared on unload. */
  retryTimer: ReturnType<typeof setTimeout> | null;
  /** The tile's own collider (fallbackCollider), preferred over `colliders` for the fallback build. */
  collider?: TileCollider;
  error?: string;
  characters:BuildingCharacter[];
}

export interface StreamerStats {
  total: number;
  ready: number;
  pending: number;
  failed: number;
  glbReady: number;
  builtReady: number;
}

/** A place expected next (TileStreamer.expect), or one that is looked at (TileStreamer.look): its tiles within `radius` metres are kept ready. */
export interface NextPlace {
  x: number;
  z: number;
  radius: number;
}

const samePlace = (a: NextPlace | null, b: NextPlace | null): boolean => a === b || (!!a && !!b && a.x === b.x && a.z === b.z && a.radius === b.radius);
const validPlace = (p: NextPlace | null): NextPlace | null => (p && Number.isFinite(p.x) && Number.isFinite(p.z) && p.radius > 0 ? { ...p } : null);

const RESELECT_M = 20;
/** Backoff before a failed glb's one retry. */
export const GLB_RETRY_MS = 1500;

export class TileStreamer {
  readonly bounds: TileBounds[];
  private readonly opts: StreamerOptions;
  private readonly specs = new Map<string, ManifestTile>();
  private readonly roadsByTile: Map<string, RoadEdge[]>;
  private readonly roadCtx: RoadContext | null;
  private readonly clearance: Map<string, number>;
  private readonly records = new Map<string, TileRecord>();
  private queue: string[] = [];
  private inFlight = 0;
  private lastX = NaN;
  private lastZ = NaN;
  private dirty = true;
  private hiddenBuildings = new Set<string>();
  private loader: (url: string) => Promise<GLTF>;
  private nightVisible = false;
  private readonly characters:BuildingDetailLayer;
  private next: NextPlace | null = null;
  private view: NextPlace | null = null;
  /** Tiles that nothing but `view` asks for: they wait until all the others stand. */
  private viewOnly: ReadonlySet<string> = new Set();
  radius: number;
  hysteresis: number;

  constructor(opts: StreamerOptions) {
    this.opts = opts;
    this.characters=new BuildingDetailLayer(opts.parent,opts.ground);
    this.radius = opts.radius ?? DEFAULT_RADIUS_M;
    this.hysteresis = opts.hysteresis ?? DEFAULT_HYSTERESIS_M;
    const size = opts.manifest.tileSizeM ?? 500;
    this.bounds = opts.manifest.tiles.map((t) => {
      this.specs.set(t.id, t);
      return tileBounds(t, size, opts.colliders.get(t.id) ?? null);
    });
    const edges = opts.roads?.edges ?? [];
    const terrainTiles = [...opts.colliders.values()];
    this.roadsByTile = assignEdgesToTiles(edges, this.bounds);
    this.clearance = opts.roads ? nodeClearance(opts.roads) : new Map();
    this.roadCtx = opts.roads
      ? {
          ground: terrainTiles.some(t => t.ground) ? makeTerrainGroundFn(terrainTiles) : opts.ground,
          degrees: nodeDegrees(opts.roads),
          nodeHalfWidth: nodeHalfWidth(opts.roads),
          nodeOuter: this.clearance,
          nodeY: nodeElevations(opts.roads),
        }
      : null;
    if (opts.loadGltf) {
      this.loader = opts.loadGltf;
    } else {
      const gltf = createTileLoader();
      this.loader = (url) => gltf.loadAsync(url);
    }
  }

  stats(out?: StreamerStats): StreamerStats {
    let ready = 0;
    let pending = 0;
    let failed = 0;
    let glbReady = 0;
    for (const r of this.records.values()) {
      if (r.state === "ready") {
        ready++;
        if (r.spec.glb) glbReady++;
      } else if (r.state === "failed") failed++;
      else pending++;
    }
    const r = out ?? { total: 0, ready: 0, pending: 0, failed: 0, glbReady: 0, builtReady: 0 };
    r.total = this.bounds.length;
    r.ready = ready;
    r.pending = pending + this.queue.length;
    r.failed = failed;
    r.glbReady = glbReady;
    r.builtReady = ready - glbReady;
    return r;
  }

  /** True when nothing is queued, loading or building. */
  settled(): boolean {
    if (this.dirty || this.queue.length > 0 || this.inFlight > 0 || !this.characters.settled()) return false;
    for (const r of this.records.values()) if (r.state === "loading" || r.state === "building") return false;
    return true;
  }

  /**
   * True when every tile within `radius` of (x, z) is built (or failed); tiles further out may still be arriving.
   * (Each arrival asks for a new choice of tiles at the next update. That says nothing about the tiles near (x, z), and
   * when it counted as "not settled" here, a wait for the near ones began again with each far one: 1.3 s of a jump.)
   */
  settledWithin(x: number, z: number, radius: number): boolean {
    // (`dirty`, a tile that has just come or gone, asks for a new selection. It says nothing about these: each is looked at.)
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(this.lastX)) return false;
    const r = Math.min(radius, this.radius);
    for (const bounds of this.bounds) {
      if (distanceToBounds(bounds, x, z) > r) continue;
      // Only tiles the streamer selected around its own centre can arrive; the rest never block.
      if (distanceToBounds(bounds, this.lastX, this.lastZ) > this.radius) continue;
      const state = this.records.get(bounds.id)?.state;
      if (state !== "ready" && state !== "failed") return false;
    }
    return true;
  }

  /** The details of the nearest buildings stand. They follow the tiles, and are built anew when a landmark takes a building's place. */
  detailsSettled(): boolean {
    return this.characters.settled();
  }

  /** Street/terrain coverage for the first view, without waiting for distant scenery. */
  startupSurfaceReady(x: number, z: number): boolean {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
    const radius = Math.min(60, this.radius);
    for (const bounds of this.bounds) {
      if (distanceToBounds(bounds, x, z) <= radius && this.records.get(bounds.id)?.state !== "ready") return false;
    }
    // A debug camera over open water has no nearby land tile to wait for.
    return true;
  }

  /** The surveyed shell stays visible when a fitted exterior supplies its own trim. */
  hideFacadeDetails(ids: Iterable<string>): void {
    this.characters.hide(ids);
  }

  /** Buildings replaced by landmarks: hidden in present tiles now and in tiles loaded later. */
  hideBuildings(ids: Iterable<string>): void {
    let changed = false;
    for (const id of ids) {
      if (!this.hiddenBuildings.has(id)) {
        this.hiddenBuildings.add(id);
        changed = true;
      }
    }
    if (!changed) return;
    this.characters.hide(this.hiddenBuildings);
    for (const r of this.records.values()) if (r.state === "ready") this.applyHidden(r);
  }

  /** The lamp heads of every tile in the scene (x, y, z triples), for the street-light rig. */
  *lampHeads(): IterableIterator<Float32Array> {
    for (const r of this.records.values()) if (r.props && r.props.lampHeads.length > 0) yield r.props.lampHeads;
  }

  setNight(on: boolean): void {
    this.nightVisible = on;
    for (const r of this.records.values()) if (r.props) for (const o of r.props.nightOnly) o.visible = on;
  }

  /** Is a loaded tile, or the detail of the nearest houses, still being built? */
  building(): boolean {
    for (const rec of this.records.values()) if (rec.state === "building") return true;
    return !this.characters.settled();
  }

  /** Call once per frame with the camera's ground position and a time budget for building work (null: none in this frame). */
  update(x: number, z: number, budgetMs: number | null = 4): void {
    if (this.dirty || !(Math.abs(x - this.lastX) < RESELECT_M && Math.abs(z - this.lastZ) < RESELECT_M)) {
      this.reselect(x, z);
    }
    this.startLoads();
    if (budgetMs === null) return;
    this.pump(budgetMs);
    // (1 ms of a drive's 3 or 4 a frame, and a third of a wider budget: while the game waits behind its poster, or on a slow computer)
    this.characters.update(x,z,Math.max(Math.min(1,budgetMs),budgetMs/3));
  }

  buildingDetailInfo():BuildingDetailStats{return this.characters.stats();}

  /**
   * A place that the camera may go to at once (the player has chosen it on the map): its tiles are loaded and built too,
   * after the ones round the camera, and stay until the place is called off (null) or another one is named.
   */
  expect(place: NextPlace | null): void {
    if (samePlace(this.next, place)) return;
    this.next = validPlace(place);
    this.dirty = true;
  }

  /**
   * What somebody on a hill looks at, farther ahead than `radius` reaches: its tiles stand too. Each of them is asked for
   * once all those round the camera and of an expected place are built, so the streets that the player drives on wait for
   * none of them. They stay until another place is named, or null.
   */
  look(place: NextPlace | null): void {
    if (samePlace(this.view, place)) return;
    this.view = validPlace(place);
    this.dirty = true;
  }

  /** True when every tile of the place that is looked at is built (or failed), or nothing is looked at. */
  lookSettled(): boolean {
    const view = this.view;
    if (!view) return true;
    if (this.dirty) this.reselect(this.lastX, this.lastZ);
    return this.bounds.every((b) => {
      if (distanceToBounds(b, view.x, view.z) > view.radius) return true;
      const state = this.records.get(b.id)?.state;
      return state === "ready" || state === "failed";
    });
  }

  private reselect(x: number, z: number): void {
    this.lastX = x;
    this.lastZ = z;
    this.dirty = false;
    const present = new Set<string>([...this.records.keys(), ...this.queue]);
    const sel = selectTiles(this.bounds, x, z, present, { radius: this.radius, hysteresis: this.hysteresis });
    // (the place expected next, then the one that is looked at: their tiles stay, and come after all of the camera's own)
    const own = new Set(sel.load), later = new Map<string, number>(), viewOnly = new Set<string>();
    for (const [turn, place] of [this.next, this.view].entries()) {
      if (!place) continue;
      for (const b of this.bounds) {
        const d = distanceToBounds(b, place.x, place.z);
        if (d > place.radius || own.has(b.id) || later.has(b.id)) continue;
        later.set(b.id, (turn + 1) * this.radius + d);
        if (place === this.view && distanceToBounds(b, x, z) > this.radius) viewOnly.add(b.id);
        if (!present.has(b.id)) sel.load.push(b.id);
      }
    }
    this.viewOnly = viewOnly;
    if (later.size > 0) sel.unload = sel.unload.filter((id) => !later.has(id));
    for (const id of sel.unload) this.unload(id);
    // Re-sort the queue nearest first with the new wants.
    const want = new Set(sel.load);
    const kept = this.queue.filter((id) => !sel.unload.includes(id));
    this.queue = [...sel.load, ...kept.filter((id) => !want.has(id))];
    if (this.queue.length > 1) {
      const d = new Map(this.bounds.map((b) => {
        const m = distanceToBounds(b, x, z), then = later.get(b.id);
        return [b.id, then !== undefined && m > this.radius ? then : m];
      }));
      this.queue.sort((a, b) => (d.get(a) ?? 0) - (d.get(b) ?? 0) || (a < b ? -1 : 1));
    }
  }

  private startLoads(): void {
    // While the city is built behind the menu or the loading picture (the waterfront's air-perf/ready.js), or behind the open
    // map (expect), three times as many at once: the tiles are small, so each turn would mostly wait for the line's answer.
    const settling = (globalThis as { __fcAirPhase?: { settling?: boolean } }).__fcAirPhase?.settling === true;
    const max = (this.opts.maxConcurrent ?? 3) * (settling || this.next ? 3 : 1);
    while (this.queue.length > 0 && this.inFlight < max) {
      // (sorted: when a tile of the view is first, only such tiles are left in the queue)
      if (this.viewOnly.has(this.queue[0]!) && this.othersArrive()) break;
      const id = this.queue.shift()!;
      if (this.records.has(id)) continue;
      const spec = this.specs.get(id);
      if (!spec) continue;
      const rec: TileRecord = {
        id,
        spec,
        state: "loading",
        group: new THREE.Group(),
        gen: null,
        glb: null,
        glbRoot: null,
        last: null,
        props: null,
        characters:[],
        geometries: [],
        ownedMaterials: [],
        textures: [],
        hideable: [],
        hidden: new Set(),
        dropped: false,
        glbLoaded: false,
        glbAttempts: 0,
        retryTimer: null,
      };
      rec.group.name = `tile:${id}`;
      rec.group.matrixAutoUpdate = false;
      this.records.set(id, rec);
      if (spec.glb) {
        this.loadGlb(rec, spec.glb);
      } else {
        this.startBuild(rec, { buildings: true, ground: true, roads: true });
      }
    }
  }

  /** True while a tile that not only the view asks for is loading or being built. */
  private othersArrive(): boolean {
    for (const r of this.records.values()) if ((r.state === "loading" || r.state === "building") && !this.viewOnly.has(r.id)) return true;
    return false;
  }

  private loadGlb(rec: TileRecord, glb: string): void {
    const url = this.opts.base + glb;
    rec.glbAttempts++;
    this.inFlight++;
    this.loader(url).then(
      (gltf) => {
        this.inFlight--;
        this.onGltf(rec, gltf);
      },
      (err: unknown) => {
        this.inFlight--;
        if (rec.dropped) return;
        rec.error = `${url}: ${err instanceof Error ? err.message : String(err)}`;
        const retryMs = this.opts.glbRetryMs ?? GLB_RETRY_MS;
        if (rec.glbAttempts < 2 && retryMs > 0) {
          // Once more after a backoff: a dropped connection or a server hiccup is not a broken tile.
          rec.retryTimer = setTimeout(() => {
            rec.retryTimer = null;
            if (!rec.dropped) this.loadGlb(rec, glb);
          }, retryMs);
          return;
        }
        // A broken glb falls back to building the whole tile from collider data: the tile's
        // own collider when it can be fetched (it carries the building meta), else the one
        // the streamer was given; with neither, the tile fails.
        const fallback = (): void => {
          if (rec.dropped) return;
          if (rec.collider || this.opts.colliders.has(rec.id)) console.warn(`[fog-city] tile ${rec.id}: glb failed, building from collider. ${rec.error}`);
          this.startBuild(rec, { buildings: true, ground: true, roads: true });
        };
        if (!this.opts.fallbackCollider) {
          fallback();
          return;
        }
        this.opts.fallbackCollider(rec.id).then(
          (c) => {
            if (c) rec.collider = c;
            fallback();
          },
          () => fallback(),
        );
      },
    );
  }

  /**
   * A tile's glb has arrived. Its meshes are prepared in steps (drape, water cut, tint, street spans,
   * building detail), one mesh part at a time, inside update()'s time budget: a whole tile in one go was
   * 100 to 300 ms of the main thread at CPU x3 between two frames of a drive (the waterfront's air-perf 4,
   * 2026-12-02). Where no frame budget is set up (the src/ game, tests: no globalThis.__fcAirPhase) the
   * steps run at once, as before.
   */
  private onGltf(rec: TileRecord, gltf: GLTF): void {
    if (rec.dropped) {
      disposeObject(gltf.scene);
      return;
    }
    rec.glbLoaded = true;
    const steps = this.gltfSteps(rec, gltf);
    if ((globalThis as { __fcAirPhase?: unknown }).__fcAirPhase === undefined) {
      while (!steps.next().done) { /* at once */ }
      return;
    }
    rec.state = "building";
    rec.glb = steps;
    rec.glbRoot = gltf.scene;
  }

  private *gltfSteps(rec: TileRecord, gltf: GLTF): Generator<void, void, void> {
    const root = gltf.scene;
    root.updateMatrixWorld(true);
    const layers = { buildings: false, ground: false, roads: false };
    const spanMeshes: THREE.Mesh[] = [];
    const meshes: THREE.Mesh[] = [];
    root.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
    for (const mesh of meshes) {
      if (rec.dropped) { disposeObject(root); return; }
      let geo = mesh.geometry;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      if (mats.length && mats.every(m => { const layer = tileLayer(m.name, mesh.name); return layer === "road" || layer === "freeway"; })) {
        const draped = yield* drapeSteps(geo, mesh.matrixWorld, this.pavementFields(rec, geo, mesh.matrixWorld));
        if (draped) { geo.dispose(); mesh.geometry = geo = draped; }
        yield;
      }
      rec.geometries.push(geo);
      let isGround = false;
      const next = mats.map((m) => {
        const layer = tileLayer(m.name, mesh.name);
        if (!layer) {
          rec.ownedMaterials.push(m);
          for (const t of materialTextures(m)) rec.textures.push(t);
          return m;
        }
        if (layer === "building") layers.buildings = true;
        else if (layer === "ground") {
          layers.ground = true;
          dropWaterTriangles(geo, mesh.matrixWorld);
          this.opts.tintGround?.(geo, mesh.matrixWorld);
          isGround = true;
        } else if (layer === "road" || layer === "freeway") layers.roads = true;
        disposeMaterial(m);
        return materialFor(this.opts.materials, layer, { hasNormals: !!geo.getAttribute("normal"), hasUv: !!geo.getAttribute("uv") });
      });
      mesh.material = Array.isArray(mesh.material) ? next : next[0]!;
      if (isGround && this.opts.tintSteps) yield* this.opts.tintSteps(geo, mesh.matrixWorld);
      yield;
      // Building ranges: primitive extras (this repo) or node extras (pipeline).
      const nodeRanges = (mesh.userData as { buildings?: unknown }).buildings;
      if (!geo.userData.fcBuildings && Array.isArray(nodeRanges)) geo.userData.fcBuildings = nodeRanges;
      if (Array.isArray(geo.userData.fcBuildings)) {
        rec.hideable.push(geo);
        if(mats.some(m=>tileLayer(m.name,mesh.name)==="building")){
          // Before characterising: a cut record's baked range leaves this geometry's ranges.
          const spans=this.opts.streetSpans?.length?cutStreetSpans(geo,mesh.matrixWorld,this.opts.streetSpans):null;
          if(spans){const extra=new THREE.Mesh(spans,mesh.material);extra.name="buildings:street-spans";spanMeshes.push(extra);}
          const colliders=new Map((this.opts.colliders.get(rec.id)?.buildings??[]).map(b=>[b.id,b]));
          yield;
          const prepare=this.opts.prepareBuildingGeometry?.(rec.id,geo,mesh.matrixWorld,rec.group,colliders);
          if(prepare)yield* prepare;
          yield;
          rec.characters.push(...yield* characterizeSteps(geo,mesh.matrixWorld,colliders,this.opts.hillWindows?this.opts.ground:undefined));
          yield;
        }
      }
    }
    if (rec.dropped) { disposeObject(root); return; }
    for (const extra of spanMeshes) {
      // World-space pieces: undo the glb root's transform (identity for pipeline tiles).
      extra.matrix.copy(root.matrixWorld).invert();
      extra.matrixAutoUpdate = false;
      root.add(extra);
      extra.updateMatrixWorld(true);
      rec.geometries.push(extra.geometry);
      rec.hideable.push(extra.geometry);
      const colliders=new Map((this.opts.colliders.get(rec.id)?.buildings??[]).map(b=>[b.id,b]));
      rec.characters.push(...yield* characterizeSteps(extra.geometry,extra.matrixWorld,colliders,this.opts.hillWindows?this.opts.ground:undefined));
    }
    root.traverse((o) => (o.matrixAutoUpdate = false));
    rec.group.add(root);
    yield;
    if (rec.dropped) return; // (the unload disposed the group, the root in it)
    // Build whatever the glb did not provide.
    this.startBuild(rec, { buildings: !layers.buildings, ground: !layers.ground, roads: !layers.roads });
  }

  /** Only fields touched by this mesh, including long fallback edges and neighbours. */
  private pavementFields(rec: TileRecord, geometry: THREE.BufferGeometry, matrix: THREE.Matrix4): Heightfield[] {
    geometry.computeBoundingBox();
    const bounds = geometry.boundingBox!.clone().applyMatrix4(matrix);
    const fields = new Map<string, Heightfield>();
    for (const tile of [rec.collider, ...this.opts.colliders.values()]) {
      const f = tile?.ground;
      if (!f) continue;
      if (f.x0 > bounds.max.x || f.z0 > bounds.max.z || f.x0 + (f.nx-1)*f.cellSizeM < bounds.min.x || f.z0 + (f.nz-1)*f.cellSizeM < bounds.min.z) continue;
      // A fallback JSON collider and the packed collider can be separate objects
      // for the same field. Prefer the fallback without double-counting coverage.
      const key = `${f.x0},${f.z0},${f.nx},${f.nz},${f.cellSizeM}`;
      if (!fields.has(key)) fields.set(key,f);
    }
    return [...fields.values()];
  }

  private startBuild(rec: TileRecord, layers: { buildings: boolean; ground: boolean; roads: boolean }): void {
    const collider = rec.collider ?? this.opts.colliders.get(rec.id);
    if (!collider && !rec.glbLoaded) {
      this.fail(rec, rec.error ?? "no glb and no collider");
      return;
    }
    if (!collider || (!layers.buildings && !layers.ground && !layers.roads)) {
      this.finish(rec, null);
      return;
    }
    rec.state = "building";
    rec.gen = buildTileMeshes({
      collider,
      bounds: this.bounds.find((b) => b.id === rec.id)!,
      roads: this.roadsByTile.get(rec.id) ?? [],
      roadCtx: this.roadCtx ? { ...this.roadCtx, ground: (x,z) => {
        const g = collider.ground;
        return g && x >= g.x0 && z >= g.z0 && x <= g.x0+(g.nx-1)*g.cellSizeM && z <= g.z0+(g.nz-1)*g.cellSizeM
          ? heightOnField(g,x,z) : this.roadCtx!.ground(x,z);
      } } : null,
      layers,
    });
  }

  /** Nothing to show for this tile: it stays out of the scene and counts as failed until unloaded. */
  private fail(rec: TileRecord, why: string): void {
    if (rec.dropped) return;
    rec.state = "failed";
    rec.error = why;
    console.warn(`[fog-city] tile ${rec.id}: failed (${why})`);
    this.dirty = true;
  }

  private pump(budgetMs: number): void {
    const t0 = performance.now();
    for (const rec of this.records.values()) {
      if (rec.state === "building" && rec.glb) {
        // (the glb's own meshes, a step at a time: gltfSteps; its last step starts the build of the rest)
        const steps = rec.glb;
        let done = false;
        for (;;) {
          done = steps.next().done === true;
          if (done || performance.now() - t0 > budgetMs) break;
        }
        if (!done) return;
        if (rec.glb === steps) { rec.glb = null; rec.glbRoot = null; }
        if (performance.now() - t0 > budgetMs) return;
      }
      if (rec.state === "building" && rec.gen) for (;;) {
        const r = rec.gen.next();
        if (r.done) {
          rec.gen = null;
          this.finish(rec, r.value);
          break;
        }
        if (performance.now() - t0 > budgetMs) return;
      }
      if (rec.state !== "building" || !rec.last) continue;
      const last = rec.last;
      while (!last.next().done) if (performance.now() - t0 > budgetMs) return;
      if (rec.last === last) rec.last = null;
      if (performance.now() - t0 > budgetMs) return;
    }
  }

  /** The tile's last steps: at once where no frame budget is set up (as onGltf), else inside update()'s time budget. */
  private finish(rec: TileRecord, meshes: TileMeshes | null): void {
    if (rec.dropped) return;
    const steps = this.finishSteps(rec, meshes);
    const phase = (globalThis as { __fcAirPhase?: { whole?: boolean } }).__fcAirPhase;
    if (phase === undefined || phase.whole) {
      while (!steps.next().done) { /* at once */ }
      return;
    }
    rec.state = "building";
    rec.last = steps;
  }

  private *finishSteps(rec: TileRecord, meshes: TileMeshes | null): Generator<void, void, void> {
    const m = this.opts.materials;
    if (meshes) {
      const add = function* (this: TileStreamer, data: TileMeshes["ground"], mat: THREE.Material, name: string): Generator<void, void, void> {
        if (!data) return;
        let g = geometryFromMeshData(data);
        if (name === "roads") {
          const draped = yield* drapeSteps(g, IDENTITY, this.pavementFields(rec, g, IDENTITY));
          if (draped) { g.dispose(); g = draped; }
        }
        if(name==="buildings"){
          const colliders=new Map((rec.collider??this.opts.colliders.get(rec.id))?.buildings.map(b=>[b.id,b])??[]);
          const prepare=this.opts.prepareBuildingGeometry?.(rec.id,g,IDENTITY,rec.group,colliders);
          if(prepare)yield* prepare;
          rec.characters.push(...yield* characterizeSteps(g,IDENTITY,colliders,this.opts.hillWindows?this.opts.ground:undefined));
        }
        rec.geometries.push(g);
        if (name === "ground") {
          this.opts.tintGround?.(g, IDENTITY);
          if (this.opts.tintSteps) yield* this.opts.tintSteps(g, IDENTITY);
        }
        const mesh = new THREE.Mesh(g, mat);
        mesh.name = name;
        mesh.matrixAutoUpdate = false;
        rec.group.add(mesh);
        if (data.ranges.length > 0) rec.hideable.push(g);
        yield;
      };
      yield* add.call(this, meshes.ground, m.ground, "ground");
      yield* add.call(this, meshes.buildings, m.building, "buildings");
      yield* add.call(this, meshes.roads, m.road, "roads");
    }
    // Street props from the road graph.
    const edges = this.roadsByTile.get(rec.id) ?? [];
    if (edges.length > 0) {
      const props = buildTileProps(streetlightSpots(edges, this.clearance), streetTreeSpots(edges, this.clearance), this.opts.ground, m, this.opts.night);
      for (const o of props.nightOnly) o.visible = this.nightVisible;
      rec.props = props;
      rec.group.add(props.group);
    }
    this.applyHidden(rec);
    this.characters.register(rec.id,rec.characters);
    yield;
    this.opts.parent.add(rec.group);
    rec.group.updateWorldMatrix(true, true, true);
    if (this.opts.readySteps) {
      // In the scene, since a front may look for its root there, but not drawn before it is complete.
      rec.group.visible = false;
      yield* this.opts.readySteps(rec.group);
      rec.group.visible = true;
      // (buildings hidden while the steps ran)
      this.applyHidden(rec);
    }
    rec.state = "ready";
    this.opts.onReady?.(rec.group);
    freezeStaticRoot(rec.group);
    this.opts.onTileVisible?.(rec.id, true);
    this.dirty = true;
  }

  private applyHidden(rec: TileRecord): void {
    for (const g of rec.hideable) {
      const ranges = g.userData.fcBuildings as Array<[string, number, number]> | undefined;
      const index = g.getIndex();
      if (!ranges || !index) continue;
      let touched = false;
      for (const [id, first, count] of ranges) {
        if (!this.hiddenBuildings.has(id) || rec.hidden.has(id)) continue;
        const arr = index.array as Uint16Array | Uint32Array;
        const v = arr[first] ?? 0;
        for (let i = first; i < first + count && i < arr.length; i++) arr[i] = v;
        rec.hidden.add(id);
        touched = true;
      }
      if (touched) index.needsUpdate = true;
    }
  }

  private unload(id: string): void {
    const qi = this.queue.indexOf(id);
    if (qi >= 0) this.queue.splice(qi, 1);
    const rec = this.records.get(id);
    if (!rec) return;
    this.records.delete(id);
    this.characters.unregister(id);
    if (rec.state === "ready") this.opts.onTileVisible?.(id, false);
    rec.dropped = true;
    rec.gen = null;
    rec.last = null;
    if (rec.glb) { rec.glb = null; if (rec.glbRoot && !rec.glbRoot.parent) disposeObject(rec.glbRoot); }
    rec.glbRoot = null;
    if (rec.retryTimer !== null) clearTimeout(rec.retryTimer);
    rec.retryTimer = null;
    const retirement=this.opts.onUnload?.(rec.group);
    rec.group.removeFromParent();
    const release=():void=>{
      disposeRenderObjects(rec.group);
      for (const g of rec.geometries) dropGeometry(g);
      for (const mat of rec.ownedMaterials) mat.dispose();
      for (const t of rec.textures) t.dispose();
      rec.props?.dispose();
    };
    // Shader work owns at most one active representative. Remove visual ownership now,
    // retaining that tile's buffers only until the already-started compile settles.
    if(retirement)void retirement.then(release,release);else release();
    this.dirty = true;
  }

  dispose(): void {
    for (const id of [...this.records.keys()]) this.unload(id);
    this.queue = [];
    this.characters.dispose();
  }
}

const _v = new THREE.Vector3();
const IDENTITY = new THREE.Matrix4();

/**
 * Remove triangles whose three corners all lie on or below the water plane (y <= 0.02 in
 * world space): flat "water" cells in a ground mesh would otherwise cover the Bay.
 */
export function dropWaterTriangles(geo: THREE.BufferGeometry, matrixWorld: THREE.Matrix4, waterY = 0.02): number {
  const index = geo.getIndex();
  const pos = geo.getAttribute("position");
  if (!index || !pos) return 0;
  const n = pos.count;
  const wet = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    _v.fromBufferAttribute(pos, i).applyMatrix4(matrixWorld);
    wet[i] = _v.y <= waterY ? 1 : 0;
  }
  const src = index.array;
  const keep: number[] = [];
  let dropped = 0;
  for (let t = 0; t + 2 < src.length; t += 3) {
    const a = src[t]!;
    const b = src[t + 1]!;
    const c = src[t + 2]!;
    if (wet[a] && wet[b] && wet[c]) {
      dropped++;
      continue;
    }
    keep.push(a, b, c);
  }
  if (dropped > 0) {
    geo.setIndex(new THREE.BufferAttribute(n < 65536 ? new Uint16Array(keep) : new Uint32Array(keep), 1));
    geo.clearGroups();
  }
  return dropped;
}

function materialTextures(m: THREE.Material): THREE.Texture[] {
  const out: THREE.Texture[] = [];
  for (const v of Object.values(m)) if (v && (v as THREE.Texture).isTexture) out.push(v as THREE.Texture);
  return out;
}

function disposeMaterial(m: THREE.Material): void {
  for (const t of materialTextures(m)) t.dispose();
  m.dispose();
}

/** Frees a model that nothing will draw again. */
export function disposeObject(root: THREE.Object3D): void {
  disposeRenderObjects(root);
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    dropGeometry(mesh.geometry);
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) disposeMaterial(m);
  });
}
