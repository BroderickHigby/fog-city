// After the first frame the near street's files go before everything else, and the loading picture waits for no others.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs, { readFileSync } from 'node:fs';
import { FIRST_M, FULL_LOOK_MS, FULL_MS, NEAR_ALONE_MS, NEAR_STUCK_MOST_MS, NEAR_STUCK_MS, REST_AT_ONCE, createNearFirst, inPicture, startView } from './near-first.mjs';
import { distanceTo, makeClassifier } from './policy.mjs';
import { usedAt } from './used-at.mjs';
import { OPENING } from './opening-plan.mjs';

const policy = JSON.parse(fs.readFileSync(new URL('./policy.json', import.meta.url), 'utf8'));
const rules = makeClassifier(policy, { base: 'http://127.0.0.1:4173/' });
const FERRY = { x: -30, y: 4, z: -60 }, MARINA = { x: -4078, y: 4, z: -999 };
function bench(at = FERRY) {
  const alarms = [], clock = { ms: 0 }, line = { rate: 0 }, picture = { stands: false };
  const street = createNearFirst({ policy, rules, viewer: () => at, rate: () => line.rate, pictured: () => picture.stands, after: (fn, ms) => alarms.push([fn, ms]), now: () => clock.ms });
  return { street, alarms, clock, line, picture };
}
const turn = () => new Promise((r) => setImmediate(r));

test('the trees, the lamps and the parked cars down the street go first, the detailed cars and the wall pictures do not', () => {
  const { street } = bench();
  for (const key of ['models/vegetation/palm-feather-a_lod1.glb', 'models/street/lamp-promenade_lod1.glb', 'models/waterfront-fleet/distance-bodies.glb']) {
    assert.ok(fs.existsSync(new URL('../../public/' + key, import.meta.url)), key + ' is missing');
    assert.equal(street.is(key), true, key);
  }
  for (const key of ['models/waterfront-fleet/sedan.lod0.glb', 'textures/surfaces/road-paint_albedo.webp', 'models/not-in-the-policy.glb']) assert.equal(street.is(key), false, key);
  const files = fs.readdirSync(new URL('../../public/models/', import.meta.url), { recursive: true }).map((name) => `models/${name}`);
  const parts = ['waterfront/cloud-strip/cumulus.webp'].filter((key) => fs.existsSync(new URL('../../' + key, import.meta.url)));
  for (const pattern of [...policy.first, ...policy.standIn]) assert.ok([...files, ...parts].some((key) => new RegExp(pattern).test(key)), pattern + ' names no file');
});

test('a file that is used right here goes first, unless something stands in for it', () => {
  const statue = 'models/r-evolution.glb', palace = 'models/palace-of-fine-arts.glb', ferry = 'models/ferry-building.glb';
  assert.equal(bench().street.is(statue), true);
  assert.equal(bench(MARINA).street.is(statue), false, 'miles away it waits like the others');
  assert.equal(bench().street.is(palace), false);
  assert.equal(bench({ x: -4819 + FIRST_M - 10, y: 4, z: -824 }).street.is(palace), true);
  assert.equal(bench().street.is(ferry), false, 'its preview has the same shape');
  const copied = createNearFirst({ policy, rules, viewer: () => FERRY, standIn: (key) => key === statue });
  assert.deepEqual([copied.is(statue), copied.is('models/vegetation/palm-feather-a_lod1.glb')], [false, true], 'the city is built with a small copy of it');
  assert.equal(bench(null).street.is(statue), false, 'no camera yet');
  assert.equal(bench().street.is(null), false, 'an address without a key');
});

