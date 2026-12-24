import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { coatMaterial, coatOf, glowOf, oneShape } from './one-shape.js';

const red = new T.MeshStandardMaterial({ color: '#c02010', roughness: .3, metalness: .1 }), lamp = new T.MeshStandardMaterial({ color: '#5d0705', roughness: .2, metalness: 0, emissive: '#ff1508', emissiveIntensity: .22 });
test('all parts become one shape: every corner at its place, with the finish of its part', () => {
  const box = new T.BoxGeometry(1, 2, 3), ball = new T.SphereGeometry(.5, 8, 6), at = new T.Matrix4().makeRotationY(.7).setPosition(4, 5, 6), s = oneShape([{ geometry: box, material: red }, { geometry: ball, material: lamp, at }]);
  const { position, normal, tone, coat } = s.attributes, first = box.attributes.position.count, v = new T.Vector3(), w = new T.Vector3();
  assert.equal(position.count, first + ball.attributes.position.count); assert.equal(s.index.count, box.index.count + ball.index.count);
  for (let i = 0; i < ball.attributes.position.count; i++) {
    v.fromBufferAttribute(ball.attributes.position, i).applyMatrix4(at); w.fromBufferAttribute(position, first + i); assert.ok(v.distanceTo(w) < 1e-5);
    v.fromBufferAttribute(ball.attributes.normal, i).transformDirection(at); w.fromBufferAttribute(normal, first + i); assert.ok(v.distanceTo(w) < 1e-3);
  }
  assert.ok(Math.abs(tone.getX(0) ** 2 - red.color.r) < .006 && Math.abs(coat.getX(0) - .3) < .003 && Math.abs(coat.getY(0) - .1) < .003 && coat.getZ(0) === 0);
  // a lamp shines in its own tone, as bright as before
  assert.ok(Math.abs(tone.getX(first) ** 2 * coat.getZ(first) * 8 - lamp.emissive.r * .22) < .01, `${tone.getX(first) ** 2 * coat.getZ(first) * 8}`);
});
test('a mirrored part still looks out, and a corner in the dark is darker', () => {
  const box = new T.BoxGeometry(1, 1, 1), s = oneShape([{ geometry: box, material: red, at: new T.Matrix4().makeScale(-1, 1, 1) }]), { position: p, normal: n } = s.attributes, at = (a, i) => new T.Vector3().fromBufferAttribute(a, i);
  for (let i = 0; i < s.index.count; i += 3) { const [a, b, c] = [0, 1, 2].map((j) => s.index.getX(i + j)), out = at(p, b).sub(at(p, a)).cross(at(p, c).sub(at(p, a))); assert.ok(out.dot(at(n, a)) > 0, `triangle ${i / 3}`); }
  assert.ok(coatOf(red, .25).tone[0] < coatOf(red).tone[0] * .52);
});
test('brake lamps shine by the number of the material, all others by their own', () => {
  const cells = Object.assign(lamp.clone(), { name: 'light_stop_cells' }); assert.deepEqual(coatOf(cells).coat.slice(2), [0, 255]); assert.equal(coatOf(lamp).coat[3], 0); assert.ok(glowOf(lamp) > 1.9 && glowOf(lamp) < 2.2);
  const material = coatMaterial(), shader = { uniforms: {}, vertexShader: T.ShaderLib.standard.vertexShader, fragmentShader: T.ShaderLib.standard.fragmentShader }; material.onBeforeCompile(shader); assert.equal(shader.uniforms.braking, material.braking); assert.ok(shader.vertexShader.includes('coat.w * braking'));
});
test('three.js still has the places in its shader that the material changes', () => {
  const shader = { uniforms: {}, vertexShader: T.ShaderLib.standard.vertexShader, fragmentShader: T.ShaderLib.standard.fragmentShader }; coatMaterial().onBeforeCompile(shader);
  assert.ok(/vTone = tone/.test(shader.vertexShader)); for (const part of ['diffuseColor.rgb = vTone', 'roughnessFactor = vCoat.x', 'metalnessFactor = vCoat.y', 'vTone * vCoat.z']) assert.ok(shader.fragmentShader.includes(part), part);
});
