import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import site from './site.json' with { type: 'json' };
import canopies from './fitted-canopies.json' with { type: 'json' };
import { correctHillstoneTile, terraceTables, walls } from './site.mjs';

function collider(tileId) {
  const url = new URL(
    '../../../public/tiles/sf/' + tileId + '.collider.json',
    import.meta.url,
  );
  return JSON.parse(readFileSync(url, 'utf8'));
}

test('the outdoor courts are removed from the solid building footprints on both source tiles', () => {
  const east = collider('t-2_-3'),
    west = collider('t-3_-3');
  const roofs = new Set(canopies.map((record) => record.id));
  assert.equal(
    east.buildings.filter((record) => roofs.has(record.id)).length,
    2,
  );
  const correctedEast = correctHillstoneTile(east);
  assert.deepEqual(
    correctedEast.buildings,
    east.buildings.filter((record) => !roofs.has(record.id)),
  );
  assert.equal(
    west.buildings.find((record) => record.id === site.id).footprint.length,
    18,
  );
  const correctedWest = correctHillstoneTile(west);
  assert.equal(
    correctedWest.buildings.find((record) => record.id === site.id).footprint,
    walls,
  );
  assert.equal(walls.length, 14);
  for (const building of west.buildings.filter(
    (record) => record.id !== site.id,
  )) {
    assert.ok(correctedWest.buildings.includes(building));
  }
  assert.deepEqual(correctHillstoneTile(correctedEast), correctedEast);
  assert.deepEqual(correctHillstoneTile(correctedWest), correctedWest);
  assert.equal(correctHillstoneTile(undefined), undefined);
  const neighbor = { ...east, tileId: 't-1_-3' };
  assert.equal(correctHillstoneTile(neighbor), neighbor);
  assert.equal(new Set(terraceTables.map((record) => record.key)).size, 6);
});
