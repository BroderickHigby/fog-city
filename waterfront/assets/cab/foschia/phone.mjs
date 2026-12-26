// The light Foschia Spider for the small phone race: the packed car's own shape with fewer triangles and
// materials and smaller pictures, one still body (doors shut), wheels and steering wheel that turn.
// Usage: node phone.mjs ../foschia-spider.glb out.glb [triangles]   (needs python3 with Pillow)
import { execFileSync } from 'node:child_process';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

const [, , from, to, most = '60000'] = process.argv;
await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(from), root = doc.getRoot(), buffer = root.listBuffers()[0];
const materials = new Map(root.listMaterials().map(m => [m.getName(), m])), nodes = new Map(root.listNodes().map(n => [n.getName(), n]));

// Twelve materials: small parts take the look of their nearest neighbour.
const SAME = { carbon: 'trim_black', underbody: 'trim_black', caliper: 'trim_black', lamp_red_dark: 'trim_gloss', light_reverse: 'trim_gloss',
  light_stop_centre: 'light_stop_cells', brightwork: 'rim', brake_disc: 'rim', screen: 'trim_gloss', interior_accent: 'interior' };
const TEXTURED = new Set(['paint', 'plate', 'upholstery', 'tyre']);
const still = ['bucket_driver', 'bucket_passenger', 'door_FL', 'door_FR'];

/** The triangles of a node by material: { position, normal, uv, index } in the space of `space`. */
function gather(names, space) {
  const by = new Map();
  for (const name of names) {
    const node = nodes.get(name), at = node.getWorldTranslation(), zero = space.getWorldTranslation();
    // (The four wheels are one wheel with four scales, one-wheel.mjs. Here each is its own again, on the grid of the packed file.)
    const scale = node.getScale(), plain = scale.every(v => v === 1), mirrored = scale[0] * scale[1] * scale[2] < 0;
    const place = plain ? e => e : e => e.map((v, k) => Math.round(v * scale[k] * 2 ** 13) / 2 ** 13);
    const turn = plain ? e => e : e => { const n = e.map((v, k) => v / scale[k]), length = Math.hypot(...n); return n.map(v => v / length); };
    for (const prim of node.getMesh().listPrimitives()) {
      const own = prim.getMaterial().getName(), key = SAME[own] ?? own;
      const part = by.get(key) ?? by.set(key, { position: [], normal: [], uv: [], index: [] }).get(key), base = part.position.length / 3;
      const [p, n, t] = ['POSITION', 'NORMAL', 'TEXCOORD_0'].map(s => prim.getAttribute(s)), e = [];
      for (let i = 0; i < p.getCount(); i++) {
        p.getElement(i, e); part.position.push(...place(e).map((v, k) => v + at[k] - zero[k]));
        n.getElement(i, e); part.normal.push(...turn(e));
        if (t && TEXTURED.has(key)) { t.getElement(i, e); part.uv.push(e[0], e[1]); } else part.uv.push(0, 0);
      }
      const order = prim.getIndices().getArray();
      for (let i = 0; i < order.length; i += 3) part.index.push(base + order[i], base + order[i + (mirrored ? 2 : 1)], base + order[i + (mirrored ? 1 : 2)]);
    }
  }
  return by;
}

const parts = [];
for (const name of ['body', 'steering_wheel', 'wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR'])
  parts.push({ node: nodes.get(name), by: gather(name === 'body' ? ['body', ...still] : [name], nodes.get(name)) });

function simplify(part, error) {
  const position = Float32Array.from(part.position), attributes = new Float32Array(position.length / 3 * 5);
  for (let i = 0; i < position.length / 3; i++) attributes.set([...part.normal.slice(i * 3, i * 3 + 3), ...part.uv.slice(i * 2, i * 2 + 2)], i * 5);
  return MeshoptSimplifier.simplifyWithAttributes(Uint32Array.from(part.index), position, 3, attributes, 5, [.4, .4, .4, 1, 1], null, 0, error, ['ErrorAbsolute'])[0];
}
// One allowed error (metres) for the whole car, so that detail goes where it shows least.
let low = 0, high = .03, result;
for (let i = 0; i < 9; i++) {
  const error = (low + high) / 2;
  const tried = parts.map(({ by }) => new Map([...by].map(([k, p]) => [k, simplify(p, error)])));
  const count = tried.reduce((s, m) => s + [...m.values()].reduce((a, x) => a + x.length / 3, 0), 0);
  if (count > Number(most)) low = error; else { high = error; result = { tried, count, error }; }
}
console.log('triangles', result.count, 'error', (result.error * 1000).toFixed(1), 'mm');

for (const [i, { node, by }] of parts.entries()) {
  const mesh = doc.createMesh(node.getName());
  for (const [key, part] of by) {
    const order = Uint32Array.from(result.tried[i].get(key));
    if (!order.length) continue;
    const [remap, unique] = MeshoptEncoder.reorderMesh(order, true, true);
    const list = (n, source, make) => { const out = make(unique * n); remap.forEach((to, i) => { if (to !== 0xffffffff) for (let k = 0; k < n; k++) out[to * n + k] = source(part, i * n + k); }); return out; };
    const prim = doc.createPrimitive().setMaterial(materials.get(key))
      .setIndices(doc.createAccessor().setType('SCALAR').setBuffer(buffer).setArray(unique < 65536 ? Uint16Array.from(order) : order))
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setBuffer(buffer).setArray(list(3, (p, j) => p.position[j], n => new Float32Array(n))))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setBuffer(buffer).setNormalized(true).setArray(list(3, (p, j) => Math.round(p.normal[j] * 1023) * 32, n => new Int16Array(n))));
    if (TEXTURED.has(key)) prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setBuffer(buffer).setArray(list(2, (p, j) => p.uv[j], n => new Float32Array(n))));
    mesh.addPrimitive(prim);
  }
  node.setMesh(mesh).setScale([1, 1, 1]);
}
for (const name of still) nodes.get(name).dispose();

// The body's shade map stays at 1,024 px. The flakes go; they need a second set of texture coordinates.
materials.get('paint').setNormalTexture(null);
materials.get('upholstery').setOcclusionTexture(null).setMetallicRoughnessTexture(null).setRoughnessFactor(.6).setMetallicFactor(0);
const used = new Set(root.listMeshes().flatMap(m => m.listPrimitives()).filter(p => p.listParents().some(x => x.listParents().some(n => n.propertyType === 'Node'))).map(p => p.getMaterial()));
for (const mesh of root.listMeshes()) if (!mesh.listParents().some(p => p.propertyType === 'Node')) { mesh.listPrimitives().forEach(p => p.dispose()); mesh.dispose(); }
for (const m of root.listMaterials()) if (!used.has(m)) m.dispose();
for (const t of root.listTextures()) {
  if (!t.listParents().some(p => p.propertyType !== 'Root')) { t.dispose(); continue; }
  if (Math.max(...t.getSize()) > 512 && !t.getName().startsWith('foschia_ao')) t.setImage(new Uint8Array(execFileSync('python3', ['-c',
    'import sys,io;from PIL import Image;o=io.BytesIO();Image.open(io.BytesIO(sys.stdin.buffer.read())).convert("RGB").resize((512,512),Image.LANCZOS).save(o,"WEBP",quality=88);sys.stdout.buffer.write(o.getvalue())'], { input: t.getImage() })));
}
for (const a of root.listAccessors()) if (!a.listParents().some(p => p.propertyType !== 'Root')) a.dispose();
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
await io.write(to, doc);
