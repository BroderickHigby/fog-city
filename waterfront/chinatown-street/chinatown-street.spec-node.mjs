import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { STREETS, CHINATOWN_SITE, LEAVE_ALONE, TIN_HOW, OWN_CHINESE, BLADE_WORDS, streetSegments, dressedFronts, housesNear, boardWords, tradeWord } from './sites.mjs';
import { LATE_SITES } from '../air-perf/start-queue.js';
import { housesMade, openColliderPack } from '../../src/sim/pack.ts';

const tiles = new URL('../../public/tiles/sf/', import.meta.url);
const read = (name) => JSON.parse(fs.readFileSync(new URL(name, tiles)));
const roads = read('roads.json');
const storefronts = read('storefronts.json').storefronts, names = read('storefront-names.json').names;
const buildings = [];
for (const tx of [-3, -2]) for (const tz of [-1, 0, 1]) {
  const file = new URL(`t${tx}_${tz}.collider.json`, tiles);
  if (fs.existsSync(file)) buildings.push(...JSON.parse(fs.readFileSync(file)).buildings);
}
const fronts = dressedFronts(buildings, roads.edges, storefronts, names);
const han = /^[\u3400-\u9fff]+$/;

test('Grant Ave and Waverly Pl run through their whole stretches', () => {
  for (const s of STREETS) {
    const zs = streetSegments(roads.edges, s).flatMap(([a, b]) => [a[1], b[1]]);
    assert.ok(Math.min(...zs) <= s.z0 + 1 && Math.max(...zs) >= s.z1 - 1, `${s.name}: ${Math.min(...zs)}..${Math.max(...zs)}`);
  }
});

test('the dressing covers both sides of Grant from the gate to Broadway, and Waverly', () => {
  const grant = fronts.filter((f) => f.street === 'Grant Ave'), waverly = fronts.filter((f) => f.street === 'Waverly Pl');
  assert.ok(grant.length >= 80, 'Grant fronts ' + grant.length);
  assert.ok(waverly.length >= 20, 'Waverly fronts ' + waverly.length);
  const zs = grant.map((f) => f.front.point(f.front.width / 2)[1]);
  assert.ok(Math.min(...zs) < -200 && Math.max(...zs) > 480, `Grant from ${Math.min(...zs)} to ${Math.max(...zs)}`);
  // both sides: the fronts face east and west
  assert.ok(grant.some((f) => f.front.out[0] > 0.8) && grant.some((f) => f.front.out[0] < -0.8));
  assert.ok(!fronts.some((f) => LEAVE_ALONE.has(f.id)), 'the pagodas and photo frontages are left alone');
});

test('the named shops on Grant get their own names on their boards', () => {
  const on = new Set(fronts.flatMap((f) => f.shops.map((s) => s.name)).filter(Boolean));
  // Far East Cafe is left out: its point is on the Commercial St wall, 33 m back from Grant, too far to move.
  for (const name of ['Li Po Cocktail Lounge', 'Eastern Bakery', 'Wok Shop', 'Canton Bazaar', 'Sweetheart Cafe', 'Vital Tea-Leaf']) assert.ok(on.has(name), name);
  const eastern = fronts.flatMap((f) => f.shops).find((s) => s.name === 'Eastern Bakery');
  assert.deepEqual(boardWords(eastern), { zh: OWN_CHINESE['Eastern Bakery'], en: 'Eastern Bakery' });
});

test('every sign is in Chinese characters, and every shop gets words for its trade', () => {
  for (const w of BLADE_WORDS) assert.match(w, han);
  assert.match(TIN_HOW.zh, han);
  for (const f of fronts) for (const s of f.shops) assert.match(boardWords(s).zh, han, s.id);
  assert.equal(tradeWord('A & K Jewelry', 'hardware'), '珠寶金行');
  assert.equal(tradeWord(null, 'restaurant'), '酒家');
  assert.equal(tradeWord('Mystery', 'nothing-known'), '禮品');
});

test('Tin How Temple is a four-storey building on Waverly, north of Clay St', () => {
  const t = fronts.find((f) => f.id === TIN_HOW.building && f.street === 'Waverly Pl');
  assert.ok(t, 'fronts Waverly');
  assert.equal(t.stories, 4);
  const [, z] = t.front.point(t.front.width / 2);
  assert.ok(z > 47 && z < 145, 'between Washington and Clay: ' + z);
});

test('the game queues the Chinatown build at its site and passes it the roads, the shops and the ground', () => {
  assert.deepEqual(LATE_SITES.chinatown, [...CHINATOWN_SITE]);
  const main = fs.readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  assert.match(main, /'chinatown-street': \[LATE_SITES\.chinatown, \(\) => import\('\.\/chinatown-street\/index\.js'\)\]/);
  assert.match(main, /chinatownStreetSteps\(scene, world, \{ quality, ground, roads \}\)/);
  assert.match(main, /chinatownStreet\?\.update\(camera\.position\)/);
  assert.match(main, /chinatownStreet\?\.setWeather\(weather\)/);
});

test('shops.json is up to date with the city files', async () => {
  const { chinatownShops } = await import('./make-shops.mjs');
  const shipped = JSON.parse(fs.readFileSync(new URL('./shops.json', import.meta.url))).shops;
  assert.deepEqual(shipped, chinatownShops());
});

test('the build asks the city only for the houses near it', () => {
  const packed = openColliderPack(new Uint8Array(fs.readFileSync(new URL('world.colliders.bin', tiles)))).tiles;
  const near = housesNear(packed), made = packed.reduce((n, tile) => n + housesMade(tile), 0);
  assert.ok(near.length > 300 && near.length < 1500, `${near.length} houses`);
  assert.ok(made < 2000, `${made} houses made`);
});

