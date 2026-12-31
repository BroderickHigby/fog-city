// The far skyline: the pipeline's far-LOD cells (manifest.far, one glb and one draw call per
// 2.5 km cell: every building as a simplified hull, terrain on a 100 m lattice, Marin, Alcatraz
// and the Daly City hills included) drawn everywhere the streamed tiles are not, so the whole
// city reads from any hill.
//
// Where it is drawn: a fragment of a far cell is discarded when it lies inside a tile that is
// in the scene (a small mask texture over the tile grid, one texel per tile, updated as tiles
// stream in and out). The near tiles and the far layer therefore never overlap, whatever the
// streaming radius, and a tile still loading shows its far stand-in until it is ready.
//
// Look: flat-shaded vertex colours, the shared height fog, and at night sparse warm windows
// hashed from world position on the walls, so the distant city glows.
//
// Seams: the far terrain is a 100 m lattice, a streamed tile's ground a 10 m one. At the city's
// outer edge (a tile that streams in beside one that never does: the city limit, Ocean Beach's
// sand strip) the far terrain's straight edge can stand above the tile's ground, opening a crack
// that shows the sea plane far below, right where the car can stand. So each far quad just
// outside such an edge is replaced by a stitch (outerSeams, stitchStrip): a strip whose inner
// side follows the tile's ground every 10 m and whose outer side follows the far lattice. Inside
// the city the near/far seam sits at the streaming radius and is left as it is. And the far
// terrain stops at the candidate rectangle, so at its north and south ends the land (Marin, the
// Peninsula) carries on outward as an apron (farApron) that eases down into the fog, instead of
// ending in open sea.

import * as THREE from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { TILE_SIZE_M } from "../geo/project.ts";
import { fcUniforms, injectUniforms } from "./materials.ts";
import { isGpuMaterialsEnabled } from "./node-materials.ts";
import { createFarNodeMaterial } from "./gpu-special.ts";
import { disposeRenderObjects } from "./gpu-instance-ownership.ts";
import { disposeObject } from "./tile-streamer.ts";
import type { Manifest } from "./types.ts";
import { selectFarCells, type FarBudget } from "./far-selection.ts";

export interface FarCell {
  id: string;
  cx?: number;
  cz?: number;
  bbox?: [number, number, number, number];
  glb: string;
  stats?: Record<string, number>;
}

export interface FarLayerOptions {
  manifest: Manifest;
  /** The streamed tiles' ground (the sim's): the far terrain is stitched to it at the city's outer edge (outerSeams). */
  ground?: (x: number, z: number) => number;
  /** URL prefix of the world directory, ending in "/". */
  base: string;
  /** Loads one glb (the meshopt tile loader, through the asset layer). */
  load: (url: string) => Promise<GLTF>;
  /** Cells loaded at once. */
  maxConcurrent?: number;
  /** Asked before each turn: only cells within this many metres load for now (Infinity: all of them). */
  within?: () => number;
  /** CPU-renderer fallback only; omitted keeps the full native-GPU skyline. */
  budget?: FarBudget;
  /** Adjusts a cell's vertex colours once when it loads; `terrain` tells lattice vertices from hulls. */
  tint?: (geo: THREE.BufferGeometry, matrixWorld: THREE.Matrix4, terrain: (x: number, y: number, z: number) => boolean) => void;
  /** Replace only authored landmark hulls once at load. Returned geometry is owned here. */
  filterGeometry?: (geo:THREE.BufferGeometry,matrixWorld:THREE.Matrix4)=>THREE.BufferGeometry|null;
}

/** The far terrain is a 100 m lattice: its vertices sit on whole multiples of 100 m; hull corners do not. */
export function onFarLattice(x: number, _y: number, z: number): boolean {
  const fx = x / 100;
  const fz = z / 100;
  return Math.abs(fx - Math.round(fx)) < 1e-3 && Math.abs(fz - Math.round(fz)) < 1e-3;
}

export interface FarInfo {
  /** Cells the manifest lists. */
  total: number;
  /** Cells loaded and in the scene. */
  loaded: number;
  failed: number;
  /** Cells drawn in the last rendered frame (after frustum culling). */
  drawn: number;
  /** Triangles in the loaded cells. */
  triangles: number;
  /** Far quads at the city's outer edge replaced by stitches to the streamed tiles' ground (outerSeams). */
  seamEdges: number;
  queued: number;
  loading: number;
  radius: number | null;
}

