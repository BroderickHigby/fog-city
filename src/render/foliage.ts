// Render-only SF street foliage: London-plane style broadleaf and Monterey cypress.
// Source placements remain the existing street-tree instance matrices. The approach follows
// Slop New York's MIT-licensed foliage design (leaf sprays, coverage-preserving alpha mips,
// instanced distance tiers), implemented here for Fog City's WebGL renderer.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { fcUniforms, injectUniforms } from "./materials.ts";
import { CulledSet, type PassCulled, type PassViews } from "./pass-cull.ts";
import { DetailRings, ringsFade } from "./tree-fade.ts";
import { bendLeafNormals, LEAF_COMB, LEAF_COMB_PARS, leafGrade, leafLook } from "./leaf-look.ts";

export const FOLIAGE_NEAR_LIMIT = 192;
export const FOLIAGE_FAR_LIMIT = 4096;
export const FOLIAGE_NEAR_M = 110;
export const FOLIAGE_FAR_M = 700;
/** The far limit when far trees are pictures (setCards): two triangles a tree. */
export const FOLIAGE_CARD_FAR_M = 1000;
/** Species given crown sets with a hero level (setCrowns) draw it for the nearest trees. */
export const FOLIAGE_HERO_M = 40;
export const FOLIAGE_HERO_LIMIT = 16;
/** A tree keeps its level until it is this far past a switch distance (no flicker at 40 m and 110 m). */
export const FOLIAGE_LEVEL_HOLD_M = 8;
/** Trees that may hold the hero level at once in soft species (FOLIAGE_HERO_LIMIT, and those that can come into its reach before the next pick). */
const SOFT_HERO_LIMIT = 24;
/** Light the near level's leaves keep in soft species: the shade that the full model's own shadow makes. */
const SELF_SHADE = 0.74;
const REPICK_M = 12;
/** Far trees thin out over this band (metres from the trunk), so none vanishes in one step at the far limit. It ends a
 *  repick short of the limit: a tree that the next pick adds or drops stands there at nothing. */
export const FOLIAGE_FAR_FADE_M = [FOLIAGE_FAR_M - 140, FOLIAGE_FAR_M - REPICK_M] as const;
export const FOLIAGE_CARD_FAR_FADE_M = [FOLIAGE_CARD_FAR_M - 150, FOLIAGE_CARD_FAR_M - REPICK_M] as const;
/** The dither test for a far fade: keep a pixel while the grain is under the share. Same grain as tree-fade.ts. */
export const FAR_FADE_DISCARD = /* glsl */ `if ( fract( 52.9829189 * fract( dot( floor( gl_FragCoord.xy ), vec2( 0.06711056, 0.00583715 ) ) ) ) >= vFcFar ) discard;`;
const ALPHA_CUTOFF = 0.42;
const LEAVES_PER_SPRAY = 30;
/**
 * Leaf cards per crown, near and far. The far tier draws up to FOLIAGE_FAR_LIMIT trees (the
 * street-tree data fills it: about 4,000 within 1.4 km of the Ferry Building), so a far tree is
 * a capless trunk, a pair of limbs and a few large sprays, about 60 triangles in total.
 */
export const NEAR_CARDS = 196;
export const FAR_CARDS = 22;
export type Species = 0 | 1;
export type StreetCrownForm = 3 | 4;
export type PlacementSpecies = Species | 2 | StreetCrownForm | 5;
/** Crown diameter at the 6.6 m reference height; placements can fit either axis to the street. */
export const STREET_CROWN_DIAMETER = { 3: 4.2, 4: 5.5 } as const;
interface Placement { measuredAxes?: boolean; matrix: THREE.Matrix4; x: number; z: number; species: PlacementSpecies; tint: THREE.Color }
interface TileTrees { placements: Placement[]; originals: Array<{ mesh: THREE.InstancedMesh; visible: boolean }> }
/** A level's two meshes and their shared instance list (culled per instance and per pass when the layer has a pass-cull registry). */
interface Tier { bark: THREE.InstancedMesh; leaves: THREE.InstancedMesh; capacity: number; set: CulledSet; card?: TreeCardSource }
/** Metres added to a crown's bounds for the wind sway. */
const SWAY_MARGIN_M = 0.5;
const _cl = new THREE.Vector3(), _cb = new THREE.Vector3();
/**
 * A far tree as a picture of its near model (waterfront/landscape/tree-cards.js): one mesh, and when it may stand in.
 * widthScale: the model's own (CrownSet), for a picture that is drawn before its model has loaded.
 */
export interface TreeCardSource { geometry: THREE.BufferGeometry; material: THREE.Material; height: number; widthScale?: number; ready(): boolean; uses(eyeY: number, treeY: number, height: number, flat: number): boolean }
export interface Prototype { bark: THREE.BufferGeometry; leaves: THREE.BufferGeometry }
/** One look for a species: geometry per variant and level, plus the maps its materials use. */
export interface CrownSet {
  /** Trees of the species pick a variant by position, so neighbours differ. hero is optional. */
  variants: Array<{ near: Prototype; far: Prototype; hero?: Prototype; barkMap?: THREE.Texture; barkNormalMap?: THREE.Texture;
    /** Tree heights (m) this variant suits, [min, max]. A sapling form never stands on an 18 m row. */
    heights?: [number, number];
    /** Horizontal scale for rows with measured crown axes: species reference diameter / this variant's own. */
    widthScale?: number;
    /** Factor on the leaf color (linear RGB). */
    leafColor?: readonly [number, number, number] }>;
  leafMap?: THREE.Texture; leafNormalMap?: THREE.Texture; barkMap?: THREE.Texture; barkNormalMap?: THREE.Texture;
  /** The leaf geometry already holds a front and a back face per card (GLB trees): draw it single-sided. */
  frontAndBackFaces?: boolean;
  /** Hero and near crowns cast shadows (the far level never does). */
  castShadow?: boolean;
  /** With soft pictures (setCards): show only the pictures, because better crowns are on their way. */
  waiting?: boolean;
  /** The full models come later (addHeroes): the near crowns cast no shadow then either, so no shadow goes when they come. */
  heroesLater?: boolean;
}
/** What every level of a variant shares. */
interface CrownLook { bark: THREE.Material; leaves: THREE.Material; depth: THREE.Material; casts: boolean; receives: boolean }

function rng(seed: number): () => number {
  let n = seed >>> 0;
  return () => { n = Math.imul(n, 1664525) + 1013904223 >>> 0; return n / 4294967296; };
}

