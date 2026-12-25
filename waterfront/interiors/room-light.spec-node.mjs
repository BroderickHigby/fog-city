// The light of a room on the player's body (room-light.js): in within a second, gone within two, no shader built at the door.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createRoomLight } from './room-light.js';

test('the body is lit in a house and not in the street', () => {
  const light = createRoomLight(), body = new THREE.Group().add(new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial()));
  const run = (inside, seconds) => { for (let k = 0; k < seconds * 60; k++) light.update(body, inside, 1, 1 / 60); };
  run(false, 1); assert.equal(light.level, 0);
  run(true, 1); assert.ok(light.level > .95);
  run(false, 2); assert.equal(light.level, 0);
});

test('the shader has the light from the first picture on, and is asked for once', () => {
  const light = createRoomLight(), material = new THREE.MeshStandardMaterial(), body = new THREE.Group().add(new THREE.Mesh(new THREE.BufferGeometry(), material));
  light.update(body, false, 0, .02);
  const { fragmentShader, uniforms } = THREE.ShaderLib.standard, shader = { fragmentShader, uniforms: { ...uniforms } }, version = material.version;
  material.onBeforeCompile(shader);
  assert.ok(shader.uniforms.roomLight && shader.fragmentShader.includes('uniform vec3 roomLight') && shader.fragmentShader.includes('* roomLight *'));
  for (let k = 0; k < 90; k++) light.update(body, true, 1, .02);
  assert.equal(material.version, version);
  assert.ok(shader.uniforms.roomLight.value.x > .4);
});
