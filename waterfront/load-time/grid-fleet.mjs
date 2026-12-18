// The single paint atlas on a distant car tints the windows and lamps too.
// Keep the mid model's silhouettes and wheels on the grid, without starting
// six full sets of textures. Bake the rigid parts into car space at build time.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptEncoder } from 'meshoptimizer';
import { Matrix3, Matrix4, Vector3 } from 'three';

export const GRID_FAMILIES = ['sedan', 'compact-hatch', 'short-pickup', 'utility-suv', 'longshore-roadster', 'riptide-spider'];

// The starters' number plates (2026-12-14: at Go the rival beside the taxi showed a plain grey plate until
// its full model arrived). grid-plates/plates.webp is one small sheet of the plates the full models carry,
// cut from their own textures by grid-plates/make.py; plates.json says where each plate lies in its
// family's texture (`from`) and on the sheet (`to`), and where the sheet is plain white (`white`).
// The trim part draws with the sheet: a plate's corners point at its plate, every other corner at the
// white spot, so the trim keeps its vertex colours and a starter costs no extra draw.
const PLATES_DIR = fileURLToPath(new URL('./grid-plates/', import.meta.url));
/** How far outside a plate's box a corner may lie (texture coordinates: 2 texels of a 1024 px picture). */
const PLATE_SLACK = 2 / 1024;

/** The plate box holding all of a triangle's corners, or null (pure). `uvs`: three [u, v]. */
export function plateOf(uvs, plates, slack = PLATE_SLACK) {
  for (const plate of plates) {
    const [u0, v0, u1, v1] = plate.from;
    if (uvs.every(([u, v]) => u >= u0 - slack && u <= u1 + slack && v >= v0 - slack && v <= v1 + slack)) return plate;
  }
  return null;
}
/** A corner moved from its plate's box in the family texture to the plate's place on the sheet (pure). */
export function toSheet([u, v], { from, to }) {
  const clamp = (n) => Math.min(1, Math.max(0, n));
  return [to[0] + clamp((u - from[0]) / (from[2] - from[0])) * (to[2] - to[0]), to[1] + clamp((v - from[1]) / (from[3] - from[1])) * (to[3] - to[1])];
}

function batch() {
  return { positions: [], normals: [], colors: [], uvs: [], indices: [], plates: 0 };
}

/**
 * Bake a primitive into `part`. In the trim (`trim`: { white: [u, v] }, else null) each corner also gets a
 * colour and a place on the plate sheet; `plates` are the plate boxes of this primitive's texture, or null.
 */
function append(part, primitive, matrix, trim, plates = null) {
  const positions = primitive.getAttribute('POSITION'), normals = primitive.getAttribute('NORMAL');
  const colors = primitive.getAttribute('COLOR_0'), material = primitive.getMaterial();
  const uv = plates && primitive.getAttribute('TEXCOORD_0');
  const paint = material.getName() === 'paint';
  const base = material.getBaseColorFactor();
  const normal = new Matrix3().getNormalMatrix(matrix);
  const point = new Vector3(), a = [];
  const vertex = (v, sheet) => {
    point.fromArray(positions.getElement(v, a)).applyMatrix4(matrix);
    for (const n of point) {
      if (!(Math.abs(n) <= 4)) throw Error('Grid car outside position range');
      part.positions.push(Math.round(n * 32767 / 4));
    }
    point.fromArray(normals.getElement(v, a)).applyNormalMatrix(normal);
    for (const n of point) part.normals.push(Math.round(n * 127));
    if (trim || paint) {
      // The race sets the paint colour at runtime. Keep the model's roof
      // shading as a multiplier and use white for unshaded body panels.
      const rgb = colors?.getElement(v, a);
      for (let k = 0; k < 3; k++) {
        const factor = paint ? 1 : base[k];
        part.colors.push(sheet ? 255 : Math.round(255 * factor * (rgb?.[k] ?? 1)));
      }
      part.colors.push(255);
    }
    if (trim) for (const n of sheet ?? trim.white) part.uvs.push(Math.round(n * 65535));
    return part.positions.length / 3 - 1;
  };
  if (matrix.determinant() < 0) throw Error('Unexpected mirrored grid car');
  // Every corner in the primitive's own order (that order compresses well), then the plates' own corners.
  const first = part.positions.length / 3, indices = primitive.getIndices().getArray(), shown = [];
  for (let v = 0; v < positions.getCount(); v++) vertex(v, null);
  for (let i = 0; i < indices.length; i += 3) {
    const corners = [indices[i], indices[i + 1], indices[i + 2]];
    const uvs = uv ? corners.map(v => uv.getElement(v, []).slice(0, 2)) : null;
    const plate = uvs && plateOf(uvs, plates);
    if (plate) shown.push([corners, uvs, plate]);
    else for (const v of corners) part.indices.push(first + v);
  }
  // (a plate's corners are its own: the body round it keeps the white spot)
  for (const [corners, uvs, plate] of shown) {
    corners.forEach((v, k) => part.indices.push(vertex(v, toSheet(uvs[k], plate))));
    part.plates++;
  }
}