/** Box filtered alpha with coverage restored per level; keeps fine leaves visible at distance. */
export function foliageMipmaps(base: Uint8Array, size: number): Array<{ data: Uint8Array; width: number; height: number }> {
  if (base.length !== size * size * 4 || size < 1 || (size & (size - 1)) !== 0) throw new Error("Foliage texture must be square and power-of-two");
  const cutoff = ALPHA_CUTOFF * 255;
  let target = 0;
  for (let i = 3; i < base.length; i += 4) if (base[i]! >= cutoff) target++;
  target /= size * size;
  const levels = [{ data: base, width: size, height: size }];
  for (let previous = base, width = size; width > 1;) {
    const nextWidth = width / 2, next = new Uint8Array(nextWidth * nextWidth * 4), row = width * 4;
    for (let y = 0; y < nextWidth; y++) for (let x = 0; x < nextWidth; x++) {
      const to = (y * nextWidth + x) * 4, a = (y * row + x * 4) * 2, b = a + row;
      for (let channel = 0; channel < 4; channel++) {
        next[to + channel] = (previous[a + channel]! + previous[a + 4 + channel]! + previous[b + channel]! + previous[b + 4 + channel]! + 2) >> 2;
      }
    }
    // (how many texels have each of the 256 alphas: the search below asks for the coverage at 16 scales)
    const alphas = new Uint32Array(256);
    for (let i = 3; i < next.length; i += 4) alphas[next[i]!]!++;
    const coverage = (scale: number): number => {
      let covered = 0;
      for (let alpha = 0; alpha < 256; alpha++) if (alpha * scale >= cutoff) covered += alphas[alpha]!;
      return covered / (nextWidth * nextWidth);
    };
    let low = 0, high = 8;
    for (let pass = 0; pass < 14; pass++) {
      const scale = (low + high) / 2;
      if (coverage(scale) < target) low = scale; else high = scale;
    }
    const scale = Math.abs(coverage(low) - target) < Math.abs(coverage(high) - target) ? low : high;
    for (let i = 3; i < next.length; i += 4) next[i] = Math.min(255, Math.round(next[i]! * scale));
    levels.push({ data: next, width: nextWidth, height: nextWidth });
    previous = next; width = nextWidth;
  }
  return levels;
}

/** Generated leaf spray, including warm twigs and lighter midribs; no image downloads. */
export function createLeafTexture(size = 256): THREE.DataTexture {
  const random = rng(0x1ea5), leaves: Array<{ x: number; y: number; cos: number; sin: number; rx: number; ry: number; reach: number; shade: number }> = [];
  // Dense enough that a crown of sprays reads as foliage rather than a lattice with sky through it.
  for (let i = 0; i < LEAVES_PER_SPRAY; i++) {
    const y = 0.1 + random() * 0.8, side = i % 2 ? 1 : -1;
    const x = 0.5 + side * (0.05 + random() * 0.27), a = side * (0.5 + random() * 0.75), rx = 0.075 + random() * 0.03, ry = 0.11 + random() * 0.05;
    leaves.push({ x, y, cos: Math.cos(a), sin: Math.sin(a), rx, ry, reach: Math.max(rx, ry) * 1.001, shade: 0.73 + random() * 0.38 });
  }
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) / size, inRow = leaves.filter(leaf => Math.abs(v - leaf.y) < leaf.reach);
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      let alpha = 0, red = 77, green = 105, blue = 48;
      const stem = Math.abs(u - (0.50 + 0.016 * Math.sin(v * 8)));
      if (v > 0.04 && v < 0.95 && stem < 0.008) { alpha = 1; red = 93; green = 77; blue = 49; }
      for (const leaf of inRow) {
        const dx = u - leaf.x, dy = v - leaf.y;
        if (dx > leaf.reach || dx < -leaf.reach) continue;
        const along = (dx * leaf.sin + dy * leaf.cos) / leaf.ry, across = (dx * leaf.cos - dy * leaf.sin) / leaf.rx;
        const distance = across * across + along * along;
        if (distance >= 1) continue;
        const coverage = Math.min(1, (1 - distance) * size * 0.075);
        if (coverage < alpha) continue;
        alpha = coverage;
        const fold = across > 0 ? 0.94 : 1.05;
        const vein = Math.abs(across) < 0.032 ? 1.13 : 1;
        red = 86 * leaf.shade * fold * vein;
        green = 117 * leaf.shade * fold * vein;
        blue = 52 * leaf.shade * fold * vein;
      }
      const at = (y * size + x) * 4;
      data[at] = red; data[at + 1] = green; data[at + 2] = blue; data[at + 3] = Math.round(alpha * 255);
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.name = "sf-leaf-spray";
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.mipmaps = foliageMipmaps(data, size);
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function colorGeometry(geometry: THREE.BufferGeometry, color: THREE.Color, shade: number): THREE.BufferGeometry {
  const position = geometry.getAttribute("position"), colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const amount = shade * (0.94 + 0.06 * Math.sin(position.getY(i) * 19 + position.getX(i) * 8));
    colors[i * 3] = color.r * amount; colors[i * 3 + 1] = color.g * amount; colors[i * 3 + 2] = color.b * amount;
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geometry;
}

function branch(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, detail: number, open = false): THREE.BufferGeometry {
  const axis = b.clone().sub(a), length = axis.length();
  const geometry = new THREE.CylinderGeometry(r1, r0, length, detail, open ? 1 : 2, open);
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize()));
  geometry.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return colorGeometry(geometry, new THREE.Color(0x6a5841), 0.92);
}

function combine(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  if (!merged) throw new Error("Could not combine foliage geometry");
  merged.computeBoundingSphere(); merged.computeBoundingBox();
  return merged;
}

/** Street-side ginkgo/pear and spreading evergreen habits. Both distance
 * tiers follow the same branch lobes. Individual sprays retain their aspect
 * as they wrap the crown, including at the top and below the outer limbs. */
function streetCrownPrototype(form: StreetCrownForm, far: boolean): Prototype {
  const upright = form === 3, radius = STREET_CROWN_DIAMETER[form] / 2;
  const random = rng(0x48a8 + form * 199), golden = Math.PI * (3 - Math.sqrt(5));
  const crownY = upright ? 4.59 : 4.51, vertical = upright ? 1.84 : 1.63;
  const bark: THREE.BufferGeometry[] = [], leaves: THREE.BufferGeometry[] = [];
  const root = new THREE.Vector3(0, -.08, 0), fork = new THREE.Vector3(.03, upright ? 2.45 : 2.16, .04);
  const leader = new THREE.Vector3(radius*.09, crownY+vertical*.86, -radius*.04);
  bark.push(branch(root, fork, upright ? .13 : .19, .092, far ? 4 : 9, true));
  bark.push(branch(fork, leader, .094, .017, far ? 3 : 7, true));
  for (let i = 0; i < (far ? 1 : 9); i++) {
    const angle = i*golden+.38, level = (i+.5)/9;
    const spread = radius*(upright ? .74 : .88)*(1-.36*level);
    const start = fork.clone().lerp(leader,level*.71);
    const knee = new THREE.Vector3(Math.cos(angle)*spread*.46,start.y+.53,Math.sin(angle)*spread*.46);
    const tip = new THREE.Vector3(Math.cos(angle+.12)*spread,crownY + (level-.56)*vertical,Math.sin(angle+.12)*spread);
    bark.push(branch(start,far ? tip : knee, .071*(1-.55*level), far ? .011 : .041, far ? 3 : 6, true));
    if (!far) {
      bark.push(branch(knee,tip,.043,.012,5,true));
      const twig = tip.clone().add(new THREE.Vector3(-Math.sin(angle)*.30,.43,Math.cos(angle)*.30));
      bark.push(branch(knee,twig,.027,.007,4,true));
    }
  }

  const count = far ? FAR_CARDS : NEAR_CARDS;
  const up = new THREE.Vector3(0,0,1);
  for (let i = 0; i < count; i++) {
    const v = -1 + 2*(i+.5)/count, ring = Math.sqrt(1-v*v);
    const a = golden*i + (random()-.5)*.28;
    const lobe = 1 + .12*Math.sin(3*a + v*4) + .07*Math.cos(5*a - v*3);
    const spread = radius * ring * lobe * (upright ? 1 - .14*v : 1 - .06*v);
    const x = Math.cos(a)*spread + .11*v, z = Math.sin(a)*spread - .09*v;
    const y = crownY + v*vertical + .14*Math.sin(3*a+v)*ring;
    const size = far ? 1.66+random()*.33 : .64+random()*.38;
    const spray = new THREE.PlaneGeometry(size,size*(.91+.22*random()));
    const n = new THREE.Vector3(x/radius,v*1.2,z/radius).normalize();
    const aim = n.clone().add(new THREE.Vector3((random()-.5)*.9,(random()-.5)*.55,(random()-.5)*.9)).normalize();
    spray.rotateZ((random()-.5)*1.55);
    spray.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up,aim));
    spray.translate(x,y,z);
    const normals = spray.getAttribute("normal");
    for (let j = 0; j < normals.count; j++) normals.setXYZ(j,n.x,n.y,n.z);
    const shade = (.74+.22*random())*(.81+.19*(v+1)/2);
    leaves.push(colorGeometry(spray,new THREE.Color(upright ? 0xc1ce99 : 0xa3be9b),shade));
  }
  const result = { bark:combine(bark), leaves:combine(leaves) };
  let reach=0, top=0;
  for (const geometry of [result.bark,result.leaves]) {
    const p = geometry.getAttribute("position");
    for (let i=0;i<p.count;i++) {
      reach=Math.max(reach,Math.hypot(p.getX(i),p.getZ(i))); top=Math.max(top,p.getY(i));
    }
  }
  for (const geometry of [result.bark,result.leaves]) {
    geometry.scale(radius/reach,6.6/top,radius/reach);
    geometry.computeBoundingSphere(); geometry.computeBoundingBox();
  }
  return result;
}

