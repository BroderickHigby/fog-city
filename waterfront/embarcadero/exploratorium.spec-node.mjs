import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { prepareWorld } from '../world.mjs';
import { pointInPolygon } from '../../src/sim/world.ts';
import { createExploratorium, exploratoriumPoint, PIER_FIFTEEN } from './exploratorium.js';

// Owner, voice ride 2026-12-29: "The Exploratorium near Pier 15 needs to be fixed." Issue 727.
const file = name => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));

test('the roof array and the Bay Observatory sit on the surveyed Pier 15 shed', () => {
  const { world } = prepareWorld(file('world.colliders.bin'), JSON.parse(file('roads.json')), JSON.parse(file('boundary.json')));
  const shed = world.tiles.flatMap(t => t.buildings).find(b => b.id === '201006.0000005');
  assert.ok(shed, 'the Pier 15 and 17 shed');
  assert.ok(Math.abs(shed.topY - PIER_FIFTEEN.roof) < .05, 'roof height');
  for (const [s, t] of [[10, 5], [130, 50], [100, 27], [150, 27], [185, 3]]) assert.ok(pointInPolygon(...exploratoriumPoint(s, t), shed.footprint), `(${s}, ${t}) on the shed`);
});

test('it is drawn: a full roof of panels, the glass observatory and the name', () => {
  const scene = new THREE.Scene();
  const { solar, observatory, sign } = createExploratorium(scene, { ground: () => 3.3 });
  assert.ok(solar.geometry.attributes.position.count > 4000, 'panels');
  assert.ok(observatory.geometry.attributes.position.count >= 16);
  assert.ok(sign.material.map, 'name texture');
  assert.ok(scene.getObjectByName('Exploratorium · Pier 15'));
});
