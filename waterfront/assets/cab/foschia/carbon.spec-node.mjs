// The body and both doors in the packed player model, in the car's metre frame.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { MeshoptDecoder } from 'meshoptimizer';
import { numbers } from './one-wheel.mjs';

await MeshoptDecoder.ready;
const bytes = await readFile(new URL('../foschia-spider.glb', import.meta.url));
const end = 20 + bytes.readUInt32LE(12);
const file = { doc: JSON.parse(bytes.subarray(20, end)), bin: bytes.subarray(end + 8) };
const { materials, meshes, nodes } = file.doc;

function vertices(nodeName) {
  const node = nodes.find(n => n.name === nodeName);
  const primitive = meshes[node.mesh].primitives.find(p => materials[p.material].name === 'carbon');
  const channel = materials[primitive.material].pbrMetallicRoughness.baseColorTexture.texCoord ?? 0;
  const uv = numbers(file, primitive.attributes['TEXCOORD_' + channel]);
  const normals = numbers(file, primitive.attributes.NORMAL);
  const tints = primitive.attributes.COLOR_0 === undefined ? null : numbers(file, primitive.attributes.COLOR_0);
  return numbers(file, primitive.attributes.POSITION).map((p, i) => {
    const [x, y, z] = p.map((v, k) => v + (node.translation?.[k] ?? 0));
    return { x, y, z, n: normals[i], uv: uv[i], tint: tints?.[i] ?? [1, 1, 1] };
  });
}

test('the existing weave covers the front mouth and both exposed wheel-arch bands', () => {
  const body = vertices('body');
  const nose = body.filter(p => p.z < -2.20 && p.y > .22 && Math.abs(p.x) < .53);
  assert.ok(nose.length > 50, 'carbon across the front mouth above the splitter');
  for (const p of nose) {
    assert.ok(Math.abs(p.uv[0] - 8 * p.x) < .002);
    assert.ok(Math.abs(p.uv[1] - (1 - 8 * (p.y + p.z))) < .002);
  }
  for (const side of [-1, 1]) {
    const arch = body.filter(p => p.x * side > .80 && Math.abs(p.z + 1.33) < .16 && p.y > .64);
    assert.ok(arch.length >= 4, 'front arch at the top of the wheel on side ' + side);
  }
});

test('the mobile door and fixed skirt share a continuous weave and the rocker reflects along its length', () => {
  const body = vertices('body');
  for (const [name, side] of [['door_FL', -1], ['door_FR', 1]]) {
    const door = vertices(name);
    const mirror = door.filter(p => p.y > .8);
    assert.ok(mirror.length > 0 && mirror.every(p => p.tint.every(c => c === 1)), 'mirror cap retains its stock finish');
    assert.ok(door.some(p => p.x * side > .94 && p.y > .6 && p.y < .67), 'woven insert ahead of the door');
    const rocker = door.filter(p => p.x * side > .89 && p.y < .44 && Math.abs(p.z) < .4);
    const sill = body.filter(p => p.x * side > .89 && p.y < .18 && Math.abs(p.z) < .4);
    assert.ok(rocker.length > 20 && sill.length > 20);
    for (const p of [...rocker, ...sill]) {
      assert.ok(Math.max(...p.tint) < .8 && Math.max(...p.tint) - Math.min(...p.tint) < .07, 'neutral charcoal');
      assert.ok(Math.abs(p.uv[0] - 8 * p.z) < .002);
      assert.ok(Math.abs(p.uv[1] - (1 - 8 * (p.y - Math.abs(p.x)))) < .002);
    }
    // From front to rear the rolled lip looks up, and the door above it leans out.
    for (const [front, rear] of [[-.45,-.20],[-.20,.10],[.10,.40]]) {
      const section = rocker.filter(p => p.z >= front && p.z < rear);
      assert.ok(section.some(p => p.y - .045*p.z < .20 && p.n[1] > .50 && Math.abs(p.n[2]) < .02));
      assert.ok(section.some(p => p.y - .045*p.z > .26 && p.n[1] < -.17 && Math.abs(p.n[2]) < .02));
    }
  }
});