test('a part of the game tells where it uses a file: only what is drawn in the near street goes first', () => {
  const { street } = bench(), v = FERRY, near = [v.x + 60, v.z], far = [v.x, v.z + 5000];
  const light = 'models/street/test-bench_lod1.glb', full = 'models/street/test-bench.glb', pine = 'models/vegetation/test-pine.glb';
  assert.equal(street.is(light), true, 'nothing told: the kind of file decides');
  const held = rules.placesFor(light);
  assert.equal(held, null);
  usedAt([light], [far, near]);
  usedAt([full], [far, near], { reach: 32 });
  assert.equal(street.is(light), true);
  assert.equal(street.is(full), false, 'the full model is drawn within 32 m, and the nearest bench stands 60 m away');
  const beside = bench({ x: near[0] + 20, y: 4, z: near[1] }).street;
  assert.equal(beside.is(full), true, 'after a jump next to a bench');
  const stood = 'models/street/test-lamp.glb';
  usedAt([stood], [near], { reach: 32, light: true });
  assert.equal(beside.is(stood), false, 'the light model stands there until the full one comes');
  assert.equal(distanceTo(rules.placesFor(stood), { x: near[0] + 20, z: near[1] }), 20, 'and it still comes before what is farther away');
  // Thousands of trees: only the metres to the nearest one. Several parts may plant one kind.
  usedAt([pine], 4603, { reach: 4700 });
  assert.equal(street.is(pine), false);
  const place = rules.placesFor(pine);
  assert.equal(distanceTo(place, v), 4603);
  usedAt([pine], Infinity);
  assert.equal(distanceTo(place, v), 4603);
  usedAt([pine], 120, { reach: 110 });
  assert.equal(distanceTo(place, v), 120, 'a file that already waits is sorted by what is told later');
  assert.equal(street.is(pine), false, 'this one is drawn from 110 m on');
  usedAt([pine], 400);
  assert.equal(street.is(pine), true);
  assert.equal(distanceTo(rules.placesFor(full), null), Infinity, 'no camera yet');
});

test('everything else goes when the near city is in, or after a while on a line that takes too long', () => {
  const quick = bench();
  let gone = 0;
  quick.street.begin(() => gone++);
  assert.equal(quick.street.open, false);
  assert.equal(quick.alarms[0][1], NEAR_ALONE_MS);
  quick.street.finish();
  assert.equal(gone, 1);
  assert.equal(quick.street.open, true);
  quick.alarms[0][0](); quick.street.finish();
  assert.equal(gone, 1, 'once');
  const slow = bench();
  slow.street.begin(() => gone++);
  slow.alarms[0][0]();
  assert.equal(gone, 2);
  // The near city can be in before the gate has seen the first frame.
  const early = bench();
  early.street.finish();
  early.street.begin(() => gone++);
  assert.equal(gone, 3);
  assert.equal(early.alarms.length, 0);
});

