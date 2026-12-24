// The park figures' shapes: hair behind the face, smooth surfaces, and a budget (they are drawn on phones too).
import assert from 'node:assert/strict';
import test from 'node:test';
import { Figures } from './figures.js';

const parts = new Figures(2).m;
const points = (key) => { const p = parts[key].mesh.geometry.attributes.position; return Array.from({ length: p.count }, (_, i) => [p.getX(i), p.getY(i), p.getZ(i)]); };

test('no hair style covers the face: long hair falls behind the head, not over the chin', () => {
  for (const key of ['hair0', 'hair1', 'hair2']) {
    // The face looks along -z. Below the brow and in front of the ears there is skin only.
    const over = points(key).filter(([x, y, z]) => y < 0.1 && z < -0.45 && Math.abs(x) < 0.6);
    assert.equal(over.length, 0, `${key}: ${over.length} points over the face`);
  }
  assert.ok(points('hair1').some(([, y, z]) => y < -1.5 && z > 0.3), 'long hair reaches the shoulders at the back');
});

test('bodies are smooth: faces that meet at a point share its normal', () => {
  for (const key of ['head', 'torso', 'hips', 'limb']) {
    const g = parts[key].mesh.geometry, p = g.attributes.position, n = g.attributes.normal, seen = new Map();
    let split = 0;
    for (let i = 0; i < p.count; i++) {
      const k = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(4)).join(), a = seen.get(k);
      if (!a) seen.set(k, [n.getX(i), n.getY(i), n.getZ(i)]);
      else if (a[0] * n.getX(i) + a[1] * n.getY(i) + a[2] * n.getZ(i) < 0.95) split++;
    }
    assert.ok(split < p.count * 0.09, `${key}: ${split} of ${p.count} corners are creased`); // the eyebrows and the mouth are small boxes
  }
});

test('a person stays within 1,850 triangles, a skater within 2,000', () => {
  const t = (key) => parts[key].mesh.geometry.attributes.position.count / 3;
  const person = t('head') + Math.max(t('hair0'), t('hair1'), t('hair2')) + t('torso') + t('hips') + t('skirt') + 9 * t('limb') + 8 * t('ball');
  const walker = person + 2 * t('shoe'), skater = person + 2 * t('skate');
  assert.ok(walker < 1850, `${walker} triangles`);
  assert.ok(skater < 2000, `${skater} triangles on skates`);
});
