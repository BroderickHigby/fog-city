// The list of files the start downloads (opening-plan.mjs), which the build sizes for the loading bar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { HOST_COMPRESSES, OPENING, planBytes, sizeOpeningPlan, wireSize } from './opening-plan.mjs';

const repo = fileURLToPath(new URL('../..', import.meta.url));

test('every listed file is one the game has: a renamed or deleted file must leave the list too', () => {
  const tracked = execFileSync('git', ['ls-files', 'waterfront', 'public'], { cwd: repo, encoding: 'utf8', maxBuffer: 64e6 }).split('\n');
  const names = new Set(tracked.map((file) => path.basename(file)));
  // Files the build writes into assets/ itself (the data packs, the opening cab, the grid fleet).
  const writers = ['waterfront/build.mjs', 'waterfront/load-time/cab-pack.mjs', 'waterfront/load-time/grid-fleet.mjs']
    .map((file) => fs.readFileSync(path.join(repo, file), 'utf8')).join('\n');
  const written = (stem) => writers.includes(`'${stem}-'`) || writers.includes(`writePack('${stem}'`) ||
    (/^walk-\d$/.test(stem) && writers.includes("writePack('walk-' + i"));
  const all = [...OPENING.first, ...OPENING.late];
  assert.equal(new Set(all).size, all.length, 'a file is listed twice');
  for (const pattern of all) {
    if (pattern.startsWith('city-assets/')) {
      const file = 'public/' + pattern.slice('city-assets/'.length);
      assert.ok(fs.existsSync(path.join(repo, file)), `${pattern}: ${file} is missing`);
    } else {
      // assets/<name>-*.<ext>: the build names the file <name>-<hash>.<ext> after its source.
      const m = /^assets\/([\w.-]+)-\*(\.\w+)$/.exec(pattern);
      assert.ok(m, `${pattern}: not assets/<name>-*.<ext>`);
      assert.ok(names.has(m[1] + m[2]) || written(m[1]), `${pattern}: no source file named ${m[1] + m[2]}, and the build writes none`);
    }
  }
});

test('the build sizes the plan: bytes on the wire for what the host compresses, the file as it is otherwise', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opening-plan-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const release = path.join(dir, 'release'), source = path.join(dir, 'public');
  fs.mkdirSync(path.join(release, 'models'), { recursive: true });
  fs.mkdirSync(path.join(source, 'models'), { recursive: true });
  fs.mkdirSync(path.join(source, 'tiles'), { recursive: true });
  const json = Buffer.from(JSON.stringify({ roads: Array.from({ length: 400 }, (_, i) => ({ id: i, name: 'Street ' + (i % 7) })) }));
  const small = Buffer.alloc(900, 7), large = Buffer.alloc(5000, 7);
  fs.writeFileSync(path.join(source, 'tiles/roads.json'), json);
  fs.writeFileSync(path.join(source, 'models/driver.glb'), large); // the source file
  fs.writeFileSync(path.join(release, 'models/driver.glb'), small); // the release's smaller copy of it
  const code = Buffer.from('export const game = 1;\n'.repeat(300));
  const photo = Buffer.from(Array.from({ length: 4000 }, (_, i) => (i * 7919) % 251));
  const bundle = [
    { fileName: 'assets/index-Ab3_x-9Z.js', bytes: code },
    { fileName: 'assets/index-Qq11aa22.css', bytes: Buffer.from('body{margin:0}') },
    { fileName: 'assets/sky-12345678.hdr', bytes: photo },
    { fileName: 'assets/sky-preview-12345678.hdr', bytes: Buffer.alloc(10) },
    { fileName: 'assets/unlisted-12345678.js', bytes: code },
  ];
  const { plan, missing } = await sizeOpeningPlan({
    bundle, scripts: ['assets/index-Ab3_x-9Z.js', 'assets/index-Qq11aa22.css'], cityRoots: [release, source],
    pack: { name: 'assets/streets-0123456789abcdef.bin', bytes: 6_160_000 },
    lists: {
      first: ['assets/sky-*.hdr', 'city-assets/tiles/roads.json', 'assets/index-*.js', 'assets/gone-*.glb'],
      late: ['city-assets/models/driver.glb', 'city-assets/models/gone.glb'],
    },
  });
  assert.deepEqual(missing, ['assets/gone-*.glb', 'city-assets/models/gone.glb']);
  assert.deepEqual(plan.pack, ['assets/streets-0123456789abcdef.bin', 6_160_000]);
  assert.equal(plan.got, 0);
  assert.deepEqual(Object.keys(plan.first), ['assets/index-Ab3_x-9Z.js', 'assets/index-Qq11aa22.css', 'assets/sky-12345678.hdr', 'city-assets/tiles/roads.json']);
  assert.deepEqual(plan.first['assets/index-Ab3_x-9Z.js'], [gzipSync(code, { level: 6 }).length, code.length]);
  assert.equal(plan.first['assets/sky-12345678.hdr'], 4000, 'the host sends a picture as it is');
  assert.deepEqual(plan.first['city-assets/tiles/roads.json'], [gzipSync(json, { level: 6 }).length, json.length]);
  assert.deepEqual(Object.keys(plan.late), ['city-assets/models/driver.glb']);
  assert.equal(plan.late['city-assets/models/driver.glb'][1], 900, 'the release copy is the one the player downloads');
  assert.equal(planBytes(plan.first), plan.first['assets/index-Ab3_x-9Z.js'][0] + plan.first['assets/index-Qq11aa22.css'][0] + 4000 + plan.first['city-assets/tiles/roads.json'][0]);
  assert.equal(planBytes(undefined), 0);
  // The page carries the plan as JSON: nothing else than names and numbers.
  assert.deepEqual(JSON.parse(JSON.stringify(plan)), plan);
});

test('a file the build writes into assets/ is sized from this build, not from an earlier one there', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opening-plan-assets-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  // A local build keeps the files of earlier builds: the pack of the build before, then this build's.
  fs.writeFileSync(path.join(dir, 'walk-0-0000aaaa.bin'), Buffer.alloc(3000, 1));
  fs.utimesSync(path.join(dir, 'walk-0-0000aaaa.bin'), new Date(Date.now() - 3600e3), new Date(Date.now() - 3600e3));
  fs.writeFileSync(path.join(dir, 'walk-0-ffff0000.bin'), Buffer.alloc(2000, 2));
  const { plan, missing } = await sizeOpeningPlan({ assetDir: dir, lists: { first: ['assets/walk-0-*.bin', 'assets/walk-1-*.bin'], late: [] } });
  assert.deepEqual(Object.keys(plan.first), ['assets/walk-0-ffff0000.bin']);
  assert.equal(plan.first['assets/walk-0-ffff0000.bin'][1], 2000);
  assert.deepEqual(missing, ['assets/walk-1-*.bin']);
});

test('the sizes follow what the public host compresses', () => {
  for (const name of ['a.js', 'a.css', 'tiles/roads.json', 'cab.glb', 'vat.bin', 'index.html', 'mark.svg']) assert.ok(HOST_COMPRESSES.test(name), name);
  for (const name of ['sky.hdr', 'shadow.png', 'wall.webp', 'song.mp3', 'film.mp4', 'tile.ktx2']) assert.ok(!HOST_COMPRESSES.test(name), name);
  assert.equal(wireSize('shadow.png', Buffer.alloc(300)), 300);
  const [wire, whole] = wireSize('cab.glb', Buffer.alloc(3000));
  assert.ok(wire < 100 && whole === 3000);
});