/** A stitch's inner side runs this far below the streamed tile's ground (so the tile wins the depth test). */
export const STITCH_SINK_M = 0.05;
/** A stitch's inner side follows the tile's ground at this spacing (the tiles' lattice). */
export const STITCH_STEP_M = 10;
/** ... over a band this deep, in facets the size of the tile's own; one quad covers the rest of the far quad. */
export const STITCH_BAND_M = 10;
/** Distances (m) of the apron's rows outward from the far terrain's north and south ends. */
export const APRON_ROWS_M: readonly number[] = [0, 150, 400, 900, 1800, 3500, 7000, 14000];
/** The apron's height at distance d, as a share of the edge's height: easing to APRON_FLOOR. */
const APRON_FLOOR = 0.45;
const APRON_EASE_M = 2000;
const LATTICE_M = 100;

/** A far-terrain lattice point (world coordinates, x and z on the 100 m lattice). */
export interface FarPoint {
  x: number;
  y: number;
  z: number;
  /** Its colour (the source's components). */
  c: number[];
  /** The geometry's vertex indices at this point. */
  ids: number[];
}

/**
 * One far cell's terrain: its lattice points by key "x,z", its axis-aligned 100 m edges with how
 * many terrain triangles share each (2 inside, 1 at the rim), and its terrain triangles (the
 * geometry's triangle number and the corners' keys).
 */
export interface FarTerrain {
  points: Map<string, FarPoint>;
  edges: Map<string, { a: string; b: string; n: number }>;
  tris: Array<{ t: number; keys: [string, string, string] }>;
  colorSize: number;
}

const pointKey = (x: number, z: number): string => `${x},${z}`;

/**
 * The terrain of a far cell's geometry: triangles whose corners are all on the 100 m lattice
 * and two of whose sides are axis-aligned 100 m lattice steps (hull triangles never are).
 */
export function farTerrain(geo: THREE.BufferGeometry, matrixWorld: THREE.Matrix4): FarTerrain {
  const pos = geo.getAttribute("position");
  const col = geo.getAttribute("color") as THREE.BufferAttribute | undefined;
  const colorSize = col ? col.itemSize : 3;
  const out: FarTerrain = { points: new Map(), edges: new Map(), tris: [], colorSize };
  if (!pos) return out;
  const index = geo.getIndex();
  const e = matrixWorld.elements;
  const at = (i: number): { key: string; x: number; y: number; z: number } | null => {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const wx = e[0]! * x + e[4]! * y + e[8]! * z + e[12]!;
    const wy = e[1]! * x + e[5]! * y + e[9]! * z + e[13]!;
    const wz = e[2]! * x + e[6]! * y + e[10]! * z + e[14]!;
    if (!onFarLattice(wx, wy, wz)) return null;
    const lx = Math.round(wx / LATTICE_M) * LATTICE_M;
    const lz = Math.round(wz / LATTICE_M) * LATTICE_M;
    return { key: pointKey(lx, lz), x: lx, y: wy, z: lz };
  };
  const tris = (index ? index.count : pos.count) / 3;
  for (let t = 0; t < tris; t++) {
    const ids = [0, 1, 2].map((k) => (index ? index.getX(3 * t + k) : 3 * t + k));
    const vs = ids.map(at);
    if (vs.some((v) => v === null)) continue;
    const v = vs as Array<{ key: string; x: number; y: number; z: number }>;
    const axis: Array<[number, number]> = [];
    for (const [i, j] of [
      [0, 1],
      [1, 2],
      [2, 0],
    ] as const) {
      const p = v[i]!;
      const q = v[j]!;
      if ((p.x === q.x && Math.abs(p.z - q.z) === LATTICE_M) || (p.z === q.z && Math.abs(p.x - q.x) === LATTICE_M)) axis.push([i, j]);
    }
    if (axis.length !== 2) continue;
    out.tris.push({ t, keys: [v[0]!.key, v[1]!.key, v[2]!.key] });
    v.forEach((p, k) => {
      let pt = out.points.get(p.key);
      if (!pt) {
        const c: number[] = [];
        for (let m = 0; m < colorSize; m++) c.push(col ? col.getComponent(ids[k]!, m) : 1);
        out.points.set(p.key, (pt = { x: p.x, y: p.y, z: p.z, c, ids: [] }));
      }
      if (!pt.ids.includes(ids[k]!)) pt.ids.push(ids[k]!);
    });
    for (const [i, j] of axis) {
      const p = v[i]!;
      const q = v[j]!;
      const [a, b] = p.x < q.x || (p.x === q.x && p.z < q.z) ? [p, q] : [q, p];
      const key = `${a.key}|${b.key}`;
      const got = out.edges.get(key);
      if (got) got.n++;
      else out.edges.set(key, { a: a.key, b: b.key, n: 1 });
    }
  }
  return out;
}

/** A far quad just outside the city's outer edge: its inner side a-b on the edge, its outer side a2-b2, and its triangles. */
export interface OuterSeam {
  a: FarPoint;
  b: FarPoint;
  a2: FarPoint;
  b2: FarPoint;
  /** Numbers of the geometry's triangles that make up the quad (they are hidden). */
  tris: number[];
}