/** A tree keeps the original placement height, while its crown grows from visible limbs/twigs.
 * No opaque inner ellipsoid fills the gaps: light and sky can reach between leaf sprays. */
export function createFoliagePrototype(species: Species, far: boolean, form?: StreetCrownForm): Prototype {
  if (form) return streetCrownPrototype(form, far);
  const random = rng(0x7100 + species * 391);
  const bark: THREE.BufferGeometry[] = [], cards: THREE.BufferGeometry[] = [];
  const height = species === 0 ? 6.6 : 10.5, crownY = species === 0 ? 4.55 : 7.5;
  const radius = species === 0 ? 2.35 : 2.1, crownHeight = species === 0 ? 1.8 : 3.0;
  bark.push(branch(new THREE.Vector3(0, -.1, 0), new THREE.Vector3(.10, crownY + .72, .06), .20, .055, far ? 4 : 9, far));
  const twigs: THREE.Vector3[] = [];
  const limbCount = far ? 2 : 8;
  for (let i = 0; i < limbCount; i++) {
    const angle = i * 2.39996 + .2, reach = radius * (.48 + random() * .23);
    const y = crownY - (species === 0 ? .70 : 1.1) + random() * (species === 0 ? 1.3 : 2.2);
    const start = new THREE.Vector3(.07, species === 0 ? 2.0 + i * .17 : 3.7 + i * .24, .02);
    const end = new THREE.Vector3(Math.cos(angle) * reach, y, Math.sin(angle) * reach);
    bark.push(branch(start, end, far ? .055 : .068, .016, far ? 3 : 5, true));
    for (let t = 0; t < (far ? 1 : 3); t++) {
      const branchAngle = angle + (t - 1) * .66 + (random() - .5) * .2;
      const length = radius * (.20 + random() * .20);
      const tip = end.clone().add(new THREE.Vector3(Math.cos(branchAngle) * length, .18 + random() * .62, Math.sin(branchAngle) * length));
      if (!far) bark.push(branch(end, tip, .022, .006, 3, true));
      twigs.push(tip);
    }
  }
  const count = far ? FAR_CARDS : NEAR_CARDS, radial = new THREE.Vector3(), cardNormal = new THREE.Vector3();
  // Wrap foliage over the leaders as well as around the outer twigs. Sample the
  // upper crown by projected area so the top stays leafy from a roof or aircraft.
  const topCount = Math.round(count * (far ? .72 : .62));
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const upper = i < topCount;
    let x: number, y: number, z: number;
    if (upper) {
      const angle = i * goldenAngle + (random() - .5) * .24;
      const r = Math.sqrt((i + .4) / topCount);
      const edge = 1 + .10 * Math.sin(3 * angle + species) + .065 * Math.cos(5 * angle - .7);
      const relief = .07 * Math.sin(3 * angle + 5 * r) + (random() - .5) * .14;
      x = radius * (Math.cos(angle) * r * edge + .055 * (1 - r));
      z = radius * (Math.sin(angle) * r * edge - .08 * (1 - r));
      y = crownY + crownHeight * (Math.sqrt(1 - r * r) + relief);
    } else if (!far) {
      const anchor = twigs[(i - topCount) % twigs.length]!;
      const angle = random() * Math.PI * 2, spread = .12 + random() * .55;
      x = anchor.x + Math.cos(angle) * spread; z = anchor.z + Math.sin(angle) * spread;
      y = anchor.y + (random() - .50) * .85;
    } else {
      const angle = (i - topCount) * goldenAngle, v = -.18 - random() * .55;
      const ring = Math.sqrt(1 - v * v) * (.87 + .11 * Math.sin(angle * 3 + species));
      x = Math.cos(angle) * radius * ring; z = Math.sin(angle) * radius * ring;
      y = crownY + v * crownHeight;
    }
    const vertical = THREE.MathUtils.clamp((y - crownY) / crownHeight, -1, 1);
    const size = far ? 2.15 + random() * .4 : .76 + random() * .35;
    const g = new THREE.PlaneGeometry(size, size * 1.12);
    // The crest presents leaf faces to the sky; side sprays lean outward.
    const normal = new THREE.Vector3(x / radius, vertical + (upper ? .32 : .12), z / radius).normalize();
    if (normal.lengthSq() < .1) normal.set(0, 0, 1);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal));
    g.rotateY((random() - .5) * 1.05); g.translate(x, y, z);
    radial.set(x / radius, (y - crownY) / crownHeight, z / radius);
    const depth = Math.min(1, radial.length()); radial.normalize();
    const normals = g.getAttribute("normal");
    for (let vertex = 0; vertex < normals.count; vertex++) {
      cardNormal.fromBufferAttribute(normals, vertex).multiplyScalar(.38).addScaledVector(radial, .62).normalize();
      normals.setXYZ(vertex, cardNormal.x, cardNormal.y, cardNormal.z);
    }
    const ao = (.64 + .36 * depth) * (.80 + .20 * (vertical + 1) / 2);
    colorGeometry(g, new THREE.Color(species === 0 ? 0xb9c597 : 0xa6b694), (.78 + random() * .25) * ao);
    cards.push(g);
  }
  const trunkVertices = bark[0]!.getAttribute("position").count;
  const result = { bark: combine(bark), leaves: combine(cards) };
  // Preserve the source height and planted root, including the full extent of tilted leaf cards.
  const bounds = result.bark.boundingBox!.clone().union(result.leaves.boundingBox!);
  const scale = height / Math.max(bounds.max.y, .1);
  for (const g of [result.bark, result.leaves]) { g.scale(scale, scale, scale); g.computeBoundingSphere(); g.computeBoundingBox(); }
  // Street trees have a raised crown over people and vehicles. Match that clearance in
  // BOTH distance tiers: large far cards previously drooped metres below the near crown.
  // Keep the planted trunk and original total height; compress only branches and foliage.
  const crownFloor = species === 0 ? 4.6 : 6;
  for (const [g, first] of [[result.bark, trunkVertices], [result.leaves, 0]] as const) {
    const position = g.getAttribute("position");
    let low = Infinity, high = -Infinity;
    for (let i = first; i < position.count; i++) { low = Math.min(low, position.getY(i)); high = Math.max(high, position.getY(i)); }
    const top = Math.max(high, crownFloor + .6);
    const yScale = (top - crownFloor) / Math.max(high - low, 1e-6);
    for (let i = first; i < position.count; i++) position.setY(i, crownFloor + (position.getY(i) - low) * yScale);
    if (g === result.leaves) {
      // Preserve the foliage's soft radial normals under the vertical deformation.
      const normals = g.getAttribute("normal"), n = new THREE.Vector3();
      for (let i = 0; i < normals.count; i++) {
        n.fromBufferAttribute(normals, i); n.y /= yScale; n.normalize(); normals.setXYZ(i, n.x, n.y, n.z);
      }
    } else g.computeVertexNormals();
    g.computeBoundingSphere(); g.computeBoundingBox();
  }
  return result;
}

