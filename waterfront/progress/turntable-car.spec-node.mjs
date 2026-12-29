// The car on the garage's turntable: its pictures are its own, and the car chosen last is the one that stands there (turntable-car.mjs, issue 793).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BufferGeometry, Group, Mesh, MeshStandardMaterial, Texture, TextureLoader } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createTurntableCar, forTurntable, ownCar, texturesOf } from './turntable-car.mjs';

const picture = () => ({ width: 8, height: 4, closed: 0, close() { this.closed++; } });
function model() {
  const map = new Texture(picture()), orm = new Texture(picture()), glow = map.clone(), shape = new BufferGeometry(), root = new Group(); // (glow: the same picture as map, worn in another way)
  root.add(new Mesh(shape, new MeshStandardMaterial({ map, roughnessMap: orm, metalnessMap: orm })), new Mesh(shape, [new MeshStandardMaterial({ map }), new MeshStandardMaterial({ emissiveMap: glow })]), new Group());
  return { root, map, orm, glow, shape };
}

test('the loader asks for pictures of its own, before the city’s', () => {
  let options = { premultiplyAlpha: 'none' };
  const textureLoader = { isImageBitmapLoader: true, get options() { return options; }, setOptions(next) { options = next; } };
  forTurntable({ textureLoader }).beforeRoot();
  assert.deepEqual(options, { premultiplyAlpha: 'none', fcUrgent: true, fcElsewhere: true });
});

test('a browser in which three reads pictures as <img> gives this car bitmaps too, from the same place', (t) => {
  const usual = new TextureLoader(), manager = {}, requestHeader = { a: 'b' }, parser = { textureLoader: usual, options: { manager, crossOrigin: 'use-credentials', requestHeader } };
  const phone = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15' };
  for (const [key, value] of [['createImageBitmap', undefined], ['navigator', phone]]) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => { if (old) Object.defineProperty(globalThis, key, old); else delete globalThis[key]; });
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  forTurntable(parser).beforeRoot();
  assert.equal(parser.textureLoader, usual, 'a browser without bitmaps');
  globalThis.createImageBitmap = async () => picture();
  globalThis.navigator = { userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:97.0) Gecko/20100101 Firefox/97.0' };
  forTurntable(parser).beforeRoot();
  assert.equal(parser.textureLoader, usual, 'an old Firefox makes bitmaps, but takes no options for them');
  globalThis.navigator = phone;
  forTurntable(parser).beforeRoot();
  const own = parser.textureLoader;
  assert.ok(own.isImageBitmapLoader);
  assert.deepEqual([own.manager, own.crossOrigin, own.requestHeader], [manager, 'use-credentials', requestHeader]);
  assert.deepEqual(own.options, { premultiplyAlpha: 'none', fcUrgent: true, fcElsewhere: true });
});

test('the page’s copy of a picture goes when the chip has it in every way the car wears it, and the rest when the car leaves', () => {
  const { root, map, orm, glow, shape } = model(), shared = map.image, other = orm.image, gone = [];
  assert.deepEqual(new Set(texturesOf(root)), new Set([map, orm, glow]));
  for (const thing of [map, orm, glow, shape]) thing.addEventListener('dispose', () => gone.push(thing));
  const car = ownCar(root);
  assert.equal(car.root, root);
  map.onUpdate(map);
  assert.equal(shared.closed, 0, 'the lamps wear it too, and are not sent yet');
  glow.onUpdate(glow);
  assert.equal(shared.closed, 1);
  assert.deepEqual([map.image.width, map.image.height, map.source.dataReady, other.closed], [8, 4, false, 0], 'three still reads the size');
  assert.deepEqual(gone, []);
  car.free();
  assert.deepEqual([shared.closed, other.closed], [1, 1], 'also one that was never drawn');
  assert.deepEqual(new Set(gone), new Set([map, orm, glow, shape]));
});

/** The turntable with files that come when the test says so. */
function turntable() {
  const files = {}, seen = { stands: null, freed: [], painted: [], note: '', refuses: '' };
  let coat = 'red';
  const car = createTurntableCar({
    load: (id) => new Promise((come, fail) => { (files[id] ??= []).push({ come: () => come({ root: id, free: () => seen.freed.push(id) }), fail }); }),
    put: (root) => { if (root && root === seen.refuses) throw Error('no place'); seen.stands = root; },
    coatOf: () => coat,
    paint: (root, id, next) => { seen.painted.push(`${root} ${next}`); },
    say: (what) => { seen.note = what; },
  });
  const settle = () => new Promise((done) => setImmediate(done));
  return { car, files, seen, choose: (id) => car.show(id), coat: (next) => { coat = next; }, async comes(id, n = 0) { files[id][n].come(); await settle(); }, async fails(id) { files[id][0].fail(Error('no line')); await settle(); } };
}

test('a car stands there when its file has come, in the paint on view', async () => {
  const { car, files, seen, choose, coat, comes } = turntable();
  choose('taxi');
  assert.deepEqual([seen.stands, seen.note, car.shown()], [null, 'loading', null]);
  coat('blue'); choose('taxi'); // (another paint while the car is on its way)
  assert.equal(files.taxi.length, 1, 'its file is read once');
  await comes('taxi');
  assert.deepEqual([seen.stands, seen.note, car.shown(), seen.painted], ['taxi', '', 'taxi|blue', ['taxi blue']]);
  choose('taxi');
  assert.deepEqual(seen.painted, ['taxi blue'], 'nothing new');
  coat('green'); choose('taxi');
  assert.deepEqual([seen.painted.at(-1), car.shown()], ['taxi green', 'taxi|green']);
});