/**
 * The far quads of one cell that lie just outside the city's outer edge: on a tile boundary
 * with a tile that can stream in on one side and none on the other, on the side with none.
 */
export function outerSeams(t: FarTerrain, opts: { tileSizeM: number; builtTile: (ix: number, iz: number) => boolean }): OuterSeam[] {
  const T = opts.tileSizeM;
  const out: OuterSeam[] = [];
  const keys = [...t.edges.keys()].sort();
  for (const key of keys) {
    const { a: ka, b: kb } = t.edges.get(key)!;
    const a = t.points.get(ka)!;
    const b = t.points.get(kb)!;
    const vertical = a.x === b.x;
    const line = vertical ? a.x : a.z;
    if (Math.abs(line / T - Math.round(line / T)) > 1e-9) continue;
    const k = Math.round(line / T);
    const j = Math.floor((vertical ? (a.z + b.z) / 2 : (a.x + b.x) / 2) / T);
    const before = vertical ? opts.builtTile(k - 1, j) : opts.builtTile(j, k - 1);
    const after = vertical ? opts.builtTile(k, j) : opts.builtTile(j, k);
    if (before === after) continue;
    // Step from the edge onto the side with no tile.
    const step = after ? -LATTICE_M : LATTICE_M;
    const k2a = vertical ? pointKey(a.x + step, a.z) : pointKey(a.x, a.z + step);
    const k2b = vertical ? pointKey(b.x + step, b.z) : pointKey(b.x, b.z + step);
    const a2 = t.points.get(k2a);
    const b2 = t.points.get(k2b);
    if (!a2 || !b2) continue;
    const quad = new Set([ka, kb, k2a, k2b]);
    const tris = t.tris.filter((tr) => tr.keys.every((q) => quad.has(q))).map((tr) => tr.t);
    if (tris.length !== 2) continue;
    out.push({ a, b, a2, b2, tris });
  }
  return out;
}

/**
 * The stitches for a cell's outer seams. Per seam: a band STITCH_BAND_M deep whose inner side
 * runs along the tile's ground (`ground`, every STITCH_STEP_M, STITCH_SINK_M below it) and whose
 * outer side lies on the far quad's surface (bilinear in its corners), in 10 m facets like the
 * tile's own ground; then one quad from there to the far quad's outer side, which it meets
 * exactly, as the next far quad does. Triangles face up. Positions and colours.
 */
export function stitchStrip(seams: readonly OuterSeam[], ground: (x: number, z: number) => number, colorSize: number): { positions: number[]; colors: number[] } {
  const out = { positions: [] as number[], colors: [] as number[] };
  const n = Math.round(LATTICE_M / STITCH_STEP_M);
  const g = STITCH_BAND_M / LATTICE_M;
  type V = [number, number, number, number[]];
  const lerpV = (p: V, q: V, f: number): V => {
    const c: number[] = [];
    for (let k = 0; k < colorSize; k++) c.push(p[3][k]! + (q[3][k]! - p[3][k]!) * f);
    return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f, c];
  };
  const tri = (t0: V, t1: V, t2: V): void => {
    // Wind it so its normal points up, whichever side of the edge the strip is on.
    const ny = (t1[2] - t0[2]) * (t2[0] - t0[0]) - (t1[0] - t0[0]) * (t2[2] - t0[2]);
    for (const v of ny >= 0 ? [t0, t1, t2] : [t0, t2, t1]) {
      out.positions.push(v[0], v[1], v[2]);
      out.colors.push(...v[3]);
    }
  };
  const quad = (p: V, q: V, r: V, u: V): void => {
    tri(p, q, r);
    tri(q, u, r);
  };
  for (const s of seams) {
    const A: V = [s.a.x, s.a.y, s.a.z, s.a.c];
    const B: V = [s.b.x, s.b.y, s.b.z, s.b.c];
    const A2: V = [s.a2.x, s.a2.y, s.a2.z, s.a2.c];
    const B2: V = [s.b2.x, s.b2.y, s.b2.z, s.b2.c];
    // The band's outer side: on the far quad's surface, STITCH_BAND_M out (a straight line).
    const MA = lerpV(A, A2, g);
    const MB = lerpV(B, B2, g);
    let prevIn: V | null = null;
    let prevMid: V | null = null;
    for (let i = 0; i <= n; i++) {
      const f = i / n;
      const e = lerpV(A, B, f);
      const inner: V = [e[0], ground(e[0], e[2]) - STITCH_SINK_M, e[2], e[3]];
      const mid = lerpV(MA, MB, f);
      if (prevIn && prevMid) quad(prevIn, inner, prevMid, mid);
      prevIn = inner;
      prevMid = mid;
    }
    quad(MA, MB, A2, B2);
  }
  return out;
}

