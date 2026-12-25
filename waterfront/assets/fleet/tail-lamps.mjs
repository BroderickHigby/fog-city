// node waterfront/assets/fleet/tail-lamps.mjs
// Run it after window-frames.mjs and before distance-bodies.mjs. It writes shapes only, so it needs no ImageMagick.
//
// restyle.mjs took the red lenses out of the tail lamps and laid a flat black strip with thin red lines over each.
// The body curves away there, so the strip stood in front of an open hole. Here every car gets the original lens
// back, in the pose of its new body, and the strips go.
// A second run changes nothing.
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptSimplifier } from 'meshoptimizer';
import * as T from 'three';
import specs from '../../../src/render/vehicle-models.json' with { type: 'json' };
import { electric, form, original, profiles } from './pose.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const folder = 'public/models/waterfront-fleet/';
/** Each family, the original body whose lens fits it, and whether it has a near file. The rack van's own lens was cut too coarse. */
export const LENSES = {
  sedan: ['sedan', true], 'compact-hatch': ['compact-hatch', true], 'utility-suv': ['utility-suv', true],
  'short-pickup': ['short-pickup', true], 'cargo-van': ['cargo-van', true], 'cargo-van-rack': ['cargo-van', true],
  'surf-wagon': ['utility-suv', false], 'service-van': ['cargo-van', false],
  'bay-fastback': ['sedan', false], 'bay-crossover': ['utility-suv', false],
};
/** The surf wagon carries boards too: a coarser lens keeps it under 7,000 triangles (how far it may leave its shape, metres). */
const COARSE = { 'surf-wagon': 0.004 };
/** A strip of the old lamps lies behind this z and within this height of the lamp's middle (metres). */
const BEHIND = 1.7, REACH = 0.2;

const lamp = (doc, name) => doc.getRoot().listNodes().find((n) => n.getName() === name).getMesh().listPrimitives()[0];

/** The faces of a primitive in groups that share no corner. */
export function pieces(indices) {
  const up = new Map(), top = (k) => { while (up.has(k) && up.get(k) !== k) k = up.get(k); return k; };
  for (const i of indices) if (!up.has(i)) up.set(i, i);
  for (let i = 0; i < indices.length; i += 3) for (const j of [1, 2]) up.set(top(indices[i + j]), top(indices[i]));
  const groups = new Map();
  for (let i = 0; i < indices.length; i += 3) {
    const name = top(indices[i]);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(indices[i], indices[i + 1], indices[i + 2]);
  }
  return [...groups.values()];
}

/** True for a strip of the restyled tail lamp: all of it at the back and near the lamp's height. */
export const isStrip = (piece, at, height) => piece.every((i) => {
  const [, y, z] = at(i);
  return z > BEHIND && Math.abs(y - height) < REACH;
});

function posedLens(prim, pose, slack) {
  const from = prim.getAttribute('POSITION'), index = prim.getIndices().getArray();
  const position = new Float32Array(from.getCount() * 3), normal = new Float32Array(position.length);
  const turn = new T.Matrix4(), flat = new T.Matrix3(), e = 0.0001;
  for (let i = 0; i < from.getCount(); i++) {
    const [x, y, z] = from.getElement(i, []), p = pose(x, y, z);
    turn.makeBasis(pose(x + e, y, z).sub(p), pose(x, y + e, z).sub(p), pose(x, y, z + e).sub(p));
    p.toArray(position, i * 3);
    new T.Vector3().fromArray(prim.getAttribute('NORMAL').getElement(i, []))
      .applyNormalMatrix(flat.getNormalMatrix(turn)).toArray(normal, i * 3);
  }
  if (!slack) return { position, normal, index: new Uint16Array(index) };
  const [slim] = MeshoptSimplifier.simplify(new Uint32Array(index), position, 3, 0, slack, ['ErrorAbsolute', 'LockBorder']);
  return { position, normal, index: new Uint16Array(slim) };
}

function write(doc, prim, data) {
  const buffer = doc.getRoot().listBuffers()[0];
  for (const [name, type, array] of [['POSITION', 'VEC3', data.position], ['NORMAL', 'VEC3', data.normal]]) {
    prim.getAttribute(name).dispose();
    prim.setAttribute(name, doc.createAccessor().setType(type).setArray(array).setBuffer(buffer));
  }
  prim.getIndices().dispose();
  prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(data.index).setBuffer(buffer));
}

/** Keep only these corners' faces, and only the corners they use. */
function keepFaces(prim, keep) {
  const seen = new Map();
  const index = Uint16Array.from(keep, (i) => { if (!seen.has(i)) seen.set(i, seen.size); return seen.get(i); });
  for (const attribute of prim.listAttributes()) {
    const old = attribute.getArray(), size = attribute.getElementSize(), packed = new old.constructor(size * seen.size);
    for (const [from, to] of seen) packed.set(old.subarray(from * size, from * size + size), to * size);
    attribute.setArray(packed);
  }
  prim.getIndices().setArray(index);
}

async function main() {
  await MeshoptSimplifier.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  for (const [id, [donor, near]] of Object.entries(LENSES)) {
    const profile = { ...profiles[donor], ...electric[id] };
    const pose = form(profile, id === 'cargo-van-rack' ? 1.89 : specs.find((m) => m.id === donor).heightM);
    for (const suffix of near ? ['', '.lod0'] : ['']) {
      const path = folder + id + suffix + '.glb';
      const bytes = execFileSync('git', ['show', `${original}:${folder}${donor}${suffix}.glb`], { cwd: root, maxBuffer: 8 * 1024 * 1024 });
      const source = await io.readBinary(bytes);
      const doc = await io.readBinary(await readFile(root + path));
      const trim = lamp(doc, 'body_lamp_cover'), at = (i) => trim.getAttribute('POSITION').getElement(i, []);
      const height = pose(profile.width * 0.9, profile.tail, 2.1).y;
      const all = pieces(trim.getIndices().getArray()), keep = all.filter((p) => !isStrip(p, at, height));
      if (keep.length < all.length) keepFaces(trim, keep.flat());
      write(doc, lamp(doc, 'body_light_taillight'), posedLens(lamp(source, 'body_light_taillight'), pose, COARSE[id]));
      keepFaces(lamp(doc, 'body_light_taillight'), Array.from(lamp(doc, 'body_light_taillight').getIndices().getArray()));
      await io.write(root + path, doc);
      console.log(id + suffix, 'strips off:', all.length - keep.length, 'lens faces:', lamp(doc, 'body_light_taillight').getIndices().getCount() / 3);
    }
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
