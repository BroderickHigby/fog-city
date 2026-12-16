// The promenade's animals as the web game's view makes them to draw (waterfront/promenade/view.js):
// the walking dog (waterfront/assets/walking-dog.glb) and the pigeon (public/models/pigeon.glb),
// each merged into one vertex-coloured shape by the view's own `flatten`, whose lines are read out
// of view.js and run here with three, as the page runs them. The view's finish for each (its
// MeshStandardMaterial's roughness), the dog's flatten call (its keys and the coat's material
// prefix) and the dog's root extras (strideM, coatTints) are read from the game's files too.
// export-scene.mjs exportAnimals writes them for the app.
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const VIEW_FILE = 'waterfront/promenade/view.js';
export const DOG_FILE = 'waterfront/assets/walking-dog.glb';
export const PIGEON_FILE = 'public/models/pigeon.glb';
const root = new URL('../../', import.meta.url);

/** view.js's text. */
export const viewText = () => readFileSync(new URL(VIEW_FILE, root), 'utf8');

/** view.js's `flatten` (from `function flatten(` to the line that closes it), as text. */
export function flattenSource(text = viewText()) {
  const start = text.indexOf('function flatten(');
  const end = start < 0 ? -1 : text.indexOf('\n}\n', start);
  if (start < 0 || end < 0) throw new Error(`${VIEW_FILE} has no function flatten now`);
  return text.slice(start, end + 2);
}

/**
 * What view.js does with the two models, read from its lines: the dog's flatten call (how many
 * keys, the coat's prefix), its material without a coat texture, its stride and coat tints when
 * the file has none, and the pigeon's material.
 */
export function viewAnimalLines(text = viewText()) {
  const read = (re, what) => {
    const m = re.exec(text);
    if (!m) throw new Error(`${VIEW_FILE} no longer has ${what}`);
    return m;
  };
  const call = read(/const geo=flatten\(dogGlb\.scene,(\d+),\{tintPrefix:'([^']+)',uv:!!coat\}\);/, "the dog's flatten call");
  const dog = read(/:\{vertexColors:true,roughness:([\d.]+)\}\);\n\s*dogMaterial\.onBeforeCompile=/, "the dog's material without a coat texture");
  const pigeon = read(/pigeons=new T\.InstancedMesh\(flatten\(pigeonGlb\.scene\),new T\.MeshStandardMaterial\(\{vertexColors:true,roughness:([\d.]+)\}\),flock\.length\);/, "the pigeons' mesh");
  const stride = read(/dogStride=dogRoot\?\.userData\.strideM\?\?([\d.]+);/, "the dog's stride");
  const tints = read(/String\(dogRoot\?\.userData\.coatTints\?\?'([0-9a-f,]+)'\)/, "the dog's coat tints");
  read(/vColor\.xyz=color\.xyz\*mix\(vec3\(1\.\),instanceColor\.xyz,tint\);/, "the coat's tint in the dog's shader");
  return {
    keys: Number(call[1]), tintPrefix: call[2], dogRoughness: Number(dog[1]), pigeonRoughness: Number(pigeon[1]),
    strideM: Number(stride[1]), coatTints: tints[1],
  };
}

async function loadGLB(path) {
  const bytes = readFileSync(new URL(path, root));
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  return new Promise((ok, no) => new GLTFLoader().parse(buffer, '', ok, no));
}

/**
 * The game's two animal shapes, made as its view makes them: `dog` and `pigeon`, each a merged
 * BufferGeometry (positions, normals, colours as the models' material colours, the dog's coat
 * mask `tint`, and position morph targets: the dog's trot keys, the pigeon's peck), its finish,
 * and the dog's stride and coat tints (sRGB hex).
 */
export async function gameAnimals() {
  const text = viewText(), lines = viewAnimalLines(text);
  const flatten = new Function('T', 'mergeGeometries', `${flattenSource(text)}\nreturn flatten;`)(T, mergeGeometries);
  const [dogGlb, pigeonGlb] = await Promise.all([loadGLB(DOG_FILE), loadGLB(PIGEON_FILE)]);
  // (view.js: a textured dog brings coat maps; the flat file has none and keeps the plain look)
  let coat = null;
  dogGlb.scene.traverse((o) => { if (o.isMesh && o.material.map && o.material.name.startsWith(lines.tintPrefix)) coat = o.material; });
  if (coat) throw new Error(`${DOG_FILE} has coat textures now: the view's textured dog is not carried`);
  const dogRoot = dogGlb.scene.getObjectByName('dog');
  const dog = flatten(dogGlb.scene, lines.keys, { tintPrefix: lines.tintPrefix, uv: false });
  const pigeon = flatten(pigeonGlb.scene);
  return {
    lines,
    dog: {
      geometry: dog, keys: lines.keys, roughness: lines.dogRoughness,
      strideM: dogRoot?.userData.strideM ?? lines.strideM,
      coatTints: String(dogRoot?.userData.coatTints ?? lines.coatTints).split(','),
    },
    pigeon: { geometry: pigeon, keys: pigeon.morphAttributes.position?.length ?? 0, roughness: lines.pigeonRoughness },
  };
}