/** Alpha lost to box-filtered mip levels is restored in the shader (about +22 % per level), so a
 * file-loaded leaf map keeps its coverage at distance like foliageMipmaps() does for generated ones. */
const KEEP_COVERAGE = `${LEAF_COMB}
#if defined( USE_MAP ) && defined( FC_KEEP_COVERAGE )
  vec2 fcTexel = vMapUv * vec2( textureSize( map, 0 ) );
  vec2 fcDx = dFdx( fcTexel ), fcDy = dFdy( fcTexel );
  diffuseColor.a *= 1.0 + 0.22 * max( 0.0, 0.5 * log2( max( dot( fcDx, fcDx ), dot( fcDy, fcDy ) ) ) );
#endif
#include <alphatest_fragment>`;

/** Leaves pass light: a wrapped diffuse term and a yellow-green glow when the sun is behind the leaf. It runs
 * inside the light loop, so the shadow map and the vertex occlusion both dim it. */
const LEAF_LIGHT = `#include <lights_physical_pars_fragment>
void fcLeafDirect( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  RE_Direct_Physical( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  float fcNL = dot( geometryNormal, directLight.direction );
  float fcWrap = pow2( 0.5 * fcNL + 0.5 ) - saturate( fcNL );
  float fcBack = pow4( saturate( dot( -geometryViewDir, directLight.direction ) ) );
  vec3 fcThrough = material.diffuseColor * vec3( 1.15, 1.2, 0.55 );
  reflectedLight.directDiffuse += directLight.color * RECIPROCAL_PI * ( material.diffuseColor * 0.45 * max( fcWrap, 0.0 ) + fcThrough * 0.6 * fcBack );
}
#undef RE_Direct
#define RE_Direct fcLeafDirect`;

/** 0..1 from a tree position: which variant of a species stands there (stable across repicks). */
function variantHash(x: number, z: number): number {
  const v = Math.sin(Math.round(x * 4) * 12.9898 + Math.round(z * 4) * 78.233) * 43758.5453;
  return v - Math.floor(v);
}

