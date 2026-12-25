// The still driver of the light Foschia Spider (phone.mjs) for the small phone race: the game's own driver,
// seated and with his hands on the wheel, baked into the car's frame. No skeleton. The head is a node of its
// own ("driver_head", pivot at the neck). The feet and lower legs are left out: the cabin hides them.
// The full game shows one too, until the driver who moves is in (../foschia-driver.glb, seated as in vehicle.js SPORTS_RIDES:
// `... foschia-driver.glb 3500 1.45 384`).
// Usage: node phone-driver.mjs http://127.0.0.1:5173 out.glb [triangles] [headTop] [picture side, pixels]   (needs `pnpm dev` and python3 with Pillow)
import { execFileSync } from 'node:child_process';
import { chromium } from '@playwright/test';
import { Document, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

const [, , origin, to, most = '5900', headTop, side = '512'] = process.argv;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const page = await browser.newPage();
await page.route('**/driver-bake.html', (route) => route.fulfill({ contentType: 'text/html', body: '<html></html>' }));
await page.goto(origin + '/driver-bake.html');
const baked = await page.evaluate(async (headTop) => {
  const { createGltfLoader } = await import('/src/render/gltf-loader.ts');
  const { createOccupants } = await import('/waterfront/occupants/index.js');
  const car = (await createGltfLoader().loadAsync('/waterfront/assets/cab/foschia-spider.glb')).scene;
  const occupants = createOccupants({ assetRoot: '/', cabin: car.getObjectByName('cab').userData.cabin, headTop });
  if (!(await occupants.ready)) throw Error('no driver');
  occupants.group.updateMatrixWorld(true);
  let mesh = null;
  occupants.group.traverse((o) => { if (o.isSkinnedMesh) mesh = o; });
  mesh.skeleton.update();
  const at = (name) => mesh.geometry.getAttribute(name), vector = () => mesh.position.clone();
  const bones = mesh.skeleton.bones, position = [], normal = [], uv = [], bone = [];
  const posed = (i, v) => mesh.applyBoneTransform(i, v).applyMatrix4(mesh.matrixWorld);
  for (let i = 0; i < at('position').count; i++) {
    const p = vector().fromBufferAttribute(at('position'), i), q = vector().fromBufferAttribute(at('normal'), i).multiplyScalar(.01).add(p);
    posed(i, p); posed(i, q).sub(p).normalize();
    position.push(p.x, p.y, p.z); normal.push(q.x, q.y, q.z); uv.push(at('uv').getX(i), at('uv').getY(i));
    let best = 0;
    for (let k = 1; k < 4; k++) if (at('skinWeight').getComponent(i, k) > at('skinWeight').getComponent(i, best)) best = k;
    bone.push(at('skinIndex').getComponent(i, best));
  }
  const inHead = (b) => { for (; b; b = b.parent) if (/Head$/.test(b.name)) return true; return false; };
  const { map } = mesh.material, { data, width, height } = map.image;
  let picture = '';
  for (let i = 0; i < data.length; i += 32768) picture += String.fromCharCode(...data.subarray(i, i + 32768));
  return { position, normal, uv, bone, index: [...mesh.geometry.index.array], cut: mesh.material.alphaTest, width, height, picture: btoa(picture),
    neck: bones.find((b) => /Neck$/.test(b.name)).getWorldPosition(vector()).toArray(),
    kind: bones.map((b) => (/Calf|Foot|Toe/.test(b.name) ? 'hidden' : inHead(b) ? 'head' : 'body')) };
}, headTop ? Number(headTop) : undefined);
await browser.close();

await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const position = Float32Array.from(baked.position), attributes = new Float32Array(baked.bone.length * 5);
for (let i = 0; i < baked.bone.length; i++) attributes.set([...baked.normal.slice(i * 3, i * 3 + 3), ...baked.uv.slice(i * 2, i * 2 + 2)], i * 5);
const lists = { driver: [], driver_head: [] };
for (let i = 0; i < baked.index.length; i += 3) {
  const corners = baked.index.slice(i, i + 3), kinds = corners.map((v) => baked.kind[baked.bone[v]]);
  if (kinds.every((k) => k === 'hidden')) continue;
  if (kinds.includes('head')) lists.driver_head.push(...corners);
  if (!kinds.every((k) => k === 'head')) lists.driver.push(...corners); // (the neck's edge is in both, so a turned head leaves no gap)
}
const simplify = (list, error) => MeshoptSimplifier.simplifyWithAttributes(Uint32Array.from(list), position, 3, attributes, 5, [.3, .3, .3, 1, 1], null, 0, error, ['ErrorAbsolute'])[0];
let low = 0, high = .03, made;
for (let i = 0; i < 10; i++) {
  const error = (low + high) / 2, tried = Object.fromEntries(Object.entries(lists).map(([k, l]) => [k, simplify(l, error)]));
  const count = Object.values(tried).reduce((s, l) => s + l.length / 3, 0);
  if (count > Number(most)) low = error; else { high = error; made = { tried, count, error }; }
}
console.log('triangles', made?.count, 'error', (made?.error * 1000).toFixed(1), 'mm');

const doc = new Document(), buffer = doc.createBuffer(), scene = doc.createScene();
doc.createExtension(KHRMeshQuantization).setRequired(true);
doc.createExtension(EXTTextureWebP).setRequired(true);
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
const picture = execFileSync('python3', ['-c', `import sys,io;from PIL import Image;o=io.BytesIO()
Image.frombytes("RGBA",(${baked.width},${baked.height}),sys.stdin.buffer.read()).resize((${Number(side)},${Number(side)}),Image.LANCZOS).save(o,"WEBP",quality=88);sys.stdout.buffer.write(o.getvalue())`],
{ input: Buffer.from(baked.picture, 'base64'), maxBuffer: 1 << 26 });
const material = doc.createMaterial('driver').setRoughnessFactor(.85).setMetallicFactor(0).setDoubleSided(true).setAlphaMode('MASK').setAlphaCutoff(baked.cut)
  .setBaseColorTexture(doc.createTexture('driver').setMimeType('image/webp').setImage(new Uint8Array(picture)));
for (const [name, order] of Object.entries(made.tried)) {
  const [remap, unique] = MeshoptEncoder.reorderMesh(order, true, true), zero = name === 'driver_head' ? baked.neck : [0, 0, 0];
  const fill = (n, out, value) => { remap.forEach((at, i) => { if (at !== 0xffffffff) for (let k = 0; k < n; k++) out[at * n + k] = value(i, k); }); return out; };
  const add = (type, array, normalized = false) => doc.createAccessor().setType(type).setBuffer(buffer).setNormalized(normalized).setArray(array);
  scene.addChild(doc.createNode(name).setTranslation(zero).setMesh(doc.createMesh(name).addPrimitive(doc.createPrimitive().setMaterial(material)
    .setIndices(add('SCALAR', Uint16Array.from(order)))
    .setAttribute('POSITION', add('VEC3', fill(3, new Float32Array(unique * 3), (i, k) => position[i * 3 + k] - zero[k])))
    .setAttribute('NORMAL', add('VEC3', fill(3, new Int16Array(unique * 3), (i, k) => Math.round(baked.normal[i * 3 + k] * 1023) * 32), true))
    .setAttribute('TEXCOORD_0', add('VEC2', fill(2, new Float32Array(unique * 2), (i, k) => baked.uv[i * 2 + k]))))));
}
await new NodeIO().registerExtensions([KHRMeshQuantization, EXTTextureWebP, EXTMeshoptCompression]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder }).write(to, doc);
