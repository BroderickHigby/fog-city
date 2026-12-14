// The single paint atlas on a distant car tints the windows and lamps too.
// Keep the mid model's silhouettes and wheels on the grid, without starting
// six full sets of textures. Bake the rigid parts into car space at build time.
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptEncoder } from 'meshoptimizer';
import { Matrix3, Matrix4, Vector3 } from 'three';

export const GRID_FAMILIES = ['sedan', 'compact-hatch', 'short-pickup', 'utility-suv', 'longshore-roadster', 'riptide-spider'];

function batch() {
  return { positions: [], normals: [], colors: [], indices: [] };
}

function append(part, primitive, matrix, trim) {
  const positions = primitive.getAttribute('POSITION'), normals = primitive.getAttribute('NORMAL');
  const colors = primitive.getAttribute('COLOR_0'), material = primitive.getMaterial();
  const base = material.getName() === 'plate' ? [.55, .58, .6] : material.getBaseColorFactor();
  const normal = new Matrix3().getNormalMatrix(matrix);
  const point = new Vector3(), a = [];
  const offset = part.positions.length / 3;
  for (let v = 0; v < positions.getCount(); v++) {
    point.fromArray(positions.getElement(v, a)).applyMatrix4(matrix);
    for (const n of point) {
      if (!(Math.abs(n) <= 4)) throw Error('Grid car outside position range');
      part.positions.push(Math.round(n * 32767 / 4));
    }
    point.fromArray(normals.getElement(v, a)).applyNormalMatrix(normal);
    for (const n of point) part.normals.push(Math.round(n * 127));
    if (trim) {
      const rgb = colors?.getElement(v, a);
      for (let k = 0; k < 3; k++) part.colors.push(Math.round(255 * base[k] * (rgb?.[k] ?? 1)));
      part.colors.push(255);
    }
  }
  const indices = primitive.getIndices();
  if (matrix.determinant() < 0) throw Error('Unexpected mirrored grid car');
  for (const i of indices.getArray()) part.indices.push(offset + i);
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

  for (const id of GRID_FAMILIES) {
    const model = await io.read(join(source, 'models/waterfront-fleet', id + '.glb'));
    const car = doc.createNode(id).setExtras({authored: true});
    scene.addChild(car);
    const parts = { paint: batch(), fleet_glass: batch(), rear_lens: batch(), trim: batch() };
    model.getRoot().listScenes()[0].traverse(node => {
      const matrix = new Matrix4().fromArray(node.getWorldMatrix());
      for (const p of node.getMesh()?.listPrimitives() ?? []) {
        const name = p.getMaterial().getName();
        const part = name === 'light_taillight' ? parts.rear_lens : parts[name] ?? parts.trim;
        append(part, p, matrix, part === parts.trim);
      }
    });
    for (const [name, part] of Object.entries(parts)) {
      if (!part.indices.length || part.positions.length / 3 > 65535) throw Error('Invalid grid car ' + id);
      const material = doc.createMaterial(name).setMetallicFactor(.28).setRoughnessFactor(.38).setDoubleSided(true);
      const primitive = doc.createPrimitive().setMaterial(material)
        .setAttribute('POSITION', attribute(new Int16Array(part.positions)))
        .setAttribute('NORMAL', attribute(new Int8Array(part.normals)))
        .setIndices(doc.createAccessor().setBuffer(buffer).setType('SCALAR').setArray(new Uint16Array(part.indices)));
      if (name === 'trim') primitive.setAttribute('COLOR_0', attribute(new Uint8Array(part.colors), 'VEC4'));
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
