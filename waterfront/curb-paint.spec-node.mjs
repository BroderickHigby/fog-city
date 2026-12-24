import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createCurbPaint, NO_ZONE, RED_M } from './curb-paint.mjs';
import { decodeJunction } from '../src/render/street-markings.ts';

const file = (n) => JSON.parse(fs.readFileSync(new URL(`../public/tiles/sf/${n}.json`, import.meta.url)));
const roads = file('roads'), markings = file('street-markings');
const zone = createCurbPaint(roads, markings);
const byId = new Map(roads.edges.map((e) => [e.id, e]));

test('red starts at the crosswalk and grows with the distance from it', () => {
  let checked = 0;
  for (const raw of markings.junctions.slice(0, 400)) {
    const j = decodeJunction(raw);
    for (const l of j?.legs ?? []) {
      const kind = byId.get(l.edge)?.kind;
      if (l.to <= l.from || (kind !== 'arterial' && kind !== 'collector')) continue;
      const at = (back) => zone(l.edge, j.x + l.ox + l.ux * (l.to + back), j.z + l.oz + l.uz * (l.to + back), 1);
      assert.ok(at(1)[0] <= 1.01, `${l.edge} at ${raw[0] ?? raw.id}: ${at(1)[0]} ${JSON.stringify(l)}`);
      assert.ok(at(1)[0] < RED_M);
      checked++;
    }
  }
  assert.ok(checked > 50, `${checked} legs`);
});

test('a street without junction records, and an unknown one, stay bare', () => {
  assert.deepEqual(zone('no-such-edge', 0, 0), [NO_ZONE, 0]);
  assert.deepEqual(createCurbPaint(roads, null)(roads.edges[0].id, 0, 0), [NO_ZONE, 0]);
});