test('the build is deterministic and render-only, and stands on the game ground', () => {
  const src = fs.readFileSync(new URL('./index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /\.buildings\b/);
  assert.doesNotMatch(src, /Math\.random|Date\.now|performance\.now/);
  assert.doesNotMatch(src, /hideBuildings|collider|addBox/);
  assert.match(src, /ground\(x, z\)/);
});

async function build(quality, ground) {
  // A stand-in 2D canvas: the build paints its atlas, which node has no canvas for.
  const ctx = new Proxy({}, { get: (_, key) => key === 'measureText' ? () => ({ width: 10 }) : String(key).startsWith('create') ? () => ({ addColorStop() {} }) : () => {}, set: () => true });
  const had = globalThis.document;
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  try {
    const T = await import('three');
    const { chinatownStreetSteps } = await import('./index.js');
    // The city's packed tiles, as the game has them (the loose tile files hold fewer houses: the browser drew more).
    const packed = openColliderPack(new Uint8Array(fs.readFileSync(new URL('world.colliders.bin', tiles)))).tiles;
    const scene = new T.Scene();
    const steps = chinatownStreetSteps(scene, { tiles: packed }, { quality, ground, roads });
    let r = steps.next(), n = 0;
    while (!r.done) { r = steps.next(); n++; }
    return { result: r.value, scene, steps: n, T };
  } finally {
    globalThis.document = had;
  }
}

test('the whole of Chinatown builds from the real tiles, cheap to draw, and moves with the ground', async () => {
  const flat = (x, z) => 30 + 0 * x * z;
  const { result, scene, steps, T } = await build('high', flat);
  const info = result.info();
  assert.ok(info.fronts >= 100 && info.boards >= 80 && info.named >= 20, JSON.stringify(info));
  assert.ok(info.blades >= 30 && info.balconies >= 30 && info.eaves >= 30, JSON.stringify(info));
  assert.ok(info.stalls >= 4 && info.temple, JSON.stringify(info));
  assert.equal(info.atlasFull, 0, 'every sign has its own place in the atlas');
  // The MacBook test counted the first build at 56,966 (budget 45,000) and the frame twice as long: now about half that.
  assert.ok(info.triangles < 28000, `triangles ${info.triangles}`);
  assert.ok(info.meshes <= 12 && info.parts === 3, `meshes ${info.meshes}`);
  assert.ok(steps >= 8, 'built in steps: ' + steps);
  const box = new T.Box3().setFromObject(scene.getObjectByName('Chinatown'));
  assert.ok(box.min.y >= 30 - 0.01, 'nothing under the ground: ' + box.min.y);
  // At the Dragon Gate the far end of Grant (past Washington) is not drawn; at Grant and Clay the whole street is.
  const parts = scene.getObjectByName('Chinatown').children;
  result.update({ x: -1043, z: 600 });
  assert.deepEqual(parts.map((g) => g.visible), [true, true, false]);
  result.update({ x: -1106, z: 168 });
  assert.deepEqual(parts.map((g) => g.visible), [true, true, true]);
  result.update({ x: -2000, z: 140 });
  assert.equal(scene.getObjectByName('Chinatown').visible, false);
  // No shadow pass for any of it.
  scene.traverse((o) => { if (o.isMesh) assert.equal(o.castShadow, false, o.name); });
  result.dispose();
  // The same street 0.42 m higher (as a change to the ground might make it): the stalls rise with it.
  const lifted = await build('low', (x, z) => flat(x, z) + 0.42);
  const lb = new T.Box3().setFromObject(lifted.scene.getObjectByName('Chinatown'));
  assert.ok(Math.abs(lb.min.y - box.min.y - 0.42) < 0.01, `${lb.min.y} vs ${box.min.y}`);
  lifted.result.dispose();
});

test('it stays hidden until shown, and warming never holds it back or shows it', async () => {
  const { result, scene } = await build('low', (x, z) => 30 + 0 * x * z);
  const root = scene.getObjectByName('Chinatown');
  assert.equal(root.visible, false, 'hidden when built: the game warms its shaders first');
  const seen = [];
  const renderer = { initTexture() {}, compileAsync: (obj) => { seen.push(obj.visible); return Promise.resolve(); } };
  await result.warm(renderer, {}, scene);
  assert.deepEqual(seen, [true], 'compiled while visible (compile skips what is hidden)');
  assert.equal(root.visible, false, 'and hidden again after');
  // A compile that never finishes, or one that throws, still lets it be shown.
  const t = Date.now();
  await result.warm({ compileAsync: () => new Promise(() => {}) }, {}, scene, 50);
  assert.ok(Date.now() - t < 1000);
  await result.warm({ initTexture() { throw Error('lost context'); } }, {}, scene, 50);
  await result.warm({ compileAsync: () => Promise.reject(Error('no')) }, {}, scene, 50);
  assert.equal(root.visible, false);
  // Shown only near Chinatown: a player who has left by then does not get it drawn.
  result.update({ x: -3000, z: 900 });
  assert.equal(root.visible, false);
  result.update({ x: -1106, z: 168 });
  assert.equal(root.visible, true);
  result.dispose();
});

test('the game shows Chinatown only after warming it, where the camera is then and in the light that the start has', () => {
  const main = fs.readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  // (near the start the signs are there before `weather` is, and the first applyWeather() can come before they are warm)
  assert.match(main, /r => \{ r\.setWeather\(startingWeather\); r\.warm\(renderer, camera, scene\)\.then\(\(\) => \{ chinatownStreet = r; r\.update\(camera\.position\); \}\); \}, r => r\.setWeather\(weather\)\);/);
});