/** Apron triangles for one cell: positions and colours (the terrain's colour components). */
export function farApron(t: FarTerrain, northZ: number, southZ: number): { positions: number[]; colors: number[] } {
  const out = { positions: [] as number[], colors: [] as number[] };
  const keys = [...t.edges.keys()].sort();
  const h = (y: number, d: number): number => y * (APRON_FLOOR + (1 - APRON_FLOOR) * Math.exp(-d / APRON_EASE_M));
  for (const key of keys) {
    const { a: ka, b: kb, n } = t.edges.get(key)!;
    const a = t.points.get(ka)!;
    const b = t.points.get(kb)!;
    if (n !== 1 || a.z !== b.z || (a.z !== northZ && a.z !== southZ)) continue;
    const dir = a.z === southZ ? 1 : -1;
    const push = (p: FarPoint, d: number): void => {
      out.positions.push(p.x, h(p.y, d), p.z + dir * d);
      out.colors.push(...p.c);
    };
    for (let r = 0; r + 1 < APRON_ROWS_M.length; r++) {
      const d0 = APRON_ROWS_M[r]!;
      const d1 = APRON_ROWS_M[r + 1]!;
      // Two triangles per row, wound to face up (counter-clockwise seen from above) either way.
      const tri: Array<[FarPoint, number]> =
        dir > 0
          ? [
              [a, d0],
              [a, d1],
              [b, d0],
              [b, d0],
              [a, d1],
              [b, d1],
            ]
          : [
              [a, d0],
              [b, d0],
              [a, d1],
              [b, d0],
              [b, d1],
              [a, d1],
            ];
      for (const [p, d] of tri) push(p, d);
    }
  }
  return out;
}

/** Collapse the given triangles of a geometry to points, so they draw nothing (an index buffer, or each triangle's own three vertices). */
export function hideTriangles(geo: THREE.BufferGeometry, tris: readonly number[]): void {
  const index = geo.getIndex();
  if (index) {
    for (const t of tris) {
      const first = index.getX(3 * t);
      index.setX(3 * t + 1, first);
      index.setX(3 * t + 2, first);
    }
    index.needsUpdate = true;
    return;
  }
  const pos = geo.getAttribute("position") as THREE.BufferAttribute;
  for (const t of tris) {
    for (const k of [1, 2]) pos.setXYZ(3 * t + k, pos.getX(3 * t), pos.getY(3 * t), pos.getZ(3 * t));
  }
  pos.needsUpdate = true;
}

const FAR_VERTEX_PARS = /* glsl */ `
varying vec3 vFarWorld;
`;
const FAR_VERTEX = /* glsl */ `
vFarWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
`;
const FAR_FRAGMENT_PARS = /* glsl */ `
varying vec3 vFarWorld;
uniform sampler2D uFarMask;
uniform vec4 uFarMaskRect;
uniform float fcNight;
uniform sampler2D uFarFacade;
`;
const FAR_DISCARD = /* glsl */ `
{
  vec2 farUv = ( vFarWorld.xz - uFarMaskRect.xy ) / uFarMaskRect.zw;
  if ( farUv.x >= 0.0 && farUv.y >= 0.0 && farUv.x < 1.0 && farUv.y < 1.0 && texture2D( uFarMask, farUv ).r > 0.5 ) discard;
}
`;
// Both texture channels have real mipmaps. Distant floors therefore integrate to
// their mean coverage as the camera moves, including on oblique street grids.
const FAR_FACADE = /* glsl */ `
  vec3 fn = normalize(cross(dFdx(vFarWorld), dFdy(vFarWorld)));
  float farWall = 1.0 - smoothstep(.12, .38, abs(fn.y));
  // Project directly on world axes; differentiating a reconstructed wall
  // tangent amplifies tiny normal errors at kilometre-scale coordinates.
  vec2 xFacade = texture2D(uFarFacade, vFarWorld.xy / vec2(78.4, 116.8)).rg;
  vec2 zFacade = texture2D(uFarFacade, vFarWorld.zy / vec2(78.4, 116.8)).rg;
  vec2 facade = mix(xFacade, zFacade, smoothstep(.34, .82, abs(fn.x)));
  // The upper glass catches more sky; avoid applying a sky tint to roofs,
  // hilly neighborhoods and open land.
  float farGlass = farWall * smoothstep(.012, .09, diffuseColor.b - diffuseColor.r);
  float upperGlass = farGlass * smoothstep(24., 105., vFarWorld.y) * facade.r;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.26, .34, .40), upperGlass * .34);
  diffuseColor.rgb *= 1.0 - .35 * farWall * facade.r;
`;
const FAR_LIGHTS = /* glsl */ `
  totalEmissiveRadiance += vec3(.80, .71, .57) * facade.g * farWall * fcNight * .19;
`;

