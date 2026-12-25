// node --test waterfront/car-finish/california-plate.spec-node.mjs
// The player's plate: a California plate that says FOG CITY (owner, 2026-12-25).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BufferAttribute, BufferGeometry, MeshStandardMaterial } from 'three';
import { fitPlate, INK, LAYOUT, letterShapes, plateLight, plateUv, scriptShape } from './california-plate.js';

const inside = (a, b) => a[0] >= b[0] && a[1] >= b[1] && a[2] <= b[2] && a[3] <= b[3];
const apart = (a, b) => a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1];
const light = (hex) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };

test('red script on top, blue letters under it, stickers and bolts in the corners, and nothing touches', () => {
  const script = scriptShape().box, letters = letterShapes('FOG CITY').map((l) => l.box), spots = [...LAYOUT.stickers, ...LAYOUT.bolts.map(([x, y, r]) => [x - r, y - r, x + r, y + r])];
  assert.equal(letters.length, 7);
  assert.equal(LAYOUT.bolts.length, 4);
  for (const b of [script, ...letters, ...spots]) assert.ok(inside(b, LAYOUT.field), String(b));
  const all = [script, ...letters, ...spots];
  for (let i = 0; i < all.length; i++) for (let j = 0; j < i; j++) assert.ok(apart(all[i], all[j]), i + ' and ' + j + ' touch: ' + all[i] + ' / ' + all[j]);
  assert.ok(letters.every((b) => b[1] >= script[3]), 'the letters stand under the script');
  assert.ok(Math.abs((letters[0][0] + letters[6][2]) / 2 - .5) < .01 && Math.abs((script[0] + script[2]) / 2 - .5) < .02, 'both in the middle');
  assert.ok(letters.every((b) => b[3] - b[1] > .38), 'letters tall enough to read from the driving camera');
  assert.ok(contrast(INK.letters, INK.field) > 7 && contrast(INK.script, INK.field) > 4);
  const [r, , b] = [1, 3, 5].map((i) => parseInt(INK.script.slice(i, i + 2), 16)), [r2, , b2] = [1, 3, 5].map((i) => parseInt(INK.letters.slice(i, i + 2), 16));
  assert.ok(r > 3 * b && b2 > 2 * r2, 'a red script and blue letters');
});

test('seen from behind or from the front the plate reads left to right', () => {
  const at = (z) => { const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array([-.15, .45, z, .15, .45, z, .15, .6, z, -.15, .6, z]), 3)); return Array.from(plateUv(g).array, (v) => Math.round(v * 1e4) / 1e4); };
  assert.deepEqual(at(2), [0, 0, 1, 0, 1, 1, 0, 1]);
  assert.deepEqual(at(-2), [1, 0, 0, 0, 0, 1, 1, 1]);
});

test('it is lit in the dark and does not glow by day; without a page the plate of the file stays', () => {
  assert.equal(plateLight('clear'), 0);
  assert.ok(plateLight('night') > plateLight('dusk') && plateLight('dusk') > 0);
  const material = new MeshStandardMaterial({ name: 'plate' }), g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(12), 3));
  assert.equal(fitPlate({ geometry: g, material }), null);
  assert.equal(material.map, null);
});