function windMaterial<T extends THREE.Material>(material: T): T {
  material.onBeforeCompile = shader => {
    injectUniforms(shader);
    if (material.defines?.FC_KEEP_COVERAGE !== undefined) shader.fragmentShader = LEAF_COMB_PARS + shader.fragmentShader.replace("#include <alphatest_fragment>", KEEP_COVERAGE);
    if (material.defines?.FC_LEAF_LIGHT !== undefined) shader.fragmentShader = shader.fragmentShader.replace("#include <lights_physical_pars_fragment>", LEAF_LIGHT);
    shader.uniforms.fcFoliageTime = fcUniforms.fcTime;
    shader.vertexShader = "uniform float fcFoliageTime;\nvarying float vFcFar;\n" + shader.vertexShader;
    shader.fragmentShader = "varying float vFcFar;\n" + shader.fragmentShader.replace("#include <clipping_planes_fragment>", "#include <clipping_planes_fragment>\n" + FAR_FADE_DISCARD);
    shader.vertexShader = shader.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
      float foliagePhase = 0.0;
      #ifdef USE_INSTANCING
        foliagePhase = instanceMatrix[3].x * 0.17 + instanceMatrix[3].z * 0.13;
      #endif
      vec3 foliageFoot = modelMatrix[3].xyz;
      #ifdef USE_INSTANCING
        foliageFoot = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
      #endif
      vFcFar = 1.0 - smoothstep(${FOLIAGE_FAR_FADE_M[0].toFixed(1)}, ${FOLIAGE_FAR_FADE_M[1].toFixed(1)}, distance(foliageFoot.xz, cameraPosition.xz));
      float foliageWeight = smoothstep(1.8, 7.5, position.y);
      transformed.x += sin(fcFoliageTime * 0.8 + foliagePhase + position.y * 0.7) * 0.035 * foliageWeight;
      transformed.z += cos(fcFoliageTime * 0.63 + foliagePhase) * 0.025 * foliageWeight;`);
  };
  material.customProgramCacheKey = () => "sf-foliage-wind-v2" + (material.defines?.FC_KEEP_COVERAGE !== undefined ? "-cov" : "") + (material.defines?.FC_LEAF_LIGHT !== undefined ? "-leaf" : "");
  return material;
}

/**
 * Shadow caster for leaf cards: wind plus the leaf cutout. three copies the leaf material's
 * alpha state onto a custom depth material and, because the leaves use alphaToCoverage, sets
 * its alphaTest to 0.5. Discard at ALPHA_CUTOFF instead, so the shadow keeps the drawn crown.
 */
function leafDepthMaterial(material: THREE.MeshDepthMaterial): THREE.MeshDepthMaterial {
  const wind = windMaterial(material).onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    wind(shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace("#include <alphatest_fragment>", `if ( diffuseColor.a < ${ALPHA_CUTOFF.toFixed(3)} ) discard;`);
  };
  material.customProgramCacheKey = () => "sf-foliage-leaf-depth-v2";
  return material;
}

/** One shared set of instanced LODs for all streamed tiles. The waterfront can also supply its surveyed plane crowns. */
export class FoliageLayer {
  readonly group = new THREE.Group();
  private readonly tiles = new Map<string, TileTrees>();
  /** species -> variant -> levels [near, far, hero?, card?]. */
  private readonly tiers: Tier[][][] = [];
  private readonly shadows: boolean;
  /** Near and hero levels cast shadows (true or "near"); only `true` also receives (integration merge of broadleaf + x-tree-shadows). */
  private readonly nearCasts: boolean;
  private readonly crownMaterials = new Map<number, THREE.Material[]>();
  /** species -> variant -> the materials that setCrowns gave it, for a level that comes later (addHeroes). */
  private readonly crownLooks = new Map<number, CrownLook[]>();
  private heroCount = 0;
  /** species -> variant -> { heights, widthScale } from setCrowns. */
  private readonly variantRules: Array<Array<{ heights?: [number, number]; widthScale?: number }>> = [];
  /** Level each tree drew last time (0 near, 1 far, 2 hero), for the hold distance. */
  private readonly lastLevel = new WeakMap<Placement, number>();
  private readonly leafTexture = createLeafTexture();
  private readonly barkMaterial = windMaterial(new THREE.MeshStandardMaterial({ name: "sf-tree-bark", vertexColors: true, roughness: 0.94, metalness: 0 }));
  // tree-leaves (2026-11-30): the shared leaf look (leaf-look.ts): light through the leaf, little sky sheen, crown-volume normals
  private readonly leafMaterial = leafLook(windMaterial(new THREE.MeshStandardMaterial({ name: "sf-tree-leaves", vertexColors: true, map: this.leafTexture,
    alphaTest: ALPHA_CUTOFF, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.93, metalness: 0 })));
  private readonly depthMaterial = leafDepthMaterial(new THREE.MeshDepthMaterial({ map: this.leafTexture, alphaTest: ALPHA_CUTOFF, side: THREE.DoubleSide, depthPacking: THREE.RGBADepthPacking }));
  private readonly surveyMaterials: Array<{leaves: THREE.MeshStandardMaterial; depth: THREE.MeshDepthMaterial}> = [];
  private dirty = true;
  private lastX = Infinity;
  private lastZ = Infinity;
  private lastY = 0;
  private hasCards = false;
  /** Species whose levels fade into each other by distance (setCards with soft): their two radii. */
  private readonly rings: DetailRings[] = [];
  private readonly easing = { at: 0 };
  private disposed = false;
  private nearCount = 0;
  private farCount = 0;
  /** A pose for a tree at (x, z) other than its placement (a knocked-over tree, impact-layer.ts), or null. */
  private override: ((x: number, z: number, matrix: THREE.Matrix4) => THREE.Matrix4 | null) | null = null;
  /** True once real street trees (street-detail) replace the tiles' procedural ones. */
  private placedTrees = false;

  /**
   * `shadows`: true casts and receives on both tiers; "near" casts from the near tier only
   * (the trees inside FOLIAGE_NEAR_M, which covers the shadow map) and receives nowhere.
   */
  constructor(shadows: boolean | "near" = false, planePrototype?: (far: boolean) => Prototype, planeLeafMap?: THREE.Texture, magnolia?: {prototype: (far: boolean) => Prototype; map?: THREE.Texture}) {
    this.group.name = "sf:foliage";
    this.shadows = shadows === true;
    this.nearCasts = shadows !== false;
    this.leafMaterial.forceSinglePass = true;
    this.barkMaterial.userData.fcGpuKind = "foliage-bark";
    this.leafMaterial.userData.fcGpuKind = "foliage-leaf";
    this.depthMaterial.userData.fcGpuKind = "foliage-depth";
    for (let species = 0; species < (magnolia ? 6 : planePrototype ? 5 : 2); species++) {
      const map = species === 5 ? magnolia?.map : species === 2 ? planeLeafMap : undefined;
      let leavesMaterial = this.leafMaterial, depthMaterial = this.depthMaterial;
      if (map) {
        leavesMaterial = leafLook(windMaterial(this.leafMaterial.clone()));
        depthMaterial = leafDepthMaterial(this.depthMaterial.clone());
        leavesMaterial.map = depthMaterial.map = map;
        this.surveyMaterials.push({leaves: leavesMaterial, depth: depthMaterial});
      }
      const speciesTiers: Tier[] = [];
      for (let far = 0; far < 2; far++) {
        const prototype = species === 5 && magnolia ? magnolia.prototype(far === 1)
          : species === 2 && planePrototype ? planePrototype(far === 1)
          : createFoliagePrototype(species === 1 ? 1 : 0, far === 1, species === 3 || species === 4 ? species : undefined);
        const capacity = species === 5 ? 12 : species === 2 ? 32 : far ? (species >= 3 ? 768 : FOLIAGE_FAR_LIMIT) : FOLIAGE_NEAR_LIMIT;
        const bark = new THREE.InstancedMesh(prototype.bark, this.barkMaterial, capacity);
        const leaves = new THREE.InstancedMesh(bendLeafNormals(prototype.leaves, { amount: far ? 0.5 : 0.65, occlusion: far ? 0.2 : 0.35 }), leavesMaterial, capacity);
        bark.name = `sf:foliage:${species}:${far}:bark`; leaves.name = `sf:foliage:${species}:${far}:leaves`;
        leaves.customDepthMaterial = depthMaterial;
        const cast = shadows === true || (shadows === "near" && far === 0);
        for (const mesh of [bark, leaves]) { mesh.count = 0; mesh.castShadow = cast; mesh.receiveShadow = shadows === true; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; }
        speciesTiers.push({ bark, leaves, capacity, set: new CulledSet([bark, leaves], capacity, [true, true]) }); this.group.add(bark, leaves);
      }
      this.tiers.push([speciesTiers]);
    }
  }

  /**
   * Replace a species' crowns (all variants and levels) and its materials. Used by the waterfront for
   * the street-tree crowns (foliage-crowns.ts) and the tree models (street-canopy/tree-crowns.js). Synchronous;
   * the maps may still be loading.
   */
  setCrowns(species: PlacementSpecies, set: CrownSet): void {
    // Only species the layer was built with (0 and 1; 2 to 4 with a plane prototype; 5 with a magnolia).
    if (this.disposed || !set.variants.length || !this.tiers[species]) return;
    const rings = this.rings[species], pictures = this.tiers[species]!.map(levels => levels.find(tier => tier.card));
    for (const variant of this.tiers[species]!) for (const tier of variant) if (!tier.card || !rings) for (const mesh of [tier.bark, tier.leaves]) {
      mesh.removeFromParent(); mesh.geometry.dispose(); mesh.dispose();
    }
    const leaves = leafLook(windMaterial(new THREE.MeshStandardMaterial({ name: "sf-tree-leaves", vertexColors: true, map: set.leafMap ?? this.leafTexture,
      normalMap: set.leafNormalMap ?? null, alphaTest: ALPHA_CUTOFF, alphaToCoverage: true, side: set.frontAndBackFaces ? THREE.FrontSide : THREE.DoubleSide,
      roughness: 1, metalness: 0, envMapIntensity: 0.3 })), { light: false, grade: leafGrade(set.leafMap?.name), sky: set.leafMap?.name.includes("conifer") ? 3.4 : rings ? 4 : 3.2 });
    const depth = windMaterial(new THREE.MeshDepthMaterial({ map: set.leafMap ?? this.leafTexture, alphaTest: ALPHA_CUTOFF, side: THREE.DoubleSide, depthPacking: THREE.RGBADepthPacking }));
    leaves.defines = { FC_LEAF_LIGHT: "" };
    if (set.leafMap) leaves.defines.FC_KEEP_COVERAGE = "", depth.defines = { FC_KEEP_COVERAGE: "" };
    if (set.leafMap?.name.includes("conifer")) leaves.defines.FC_NEEDLES = "";
    else if (set.leafMap?.name.includes("broadleaf")) leaves.defines.FC_LEAVES = "";
    for (const material of this.crownMaterials.get(species) ?? []) material.dispose();
    const made: THREE.Material[] = [leaves, depth];
    this.crownMaterials.set(species, made);
    const barkFor = (map?: THREE.Texture, normalMap?: THREE.Texture): THREE.MeshStandardMaterial => {
      const material = windMaterial(new THREE.MeshStandardMaterial({ name: "sf-tree-bark", vertexColors: true, map: map ?? null, normalMap: normalMap ?? null, roughness: 0.92, metalness: 0 }));
      material.userData.fcGpuKind = "foliage-bark"; made.push(material);
      return material;
    };
    const bark = barkFor(set.barkMap, set.barkNormalMap);
    leaves.forceSinglePass = true;
    leaves.userData.fcGpuKind = "foliage-leaf"; depth.userData.fcGpuKind = "foliage-depth";
    const looks: CrownLook[] = [];
    this.variantRules[species] = set.variants.map(variant => ({ heights: variant.heights, widthScale: variant.widthScale }));
    this.tiers[species] = set.variants.map((variant, v) => {
      const levels = [variant.near, variant.far, ...(variant.hero ? [variant.hero] : [])];
      const variantBark = variant.barkMap ? barkFor(variant.barkMap, variant.barkNormalMap) : bark;
      let variantLeaves = leaves;
      if (variant.leafColor) {
        // (clone() leaves out the shader changes)
        variantLeaves = leaves.clone(); variantLeaves.color.setRGB(...variant.leafColor, THREE.LinearSRGBColorSpace); variantLeaves.forceSinglePass = true;
        variantLeaves.onBeforeCompile = leaves.onBeforeCompile; variantLeaves.customProgramCacheKey = leaves.customProgramCacheKey;
        made.push(variantLeaves);
      }
      // Shade comes from the hero level when a set has one (at most FOLIAGE_HERO_LIMIT crowns in the shadow pass), else from the near level.
      const casts = set.castShadow ?? this.nearCasts, heroCasts = levels.length > 2 || !!set.heroesLater;
      const look: CrownLook = { bark: variantBark, leaves: variantLeaves, depth, casts, receives: !!set.castShadow };
      looks.push(look);
      const tiers: Tier[] = levels.map((prototype, level) => this.crownTier(species, v, level, prototype, look, casts && level === (heroCasts ? 2 : 0)));
      const picture = rings && pictures[v];
      if (picture) tiers.push(picture);
      return tiers;
    });
    this.crownLooks.set(species, looks);
    if (rings) {
      rings.restart(set.waiting ? null : [set.leafMap, set.barkMap, ...set.variants.map(variant => variant.barkMap)]);
      for (const levels of this.tiers[species]!) levels.forEach((tier, level) => this.soften(species, tier, level));
    }
    this.dirty = true;
  }

  /** One level of a species' variant (0 near, 1 far, 2 hero): its two meshes, still without trees. */
  private crownTier(species: PlacementSpecies, variant: number, level: number, prototype: Prototype, look: CrownLook, castShadow: boolean): Tier {
    const capacity = level === 1 ? (species === 5 ? 12 : species === 2 ? 32 : species >= 3 ? 768 : FOLIAGE_FAR_LIMIT)
      : level === 2 ? (this.rings[species] ? SOFT_HERO_LIMIT : FOLIAGE_HERO_LIMIT) : species === 5 ? 12 : species === 2 ? 32 : FOLIAGE_NEAR_LIMIT;
    const bark = new THREE.InstancedMesh(prototype.bark, look.bark, capacity);
    const leaves = new THREE.InstancedMesh(bendLeafNormals(prototype.leaves, { amount: level === 1 ? 0.45 : 0.6, occlusion: level === 1 ? 0.2 : 0.35 }), look.leaves, capacity);
    const id = variant ? `${species}.${variant}` : `${species}`;
    bark.name = `sf:foliage:${id}:${level}:bark`; leaves.name = `sf:foliage:${id}:${level}:leaves`;
    leaves.customDepthMaterial = look.depth;
    for (const mesh of [bark, leaves]) {
      mesh.count = 0; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
      mesh.castShadow = castShadow; mesh.receiveShadow = this.shadows || level !== 1 && look.receives;
    }
    this.group.add(bark, leaves);
    return { bark, leaves, capacity, set: new CulledSet([bark, leaves], capacity, [true, true]) };
  }

  /**
   * The full models of a species whose crowns came first without them (CrownSet heroesLater): one for each variant, in the
   * order of setCrowns(). The nearest trees change to them, in a soft species outward from the eye. False: not used.
   */
  addHeroes(species: PlacementSpecies, heroes: readonly Prototype[]): boolean {
    const variants = this.tiers[species], looks = this.crownLooks.get(species);
    if (this.disposed || !variants || looks?.length !== heroes.length || variants.some(levels => levels[2] && !levels[2].card)) return false;
    variants.forEach((levels, v) => {
      const tier = this.crownTier(species, v, 2, heroes[v]!, looks[v]!, looks[v]!.casts);
      if (this.rings[species]) this.soften(species, tier, 2);
      levels.splice(2, 0, tier);
    });
    this.dirty = true;
    return true;
  }

  /** Give a level of a soft species its share of the fade: a level hides where the next finer one shows. */
  private soften(species: PlacementSpecies, tier: Tier, level: number): void {
    const rings = this.rings[species]!, made = this.crownMaterials.get(species)!;
    const band = tier.card || level === 1 ? rings.outer : level === 2 ? rings.inner : rings.middle;
    tier.set.band = band;
    if (tier.card) return;
    for (const mesh of [tier.bark, tier.leaves]) {
      const source = mesh.material as THREE.Material, soft = ringsFade(rings.shared(source, band, () => {
        const copy = source.clone(); copy.onBeforeCompile = source.onBeforeCompile; copy.customProgramCacheKey = source.customProgramCacheKey;
        // The near level casts no shadow on itself as the full model does: a darker leaf keeps the two alike.
        if (band === rings.middle && mesh === tier.leaves) (copy as THREE.MeshStandardMaterial).color.multiplyScalar(SELF_SHADE);
        made.push(copy);
        return copy;
      }), band);
      mesh.material = soft;
    }
  }

  /**
   * Draw the far trees of a species as pictures: one per variant, in the order of setCrowns(). The far crowns stay for
   * an eye high above the trees and until a picture is ready (then call repick()).
   * soft: the pictures stay through later setCrowns() calls with the same variants, they stand for every tree until
   * those crowns and their maps have loaded, and each level then fades into the next one with distance.
   */
  setCards(species: PlacementSpecies, cards: readonly TreeCardSource[], options: { soft?: boolean } = {}): void {
    if (this.disposed || !this.tiers[species]) return;
    if (options.soft) (this.rings[species] = new DetailRings()).restart(null);
    this.tiers[species]!.forEach((levels, v) => {
      const card = cards[v];
      if (!card || levels.some(tier => tier.card) || (!options.soft && levels.length !== 3)) return;
      const capacity = levels[1]!.capacity, mesh = new THREE.InstancedMesh(card.geometry, card.material, capacity);
      mesh.name = `sf:foliage:${species}.${v}:card`; mesh.count = 0; mesh.matrixAutoUpdate = false; mesh.frustumCulled = false;
      this.group.add(mesh);
      if (options.soft) { ringsFade(card.material, this.rings[species]!.outer); mesh.receiveShadow = this.nearCasts; }
      levels.push({ bark: mesh, leaves: mesh, capacity, card, set: new CulledSet([mesh], capacity, [true]) });
      this.hasCards = true;
    });
    if (options.soft) for (const levels of this.tiers[species]!) levels.forEach((tier, level) => this.soften(species, tier, level));
    this.dirty = true;
  }

  /** Sort the trees into their levels again at the next update. */
  repick(): void { this.dirty = true; }

  addTile(root: THREE.Object3D): void {
    if (this.disposed || !root.name.startsWith("tile:")) return;
    const id = root.name.slice(5);
    this.removeTile(id);
    root.updateWorldMatrix(true, true);
    const record: TileTrees = { placements: [], originals: [] };
    root.traverse(object => {
      const mesh = object as THREE.InstancedMesh;
      if (!mesh.isInstancedMesh || !/^street-trees-[01]$/.test(mesh.name)) return;
      record.originals.push({ mesh, visible: mesh.visible });
      if (this.placedTrees) {
        mesh.visible = false;
        return;
      }
      const matrix = new THREE.Matrix4(), tint = new THREE.Color();
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix); matrix.premultiply(mesh.matrixWorld);
        const elements = matrix.elements;
        if (!elements.every(Number.isFinite)) continue;
        if (mesh.instanceColor) mesh.getColorAt(i, tint); else tint.setRGB(1, 1, 1);
        record.placements.push({ matrix: matrix.clone(), x: elements[12]!, z: elements[14]!, species: mesh.name.endsWith("1") ? 1 : 0, tint: tint.clone() });
      }
      mesh.visible = false;
    });
    this.tiles.set(id, record); this.dirty = true;
  }

  /** Draw some trees in another pose (knocked over); repicks on the next update. */
  setOverride(fn: ((x: number, z: number, matrix: THREE.Matrix4) => THREE.Matrix4 | null) | null): void {
    this.override = fn;
    this.dirty = true;
  }

  /**
   * Trees placed from data (src/render/street-detail.ts) under `key`, replacing any earlier set
   * with that key. The first call hides every tile's procedural street trees for good.
   */
  setPlacements(key: string, list: ReadonlyArray<{ x: number; y: number; z: number; heading: number; scale: number; widthScale?: number; depthScale?: number; species: PlacementSpecies; tint: THREE.Color }>): void {
    if (this.disposed) return;
    if (!this.placedTrees) {
      this.placedTrees = true;
      for (const [id, record] of this.tiles) if (!id.startsWith("placed:")) record.placements = [];
    }
    const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    const placements = list.map((t) => ({
      matrix: new THREE.Matrix4().compose(new THREE.Vector3(t.x, t.y, t.z), q.setFromAxisAngle(up, t.heading), new THREE.Vector3(t.widthScale ?? t.scale, t.scale, t.depthScale ?? t.widthScale ?? t.scale)),
      measuredAxes: t.depthScale !== undefined, x: t.x, z: t.z, species: this.tiers[t.species] ? t.species : 0, tint: t.tint,
    }));
    this.tiles.set(`placed:${key}`, { placements, originals: [] });
    this.placedCount++;
    this.dirty = true;
  }

  /** Counts the calls of setPlacements: a new number means that trees may stand elsewhere. */
  placedCount = 0;
  /** The trunks within `reach` meters of a point, nearest first (waterfront/street-fixes/tree-wells.mjs). */
  trunksNear(x: number, z: number, reach: number): Array<{ x: number; z: number; distance: number }> {
    const out: Array<{ x: number; z: number; distance: number }> = [];
    for (const tile of this.tiles.values()) for (const p of tile.placements) {
      if (Math.abs(p.x - x) > reach || Math.abs(p.z - z) > reach) continue;
      const distance = Math.hypot(p.x - x, p.z - z);
      if (distance <= reach) out.push({ x: p.x, z: p.z, distance });
    }
    return out.sort((a, b) => a.distance - b.distance);
  }

  removePlacements(key: string): void {
    if (this.tiles.delete(`placed:${key}`)) this.dirty = true;
  }

  removeTile(id: string): void {
    const record = this.tiles.get(id);
    if (!record) return;
    for (const original of record.originals) original.mesh.visible = original.visible;
    this.tiles.delete(id); this.dirty = true;
  }

  update(cameraX: number, cameraZ: number, cameraY = 0): void {
    if (this.disposed || !Number.isFinite(cameraX) || !Number.isFinite(cameraZ)) return;
    if (this.rings.length) this.ease();
    if (!this.dirty && Math.hypot(cameraX - this.lastX, cameraZ - this.lastZ, this.hasCards ? cameraY - this.lastY : 0) < REPICK_M) return;
    this.dirty = false; this.lastX = cameraX; this.lastZ = cameraZ; this.lastY = cameraY;
    const reach = this.hasCards ? FOLIAGE_CARD_FAR_M : FOLIAGE_FAR_M;
    const candidates: Array<Placement & { distance: number; source: Placement }> = [];
    for (const tile of this.tiles.values()) for (const placement of tile.placements) {
      const distance = Math.hypot(cameraX - placement.x, cameraZ - placement.z);
      if (distance <= reach) candidates.push({ ...placement, distance, source: placement });
    }
    candidates.sort((a, b) => a.distance - b.distance || a.x - b.x || a.z - b.z);
    const counts = this.tiers.map(variants => variants.map(levels => levels.map(() => 0)));
    this.nearCount = 0; this.farCount = 0; this.heroCount = 0;
    const shaped = new THREE.Matrix4(), shape = new THREE.Matrix4();
    // Soft species: how far each level may reach, so that no more trees than the limits hold it (the list is in order of distance).
    const reachOf = (limit: number, most: number): number => Math.min(most, candidates.length > limit ? candidates[limit]!.distance - REPICK_M : most);
    const heroM = reachOf(SOFT_HERO_LIMIT, FOLIAGE_HERO_M), nearM = reachOf(FOLIAGE_NEAR_LIMIT, FOLIAGE_NEAR_M);
    this.rings.forEach((rings, species) => rings.aim(this.tiers[species]!.every(levels => levels[2] && !levels[2].card) ? heroM : 0, nearM));
    /** Write a tree into one level; false when the level is full. */
    const place = (placement: Placement, variant: number, tierIndex: number): boolean => {
      const tier = this.tiers[placement.species]![variant]![tierIndex]!, rules = this.variantRules[placement.species];
      const count = counts[placement.species]![variant]![tierIndex]!;
      if (count >= tier.capacity) return false;
      const matrix = this.override?.(placement.x, placement.z, placement.matrix) ?? placement.matrix;
      const crown = .5 + .5 * Math.sin(placement.x * .17 + placement.z * .31);
      shaped.copy(matrix);
      if (!placement.measuredAxes) shaped.multiply(shape.makeScale(.88 + crown * .24, 1, 1.10 - crown * .20));
      else { const k = tier.card?.widthScale ?? rules?.[variant]?.widthScale; if (k && k !== 1) shaped.multiply(shape.makeScale(k, 1, k)); }
      counts[placement.species]![variant]![tierIndex] = count + 1;
      if (!tier.card) tier.set.setMatrix(1, count, shaped);
      const leafBounds = tier.leaves.geometry.boundingSphere ?? (tier.leaves.geometry.computeBoundingSphere(), tier.leaves.geometry.boundingSphere!);
      _cl.copy(leafBounds.center).applyMatrix4(shaped);
      const leafR = leafBounds.radius * shaped.getMaxScaleOnAxis();
      if (tier.card) {
        tier.set.setMatrix(0, count, shaped); tier.set.setSphere(count, _cl.x, _cl.y, _cl.z, leafR); tier.set.setColor(0, count, placement.tint);
        return true;
      }
      if (rules) {
        // A tall tree on a narrow measured crown keeps wood that suits its height: up to 1.45 x wider trunk and limbs.
        const m = shaped.elements, sy = Math.hypot(m[4]!, m[5]!, m[6]!);
        const kx = Math.min(1.45, Math.max(1, 0.6 * sy / Math.hypot(m[0]!, m[1]!, m[2]!))), kz = Math.min(1.45, Math.max(1, 0.6 * sy / Math.hypot(m[8]!, m[9]!, m[10]!)));
        if (kx > 1.001 || kz > 1.001) shaped.multiply(shape.makeScale(kx, 1, kz));
      }
      tier.set.setMatrix(0, count, shaped);
      const barkBounds = tier.bark.geometry.boundingSphere ?? (tier.bark.geometry.computeBoundingSphere(), tier.bark.geometry.boundingSphere!);
      _cb.copy(barkBounds.center).applyMatrix4(shaped);
      tier.set.setSphere(count, _cl.x, _cl.y, _cl.z, Math.max(leafR, _cl.distanceTo(_cb) + barkBounds.radius * shaped.getMaxScaleOnAxis()) + SWAY_MARGIN_M);
      tier.set.setColor(1, count, placement.tint); tier.set.setColor(0, count, placement.tint);
      return true;
    };
    for (const placement of candidates) {
      const variants = this.tiers[placement.species]!;
      let variant = 0;
      const rules = this.variantRules[placement.species];
      if (variants.length > 1) {
        // Tree height from the placement (prototype top 6.6 m, conifer 10.5 m): pick among the variants that suit it.
        const e = placement.matrix.elements, height = Math.hypot(e[4]!, e[5]!, e[6]!) * (placement.species === 1 ? 10.5 : 6.6);
        const fits: number[] = [];
        for (let v = 0; v < variants.length; v++) { const band = rules?.[v]?.heights; if (!band || (height >= band[0] && height <= band[1])) fits.push(v); }
        if (!fits.length) {
          // No band holds this height (a very tall row of a narrow species): take the form whose band is nearest.
          let best = Infinity;
          for (let v = 0; v < variants.length; v++) {
            const band = rules![v]!.heights!, miss = height < band[0] ? band[0] - height : height - band[1];
            if (miss < best - 1e-6) { best = miss; fits.length = 0; fits.push(v); } else if (Math.abs(miss - best) <= 1e-6) fits.push(v);
          }
        }
        variant = fits[Math.floor(variantHash(placement.x, placement.z) * fits.length) % fits.length]!;
      }
      const levels = variants[variant]!;
      const rings = this.rings[placement.species];
      if (rings) {
        // In every level the tree can show before the next pick; the flush and the shader do the rest.
        const e = placement.matrix.elements, at = levels.findIndex(tier => tier.card), card = levels[at]?.card;
        const flat = card?.ready() && card.uses(cameraY, e[13]!, card.height * Math.hypot(e[4]!, e[5]!, e[6]!), placement.distance);
        rings.pictures = !!flat || (rings.pictures && !!card?.ready());
        // (a radius that shrinks takes a moment: until then its level still owns those pixels)
        const heroTo = Math.max(heroM, rings.hero.value) + REPICK_M, nearTo = Math.max(nearM, rings.near.value) + REPICK_M;
        if (levels.length > 2 && !levels[2]!.card && placement.distance < heroTo && place(placement, variant, 2)) this.heroCount++;
        if (placement.distance < nearTo && place(placement, variant, 0)) this.nearCount++;
        if ((flat || placement.distance <= FOLIAGE_FAR_M) && this.farCount < FOLIAGE_FAR_LIMIT && place(placement, variant, flat ? at : 1)) this.farCount++;
        continue;
      }
      const last = this.lastLevel.get(placement.source);
      const near = placement.distance <= FOLIAGE_NEAR_M + (last !== undefined && last !== 1 ? FOLIAGE_LEVEL_HOLD_M : 0) && this.nearCount < FOLIAGE_NEAR_LIMIT;
      const hero = near && levels.length > 2 && placement.distance <= FOLIAGE_HERO_M + (last === 2 ? FOLIAGE_LEVEL_HOLD_M : 0) && this.heroCount < FOLIAGE_HERO_LIMIT;
      let tierIndex = hero ? 2 : near ? 0 : 1;
      this.lastLevel.set(placement.source, tierIndex);
      const card = tierIndex === 1 ? levels[3]?.card : undefined;
      if (card?.ready()) {
        const e = placement.matrix.elements;
        if (card.uses(cameraY, e[13]!, card.height * Math.hypot(e[4]!, e[5]!, e[6]!), placement.distance)) tierIndex = 3;
      }
      if (tierIndex === 1 && placement.distance > FOLIAGE_FAR_M) continue;
      if (!near && this.farCount >= FOLIAGE_FAR_LIMIT) continue;
      if (!place(placement, variant, tierIndex)) continue;
      if (near) this.nearCount++; else this.farCount++;
      if (hero) this.heroCount++;
    }
    for (let species = 0; species < this.tiers.length; species++) for (let v = 0; v < this.tiers[species]!.length; v++) for (let tier = 0; tier < this.tiers[species]![v]!.length; tier++) {
      const item = this.tiers[species]![v]![tier]!;
      item.set.count = counts[species]![v]![tier]!;
      item.set.changed();
      // Without a pass-cull registry every placed tree is drawn now; with one, the next screen render culls them per pass.
      if (!this.passCull) item.set.flush(null);
    }
  }

  /** Move the soft levels' radii toward their aims, by real time: a new model spreads outward from the eye. */
  private ease(): void {
    const now = performance.now(), dt = Math.min(0.1, Math.max(0, now - this.easing.at) / 1000);
    this.easing.at = now;
    for (const rings of this.rings) rings?.ease(dt);
  }

  private passCull: { add(entry: PassCulled): void; remove(entry: PassCulled): void } | null = null;
  private readonly passEntry: PassCulled = { flush: (views: PassViews) => {
    for (const species of this.tiers) for (const variant of species) for (const tier of variant) tier.set.flush(views);
  } };

  /** Cull every level per tree and per pass at each screen render (pass-cull.ts passCullFor(scene)). */
  usePassCull(registry: { add(entry: PassCulled): void; remove(entry: PassCulled): void }): void {
    if (this.disposed || this.passCull) return;
    this.passCull = registry;
    registry.add(this.passEntry);
  }

  get info(): { near: number; far: number; draws: number } {
    let draws = 0;
    for (const species of this.tiers) for (const variant of species) for (const tier of variant) { if (tier.bark.count) draws++; if (tier.leaves.count && !tier.card) draws++; }
    return { near: this.nearCount, far: this.farCount, draws };
  }

  dispose(): void {
    if (this.disposed) return;
    this.passCull?.remove(this.passEntry);
    for (const id of [...this.tiles.keys()]) this.removeTile(id);
    this.disposed = true;
    for (const species of this.tiers) for (const variant of species) for (const tier of variant) for (const mesh of [tier.bark, tier.leaves]) { mesh.dispose(); mesh.geometry.dispose(); }
    this.nearCount = 0; this.farCount = 0; this.heroCount = 0;
    for (const species of this.tiers) for (const variant of species) for (const tier of variant) { tier.bark.count = 0; tier.leaves.count = 0; }
    for (const list of this.crownMaterials.values()) for (const material of list) material.dispose();
    for (const {leaves,depth} of this.surveyMaterials) { leaves.map?.dispose(); leaves.dispose(); depth.dispose(); }
    this.leafTexture.dispose(); this.barkMaterial.dispose(); this.leafMaterial.dispose(); this.depthMaterial.dispose();
    this.group.clear(); this.group.removeFromParent();
  }
}
