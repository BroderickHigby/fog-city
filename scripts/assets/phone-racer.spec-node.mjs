// The rivals' drivers: node --test scripts/assets/phone-racer.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { helmet, racer, TO, welded } from './phone-racer.mjs';

test('the file is what the script makes of the player\'s driver, with few triangles', async () => {
  const it = JSON.parse(fs.readFileSync(TO, 'utf8'));
  assert.deepEqual(it, JSON.parse(JSON.stringify(await racer())));
  assert.ok(it.index.length / 3 < 800);
  assert.equal(it.position.length / 3, it.tone.length);
  assert.ok(it.index.every((i) => i >= 0 && i < it.tone.length));
});

test('the visor looks ahead (-z), and the helmet is closed', () => {
  const { position, tone, index } = helmet({ x: 0, y: 0, z: 0, wide: 1, high: 1, long: 1 });
  tone.forEach((name, i) => { if (name === 'visor') assert.ok(position[i * 3 + 2] < 0); });
  const edges = new Map(), at = (i) => [0, 1, 2].map((k) => Math.round(position[i * 3 + k] * 1e5)).join(); // (the corners at the two poles are one place)
  for (let i = 0; i < index.length; i += 3) for (let k = 0; k < 3; k++) { const a = at(index[i + k]), b = at(index[i + (k + 1) % 3]); if (a !== b) edges.set([a, b].sort().join('|'), (edges.get([a, b].sort().join('|')) ?? 0) + 1); }
  assert.ok([...edges.values()].every((n) => n === 2));
});

test('corners in one place are one corner', () => {
  assert.deepEqual(welded([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0], [0, 1, 2, 3, 2, 1, 0, 3, 1]), { position: [0, 0, 0, 1, 0, 0, 0, 1, 0], index: [0, 1, 2, 0, 2, 1] });
});
