#!/usr/bin/env node
// waterfront/city/landmark-sight.json: a few places on each landmark's outline, in the frame of its model (meters, up is y),
// and the height of the ground that it stands on.
// The game asks from the first camera which of them are not hidden, to load the landmarks of the start view first
// (waterfront/city/landmark-sight.mjs). Run it again when a landmark's model, its entry in content/landmarks.json or the
// ground under it changes:
//   node scripts/assets/landmark-sight.mjs            # write the file
//   node scripts/assets/landmark-sight.mjs --check    # exit 1 when it is out of date
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { splitLandmarks } from '../../waterfront/city/landmarks.js';
import { loadWorld } from '../../waterfront/world.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FILE = path.join(ROOT, 'waterfront/city/landmark-sight.json');
/** Squares along the longer side of a landmark: a bridge is long, a tower is not. */
const ALONG = { long: 12, other: 4 };
/** Heights in each square, as parts of what stands there. */
const HEIGHTS = [.92, .55];

/** { r: half its length, h: its height, at: [[x, y, z], ...] } of one model file, in meters. */
export async function outline(io, file, id) {
  const doc = await io.read(file), points = [], v = [0, 0, 0];
  let datum = 0;
  for (const node of doc.getRoot().listNodes()) {
    const extras = node.getExtras() ?? {};
    if (extras.fcLandmark === id && Number.isFinite(extras.fcPlacementDatumM)) datum = extras.fcPlacementDatumM;
    const m = node.getWorldMatrix();
    for (const part of node.getMesh()?.listPrimitives() ?? []) {
      const p = part.getAttribute('POSITION'), step = Math.max(1, Math.floor(p.getCount() / 20000));
      for (let i = 0; i < p.getCount(); i += step) {
        const [x, y, z] = p.getElement(i, v);
        points.push([m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]]);
      }
    }
  }
  for (const p of points) p[1] -= datum;
  // (a few far points, such as a flag or a boat, do not make the landmark larger)
  const share = (k, q) => { const all = points.map((p) => p[k]).sort((a, b) => a - b); return all[Math.round((all.length - 1) * q)]; };
  const x0 = share(0, .002), x1 = share(0, .998), z0 = share(2, .002), z1 = share(2, .998), w = x1 - x0, d = z1 - z0;
  const size = Math.max(w, d) / (Math.max(w, d) > 3 * Math.min(w, d) ? ALONG.long : ALONG.other), squares = new Map();
  for (const [x, y, z] of points) {
    if (x < x0 || x > x1 || z < z0 || z > z1) continue;
    const key = Math.min(Math.floor((x - x0) / size), Math.ceil(w / size) - 1) + ',' + Math.min(Math.floor((z - z0) / size), Math.ceil(d / size) - 1), top = squares.get(key);
    if (!top || y > top[1]) squares.set(key, [x, y, z]);
  }
  const at = [...squares].sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true })).flatMap(([, [x, y, z]]) => HEIGHTS.map((k) => [x, Math.max(y, 0) * k, z].map(Math.round)));
  return { r: Math.round(Math.hypot(w, d) / 2), h: Math.round(Math.max(...[...squares.values()].map((p) => p[1]))), at: [...new Map(at.map((p) => [p.join(), p])).values()] };
}

/** What the file must hold: { id: { y, r, h, at } }. */
export async function sightOutlines() {
  await MeshoptDecoder.ready;
  const { world } = await loadWorld(async (url) => {
    const b = readFileSync(path.join(ROOT, 'public', url.slice(url.indexOf('tiles/'))));
    return { ok: true, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), json: async () => JSON.parse(b.toString()) };
  });
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const { spawn, rest } = splitLandmarks(JSON.parse(readFileSync(path.join(ROOT, 'content/landmarks.json'), 'utf8')), { x: 0, z: 0 });
  const all = {};
  for (const { entry, x, z } of [...spawn, ...rest].sort((a, b) => a.entry.id.localeCompare(b.entry.id))) all[entry.id] = { y: Math.round(meshGroundHeight(world, x, z)), ...await outline(io, path.join(ROOT, 'public', entry.model), entry.id) };
  return all;
}

async function main() {
  const text = '{\n' + Object.entries(await sightOutlines()).map(([id, o]) => `  ${JSON.stringify(id)}: ${JSON.stringify(o)}`).join(',\n') + '\n}\n';
  if (process.argv.includes('--check')) {
    if (readFileSync(FILE, 'utf8') === text) return console.log('landmark-sight.json is up to date');
    console.error('landmark-sight.json is out of date: node scripts/assets/landmark-sight.mjs');
    process.exit(1);
  }
  writeFileSync(FILE, text);
  console.log(`${Object.keys(JSON.parse(text)).length} landmarks, ${text.length} bytes`);
}

if (process.argv[1] && import.meta.url === new URL('file://' + path.resolve(process.argv[1])).href) await main();
