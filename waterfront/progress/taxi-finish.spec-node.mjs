import assert from 'node:assert/strict';
import test from 'node:test';
import { BoxGeometry, Mesh, MeshPhysicalMaterial, ShaderLib, Texture } from 'three';
import { applyPaint } from './apply-loadout.js';

test('stock paint shifts on the yellow livery and can be restored after a garage preview', () => {
  const map = new Texture();
  const paint = new MeshPhysicalMaterial({ name: 'paint', map, clearcoat: .87 });
  const cab = new Mesh(new BoxGeometry(), paint);
  applyPaint(cab, 'taxi-yellow');
  const shader = { ...ShaderLib.physical, uniforms: {} };
  paint.onBeforeCompile(shader);
  const u = shader.uniforms;
  const film = paint.iridescence;
  assert.ok(film > 0 && film < .8);
  assert.equal(u.uPgGold.value, 1);
  assert.equal(u.uPgOn.value, 0);
  assert.ok(shader.fragmentShader.includes('material.iridescence *= pgMask'));
  applyPaint(cab, 'muni-two-tone');
  assert.equal(paint.iridescence, 0);
  assert.equal(paint.clearcoat, .87);
  assert.equal(u.uPgGold.value, 0);
  assert.equal(u.uPgTwo.value, 1);
  applyPaint(cab, 'pearl-white');
  assert.equal(paint.iridescence, .8);
  assert.equal(u.uPgTwo.value, 0);
  applyPaint(cab, null, '#507191');
  assert.equal(paint.iridescence, 0);
  assert.equal(paint.color.getHex(), 0x507191);
  applyPaint(cab, 'taxi-yellow');
  assert.equal(paint.color.getHex(), 0xffffff);
  assert.equal(paint.map, map);
  assert.equal(paint.iridescence, film);
  assert.equal(u.uPgGold.value, 1);
});

test('a two-tone paint meets at one height on the body and on a door set higher in the model', () => {
  const paint = new MeshPhysicalMaterial({ name: 'paint' });
  const cab = new Mesh(new BoxGeometry(1, 1, 1), paint), door = new Mesh(new BoxGeometry(1, .5, 1), paint);
  door.position.y = .27;
  door.rotation.y = .6; // (open)
  cab.add(door);
  cab.position.y = 40; // (the car's own place in the street does not count)
  applyPaint(cab, 'muni-two-tone');
  const height = (mesh, y) => { const [a, b, c, d] = mesh.geometry.attributes.pgRow.array; return a * .3 + b * y + c * .2 + d; };
  assert.ok(Math.abs(height(cab, .4) - .4) < 1e-6);
  assert.ok(Math.abs(height(door, .13) - .4) < 1e-6);
  const shader = { ...ShaderLib.physical, uniforms: {} };
  paint.onBeforeCompile(shader);
  assert.match(shader.vertexShader, /vPgY = dot\(pgRow, vec4\(position, 1\.0\)\)/);
});