test('who asks for a model of the street or of a tree says where it stands: a bench a mile away is none of the near street', () => {
  // (Nobody told the place of the Panhandle's benches: on California Street, a mile from there, the loading picture waited for the full model. 2026-12-30)
  const WATERFRONT = new URL('../', import.meta.url);
  const known = {
    'alamo-square/park.js models/vegetation/*': 'no such file is asked for: conifers.js draws the trees',
    'lombard/props.js models/street/lamp-cobra_lod1.glb': 'the light mast lamp stands on every street',
    'pier39-night/plan.mjs models/street/lamp-promenade_lod1.glb': 'index.js beside it tells the place',
    'street-canopy/bake-page.js models/vegetation/*': 'a page of the bake, not of the game',
  };
  /** The models that a text names. One whose name is put together there: its folder and a star (so two calls for one folder count as one here). */
  const modelsIn = (text) => [...text.matchAll(/models\/(?:street|vegetation)\/[^'"`]*/g)].map(([name]) => name.replace(/\$\{[^]*|(?<=\/)$/, '*'));
  const untold = [];
  for (const file of fs.readdirSync(WATERFRONT, { recursive: true })) {
    if (!/\.m?js$/.test(file) || /spec-node|^load-time/.test(file)) continue;
    let code = readFileSync(new URL(file, WATERFRONT), 'utf8').replace(/\/\*[^]*?\*\/|(?<=^|\s)\/\/.*$/gm, '');
    if (!modelsIn(code).length) continue;
    // what the calls of usedAt name, themselves or through a constant of this file
    const calls = [...code.matchAll(/\busedAt\(/g)].map(({ index }) => { let open = 0, end = index + 6; do open += { '(': 1, ')': -1 }[code[end++]] ?? 0; while (open); return code.slice(index, end); });
    const constants = new Map([...code.matchAll(/\bconst (\w+) = (.*)/g)].map(([, name, value]) => [name, value]));
    const told = (text, deep = 3) => [...modelsIn(text), ...(deep ? [...new Set(text.match(/\w+/g))].flatMap((word) => (constants.has(word) ? told(constants.get(word), deep - 1) : [])) : [])];
    const its = new Set(calls.flatMap((call) => told(call)));
    for (const call of calls) code = code.replace(call, '');
    for (const model of new Set(modelsIn(code))) if (!its.has(model) && !its.has(model.replace(/[^/]*$/, '*'))) untold.push(`${file} ${model}`);
  }
  assert.deepEqual(untold.sort(), Object.keys(known));
});

test('a file that one part needs a mile away and another one right here is one of the near street', () => {
  const file = 'models/street/a-bench-of-two-parts.glb', { street } = bench();
  usedAt([file], [[-4700, 2500]], { reach: 300 });
  assert.equal(street.is(file), false);
  usedAt([file], 0);
  assert.equal(street.is(file), true);
  // so the part that places its things round the camera everywhere has to tell it as well
  const layer = readFileSync(new URL('../street-furniture-layer.js', import.meta.url), 'utf8');
  assert.match(layer, /usedAt\(\['models\/street\/' \+ light\], 0\);/);
});

test('at the first race the dog and the detailed far body wait for the near street: nobody walks a dog there, and few people are near', async () => {
  const { street } = bench();
  let in_ = false;
  street.free.then(() => { in_ = true; });
  await turn();
  assert.equal(in_, false);
  street.finish(); await turn();
  assert.equal(in_, true);
  const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');
  const main = read('../main.js'), view = read('../promenade/view.js');
  // (at the other opening races somebody may walk a dog beside the grid: sticky/opening-starts.mjs. On a slow line it comes a moment later there too:
  // the dog and the detailed animation are 0.77 MB, half a second at 12 Mbit/s, for the people more than 32 m away)
  assert.match(main, /const ferryStart = Boolean\(startPick\?\.opening\) && startPick\.race === FERRY_START;/);
  assert.match(main, /const afterStreet = ferryStart \|\| slowLine\(\) \? afterNearStreet\(\) : null;/);
  assert.match(main, /extras\?\.walks\?\.\(cityFiles, afterStreet\)/);
  assert.match(main, /loadPromenadeAssets\(CITY_ASSET_ROOT, walks, \{ after: afterStreet \}\)/);
  assert.match(view, /const behind = load => after \? \{later:after\.then\(load\)\} : load\(\);/);
  assert.match(view, /meta, behind\(\(\)=>animation\(0\)\), animation\(1\)/);
  assert.match(view, /behind\(\(\)=>loader\.loadAsync\(walkingDogUrl\)/);
  // The page asks for the packed files itself: the detailed one (the first) after the near street, the light one with the city's files.
  assert.match(read('../build.mjs'), /walks: \(after, detailed\) => [^]*?if \(i \|\| !detailed\) return Promise\.resolve\(after\)[^]*?const load = late\(file, size\);\s+return detailed\.then\(\(\) => load\(\)\);/);
  assert.ok(OPENING.late.includes('assets/walk-1-*.bin') && ![...OPENING.first, ...OPENING.late].some((file) => /walk-0|walking-dog/.test(file)), 'the bar counts what the first frame waits for');
});

test('on a slow line what nobody waits for comes when the loading picture has gone, not beside the last files that it waits for', async () => {
  const slowLine = 1.5e6, quickLine = 12.5e6;
  for (const [rate, stands, atOnce] of [[slowLine, true, false], [slowLine, false, true], [quickLine, true, true], [0, true, true]]) {
    const { street, line, picture } = bench();
    let in_ = false;
    line.rate = rate; picture.stands = stands;
    street.free.then(() => { in_ = true; });
    await turn();
    assert.equal(in_, false, 'the near street has the line to itself');
    street.finish(); await turn();
    assert.equal(in_, atOnce, `${rate * 8 / 1e6} Mbit/s, ${stands ? 'behind the picture' : 'no picture'}`);
    picture.stands = false; street.shown(); await turn();
    assert.equal(in_, true);
  }
  // A picture that never goes holds nothing for ever.
  const { street, line, picture, alarms } = bench();
  let in_ = false;
  line.rate = slowLine; picture.stands = true;
  street.free.then(() => { in_ = true; });
  street.finish(); await turn();
  assert.equal(in_, false);
  alarms.at(-1)[0](); await turn();
  assert.equal(in_, true);
  const gate = readFileSync(new URL('./index.js', import.meta.url), 'utf8');
  assert.match(gate, /pictured: \(\) => picture > 0/);
  assert.match(gate, /afterNearStreet = \(\) => \(ON \? street\.free : null\);/);
});

test('the rest of the city goes a few files at a time, and not beside a file of the near street', async () => {
  const { street, clock } = bench();
  assert.equal(street.room, false, 'the near street is not in');
  street.finish();
  const ends = [];
  for (; street.room; ) street.track(new Promise((r) => ends.push(r)), false);
  assert.equal(ends.length, REST_AT_ONCE);
  assert.equal(street.flying, 0, 'the picture does not wait for them');
  let near;
  street.track(new Promise((r) => { near = r; })); // (a bench on the player's sidewalk, asked for a little later)
  ends[0](); await turn();
  assert.equal(street.rest, REST_AT_ONCE - 1);
  assert.equal(street.room, false, 'the bench has the line');
  near(); await turn();
  assert.equal(street.room, true);
  street.track(new Promise(() => {})); // (one that never comes)
  assert.equal(street.room, false);
  clock.ms += NEAR_STUCK_MS + 1;
  assert.equal(street.room, true);
});

test('a large file of the near street that is still on its way does not hang: nothing goes in front of it', async () => {
  const { street, clock, line } = bench();
  line.rate = 1.5e6; // (12 Mbit/s. The start in Golden Gate Park sees the Academy of Sciences, 3.7 MB, and waited for it behind 9 MB of car bodies.)
  street.finish();
  let mask, academy;
  street.track(new Promise((r) => { mask = r; })); street.track(new Promise((r) => { academy = r; }));
  clock.ms += NEAR_STUCK_MS - 500;
  mask(); await turn(); // (the line brings something: it works)
  clock.ms += NEAR_STUCK_MS - 500;
  assert.equal(street.room, false, 'the last file came less than six seconds ago');
  academy(); await turn();
  assert.equal(street.room, true);

  // On a phone line of 3.4 Mbit/s that file alone takes nine seconds.
  line.rate = 0.425e6;
  street.track(new Promise(() => {}));
  clock.ms += 10_000;
  assert.equal(street.room, false, 'it may still be on its way');
  clock.ms += 10_001;
  assert.equal(street.room, true, 'one that never comes holds nothing up for ever');
  line.rate = 0.01e6;
  street.track(new Promise(() => {}));
  clock.ms += NEAR_STUCK_MOST_MS + 1;
  assert.equal(street.room, true, 'however slow the line is');
});

test('before the camera stands at the start, its street is the near one, not the Ferry Building\'s', () => {
  const pier = 'waterfront/deck-surfaces/marine-concrete_albedo.webp', way = [{ x: -4361, z: 4185, heading: Math.PI / 2 }, { x: -4336, z: 4185, heading: Math.PI / 2 }];
  const is = (viewer) => createNearFirst({ policy, rules, viewer: () => viewer }).is(pier);
  assert.equal(is({ x: 0, y: 0, z: 0, dx: 0, dz: -1, side: 1 }), true, 'the piers stand beside the place where a camera begins');
  assert.equal(is(startView(way)), false, 'Market Street is three miles away');
  const { x, z, dx, dz } = startView(way);
  assert.deepEqual([x, z, Math.round(dx), Math.round(dz) + 0], [-4361, 4185, 1, 0], 'it looks along its street');
  assert.deepEqual([startView(null), startView([])], [null, null], 'a visit without a race of its own has no such place');
  const gate = readFileSync(new URL('./index.js', import.meta.url), 'utf8');
  assert.match(gate, /const eye = \(\) => \(ahead \? null : startView\(globalThis\.__fcAirPhase\?\.way\)\) \?\? viewer\?\.\(\);/);
  assert.equal(gate.match(/viewer\?\.\(\)/g).length, 1, 'every part of the gate asks the same');
});

test('what stands behind the player goes first too, but the picture does not wait for it', () => {
  // (he looks north, -z; the picture is as wide as it is far away: 45 degrees to each side)
  const v = { x: 0, y: 4, z: 0, dx: 0, dz: -1, side: 1 };
  for (const [at, seen] of [[[0, -200], true], [[190, -200], true], [[320, -200], false], [[0, 200], false], [[40, 30], true]]) assert.equal(inPicture(at, v), seen, String(at));
  assert.equal(inPicture([0, 200], { ...v, side: Infinity }), true, 'straight down there is no way ahead');
  let at = v;
  const { street } = bench(), here = createNearFirst({ policy, rules, viewer: () => at }), never = () => new Promise(() => {});
  assert.equal(street.left, 0);
  const files = { ahead: [[0, -300]], behind: [[0, 300]], both: [[0, 300], [0, -300]], tooFar: [[0, 300], [0, -FIRST_M - 1]] };
  for (const [name, places] of Object.entries(files)) usedAt([`models/street/test-${name}.glb`], places);
  usedAt(['models/street/test-small.glb'], [[0, -300]], { reach: 100 }); // (drawn within 100 m)
  usedAt(['models/vegetation/test-many.glb'], 120); // (thousands, the nearest 120 m away: they may be anywhere)
  for (const [key, left] of [['models/street/test-ahead.glb', 1], ['models/street/test-behind.glb', 1], ['models/street/test-both.glb', 2], ['models/street/test-tooFar.glb', 2],
    ['models/street/test-small.glb', 2], ['models/vegetation/test-many.glb', 3], ['models/street/nobody-told.glb', 4]]) {
    here.track(never(), true, key);
    assert.equal(here.left, left, key);
  }
  assert.equal(here.flying, 7, 'the rest of the city waits for all of them');
  at = { ...v, dz: 1 }; // (he turns around)
  assert.equal(here.left, 5);
  at = null;
  assert.equal(here.left, 7, 'no camera yet');
});

test('the picture waits for the files that are still on the line', async () => {
  const { street } = bench();
  let land, lose;
  street.track(new Promise((r) => { land = r; }));
  street.track(new Promise((_, r) => { lose = r; })).catch(() => {});
  assert.equal(street.flying, 2);
  land(); await turn();
  assert.equal(street.flying, 1);
  lose(new Error('gone')); await turn();
  assert.equal(street.flying, 0, 'a file that does not come does not hold it');
});

/** A start whose first half minute goes north; the camera behind the car looks that way. */
function wayBench() {
  const way = Array.from({ length: 37 }, (_, i) => ({ x: FERRY.x, z: FERRY.z - 25 * i, heading: 0 })), clock = { ms: 0 }, now = { way }, line = { rate: 0 };
  const eye = { x: FERRY.x, y: 6, z: FERRY.z + 7, dx: 0, dz: -1, side: 1 };
  return { way, clock, now, eye, line, street: createNearFirst({ policy, rules, viewer: () => eye, way: () => now.way, rate: () => line.rate, now: () => clock.ms }) };
}
const SEDAN = 'models/waterfront-fleet/sedan.lod0.glb', WALKER = 'models/crowd/Male_Adult_04.glb';

test('the full models of the start come before what stands along the way of the first half minute, and people after it', () => {
  const { street, now, eye } = wayBench();
  const near = 'models/street/test-near-bench.glb', behind = 'models/street/test-behind-bench.glb', beside = 'models/street/test-way-bench.glb', off = 'models/street/test-off-bench.glb', seen = 'models/test-way-tower.glb';
  usedAt([near], [[FERRY.x + 10, FERRY.z - 20]], { reach: 32, light: true });
  usedAt([behind], [[FERRY.x, FERRY.z + 140]], { reach: 150, light: true });
  usedAt([beside], [[FERRY.x + 20, FERRY.z - 700]], { reach: 32 });
  usedAt([off], [[FERRY.x + 300, FERRY.z - 700]], { reach: 32 });
  usedAt([seen], [[FERRY.x, FERRY.z - 25]], { ahead: true });
  const turns = () => [SEDAN, near, beside, seen, behind, WALKER, off, null].map((key) => street.aheadOf(key));
  assert.deepEqual(turns(), [3, 3, 2, 2, 2, 1, 0, 0]);
  // (once the picture is gone the car drives away from what the start showed)
  street.shown();
  eye.z -= 300;
  assert.deepEqual(turns(), [3, 3, 2, 2, 2, 1, 0, 0]);
  now.way = null;
  assert.deepEqual(turns(), [0, 0, 0, 0, 0, 0, 0, 0], 'where nobody knows the way, nothing has a turn');
});

test('on a slow line only the near street\'s own files go while the loading picture stands, and it waits for no full model', () => {
  const { street, line } = wayBench();
  street.finish();
  const tile = { first: true, next: 0 }, car = { first: false, next: 3 }, bench = { first: false, next: 2 }, far = { first: false, next: 0 };
  // Behind the picture; behind it while the way of the first half minute is made; in that half minute; later.
  const go = () => [{ behind: true }, { behind: true, ahead: true }, { ahead: true }, {}].map((when) => [tile, car, bench, far].filter((turn) => street.lets(turn, when)).length);
  for (const mbps of [0, 50, 100, Infinity]) { // (0: nobody knows)
    line.rate = mbps * 1e6 / 8;
    assert.deepEqual(go(), [2, 3, 3, 4], mbps + ' Mbit/s');
    assert.equal(street.waitsFull([SEDAN]), 1, mbps + ' Mbit/s: the full models come');
  }
  for (const mbps of [3.4, 12, 25]) {
    line.rate = mbps * 1e6 / 8;
    assert.deepEqual(go(), [1, 1, 3, 4], mbps + ' Mbit/s');
    assert.equal(street.waitsFull([SEDAN]), 0, 'it would wait for a file that does not come');
  }
  const gate = readFileSync(new URL('./index.js', import.meta.url), 'utf8');
  assert.match(gate, /if \(!street\.lets\(turn, when\)\) break;\n\s+letGo\(turn\);/, 'the gate asks');
  assert.match(gate, /left: \(\) => street\.left \+ \(street\.slow \? 0 : street\.leftAhead\(/, 'and the loading bar counts no file that does not come');
  assert.match(gate, /const line = ON \? watchLine\(\) : null;/, 'on a phone and in Safari too, where no file comes before its turn');
});

test('the picture waits for the full models of the start while they come quickly', async () => {
  const { street, clock } = wayBench(), beside = 'models/street/test-way-bench.glb', land = [];
  const ask = (key) => street.track(new Promise((r) => land.push(r)), false, key);
  for (let i = 0; i < 4; i++) ask(SEDAN);
  ask(beside); ask(WALKER);
  assert.deepEqual([street.waitsFull(), street.waitsFull([SEDAN, beside, WALKER]), street.leftAhead([SEDAN, beside])], [4, 5, 8]);
  clock.ms = FULL_LOOK_MS;
  land.shift()(); land.shift()(); await turn();
  assert.equal(street.waitsFull(), 2, 'two of four in a quarter of the time: the others will be in');
  land.shift()(); land.shift()(); await turn();
  assert.deepEqual([street.waitsFull(), street.leftAhead()], [0, 2], 'the way and the people are not waited for');
});

test('a slow line keeps nobody waiting for a full model', async () => {
  const slow = wayBench();
  slow.street.track(new Promise(() => {}), false, SEDAN);
  assert.equal(slow.street.waitsFull(), 1);
  slow.clock.ms = FULL_LOOK_MS;
  assert.equal(slow.street.waitsFull(), 0, 'nothing came at all');
  // one that hangs ends the wait too
  const hangs = wayBench(), land = [];
  for (let i = 0; i < 9; i++) hangs.street.track(new Promise((r) => { if (i) land.push(r); }), false, SEDAN);
  assert.equal(hangs.street.waitsFull(), 9);
  for (const come of land) come();
  await turn();
  hangs.clock.ms = .8 * FULL_MS;
  assert.equal(hangs.street.waitsFull(), 1);
  hangs.clock.ms = FULL_MS;
  assert.equal(hangs.street.waitsFull(), 0);
  hangs.clock.ms = 0;
  assert.equal(hangs.street.waitsFull(), 0, 'it is over for this start');
  hangs.now.way = hangs.way.slice();
  assert.equal(hangs.street.waitsFull(), 1, 'another race, another start');
});

test('the policy names files that exist for the bodies that come before the drive', () => {
  const files = fs.readdirSync(new URL('../../public/models/', import.meta.url), { recursive: true }).map((name) => `models/${name}`);
  for (const pattern of [...policy.bodies, ...policy.ahead]) assert.ok([...files, 'waterfront/bay-water/shore-distance.png'].some((key) => new RegExp(pattern).test(key)), pattern + ' names no file');
});

test('what is asked for when the near city is built is for something farther away: the picture does not wait for it', async () => {
  const { street } = bench(), wall = 'waterfront/marina-houses/textures/cast-stone_albedo.webp';
  street.finish();
  assert.equal(street.is(wall), true, 'this stone stands next to the start and on the piers half a mile up the street');
  let land;
  street.track(new Promise((r) => { land = r; }), true, wall);
  assert.equal(street.left, 1, 'a house of the near city asks for it');
  street.built = true;
  street.track(new Promise(() => {}), true, wall);
  assert.deepEqual([street.left, street.flying], [1, 2], 'a pier asks for it after the near city is built');
  land(); await turn();
  assert.deepEqual([street.left, street.flying, street.room], [0, 1, false], 'the rest of the city still lets it go first');
  street.built = true;
  assert.equal(street.left, 0);
  street.built = false; // (a race in another part of the city: what was far away may stand next to the player now)
  assert.equal(street.left, 1);
  street.track(new Promise(() => {}), true, wall);
  assert.equal(street.left, 2);
});
