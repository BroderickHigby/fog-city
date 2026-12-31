import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('the grain of the beaches\' sand is asked for with the ground\'s grass, not when the ground\'s program is made', () => {
  // (That can be the last picture before the loading photo goes: a tablet at the Golden Gate Bridge showed the sand without its grain for three seconds.)
  const ground = readFileSync(new URL('./ground.js', import.meta.url), 'utf8');
  const before = ground.slice(ground.indexOf('function material('), ground.indexOf('mat.onBeforeCompile'));
  assert.match(before, /grassTexture = loader\.load\(detailUrl\);[^}]*\n\s+beachSandTexture\(\);/);
});
