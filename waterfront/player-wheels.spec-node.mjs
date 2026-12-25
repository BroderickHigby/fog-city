// The wheels of the player's car show gunmetal spokes in shade and at night, not a black disc.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test("the metal of the player's wheels is bright enough to show in shade, and still darker than a rival's bright wheels", () => {
  // (vehicle.js brings model files in, which Node cannot load: its number is read from the text)
  const car = readFileSync(new URL('./vehicle.js', import.meta.url), 'utf8').split("'foschia-spider': {")[1].split("'riptide-spider': {")[0];
  const lift = Number(car.match(/lift: \{[^}]*\brim: ([\d.]+)/)?.[1] ?? 1);
  const metal = (path, name) => {
    const bytes = readFileSync(new URL(path, import.meta.url));
    return JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12))).materials.find((m) => m.name === name).pbrMetallicRoughness.baseColorFactor[1];
  };
  const own = metal('./assets/cab/foschia-spider.glb', 'rim') * lift;
  assert.ok(own > .3, 'black in shade: ' + own.toFixed(2));
  assert.ok(own < metal('../public/models/waterfront-fleet/riptide-spider.lod0.glb', 'alloy'), 'no longer gunmetal: ' + own.toFixed(2));
});
