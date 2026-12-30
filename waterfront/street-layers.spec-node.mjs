// Benches and bins, rental bikes and the tables of the cafes stand on sidewalks that come in piece by piece. In play each of the
// three looks for new pieces every 15 or 60 frames. Before the loading photo goes, all three look once more (catchUp, main.js):
// in a film of the start on Fillmore Street two litter bins came one picture after the photo had gone.
//   node --test waterfront/street-layers.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import * as T from 'three';

// (the plan of the tables is a JSON file that the build takes in as code)
registerHooks({ load: (url, context, next) => (url.endsWith('.json') ? { format: 'module', shortCircuit: true, source: 'export default ' + readFileSync(new URL(url), 'utf8') } : next(url, context)) });
globalThis.location ??= new URL('http://127.0.0.1/');
const PUBLIC = new URL('../public/', import.meta.url), HERE = 'http://127.0.0.1/';
const own = { 'models/bike-share/stations.json': { stations: [{ id: 'near', x: 60, z: 9, capacity: 12 }, { id: 'late', x: 160, z: 9, capacity: 12 }] } };
globalThis.fetch = async (what) => {
  const path = String(what?.url ?? what).replace(HERE, '');
  const text = own[path] ? JSON.stringify(own[path]) : path.endsWith('.json') ? readFileSync(new URL(path, PUBLIC), 'utf8') : null;
  return text === null ? new Response('', { status: 404 }) : new Response(text);
};
console.warn = () => {}; // (no model comes in: the boxes that stand for them are enough here)
const [{ createStreetFurnitureLayer }, { createBikeShareLayer }, { createPatioLayer }] = await Promise.all(['street-furniture-layer', 'bike-share-layer', 'patio-layer'].map((name) => import(`./${name}.js`)));
const soon = () => new Promise((done) => setTimeout(done, 30));

/** A piece of a straight street with a sidewalk on both sides, from x to x + length. */
function piece(x, length) {
  const segments = [];
  for (const side of [-1, 1]) for (let s = x; s < x + length; s += 2.5) {
    const at = (v) => ({ x: v, z: 6 * side, nx: 0, nz: side, width: 2.35, s: v, y: 3, outerY: 3.02 });
    segments.push({ a: at(s), b: at(s + 2.5), dx: 2.5, dz: 0, len: 2.5, width: 2.35, edge: 'e1', side });
  }
  return { key: `${x},0`, segments };
}
const eye = new T.Vector3(60, 8, 0);

for (const [name, make, count] of [
  ['benches and bins', (stream) => createStreetFurnitureLayer(new T.Scene(), { stream, assetRoot: HERE, shadows: false }), (layer) => layer.items().length],
  ['rental bikes', (stream) => createBikeShareLayer(new T.Scene(), { stream, assetRoot: HERE, shadows: false }), (layer) => layer.placed().length],
]) test(`${name}: a sidewalk that came after the last look is seen before the photo goes`, async () => {
  const chunks = [piece(0, 120)], layer = make({ liveChunks: () => chunks });
  await soon();
  layer.catchUp(eye);
  layer.update(eye);
  const before = count(layer);
  assert.ok(before > 0, 'something stands on the first piece');
  chunks.push(piece(120, 160));
  layer.update(eye);
  assert.equal(count(layer), before, 'it is not the turn of the next look yet');
  assert.equal(layer.catchUp(eye), true);
  assert.ok(count(layer) > before, 'the new piece has its own');
  assert.equal(layer.catchUp(eye), false, 'nothing came since: the photo may go');
});

test('tables of a cafe: a sidewalk that came after the last look is seen before the photo goes', async () => {
  let stone = null;
  const layer = createPatioLayer(new T.Scene(), { sidewalk: () => stone, assetRoot: HERE, shadows: false });
  await soon();
  const at = layer.items().find((p) => p.probes.length), here = new T.Vector3(at.x + 5, 8, at.z);
  layer.update(here);
  assert.equal(layer.stats().onSidewalk, 0);
  stone = 3;
  layer.update(here);
  assert.equal(layer.stats().onSidewalk, 0, 'it is not the turn of the next look yet');
  assert.equal(layer.catchUp(here), true);
  assert.ok(layer.stats().onSidewalk > 0);
  assert.equal(layer.catchUp(here), false);
});

test('main.js: all three look, the tables and the bikes before the benches that keep clear of them, once when nothing else is on its way', () => {
  const main = readFileSync(new URL('./main.js', import.meta.url), 'utf8');
  assert.match(main, /\[patio, bikeShare, furniture\]\.filter\(\(layer\) => layer\?\.catchUp\(camera\.position\)\)/);
  assert.match(main, /if \(why \|\| !curtain\.closed\) streetLooked = false;\n\s+else if \(!streetLooked\)/);
});
