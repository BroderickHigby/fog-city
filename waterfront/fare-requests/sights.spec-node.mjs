import test from 'node:test';
import assert from 'node:assert/strict';
import { toLocal } from '../../src/geo/project.ts';
import { SIGHT } from '../playground/kinds/photo.mjs';
import { AREA_SIGHTS } from '../playground/areas/index.mjs';
import { SIGHTS, sightById } from './sights.mjs';

test('every sight is one of the Playground\'s photo sights, at its place', () => {
  const source = new Map([...Object.entries(SIGHT), ...AREA_SIGHTS.map((s) => [s.id, s])]);
  for (const s of SIGHTS) {
    const p = source.get(s.id);
    assert.ok(p, s.id + ' is a Playground sight');
    const { x, z } = toLocal(p.lat, p.lon);
    assert.ok(Math.hypot(x - s.x, z - s.z) < 0.5, s.id + ' at ' + x.toFixed(1) + ', ' + z.toFixed(1));
    assert.ok(s.radius >= 60 && s.radius <= 140, s.id);
    assert.ok(s.name.length <= 28, s.name);
  }
  assert.equal(new Set(SIGHTS.map((s) => s.id)).size, SIGHTS.length);
  // (no company's name on a rider's lips)
  assert.equal(SIGHTS.some((s) => /salesforce|oracle|transamerica/i.test(s.name)), false);
  assert.equal(sightById('ladies').name, 'the Painted Ladies');
  assert.equal(sightById('nowhere'), null);
});