export async function gridFleetBytes(source) {
  await MeshoptEncoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder': MeshoptEncoder});
  const doc = new Document(), scene = doc.createScene(), buffer = doc.createBuffer();
  doc.createExtension(KHRMeshQuantization).setRequired(true);
  doc.createExtension(EXTMeshoptCompression).setRequired(true)
    .setEncoderOptions({method: EXTMeshoptCompression.EncoderMethod.QUANTIZE});
  const attribute = (values, type = 'VEC3') =>
    doc.createAccessor().setBuffer(buffer).setArray(values).setType(type).setNormalized(true);

  const plateTable = JSON.parse(await readFile(join(PLATES_DIR, 'plates.json'), 'utf8'));
  doc.createExtension(EXTTextureWebP).setRequired(true);
  const sheet = doc.createTexture('grid-plates').setMimeType('image/webp').setImage(new Uint8Array(await readFile(join(PLATES_DIR, 'plates.webp'))));

  for (const id of GRID_FAMILIES) {
    const model = await io.read(join(source, 'models/waterfront-fleet', id + '.glb'));
    const car = doc.createNode(id).setExtras({authored: true});
    scene.addChild(car);
    const parts = { paint: batch(), fleet_glass: batch(), rear_lens: batch(), trim: batch() };
    // The plates lie in the plate material's picture (the sports cars) or in the body's (the family cars).
    const materials = model.getRoot().listMaterials();
    const plateTexture = (materials.find(m => m.getName() === 'plate') ?? materials.find(m => m.getName() === 'paint'))?.getBaseColorTexture();
    const plates = plateTable.plates[id];
    if (!plates?.length || !plateTexture) throw Error('No number plate for grid car ' + id);
    model.getRoot().listScenes()[0].traverse(node => {
      const matrix = new Matrix4().fromArray(node.getWorldMatrix());
      for (const p of node.getMesh()?.listPrimitives() ?? []) {
        const name = p.getMaterial().getName();
        const part = name === 'light_taillight' ? parts.rear_lens : name === 'plate' ? parts.trim : parts[name] ?? parts.trim;
        const trim = part === parts.trim ? plateTable : null;
        append(part, p, matrix, trim, trim && p.getMaterial().getBaseColorTexture() === plateTexture ? plates : null);
      }
    });
    // (two triangles a plate: a car whose plate faces were not found would keep the grey plate unnoticed)
    if (parts.trim.plates !== 2 * plates.length) throw Error('Grid car ' + id + ' shows ' + parts.trim.plates + ' plate triangles for ' + plates.length + ' plates');
    for (const [name, part] of Object.entries(parts)) {
      if (!part.indices.length || part.positions.length / 3 > 65535) throw Error('Invalid grid car ' + id + ' (' + name + ')');
      const material = doc.createMaterial(name).setMetallicFactor(.28).setRoughnessFactor(.38).setDoubleSided(true);
      const primitive = doc.createPrimitive().setMaterial(material)
        .setAttribute('POSITION', attribute(new Int16Array(part.positions)))
        .setAttribute('NORMAL', attribute(new Int8Array(part.normals)))
        .setIndices(doc.createAccessor().setBuffer(buffer).setType('SCALAR').setArray(new Uint16Array(part.indices)));
      // Use one paint shader across all six cars, including the single-colour models.
      if (part.colors.length) primitive.setAttribute('COLOR_0', attribute(new Uint8Array(part.colors), 'VEC4'));
      if (name === 'trim') {
        primitive.setAttribute('TEXCOORD_0', attribute(new Uint16Array(part.uvs), 'VEC2'));
        material.setBaseColorTexture(sheet);
      }
      if (name === 'fleet_glass') material.setBaseColorFactor([.045, .066, .084, .76])
        .setAlphaMode('BLEND').setMetallicFactor(.12).setRoughnessFactor(.075);
      if (name === 'rear_lens') material.setBaseColorFactor([.4, .006, .003, 1])
        .setRoughnessFactor(.16).setEmissiveFactor([.48, .004, .002]);
      car.addChild(doc.createNode().setScale([4, 4, 4]).setMesh(doc.createMesh().addPrimitive(primitive)));
    }
  }
  return io.writeBinary(doc);
}

export async function writeGridFleet(source, assetsDir) {
  const bytes = await gridFleetBytes(source);
  const file = 'grid-fleet-' + createHash('sha256').update(bytes).digest('hex').slice(0, 8) + '.glb';
  await writeFile(join(assetsDir, file), bytes);
  return { file, families: GRID_FAMILIES };
}