function skylineFacade(): THREE.DataTexture {
  const rooms = 32, texels = 8, size = rooms * texels;
  const bytes = new Uint8Array(size * size * 2);
  // Adjacent rooms on one floor often share a tenant. The layout is generated
  // once and attached to world coordinates; it stays fixed throughout a flight.
  let state = 13711;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  for (let floor = 0; floor < rooms; floor++) {
    let zone = 0;
    for (let room = 0; room < rooms; room++) {
      if (room % 3 === 0) zone = random();
      const lit = random() * .46 + zone * .54 > .53 ? .45 + random() * .32 : .06;
      for (let y = 0; y < texels; y++) for (let x = 0; x < texels; x++) {
        const idx = 2 * ((floor * texels + y) * size + room * texels + x);
        const pane = y > 2 && y < 7 && x > 0 && x < 7;
        bytes[idx] = pane ? 215 : y === 0 ? 135 : 20;
        bytes[idx + 1] = pane ? Math.round(255 * lit) : 0;
      }
    }
  }
  const texture = new THREE.DataTexture(bytes, size, size, THREE.RGFormat);
  texture.name = "far-office-floors";
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** The grid of tiles a manifest lists: one mask texel per tile. */
export function tileGrid(manifest: Manifest): { ix0: number; iz0: number; nx: number; nz: number; index: Map<string, number> } {
  const T = manifest.tileSizeM ?? TILE_SIZE_M;
  const cells: Array<{ id: string; ix: number; iz: number }> = [];
  for (const t of manifest.tiles) {
    let ix = t.ix;
    let iz = t.iz;
    if ((ix === undefined || iz === undefined) && t.bbox) {
      ix = Math.floor((t.bbox[0] + 1e-6) / T);
      iz = Math.floor((t.bbox[1] + 1e-6) / T);
    }
    if (ix === undefined || iz === undefined) continue;
    cells.push({ id: t.id, ix, iz });
  }
  if (cells.length === 0) return { ix0: 0, iz0: 0, nx: 1, nz: 1, index: new Map() };
  let ix0 = Infinity, iz0 = Infinity, ix1 = -Infinity, iz1 = -Infinity;
  for (const c of cells) {
    ix0 = Math.min(ix0, c.ix);
    iz0 = Math.min(iz0, c.iz);
    ix1 = Math.max(ix1, c.ix);
    iz1 = Math.max(iz1, c.iz);
  }
  const nx = ix1 - ix0 + 1;
  const nz = iz1 - iz0 + 1;
  const index = new Map<string, number>();
  for (const c of cells) index.set(c.id, (c.iz - iz0) * nx + (c.ix - ix0));
  return { ix0, iz0, nx, nz, index };
}

export class FarLayer {
  readonly group = new THREE.Group();
  readonly material: THREE.MeshStandardMaterial | ReturnType<typeof createFarNodeMaterial>;
  private readonly opts: FarLayerOptions;
  private readonly builtTiles: Set<string>;
  private readonly ends: { northZ: number; southZ: number };
  /** Far quads replaced by stitches (outerSeams). */
  private seamEdges = 0;
  private readonly cells: FarCell[];
  private readonly mask: THREE.DataTexture;
  private readonly facade = isGpuMaterialsEnabled() ? null : skylineFacade();
  private readonly maskData: Uint8Array;
  private readonly maskIndex: Map<string, number>;
  private readonly roots = new Map<string, { root: THREE.Object3D; triangles: number; seams: number }>();
  private readonly loading = new Set<string>();
  private readonly failedIds = new Set<string>();
  private focusX = 0;
  private focusZ = 0;
  private next: { x: number; z: number; radius: number } | null = null;
  private loaded = 0;
  private failed = 0;
  private triangles = 0;
  private drawnThisFrame = 0;
  private drawnLast = 0;
  private started = false;
  private disposed = false;

  constructor(opts: FarLayerOptions) {
    this.opts = opts;
    this.cells = ((opts.manifest as Manifest & { far?: FarCell[] }).far ?? []).filter((c) => typeof c.glb === "string");
    this.group.name = "far";
    const T = opts.manifest.tileSizeM ?? TILE_SIZE_M;
    const grid = tileGrid(opts.manifest);
    this.maskIndex = grid.index;
    this.maskData = new Uint8Array(grid.nx * grid.nz);
    this.mask = new THREE.DataTexture(this.maskData, grid.nx, grid.nz, THREE.RedFormat, THREE.UnsignedByteType);
    this.mask.magFilter = THREE.NearestFilter;
    this.mask.minFilter = THREE.NearestFilter;
    this.mask.generateMipmaps = false;
    this.mask.needsUpdate = true;
    const maskUniforms = {
      uFarMask: { value: this.mask },
      uFarMaskRect: { value: new THREE.Vector4(grid.ix0 * T, grid.iz0 * T, grid.nx * T, grid.nz * T) },
    };
    this.material = isGpuMaterialsEnabled() ? createFarNodeMaterial(this.mask, maskUniforms.uFarMaskRect.value)
      : new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.92, metalness: 0, name: "fc:far" });
    if (!isGpuMaterialsEnabled()) this.material.onBeforeCompile = (shader) => {
      injectUniforms(shader);
      Object.assign(shader.uniforms, maskUniforms, { fcNight: fcUniforms.fcNight, uFarFacade: { value: this.facade } });
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", `#include <common>\n${FAR_VERTEX_PARS}`)
        .replace("#include <begin_vertex>", `#include <begin_vertex>\n${FAR_VERTEX}`);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\n${FAR_FRAGMENT_PARS}`)
        .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>\n${FAR_DISCARD}`)
        .replace("#include <color_fragment>", `#include <color_fragment>\n${FAR_FACADE}`)
        .replace("#include <metalnessmap_fragment>", `#include <metalnessmap_fragment>\nroughnessFactor = mix(.92, .39, farGlass); metalnessFactor = farGlass * .36;`)
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\n${FAR_LIGHTS}`);
    };
    this.material.customProgramCacheKey = () => "fc:far:mipmapped-facade";
    this.builtTiles = new Set(
      opts.manifest.tiles.flatMap((t) => {
        const ix = t.ix ?? (t.bbox ? Math.floor((t.bbox[0] + 1e-6) / T) : undefined);
        const iz = t.iz ?? (t.bbox ? Math.floor((t.bbox[1] + 1e-6) / T) : undefined);
        return ix === undefined || iz === undefined ? [] : [`${ix},${iz}`];
      }),
    );
    let northZ = Infinity;
    let southZ = -Infinity;
    for (const c of this.cells) {
      if (!c.bbox) continue;
      northZ = Math.min(northZ, c.bbox[1]);
      southZ = Math.max(southZ, c.bbox[3]);
    }
    this.ends = { northZ, southZ };
  }

  /** Never drawn: something in the layer's material with the layout of every cell (a position, a colour with its alpha, no normals). One graphics
   *  program draws them all: whoever asks for this one's has it ready when the first cell arrives. */
  standIn(): THREE.Mesh {
    const shape = new THREE.BufferGeometry();
    shape.setAttribute("position", new THREE.BufferAttribute(new Float32Array(9), 3));
    shape.setAttribute("color", new THREE.BufferAttribute(new Uint8Array(12), 4, true));
    return new THREE.Mesh(shape, this.material);
  }

  /** Start near-first loading. Native GPUs eventually load every cell. */
  start(): void {
    if (this.started) return;
    this.started = true;
    this.pump();
  }

  private wanted(retain = false): FarCell[] {
    const budget = this.opts.budget;
    const near = selectFarCells(this.cells, this.focusX, this.focusZ,
      budget ? retain ? budget.retainRadius : budget.radius : Infinity, budget?.maxCells);
    if (!budget || !this.next) return near;
    const own = new Set(near.map(cell => cell.id));
    return [...near, ...selectFarCells(this.cells, this.next.x, this.next.z, this.next.radius, budget.maxCells).filter(cell => !own.has(cell.id))];
  }

  /**
   * A place that the viewer may go to at once (chosen on the map): where only a region of the skyline is held, the cells
   * round it are loaded too, after the viewer's own, and stay until it is called off (null).
   */
  expect(place: { x: number; z: number; radius: number } | null): void {
    this.next = place && Number.isFinite(place.x) && Number.isFinite(place.z) ? { ...place } : null;
  }

  /** Arrived cells being built, a step at a time. */
  private readonly arrived: Array<Generator<void, void, void>> = [];
  private readonly buildArrived = (): void => {
    // (air-perf 4) While the game waits for the city (the menu before the city is complete: the waterfront's
    // air-perf/ready.js sets the flag), several cells are built in a frame, so the wait is short.
    // In play a few milliseconds of a cell's steps a frame, more where frames are slow (stretch over 1: the
    // waterfront's ready.js measures it): there the same share of the frame builds more.
    // And only as far as the frame has time left for them (`room`).
    const airPhase = (globalThis as { __fcAirPhase?: { settling?: boolean; scale?: number; share?: number; draws?: boolean; stretch?: number; spend?: (ms: number) => void; room?: (kind: string, ms: number) => number } }).__fcAirPhase;
    const settling = airPhase?.settling === true, share = (this.next ? 6 : 3) * (airPhase?.stretch ?? 1);
    const budget = settling ? (airPhase?.draws ? 0 : 30 * (airPhase?.scale ?? 1) * (airPhase?.share ?? 1)) : airPhase?.room?.("far cells", share) ?? share;
    if (!(budget > 0)) { requestAnimationFrame(this.buildArrived); return; }
    const t0 = performance.now();
    do {
      let done: boolean | undefined = true;
      try { done = this.arrived[0]?.next().done; }
      finally { if (done !== false) this.arrived.shift(); }
    } while (this.arrived.length > 0 && performance.now() - t0 < budget);
    if (!settling) airPhase?.spend?.(performance.now() - t0);
    if (this.arrived.length) requestAnimationFrame(this.buildArrived);
  };

  private pump(): void {
    if (!this.started || this.disposed) return;
    if (!this.opts.budget && this.loaded + this.failed >= this.cells.length) return;
    const within = this.opts.within?.() ?? Infinity, wanted = this.wanted();
    const queue = (within < Infinity ? selectFarCells(wanted, this.focusX, this.focusZ, within) : wanted)
      .filter(cell => !this.roots.has(cell.id) && !this.loading.has(cell.id) && !this.failedIds.has(cell.id));
    // (three times as many behind the menu, the loading picture or the open map, as the tile streamer does)
    const settling = (globalThis as { __fcAirPhase?: { settling?: boolean } }).__fcAirPhase?.settling === true;
    const most = (this.opts.maxConcurrent ?? 4) * (settling || this.next ? 3 : 1);
    for (const cell of queue) {
      if (this.loading.size >= most) break;
      this.loading.add(cell.id);
      this.opts.load(this.opts.base + cell.glb).then(
        (gltf) => {
          // (air-perf 3) A cell's arrival is built one per animation frame: four cells arriving together
          // were one frame of up to 0.5 s at CPU x3 in the first seconds of a drive. Where nothing
          // schedules frames (node, tests), at once as before.
          // A cell is itself 20 to 150 ms (filter, tint, stitches), so it is built a mesh at a time too.
          const steps = this.addSteps(cell, gltf);
          if (typeof requestAnimationFrame !== "function") { while (!steps.next().done) { /* at once */ } return; }
          this.arrived.push(steps);
          if (this.arrived.length === 1) requestAnimationFrame(this.buildArrived);
        },
        (err: unknown) => {
          this.loading.delete(cell.id);
          this.failedIds.add(cell.id);
          this.failed++;
          console.warn(`[fog-city] far cell ${cell.id}: ${err instanceof Error ? err.message : String(err)}`);
          this.pump();
        },
      );
    }
  }

  /** Follow travel in the CPU fallback, unloading old regions before requesting the new ones. */
  update(x: number, z: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    this.focusX = x; this.focusZ = z;
    if (this.opts.budget) {
      const keep = new Set(this.wanted(true).map(cell => cell.id));
      for (const [id, entry] of this.roots) if (!keep.has(id)) {
        this.drop(entry.root);
        this.triangles -= entry.triangles;
        this.seamEdges -= entry.seams;
        this.roots.delete(id);
      }
      this.loaded = this.roots.size;
    }
    this.pump();
  }

  private *addSteps(cell: FarCell, gltf: GLTF): Generator<void, void, void> {
    const root = gltf.scene;
    const unwanted = (): boolean => this.disposed || !!this.opts.budget && !this.wanted(true).some(wanted => wanted.id === cell.id);
    if (unwanted()) {
      disposeObject(root);
      this.loading.delete(cell.id);
      this.pump();
      return;
    }
    root.name = `far:${cell.id}`;
    const count = { triangles: 0, seams: 0 };
    root.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    root.traverse((o) => {
      o.matrixAutoUpdate = false;
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    for (const mesh of meshes) {
      const filtered=this.opts.filterGeometry?.(mesh.geometry,mesh.matrixWorld);
      if(filtered){const previous=mesh.geometry;mesh.geometry=filtered;previous.dispose();}
      const old = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of old) m.dispose();
      mesh.material = this.material;
      yield;
      this.opts.tint?.(mesh.geometry, mesh.matrixWorld, onFarLattice);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      const index = mesh.geometry.getIndex();
      count.triangles += (index ? index.count : mesh.geometry.getAttribute("position").count) / 3;
      mesh.onBeforeRender = () => {
        this.drawnThisFrame++;
      };
      // The hook only counts draws: view culling (pass-cull.ts) may leave the cell out of a render.
      mesh.userData.passCullSafe = true;
      yield;
    }
    yield* this.addSeams(root, meshes, count);
    this.loading.delete(cell.id);
    if (unwanted()) disposeObject(root);
    else {
      this.roots.set(cell.id, { root, ...count });
      this.triangles += count.triangles;
      this.seamEdges += count.seams;
      this.group.add(root);
      this.loaded++;
    }
    this.pump();
  }

  /** The cell's stitches at the city's outer edge (outerSeams) and its apron (farApron), under its root. */
  private *addSeams(root: THREE.Object3D, meshes: THREE.Mesh[], count: { triangles: number; seams: number }): Generator<void, void, void> {
    const part = (name: string, data: { positions: number[]; colors: number[] }, colorSize: number): void => {
      if (data.positions.length === 0) return;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(data.positions, 3));
      geo.setAttribute("color", new THREE.Float32BufferAttribute(data.colors, colorSize));
      geo.computeBoundingSphere();
      const m = new THREE.Mesh(geo, this.material);
      m.name = name;
      m.castShadow = false;
      m.receiveShadow = false;
      m.matrixAutoUpdate = false;
      root.add(m);
      count.triangles += data.positions.length / 9;
    };
    for (const mesh of meshes) {
      const terrain = farTerrain(mesh.geometry, mesh.matrixWorld);
      yield;
      if (terrain.points.size === 0) continue;
      const ground = this.opts.ground;
      if (ground) {
        const seams = outerSeams(terrain, { tileSizeM: this.opts.manifest.tileSizeM ?? TILE_SIZE_M, builtTile: (ix, iz) => this.builtTiles.has(`${ix},${iz}`) });
        if (seams.length > 0) {
          hideTriangles(mesh.geometry, seams.flatMap((q) => q.tris));
          part("far-stitch", stitchStrip(seams, ground, terrain.colorSize), terrain.colorSize);
          count.seams += seams.length;
        }
      }
      yield;
      part("far-apron", farApron(terrain, this.ends.northZ, this.ends.southZ), terrain.colorSize);
    }
  }

  /** A streamed tile entered (true) or left (false) the scene: the far layer hides under it. */
  setTileVisible(id: string, visible: boolean): void {
    const i = this.maskIndex.get(id);
    if (i === undefined) return;
    const v = visible ? 255 : 0;
    if (this.maskData[i] === v) return;
    this.maskData[i] = v;
    this.mask.needsUpdate = true;
  }

  /** Call once per rendered frame, after render(): rolls the drawn-cell count over. */
  endFrame(): void {
    this.drawnLast = this.drawnThisFrame;
    this.drawnThisFrame = 0;
  }

  info(): FarInfo {
    const queued = (this.opts.budget ? this.wanted() : this.cells).filter(cell => !this.roots.has(cell.id) && !this.loading.has(cell.id) && !this.failedIds.has(cell.id)).length;
    return { total: this.cells.length, loaded: this.loaded, failed: this.failed, drawn: this.drawnLast, triangles: this.triangles, seamEdges: this.seamEdges,
      queued, loading: this.loading.size, radius: this.opts.budget?.radius ?? null };
  }

  /** True once the current region (the whole skyline on native GPUs) has loaded or failed. */
  settled(): boolean {
    return !this.started || (this.opts.budget ? this.wanted() : this.cells).every(cell => this.roots.has(cell.id) || this.failedIds.has(cell.id));
  }

  /** True once every cell within `radius` of (x, z) has loaded or failed; the rest of the skyline may still be arriving. */
  settledWithin(x: number, z: number, radius: number): boolean {
    if (!this.started) return false;
    return selectFarCells(this.opts.budget ? this.wanted() : this.cells, x, z, radius).every(cell => this.roots.has(cell.id) || this.failedIds.has(cell.id));
  }

  /**
   * Hulls to take out of cells that are already built (a landmark placed after its cell arrived): `filter`
   * is run over each built cell's meshes, one cell per animation frame. Cells built later use the layer's
   * own filterGeometry, which the caller keeps up to date.
   */
  refilter(filter: (geo: THREE.BufferGeometry, matrixWorld: THREE.Matrix4) => THREE.BufferGeometry | null): void {
    const todo = [...this.roots.keys()];
    const one = (): void => {
      if (this.disposed) return;
      const id = todo.shift();
      const entry = id === undefined ? undefined : this.roots.get(id);
      entry?.root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh || mesh.name === "far-stitch" || mesh.name === "far-apron") return;
        const filtered = filter(mesh.geometry, mesh.matrixWorld);
        if (!filtered) return;
        const previous = mesh.geometry;
        const count = (g: THREE.BufferGeometry): number => (g.getIndex()?.count ?? g.getAttribute("position").count) / 3;
        const less = count(previous) - count(filtered);
        this.triangles -= less; entry.triangles -= less;
        mesh.geometry = filtered;
        previous.dispose();
      });
      if (todo.length === 0) return;
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(one); else one();
    };
    one();
  }

  private drop(root: THREE.Object3D): void {
    root.removeFromParent();
    disposeRenderObjects(root);
    root.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose(); });
  }

  dispose(): void {
    this.disposed = true;
    for (const { root } of this.roots.values()) this.drop(root);
    this.roots.clear();
    this.material.dispose();
    this.mask.dispose();
    this.facade?.dispose();
  }
}
