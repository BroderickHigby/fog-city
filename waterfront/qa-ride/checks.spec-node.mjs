// The agent ride's automatic checks on fixtures, and the fallback zip.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BUDGET, missingBuilding, floatGap, floats, sidewalkGaps, kerbKind, textureMissing, overBudget } from './checks.mjs';
import { crc32, zipStore, unzipStore } from './zip.mjs';

test('missing-building: a tall footprint with only ground under the ray', () => {
  const f = { baseY: 10, topY: 22, area: 150 };
  assert.equal(missingBuilding(f, { y: 10.02 }), true, 'the ray met the ground');
  assert.equal(missingBuilding(f, null), true, 'the ray met nothing');
  assert.equal(missingBuilding(f, { y: 22 }), false, 'the roof');
  assert.equal(missingBuilding(f, { y: 13 }), false, 'a lower roof part');
  assert.equal(missingBuilding({ baseY: 10, topY: 12, area: 150 }, { y: 10 }), false, 'a shed under 3 m is not judged');
  assert.equal(missingBuilding({ baseY: 10, topY: 22, area: 12 }, { y: 10 }), false, 'a footprint under 20 m² is not judged');
});

test('floating: the gap is the highest ray that passed under the wall', () => {
  const rays = (lowestHit) => [0.05, 0.15, 0.25, 0.35, 0.5, 0.75, 1, 1.5].map((h) => ({ h, hit: h >= lowestHit }));
  assert.equal(floatGap(rays(0.05)), 0);
  assert.equal(floatGap(rays(0.25)), 0.15);
  assert.equal(floats(floatGap(rays(0.25))), false, '0.15 m is within the limit');
  assert.equal(floatGap(rays(0.5)), 0.35);
  assert.equal(floats(floatGap(rays(0.5))), true, 'at least 0.35 m of air under the wall');
  assert.equal(floatGap([{ h: 0.05, hit: false }, { h: 1, hit: false }]), null, 'no wall: nothing to judge');
  assert.equal(floats(null), false);
});

test('sidewalk-gap: a road-level run of 4.5 m or more between kerb-high pavement', () => {
  const strip = (kinds) => kinds.split('').map((c, i) => ({ d: i * 1.5, kind: { k: 'kerb', r: 'road', s: 'skip' }[c] }));
  assert.deepEqual(sidewalkGaps(strip('kkkkkkkkk')), []);
  assert.deepEqual(sidewalkGaps(strip('kkkrrrkkk')), [{ from: 4.5, to: 7.5, length: 6 }]);
  assert.deepEqual(sidewalkGaps(strip('kkkrkkk')), [], 'one sample (3 m between kerbs) is a curb cut, not a gap');
  assert.deepEqual(sidewalkGaps(strip('rrrrrrrr')), [], 'a street with no sidewalk is not a gap');
  assert.deepEqual(sidewalkGaps(strip('ssrrrrkk')), [], 'a run that starts at a junction is not judged');
  assert.deepEqual(sidewalkGaps(strip('kkrrrrsskk')), [], 'a run that ends at a side street is not judged');
  assert.equal(kerbKind(10.16, 10), 'kerb');
  assert.equal(kerbKind(10.03, 10), 'road');
  assert.equal(kerbKind(null, 10), 'skip');
});

test('missing-texture: a texture whose image never arrived', () => {
  assert.equal(textureMissing(null), false);
  assert.equal(textureMissing({ image: null }), true);
  assert.equal(textureMissing({ image: { width: 0, height: 0 } }), true);
  assert.equal(textureMissing({ image: { naturalWidth: 0, width: 300 } }), true);
  assert.equal(textureMissing({ image: { naturalWidth: 1024 } }), false);
  assert.equal(textureMissing({ image: { width: 512, height: 512 } }), false, 'an ImageBitmap');
  assert.equal(textureMissing({ image: null, source: { data: { width: 256 } } }), false);
});

test('over-budget: triangles and draw calls of one view', () => {
  assert.deepEqual(overBudget({ triangles: 1_000_000, calls: 300 }), []);
  assert.equal(overBudget({ triangles: BUDGET.triangles + 1, calls: 300 }).length, 1);
  assert.match(overBudget({ triangles: 10, calls: 900 })[0], /900 draw calls \(budget 800\)/);
});

test('the fallback zip: stored entries read back byte for byte, and unzip accepts it', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const files = [
    { name: '2026-11-29-abcd12/NOTES.md', data: '# QA ride\n' },
    { name: '2026-11-29-abcd12/n001-120000/note.json', data: JSON.stringify({ a: 1 }) },
    { name: '2026-11-29-abcd12/n001-120000/screenshot.png', data: Uint8Array.from({ length: 5000 }, (_, i) => (i * 7) & 255) },
  ];
  const zip = zipStore(files, new Date(2026, 10, 29, 12));
  const back = unzipStore(zip);
  assert.deepEqual(back.map((f) => f.name), files.map((f) => f.name));
  assert.equal(new TextDecoder().decode(back[0].data), '# QA ride\n');
  assert.deepEqual([...back[2].data], [...files[2].data]);
  const dir = mkdtempSync(join(tmpdir(), 'qa-zip-'));
  try {
    writeFileSync(join(dir, 'notes.zip'), zip);
    let out = null;
    try { out = execFileSync('unzip', ['-t', join(dir, 'notes.zip')], { encoding: 'utf8' }); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    if (out !== null) assert.match(out, /No errors detected/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
