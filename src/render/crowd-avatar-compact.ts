// Consolidate the authored Rocketbox primitives at prototype load, never per frame. One skin,
// one geometry and ordinary PBR maps work on legacy WebGL and both node-renderer backends.
import * as THREE from "three";
import type { GLTFLoaderPlugin, GLTFParser } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export interface AvatarPixels { width: number; height: number; data: Uint8Array | Uint8ClampedArray }
export type AvatarPixelReader = (texture: THREE.Texture) => Promise<AvatarPixels>;
/** `maxImageSide`: the largest map side allowed (default 512, the crowd's cap; Dax's body has 1024 px colour maps). */
export interface CompactAvatarOptions { readPixels?: AvatarPixelReader; alphaTest?: number; maxImageSide?: number; side?: THREE.Side }

/**
 * The loader's plugin for a model that compactCrowdAvatar reads: `createGltfLoader().register(onlyRead)`. No draw shows its own pictures, and
 * the compaction closes them, so the texture gate (waterfront/air-perf/texture-gate.js) leaves them alone (`fcElsewhere`). It sent them
 * to the graphics chip and closed them some seconds later. On a slow computer that was before they were read: that person, or the cab's driver,
 * had no body for the whole visit (2026-12-29, issue 804).
 */
export const onlyRead = (parser: GLTFParser): GLTFLoaderPlugin => ({
  name: "FC_only_read",
  beforeRoot() {
    const loader = parser.textureLoader as THREE.ImageBitmapLoader;
    if (loader?.isImageBitmapLoader) loader.setOptions({ ...loader.options, fcElsewhere: true } as ImageBitmapOptions); // (the browser ignores it)
    return null;
  },
});

// One graphics program for everybody (2026-12-25): dyed or as painted, with hair cards or without, with colors at the vertices or without.
// People came with fourteen, each made when the first such person stood at the street, and each stopped a first visit for some 50 ms.
const AS_PAINTED = new THREE.Vector3(-1, -1, -1), dyes = new WeakMap<THREE.Material, THREE.Vector3>();
function cloth(this: THREE.Material, shader: THREE.WebGLProgramParametersWithUniforms): void {
  shader.uniforms.fabricDye = { value: dyes.get(this) ?? AS_PAINTED };
  shader.fragmentShader = "uniform vec3 fabricDye;\n" + shader.fragmentShader.replace("#include <map_fragment>", `#include <map_fragment>
    // The compact avatar's first roughness texel is the body. Face and
    // hair use the other texels. Isolate the saturated red, magenta and
    // blue textiles from warm hands, necks and arms on the body map.
    if (fabricDye.x >= 0. && vRoughnessMapUv.x < .33) {
      vec3 c = diffuseColor.rgb;
      float cool = smoothstep(.012, .042, c.b - c.g);
      float red = smoothstep(.01, .08, c.r - 5. * c.g) * smoothstep(-.005, .002, c.b - c.g);
      float light = dot(c, vec3(.30, .55, .15));
      diffuseColor.rgb = mix(c, light * fabricDye, max(cool, red));
    }`);
}
/** The same body in clothes of another color (promenade/wardrobe.mjs): its own material, the same program. */
export function dyedBody<M extends THREE.Material>(source: M, dye: THREE.Vector3): M {
  const material = source.clone();
  material.onBeforeCompile = cloth; dyes.set(material, dye);
  return material;
}
const GUTTER = 16;
const MAX_IMAGE_SIDE = 512;
interface Rect { x: number; y: number; width: number; height: number }
interface Atlas { texture: THREE.DataTexture; rects: Rect[] }

/** Set by the page: the side a body's maps are read at, at most, and whether an atlas's bytes go once it is uploaded. */
let saving: { side: number; releaseBytes: boolean } = { side: Infinity, releaseBytes: false };
let released = 0;
/**
 * iPhone Safari stops a page near 2 GB (waterfront/device-profile.mjs). The atlases of the promenade's 22 bodies are 8 MB
 * each on the graphics chip and 6 MB each in the page; read at half the side (phones only) they are a quarter of that.
 * Computers let the page's bytes go too (2026-12-29): 210 MB, the largest single thing the page kept once the city was in.
 */
