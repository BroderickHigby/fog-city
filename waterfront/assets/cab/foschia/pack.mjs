// The last step of the Foschia Spider: build_foschia.py's raw GLB to the one the game loads
// (meshopt geometry; the pictures are WebP already). Usage: node pack.mjs raw.glb out.glb
import { writeFile } from 'node:fs/promises';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRMaterialsEmissiveStrength, KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { exactFilters } from '../../../load-time/exact-filters.mjs';
import { oneWheel } from './one-wheel.mjs';
import { finishCarbon } from './carbon.mjs';

const [, , from, to] = process.argv;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(from), root = doc.getRoot();

// The reversing lamps ship dark; the game turns them up (taxi-lighting). Blender drops a lamp of strength 0.
const strength = doc.createExtension(KHRMaterialsEmissiveStrength);
const reverse = root.listMaterials().find(m => m.getName() === 'light_reverse');
reverse.setEmissiveFactor([1, .88, .74]).setExtension('KHR_materials_emissive_strength', strength.createEmissiveStrength().setEmissiveStrength(0));

// Its paint map holds soft shade only, no livery: the garage's colors go under it (progress/apply-loadout.js).
root.listMaterials().find(m => m.getName() === 'paint').setExtras({ ownPaint: true });

// Vertices: positions on a 0.12 mm grid, 10-bit normals and texture coordinates to an eighth of a pixel, so that
// they compress; the triangles in the order the vertex cache likes.
const seen = new Set();
for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
  // (front and rear wheels share some triangle lists, though not their vertices: each gets its own)
  const indices = prim.getIndices().clone(), order = Uint32Array.from(indices.getArray());
  prim.setIndices(indices);
  const [remap, unique] = MeshoptEncoder.reorderMesh(order, true, true);
  indices.setArray(unique < 65536 ? Uint16Array.from(order) : order);
  for (const name of prim.listSemantics()) {
    // (UV1 carries the paint's flakes and the carbon's weave; no other material reads it)
    if (name === 'TEXCOORD_1' && !['paint', 'carbon'].includes(prim.getMaterial().getName())) { prim.setAttribute(name, null); continue; }
    const a = prim.getAttribute(name), n = a.getElementSize(), old = a.getArray();
    if (seen.has(a)) throw Error('A vertex list is used twice: ' + name);
    seen.add(a);
    const step = name === 'POSITION' ? 2 ** -13 : 2 ** -14;
    const out = name === 'NORMAL' ? new Int16Array(unique * n) : new Float32Array(unique * n);
    for (let i = 0; i < remap.length; i++) if (remap[i] !== 0xffffffff) for (let k = 0; k < n; k++) {
      const v = old[i * n + k];
      out[remap[i] * n + k] = name === 'NORMAL' ? Math.round(Math.round(v * 1023) / 1023 * 32767) : Math.round(v / step) * step;
    }
    a.setArray(out);
    if (name === 'NORMAL') a.setNormalized(true);
  }
}
doc.createExtension(KHRMeshQuantization).setRequired(true);
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
for (const a of root.listAccessors()) if (!a.listParents().some(p => p.propertyType !== 'Root')) a.dispose();
// Stored smaller for the start of the game: the same positions and texture coordinates behind meshopt's filters,
// and the normals as 12-bit octahedral vectors, at most 0.06 degrees off (1.77 to 1.44 MB gzip on 2026-12-24).
const packed = await exactFilters(Buffer.from(await io.writeBinary(doc)), { normalBits: 12 });
// And one wheel for all four (1.33 to 1.03 MB with Brotli).
const { glb, why } = await oneWheel(packed);
if (why) console.warn('The car keeps four wheels in its file: ' + why);
await writeFile(to, await finishCarbon(glb));
