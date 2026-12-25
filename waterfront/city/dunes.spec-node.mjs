// node --test waterfront/city/dunes.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DUNES_GLSL, GREAT_HIGHWAY, STRIP, highwayX } from './dunes.mjs';

const roads = JSON.parse(readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url)));

test('the line of the dunes follows the Great Highway, and the strip keeps off both roads', () => {
  for (const e of roads.edges) {
    const upper = e.name === 'Great Hwy' && e.widthM > 14, lower = /great hwy/i.test(e.name ?? '') && e.widthM < 12;
    for (const [x, z] of e.points) {
      if (z < GREAT_HIGHWAY[0][1] || z > GREAT_HIGHWAY.at(-1)[1]) continue;
      if (upper) assert.ok(Math.abs(x - highwayX(z)) < 20, `${e.id} at ${z}: ${x - highwayX(z)} m off`);
      if (lower && z > STRIP.z0 && z < STRIP.z1) assert.ok(x - e.widthM / 2 - highwayX(z) > STRIP.to, `${e.id} at ${z}: ${x - highwayX(z)}`);
    }
  }
  assert.ok(DUNES_GLSL.includes(`clamp( z - ${GREAT_HIGHWAY[0][1].toFixed(4)}`));
});
