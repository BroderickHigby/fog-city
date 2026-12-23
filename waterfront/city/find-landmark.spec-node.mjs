import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { findLandmark } from './find-landmark.mjs';
import { LandmarkLayer } from '../../src/render/landmark-layer.ts';

const named = (name) => Object.assign(new T.Group(), { name });

test('a landmark is found in any landmark layer under the city root, and only there', () => {
  const scene = new T.Scene(), city = named('city'), first = named('landmarks'), second = named('landmarks');
  const coit = named('landmark:coit-tower'), park = named('landmark:oracle-park');
  scene.add(new T.Group(), city); city.add(new T.Group(), first, second); first.add(coit); second.add(park);
  assert.equal(findLandmark(scene, 'landmark:coit-tower'), coit);
  assert.equal(findLandmark(scene, 'landmark:oracle-park'), park);
  assert.equal(findLandmark(scene, 'landmark:city-hall'), null);
  let reads = 0;
  city.add(new Proxy(new T.Group(), { get: (o, k) => { if (k === 'children') reads++; return Reflect.get(o, k); } }));
  findLandmark(scene, 'landmark:city-hall');
  assert.equal(reads, 0, 'other parts of the city are not walked');
});

test('the layer places a model where findLandmark looks', async () => {
  const model = new T.Group();
  const registry = { register() {}, get: async () => ({ source: 'file', model }) };
  const entry = { id: 'coit-tower', model: 'models/coit.glb', lat: 37.8024, lon: -122.4058, headingDeg: 0 };
  const layer = new LandmarkLayer({ version: 1, landmarks: [entry] }, registry, () => 0, () => {});
  assert.equal(layer.placements.length, 1, layer.skipped.join());
  const scene = new T.Scene(), city = new T.Group();
  scene.add(city); city.add(layer.group);
  await new Promise(done => setTimeout(done));
  assert.equal(findLandmark(scene, 'landmark:coit-tower'), model);
});