test('taxi, sedan and back to the taxi: the sedan does not come after that', async () => {
  const { car, seen, choose, comes } = turntable();
  choose('taxi'); await comes('taxi');
  choose('sedan'); choose('taxi');
  assert.equal(seen.note, '');
  await comes('sedan');
  assert.deepEqual([seen.stands, car.shown(), seen.freed], ['taxi', 'taxi|red', ['sedan']]);
});

test('the car chosen last stands there, in whatever order the files come, and the others are given back', async () => {
  const { car, files, seen, choose, comes } = turntable();
  choose('taxi'); choose('sedan'); choose('van');
  await comes('van'); await comes('taxi'); await comes('sedan');
  assert.deepEqual([seen.stands, car.shown(), seen.note, seen.freed], ['van', 'van|red', '', ['taxi', 'sedan']]);
  choose('sedan');
  assert.deepEqual([seen.stands, seen.note, files.sedan.length], ['van', 'loading', 2], 'the old car stays until the new one is there');
  await comes('sedan', 1);
  assert.deepEqual([seen.stands, seen.freed], ['sedan', ['taxi', 'sedan', 'van']]);
});

test('a garage that closes gives its car back, and the one on its way', async () => {
  const { car, files, seen, choose, comes } = turntable();
  choose('taxi'); await comes('taxi');
  choose('sedan');
  car.empty();
  assert.deepEqual([seen.freed, car.shown(), seen.note], [['taxi'], null, '']);
  await comes('sedan');
  assert.deepEqual([seen.freed, car.shown(), seen.stands], [['taxi', 'sedan'], null, 'taxi'], 'nothing is put into a closed garage');
  choose('van'); car.empty(); choose('van'); // (closed, and open again at once)
  await comes('van');
  assert.deepEqual([seen.freed.at(-1), seen.note, car.shown()], ['van', 'loading', null]);
  await comes('van', 1);
  assert.deepEqual([car.shown(), files.van.length, seen.note], ['van|red', 2, '']);
});

test('a file that does not come leaves no other car under its name, and the player can try again', async (t) => {
  const { car, files, seen, choose, comes, fails } = turntable();
  t.mock.method(console, 'warn', () => {});
  choose('taxi'); await comes('taxi');
  choose('sedan'); await fails('sedan');
  assert.deepEqual([seen.stands, car.shown(), seen.note, seen.freed, console.warn.mock.callCount()], [null, null, 'failed', ['taxi'], 1]);
  choose('sedan');
  assert.deepEqual([seen.note, files.sedan.length], ['loading', 2]);
  await comes('sedan', 1);
  assert.deepEqual([seen.stands, car.shown(), seen.note, seen.freed], ['sedan', 'sedan|red', '', ['taxi']]);
  choose('van'); choose('sedan'); await fails('van');
  assert.deepEqual([seen.stands, seen.note], ['sedan', ''], 'nobody asks for that one any more');
});

test('a car that cannot be put there is given back like one that did not come', async (t) => {
  const { car, seen, choose, comes } = turntable();
  t.mock.method(console, 'warn', () => {});
  choose('taxi'); await comes('taxi');
  seen.refuses = 'sedan';
  choose('sedan'); await comes('sedan');
  assert.deepEqual([seen.stands, car.shown(), seen.note, new Set(seen.freed), seen.freed.length], [null, null, 'failed', new Set(['taxi', 'sedan']), 2]);
  seen.refuses = '';
  choose('sedan'); await comes('sedan', 1);
  assert.deepEqual([seen.stands, car.shown(), seen.note, seen.freed.length], ['sedan', 'sedan|red', '', 2]);
});

test('the garage reads a copy of its own of a car that is also in the streets', async (t) => {
  const read = [];
  t.mock.method(GLTFLoader.prototype, 'loadAsync', async function (url) {
    const scene = new Group(), body = new Group(), paint = new MeshStandardMaterial({ map: new Texture(picture()) });
    paint.name = 'paint'; body.name = 'sedan'; body.add(new Mesh(new BufferGeometry(), paint)); scene.add(body);
    read.push([url.split('/').at(-1), this.pluginCallbacks.includes(forTurntable)]);
    return { scene };
  });
  const { vehicleFamilyTiers } = await import('../family-models.js'), { loadCarModel } = await import('./garage-view.js');
  const { near } = await vehicleFamilyTiers('sedan'), before = read.length;
  assert.ok(read.every(([, own]) => !own), 'the streets’ loader is an ordinary one');
  const one = await loadCarModel('sedan', undefined), two = await loadCarModel('sedan', undefined);
  assert.deepEqual(read.slice(before), [['sedan.lod0.glb', true], ['sedan.lod0.glb', true]]);
  const [streets, first, second] = [near, one.root, two.root].map((root) => texturesOf(root)[0].source);
  assert.equal(new Set([streets, first, second]).size, 3, 'no picture belongs to two of them');
  one.free();
  assert.deepEqual([streets.data.closed, second.data.closed], [0, 0]);
});

test('by its text, the garage asks for the car on view, says how that goes, and empties the turntable when it closes', () => { // (what it does is seen in the running game)
  const code = readFileSync(new URL('./garage-view.js', import.meta.url), 'utf8');
  assert.match(code, /function showCar\(\) \{ if \(table\) standing\.show\(viewCar\); \}/);
  assert.match(code, /say: \(what\) => \{ loading\.hidden = !what; loading\.textContent = what === 'failed' \? 'This car did not load\. Choose it again\.' : 'Loading car…'; \},/);
  const close = code.slice(code.indexOf('  function close() {'));
  assert.ok(close.indexOf('standing.empty();') > 0 && close.indexOf('standing.empty();') < close.indexOf('table?.dispose();'));
});
