// Green parks: the ground of the city's big parks (Golden Gate Park, the Presidio, McLaren Park,
// Lincoln Park, from districts.json's neighbourhood polygons) tinted grass green, on the
// streamed tiles' ground and on the far-LOD terrain. The pipeline colours all land one warm
// grey, which made Golden Gate Park read as a desert.
//
// Pure geometry work on vertex colours (COLOR_0), once per tile when it loads; nothing per frame.

import * as THREE from "three";
import type { PavementMask } from "./pavement.ts";

/** District names (districts.json `name`) whose ground is park. */
export const PARK_DISTRICTS: readonly string[] = ["Golden Gate Park", "Presidio", "McLaren Park", "Lincoln Park"];

/** Linear-space grass colours, mixed per vertex for a little variation: the olive of the drawn lawns
 * (waterfront/landscape/lawn-olive.mjs), so that the strips beside them do not shine lime green. */
const GRASS_A = new THREE.Color(0x66783a).convertSRGBToLinear();
const GRASS_B = new THREE.Color(0x748444).convertSRGBToLinear();
/** How far a park vertex moves toward the grass colour. */
const TINT = 0.9;
/** Vertices this close to sea level are water or beach: left alone. */
const SHORE_Y = 1.5;

interface Ring {
  pts: Array<[number, number]>;
}

export interface ParkShape {
  bbox: [number, number, number, number];
  outer: Ring;
  holes: Ring[];
}

/** Include triangles reaching one far-terrain cell outside a park boundary. */
export function parkPavementRegions(parks: readonly ParkShape[]): Array<[number, number, number, number]> {
  return parks.map(p => [p.bbox[0]-100,p.bbox[1]-100,p.bbox[2]+100,p.bbox[3]+100]);
}

interface DistrictsDoc {
  districts?: Array<{ name?: string; polygons?: Array<Array<Array<[number, number]>>> }>;
}

/** The park polygons of a districts.json document (empty when absent or malformed). */
export function parkShapes(doc: unknown, names: readonly string[] = PARK_DISTRICTS): ParkShape[] {
  const out: ParkShape[] = [];
  const list = (doc as DistrictsDoc | null)?.districts;
  if (!Array.isArray(list)) return out;
  for (const d of list) {
    if (!d.name || !names.includes(d.name) || !Array.isArray(d.polygons)) continue;
    for (const poly of d.polygons) {
      if (!Array.isArray(poly) || poly.length === 0) continue;
      const outer = poly[0]!;
      let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
      for (const [x, z] of outer) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minZ = Math.min(minZ, z);
        maxZ = Math.max(maxZ, z);
      }
      out.push({ bbox: [minX, minZ, maxX, maxZ], outer: { pts: outer }, holes: poly.slice(1).map((pts) => ({ pts })) });
    }
  }
  return out;
}

function inRing(x: number, z: number, pts: ReadonlyArray<readonly [number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i]!;
    const [xj, zj] = pts[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Is (x, z) inside any park? */
export function inPark(parks: readonly ParkShape[], x: number, z: number): boolean {
  for (const p of parks) {
    const b = p.bbox;
    if (x < b[0] || x > b[2] || z < b[1] || z > b[3]) continue;
    if (!inRing(x, z, p.outer.pts)) continue;
    if (p.holes.some((h) => inRing(x, z, h.pts))) continue;
    return true;
  }
  return false;
}

const _v = new THREE.Vector3();
const _c = new THREE.Color();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3();

/**
 * Tint the vertex colours of a ground mesh inside the parks. `only` filters vertices (world
 * position): the far layer passes its terrain lattice test so building hulls keep their colour.
 * Returns how many vertices changed.
 */
export function tintParks(
  geo: THREE.BufferGeometry,
  matrixWorld: THREE.Matrix4,
  parks: readonly ParkShape[],
  only: (x: number, y: number, z: number) => boolean = () => true,
  pavement?: Pick<PavementMask, "intersectsTriangle">,
): number {
  if (parks.length === 0) return 0;
  const pos = geo.getAttribute("position");
  const col = geo.getAttribute("color");
  if (!pos || !col) return 0;
  // Quick reject: the mesh's bounds against every park's box.
  geo.computeBoundingBox();
  const box = geo.boundingBox!.clone().applyMatrix4(matrixWorld);
  if (!parks.some((p) => !(box.max.x < p.bbox[0] || box.min.x > p.bbox[2] || box.max.z < p.bbox[1] || box.min.z > p.bbox[3]))) return 0;
  // A road can cross a large terrain triangle without containing any of its vertices.
  // Preserve every corner's original colour to prevent green interpolation over paving.
  const paved = pavement ? new Uint8Array(pos.count) : null;
  if (pavement && paved) {
    const index = geo.index, count = index?.count ?? pos.count;
    for (let i = 0; i + 2 < count; i += 3) {
      const a = index ? index.getX(i) : i, b = index ? index.getX(i + 1) : i + 1, d = index ? index.getX(i + 2) : i + 2;
      _a.fromBufferAttribute(pos, a).applyMatrix4(matrixWorld);
      _b.fromBufferAttribute(pos, b).applyMatrix4(matrixWorld);
      _d.fromBufferAttribute(pos, d).applyMatrix4(matrixWorld);
      if (!only(_a.x, _a.y, _a.z) && !only(_b.x, _b.y, _b.z) && !only(_d.x, _d.y, _d.z)) continue;
      if (pavement.intersectsTriangle([_a.x, _a.z], [_b.x, _b.z], [_d.x, _d.z])) paved[a] = paved[b] = paved[d] = 1;
    }
  }
  let n = 0;
  for (let i = 0; i < pos.count; i++) {
    _v.fromBufferAttribute(pos, i).applyMatrix4(matrixWorld);
    if (paved?.[i] || _v.y < SHORE_Y || !only(_v.x, _v.y, _v.z) || !inPark(parks, _v.x, _v.z)) continue;
    // A stable per-vertex mix of the two greens.
    const h = Math.abs(Math.sin(_v.x * 0.0123 + _v.z * 0.0371) * 43758.5453) % 1;
    _c.fromBufferAttribute(col as THREE.BufferAttribute, i);
    _c.lerp(h < 0.5 ? GRASS_A : GRASS_B, TINT);
    col.setXYZ(i, _c.r, _c.g, _c.b);
    n++;
  }
  if (n > 0) col.needsUpdate = true;
  return n;
}