export function saveCrowdMemory({ side = Infinity, releaseBytes = false }: { side?: number; releaseBytes?: boolean } = {}): void { saving = { side, releaseBytes }; }
/** How many atlases are on the graphics chip only: with the chip's context gone they are gone too. */
export const crowdAtlasesReleased = (): number => released;

/** Data textures are also useful to offline callers; browser GLBs carry decoded image sources. */
async function pixels(texture: THREE.Texture): Promise<AvatarPixels> {
  const image = texture.image as { width?: number; height?: number; data?: unknown } | undefined;
  if (!image?.width || !image.height) throw new Error("Crowd atlas needs a decoded texture image");
  if (image.data instanceof Uint8Array || image.data instanceof Uint8ClampedArray) return { width: image.width, height: image.height, data: image.data };
  const scale = Math.min(1, saving.side / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale)), height = Math.max(1, Math.round(image.height * scale));
  const canvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(width, height)
    : typeof document !== "undefined" ? Object.assign(document.createElement("canvas"), { width, height }) : null;
  const context = canvas?.getContext("2d", { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
  if (!context) throw new Error("Crowd atlas requires a readable 2D image surface");
  if (scale < 1) { context.imageSmoothingQuality = "high"; context.drawImage(image as CanvasImageSource, 0, 0, width, height); }
  else context.drawImage(image as CanvasImageSource, 0, 0);
  return { width, height, data: context.getImageData(0, 0, width, height).data };
}
/** Once three has uploaded it, an atlas keeps its size and lets its bytes go (a later update keeps what the chip has). */
function releaseAfterUpload(texture: THREE.DataTexture): void {
  texture.onUpdate = () => {
    const { source } = texture, { width, height } = source.data as { width: number; height: number };
    source.data = { data: null, width, height };
    source.dataReady = false;
    texture.onUpdate = null;
    released++;
  };
}
function checkImage(image: AvatarPixels, maxSide: number): void {
  if (!Number.isInteger(image.width) || !Number.isInteger(image.height) || image.width < 1 || image.height < 1
    || image.width > maxSide || image.height > maxSide || image.data.length !== image.width * image.height * 4) {
    throw new Error(`Crowd atlas image exceeds the authored ${maxSide}-pixel layout or has invalid RGBA bytes`);
  }
}
function atlas(images: readonly AvatarPixels[], colorSpace: THREE.ColorSpace, name: string, maxSide: number = MAX_IMAGE_SIDE): Atlas {
  images.forEach(image => checkImage(image, maxSide));
  const width = Math.max(...images.map(image => image.width)) + GUTTER * 2;
  const height = images.reduce((sum, image) => sum + image.height + GUTTER * 2, 0);
  const data = new Uint8Array(width * height * 4), rects: Rect[] = [];
  let top = 0;
  for (const image of images) {
    const rect = { x: GUTTER, y: top + GUTTER, width: image.width, height: image.height };
    rects.push(rect);
    // Repeat, not edge clamp: a few authored hair UVs deliberately lie just outside [0,1].
    // Copied in runs of whole source-row spans (air-perf, 2026-12-01: the per-texel loop was 18 % of the
    // main thread in the seconds after the menu, as each walker prototype was compacted).
    for (let y = -GUTTER; y < image.height + GUTTER; y++) {
      const sy = ((y % image.height) + image.height) % image.height, row = sy * image.width * 4;
      let x = -GUTTER;
      const end = width - GUTTER;
      while (x < end) {
        const sx = ((x % image.width) + image.width) % image.width, run = Math.min(image.width - sx, end - x);
        data.set(image.data.subarray(row + sx * 4, row + (sx + run) * 4), ((rect.y + y) * width + rect.x + x) * 4);
        x += run;
      }
    }
    top += image.height + GUTTER * 2;
  }
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.name = name; texture.colorSpace = colorSpace; texture.flipY = false;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true; texture.needsUpdate = true;
  if (saving.releaseBytes) releaseAfterUpload(texture);
  return { texture, rects };
}
/**
 * Black cloth and hair in daylight send back 2 to 4 % of the light. In the bodies' pictures they are pure black, and in
 * the shade or the evening whole people were black shapes. Done once in the atlas, so a frame costs nothing more.
 */
const BLACK_CLOTH = 0.03;
const LIFTED = Uint8Array.from({ length: 256 }, (_, i) => {
  const s = i / 255, l = (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4);
  const v = l + BLACK_CLOTH * (1 - l) ** 8; // (light cloth and skin stay as they are)
  return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
});
/** What a color byte of a body's picture becomes. */
export const liftedByte = (byte: number): number => LIFTED[byte]!;
function liftBlacks(texture: THREE.DataTexture): void {
  const data = texture.image.data as Uint8Array;
  for (let i = 0; i < data.length; i += 4) { data[i] = LIFTED[data[i]!]!; data[i + 1] = LIFTED[data[i + 1]!]!; data[i + 2] = LIFTED[data[i + 2]!]!; }
}
function uv(source: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, rect: Rect, width: number, height: number, constant = false): THREE.BufferAttribute {
  const array = new Float32Array(source.count * 2);
  for (let i = 0; i < source.count; i++) {
    if (!constant && (source.getX(i) * rect.width < -GUTTER + 1 || source.getX(i) * rect.width > rect.width + GUTTER - 1
      || source.getY(i) * rect.height < -GUTTER + 1 || source.getY(i) * rect.height > rect.height + GUTTER - 1)) throw new Error("Crowd UV exceeds its preserved repeat gutter");
    array[i * 2] = (rect.x + (constant ? .5 : source.getX(i) * rect.width)) / width;
    array[i * 2 + 1] = (rect.y + (constant ? .5 : source.getY(i) * rect.height)) / height;
  }
  return new THREE.BufferAttribute(array, 2);
}
function textureTransformIsPlain(texture: THREE.Texture): boolean {
  return texture.channel === 0 && !texture.flipY && texture.offset.x === 0 && texture.offset.y === 0 && texture.repeat.x === 1 && texture.repeat.y === 1 && texture.rotation === 0;
}

/** Pack only the newly merged prototype. WebGPU guarantees eight vertex-buffer bindings. */
function interleavePrototype(geometry: THREE.BufferGeometry): void {
  const groups = new Map<string, Array<{ name: string; attribute: THREE.BufferAttribute }>>();
  for (const [name, value] of Object.entries(geometry.attributes)) {
    // mergeGeometries has already produced owned, ordinary attributes with matching vertex counts.
    const attribute = value as THREE.BufferAttribute;
    const key = `${attribute.array.constructor.name}:${attribute.usage}:${attribute.gpuType}`;
    const group = groups.get(key); if (group) group.push({ name, attribute }); else groups.set(key, [{ name, attribute }]);
  }
  for (const group of groups.values()) {
    const first = group[0]!.attribute, bytes = first.array.BYTES_PER_ELEMENT;
    // Narrow RGB/integer formats are padded by WebGPU; keep each offset and row four-byte aligned.
    const width = (attribute: THREE.BufferAttribute): number => Math.ceil(attribute.itemSize * bytes / 4) * 4 / bytes;
    const stride = group.reduce((sum, entry) => sum + width(entry.attribute), 0);
    const ArrayType = first.array.constructor as THREE.TypedArrayConstructor;
    const array = new ArrayType(first.count * stride), data = new THREE.InterleavedBuffer(array, stride);
    data.setUsage(first.usage);
    let offset = 0;
    for (const { name, attribute } of group) {
      // Copy storage bits directly: normalized integers must not make a float conversion round trip.
      for (let row = 0; row < first.count; row++) for (let component = 0; component < attribute.itemSize; component++) {
        array[row * stride + offset + component] = attribute.array[row * attribute.itemSize + component]!;
      }
      const packed = new THREE.InterleavedBufferAttribute(data, attribute.itemSize, offset, attribute.normalized);
      packed.name = attribute.name;
      // WebGL's integer binding path reads this on the attribute view, not its shared buffer.
      Object.assign(packed, { gpuType: attribute.gpuType });
      geometry.setAttribute(name, packed); offset += width(attribute);
    }
  }
}

// All bodies keep the primary RGBA channel used by the shared fabric shader. Some also
// carry a second, all-white RGBA16 channel (8 bytes per vertex). Keep any authored tint.
function dropWhiteSecondary(geometry: THREE.BufferGeometry): void {
  const color = geometry.getAttribute("color_1");
  if (!color) return;
  for (let i = 0; i < color.count; i++) {
    for (let k = 0; k < color.itemSize; k++) if (color.getComponent(i, k) !== 1) return;
  }
  geometry.deleteAttribute("color_1");
}

/** The tangents in the people's files are turned by 90 degrees round the upright axis: they point into the body, and folds and
 *  faces are lit from a wrong side (issue 873). Turned back they lie in the skin. Those that lie there already stay. */
export function straightenTangents(geometry: THREE.BufferGeometry): void {
  const tangent = geometry.getAttribute("tangent"), normal = geometry.getAttribute("normal");
  if (!tangent || !normal) return;
  let asItIs = 0, turned = 0;
  for (let i = 0; i < tangent.count; i++) {
    const nx = normal.getX(i), ny = normal.getY(i), nz = normal.getZ(i), x = tangent.getX(i), y = tangent.getY(i), z = tangent.getZ(i);
    asItIs += Math.abs(nx * x + ny * y + nz * z);
    turned += Math.abs(nx * z + ny * y - nz * x);
  }
  if (turned < asItIs) for (let i = 0; i < tangent.count; i++) tangent.setXYZ(i, tangent.getZ(i), tangent.getY(i), -tangent.getX(i));
}

/** Mutates only this owned prototype, atomically after every image and new resource is ready (its tangents at once: a body
 *  that cannot be joined is drawn in its own parts). */
export async function compactCrowdAvatar(root: THREE.Object3D, options: Readonly<CompactAvatarOptions> = {}): Promise<THREE.SkinnedMesh> {
  const meshes: THREE.SkinnedMesh[] = [];
  root.traverse(object => { if ((object as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(object as THREE.SkinnedMesh); });
  for (const mesh of meshes) straightenTangents(mesh.geometry);
  const first = meshes[0];
  if (!first || meshes.length > 3) throw new Error("Crowd compaction requires the authored body/face/hair skin");
  const materials = meshes.map(mesh => {
    if (Array.isArray(mesh.material) || !(mesh.material as THREE.MeshStandardMaterial).isMeshStandardMaterial) throw new Error("Crowd primitive needs one standard PBR material");
    return mesh.material as THREE.MeshStandardMaterial;
  });
  for (let i = 0; i < meshes.length; i++) {
    const mesh = meshes[i]!, material = materials[i]!;
    mesh.updateMatrix(); first.updateMatrix();
    if (mesh.parent !== first.parent || !mesh.matrix.equals(first.matrix) || !mesh.bindMatrix.equals(first.bindMatrix)
      || mesh.skeleton.bones.length !== first.skeleton.bones.length || !mesh.skeleton.bones.every((bone, j) => bone === first.skeleton.bones[j])
      || mesh.skeleton.boneInverses.some((inverse, j) => !inverse.equals(first.skeleton.boneInverses[j]!)) || mesh.morphTargetInfluences?.length) {
      throw new Error("Crowd primitives do not share one unchanged skin and transform");
    }
    if (!mesh.geometry.getAttribute("uv") || !material.map || !textureTransformIsPlain(material.map)
      || material.normalMap && !textureTransformIsPlain(material.normalMap) || material.normalScale.x !== 1 || material.normalScale.y !== 1
      || material.metalness !== 0 || material.roughnessMap || material.metalnessMap || material.alphaMap
      || material.side !== THREE.DoubleSide || material.opacity !== 1 || !material.color.equals(materials[0]!.color)
      || material.vertexColors !== materials[0]!.vertexColors) throw new Error("Crowd primitive uses an unsupported authored material layout");
  }
  const read = options.readPixels ?? pixels;
  const colors = await Promise.all(materials.map(material => read(material.map!)));
  const normals = await Promise.all(materials.map(material => material.normalMap ? read(material.normalMap)
    : Promise.resolve({ width: 1, height: 1, data: new Uint8Array([128, 128, 255, 255]) })));
  let colorAtlas: Atlas | undefined, normalAtlas: Atlas | undefined, roughness: THREE.DataTexture | undefined;
  const copies: THREE.BufferGeometry[] = [];
  let merged: THREE.BufferGeometry | null = null, material: THREE.MeshStandardMaterial | undefined;
  try {
    const maxSide = Math.max(MAX_IMAGE_SIDE, options.maxImageSide ?? MAX_IMAGE_SIDE);
    colorAtlas = atlas(colors, THREE.SRGBColorSpace, "crowd:color-atlas", maxSide);
    liftBlacks(colorAtlas.texture);
    normalAtlas = atlas(normals, THREE.NoColorSpace, "crowd:normal-atlas", maxSide);
    const rough = new Float32Array(materials.length * 4);
    materials.forEach((m, i) => rough.set([1, m.roughness, 1, 1], i * 4));
    roughness = new THREE.DataTexture(rough, materials.length, 1, THREE.RGBAFormat, THREE.FloatType);
    roughness.name = "crowd:roughness"; roughness.channel = 2; roughness.needsUpdate = true;
    normalAtlas.texture.channel = 1;
    for (let i = 0; i < meshes.length; i++) {
      const geometry = meshes[i]!.geometry.clone(), oldUV = geometry.getAttribute("uv");
      copies.push(geometry);
      geometry.setAttribute("uv", uv(oldUV, colorAtlas.rects[i]!, colorAtlas.texture.image.width, colorAtlas.texture.image.height));
      geometry.setAttribute("uv1", uv(oldUV, normalAtlas.rects[i]!, normalAtlas.texture.image.width, normalAtlas.texture.image.height, !materials[i]!.normalMap));
      const roughUV = new Float32Array(oldUV.count * 2);
      for (let k = 0; k < oldUV.count; k++) roughUV.set([(i + .5) / materials.length, .5], k * 2);
      geometry.setAttribute("uv2", new THREE.BufferAttribute(roughUV, 2));
      // (a body without colors at its vertices gets white ones: one program for everybody)
      if (!materials[i]!.vertexColors) geometry.setAttribute("color", new THREE.BufferAttribute(new Uint8Array(oldUV.count * 4).fill(255), 4, true));
      geometry.clearGroups();
    }
    merged = mergeGeometries(copies, false);
    if (!merged) throw new Error("Crowd primitive vertex layouts cannot be merged");
    dropWhiteSecondary(merged);
    interleavePrototype(merged);
    merged.computeBoundingBox(); merged.computeBoundingSphere();
    material = new THREE.MeshStandardMaterial({ name: "crowd:compact", map: colorAtlas.texture, normalMap: normalAtlas.texture,
      roughnessMap: roughness, color: materials[0]!.color.clone(), roughness: 1, metalness: 0, side: options.side ?? THREE.DoubleSide,
      alphaTest: options.alphaTest ?? .45, vertexColors: true });
    material.onBeforeCompile = cloth;
    const compact = new THREE.SkinnedMesh(merged, material);
    compact.name = first.name; compact.userData = { ...first.userData, crowdCompact: true, sourcePrimitives: meshes.length };
    compact.position.copy(first.position); compact.quaternion.copy(first.quaternion); compact.scale.copy(first.scale);
    compact.matrix.copy(first.matrix); compact.matrixAutoUpdate = first.matrixAutoUpdate;
    compact.bindMode = first.bindMode; compact.bind(first.skeleton, first.bindMatrix);
    compact.castShadow = first.castShadow; compact.receiveShadow = first.receiveShadow;
    compact.frustumCulled = first.frustumCulled;
    const parent = first.parent!; parent.add(compact);
    for (const mesh of meshes) mesh.removeFromParent();
    const oldGeometry = new Set(meshes.map(mesh => mesh.geometry)), oldMaterial = new Set(materials), oldTextures = new Set<THREE.Texture>();
    for (const m of oldMaterial) for (const value of Object.values(m)) if (value instanceof THREE.Texture) oldTextures.add(value);
    for (const geometry of oldGeometry) geometry.dispose();
    for (const m of oldMaterial) m.dispose();
    const oldImages = new Set<unknown>();
    for (const texture of oldTextures) { oldImages.add(texture.image); texture.dispose(); }
    for (const image of oldImages) if (image && typeof (image as { close?: unknown }).close === "function") (image as ImageBitmap).close();
    for (const skeleton of new Set(meshes.map(mesh => mesh.skeleton))) if (skeleton !== first.skeleton) skeleton.dispose();
    return compact;
  } catch (error) {
    merged?.dispose(); material?.dispose(); colorAtlas?.texture.dispose(); normalAtlas?.texture.dispose(); roughness?.dispose();
    throw error;
  } finally { for (const geometry of copies) geometry.dispose(); }
}
