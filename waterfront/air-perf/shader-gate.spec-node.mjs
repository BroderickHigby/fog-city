import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { createShadowTurns, goesFree, installShaderGate, openShaderGate, rankOf } from './shader-gate.js';
import { MENU_AT_LEAST, PHOTO_AT_LEAST, PHOTO_COST_MS } from './first-draw-pace.mjs';
import { MOST, MOST_AHEAD, MOST_BEHIND_MENU } from './link-queue.mjs';
import { phase } from './ready.js';
import { askForGame, offerGame } from '../menu-starts/asked.mjs';
import { loadSignals } from '../load-time/signals.mjs';

const camera = new T.PerspectiveCamera(); camera.updateMatrixWorld(true);
const AT_ONCE = { frame: null, later: (run) => run() }; // (askForGame: the press has its answer)
const box = (x, z, paint = '', parent = null) => {
  const m = new T.Mesh(new T.BoxGeometry(4, 4, 4), new T.MeshStandardMaterial({ name: paint }));
  m.position.set(x, 0, z); (parent ?? new T.Group()).add(m); m.parent.updateMatrixWorld(true); m.geometry.computeBoundingSphere();
  return m;
};
const rank = (o, now = {}, missed = () => false) => rankOf(o, o.material, camera, { settling: false, ...now }, missed);

test('a drive cannot begin without roads, the own car and a landmark near by; what is near comes next, the rest last', () => {
  const cab = new T.Group(), door = box(300, 0, 'paint', cab), hall = new T.Group(); hall.name = 'landmark:ferry-building';
  assert.equal(rank(box(900, 0, 'fc:road')), 0);
  assert.equal(rank(door, { mine: () => cab }), 0);
  assert.equal(rank(box(80, 0, 'stone', hall)), 0);
  assert.equal(rank(box(400, 0, 'stone', hall)), 2);
  assert.equal(rank(box(40, 0)), 1);
  assert.equal(rank(box(400, 0)), 2);
});

test('behind the poster what somebody would miss is as urgent as what is near; in a drive it is not', () => {
  const tower = box(700, 0), missed = (o) => o === tower;
  assert.equal(rank(tower, { settling: true }, missed), 1);
  assert.equal(rank(tower, {}, missed), 2);
  // (a stand-in for what comes into the view later, such as the skyline, has no bounds: it goes with them)
  assert.equal(rank(new T.Mesh(new T.BufferGeometry(), new T.MeshStandardMaterial()), { settling: true }), 1);
});

test('in a drive the better version of a landmark waits for its turn: the old one stands there; behind the poster it does not wait', () => {
  const hall = new T.Group(); hall.name = 'landmark:ferry-building';
  const wall = box(20, 0, 'fc:building', hall), leftOut = { better: (o) => o === wall };
  assert.equal(rank(wall, { leftOut }), 1);
  assert.equal(rank(wall, { leftOut, settling: true }), 0);
  assert.equal(rank(box(20, 0, 'stone', hall), { leftOut }), 0, 'a wall with nothing in its place is still first');
});

test('what has no view test is drawn when it is asked for, but for bodies and what says that it can wait', () => {
  const effect = box(0, 0), body = box(0, 0), parked = box(0, 0), wall = box(0, 0);
  effect.frustumCulled = body.frustumCulled = parked.frustumCulled = false;
  body.userData.crowdCompact = true; parked.userData.inTurn = true;
  assert.deepEqual([effect, body, parked, wall].map(goesFree), [true, false, false, false]);
});

test('a drive makes one new program for a shadow a picture, and none while another new program is on its way', () => {
  const turns = createShadowTurns(), depth = new T.MeshDepthMaterial(), other = new T.MeshDepthMaterial({ alphaTest: 0.5 });
  const wall = box(0, 0), many = new T.InstancedMesh(wall.geometry, wall.material, 3);
  assert.ok(turns.isNew(depth, wall));
  assert.equal(turns.may(false), false, 'other programs are on their way');
  assert.equal(turns.may(true), true);
  turns.drawn(depth, wall, true);
  assert.ok(!turns.isNew(depth, box(9, 9)), 'the next wall has its program');
  assert.ok(turns.isNew(depth, many) && turns.isNew(other, wall), 'many copies at once, or another paint, need one of their own');
  assert.equal(turns.may(true), false, 'one a picture');
  turns.picture();
  assert.equal(turns.may(true), true);
  turns.drawn(depth, many, false);
  assert.equal(turns.may(true), true, 'a shadow whose program was there costs nothing');
});

/** The gate behind the photo of a first visit whose page has no list of programs. Each wall has its own: `things` in view, `small` ones too far away for
 *  anybody to miss them, `hidden` ones behind the camera, `far` ones in no picture, `cars` of the race that are hidden until they can be drawn. The chip
 *  takes `own` ms for a picture and `each` for a new program, the browser `link` ms to link one. step(): a frame of the page, with a picture where main.js draws one. */
// (stands: the browser links one program after the other, and a question of the page waits for all that it was given. So a real Safari does.
//  free: things that are never culled, whose programs are made in their first draw; shades: the same for the shadow map.
//  early: the graphics are lost and come back before the first programs are asked for; costs: ms that a question of the page takes, also when nothing is to be waited for.
//  closed: the start is still being built, in pieces: page.pause() stands between two of them, page.open() before the first picture)
function behindThePhoto(t, { slow = false, closed = false, free = 0, shades = 0, things = 0, small = 0, hidden = 0, far = 0, cars = 0, own, each, link = 0, vendor, stands = false, early = false, costs = 0 }) {
  const page = { t: 0, life: 0, unmade: 0, pictures: 0, lots: [], drawn: 0, shaded: 0, madeAt: 0, links: [], stops: [] }, was = { ...phase }, props = new WeakMap(), used = new Set();
  const has = (name) => ({ classList: { contains: (it) => it === name } }), scene = new T.Scene(), eye = new T.PerspectiveCamera();
  let frame = null, freeAt = 0, up = true; // (freeAt: until then the chip has work)
  const photo = { classList: { contains: (it) => up && it === 'loading-photo' } };
  const browser = { document: { documentElement: photo, body: has(closed ? '' : 'city-ready') }, location: { search: '' }, requestAnimationFrame: (run) => { frame = run; }, MutationObserver: class { observe() {} disconnect() {} } };
  Object.assign(globalThis, browser); // (Node has none of them)
  if (vendor) { const own = Object.getOwnPropertyDescriptor(globalThis, 'navigator'); Object.defineProperty(globalThis, 'navigator', { value: { vendor }, configurable: true }); t.after(() => Object.defineProperty(globalThis, 'navigator', own)); }
  t.after(() => { for (const name in browser) delete globalThis[name]; for (const name in phase) delete phase[name]; Object.assign(phase, was); });
  t.mock.method(performance, 'now', () => page.t);
  const walls = Array.from({ length: things + small }, (_, i) => box(0, i < things ? -10 - i : -1500 - i, i < things ? 'stone' : 'small', scene)), behind = Array.from({ length: hidden }, (_, i) => box(0, 200 + i, 'stone', scene));
  const always = Array.from({ length: free }, (_, i) => Object.assign(box(0, -10 - i, 'stone'), { frustumCulled: false })), casters = Array.from({ length: shades }, (_, i) => box(0, -10 - i, 'stone'));
  const gl = { SIGNALED: 1, fenceSync: () => ({ at: freeAt, life: page.life }), getSyncParameter: ({ at, life }) => (life < page.life ? null : page.t >= at ? 1 : 0), deleteSync() {}, flush() {}, isContextLost: () => false, compileShader() {}, getError() { page.t = Math.max(page.t, freeAt); },
    enable() {}, disable() {}, scissor() {}, getAttachedShaders: () => [], linkProgram(program) { program.life = page.life; program.at = stands ? Math.max(page.t, linkedAt()) : page.t; page.links.push(program); } };
  const linkedAt = () => (page.links.at(-1)?.at ?? -link) + link;
  const ask = (what) => { page.t += costs; if (!stands || page.t >= linkedAt()) return; page.stops.push({ what, ms: linkedAt() - page.t }); page.t = linkedAt(); };
  const programFor = (material) => {
    const mine = renderer.properties.get(material); if (mine.currentProgram) return mine.currentProgram;
    const program = { needless: material.name !== 'stone' }; gl.linkProgram(program); // (the gate may keep it back)
    let ready = false, read = false; // (three asks for each of them until the answer is yes, and once)
    renderer.info.programs.push(mine.currentProgram = { program, usedTimes: 1, isReady() { if (program.life < page.life) return null; if (!ready) ask('linked?'); return ready ||= page.t >= program.at + link; }, getUniforms() { if (program.life !== page.life) page.unmade++; if (!read) ask('uniforms'); read = true; }, getAttributes() {} });
    return mine.currentProgram;
  };
  const renderer = {
    domElement: new EventTarget(), debug: {}, info: { programs: [] }, getContext: () => gl, extensions: { get: () => true }, properties: { get: (it) => props.get(it) ?? props.set(it, {}).get(it) },
    getRenderTarget: () => null, getScissor: (box4) => box4, getScissorTest: () => false, getPixelRatio: () => 1, state: { useProgram() {} },
    compile(what) { what.traverse((o) => { if (o.material) programFor(o.material); }); },
    render(sc, cam) {
      page.pictures++;
      for (const wall of casters) this.renderBufferDirect(cam, null, wall.geometry, wall.material, wall, null);
      for (const wall of always) this.renderBufferDirect(cam, sc, wall.geometry, wall.material, wall, null);
      for (const wall of behind) renderer.__fcMenuDraw(cam, sc, wall.geometry, wall.material, wall, null); // (look-around.js hands these over)
      for (const wall of walls) this.renderBufferDirect(cam, sc, wall.geometry, wall.material, wall, null);
    },
    renderBufferDirect(cam, sc, geometry, material) {
      if (material.changes) { material.changes = false; delete renderer.properties.get(material).currentProgram; } // (needsUpdate: three makes the new one in the draw)
      const program = programFor(material); program.getUniforms(); material.shown = page.pictures; // (three asks right before a draw. Behind the photo the gate answers for a program that is not ready)
      if (used.has(program)) return;
      used.add(program); page.drawn++; if (sc === null) page.shaded++; page.madeAt = freeAt = Math.max(freeAt, page.t) + each;
    },
  };
  Object.assign(phase, { view: { scene, camera: eye }, settling: true, readyMade: null });
  const gate = installShaderGate({ renderer, slow });
  // (the browser takes the graphics away and gives them back: three starts with new lists, and the old programs answer nothing any more)
  page.lose = () => { const its = new WeakMap(); page.life++; page.drawn = 0; used.clear(); renderer.info.programs = []; renderer.properties = { get: (it) => its.get(it) ?? its.set(it, {}).get(it) }; renderer.domElement.dispatchEvent(new Event('webglcontextrestored')); };
  if (early) page.lose();
  if (far) { const seen = new T.Group(); seen.children.push(...walls); if (phase.inTurn) phase.inTurn(scene, eye, seen); else renderer.compile(seen, eye, scene); } // (main.js asks for those of the first picture before others)
  renderer.compile(scene, eye);
  for (const [name, n, paint] of [['', far, 'far'], ['race-grid:', cars, 'stone'], ['race-pack:', cars, 'stone']]) {
    const others = Object.assign(new T.Group(), { name }); for (let i = 0; i < n; i++) box(0, 900 + i, paint, others);
    if (n) renderer.compile(others, eye);
  }
  page.open = openShaderGate; page.pause = () => { page.t += 100; phase.moreLinks?.(); }; page.photoGoes = () => { up = false; }; page.newShade = () => { casters.push(box(0, -10, 'stone')); };
  page.drives = () => { up = false; phase.settling = false; browser.document.body = has('playing'); }; page.walls = walls;
  page.waits = () => gate.busyNear() > 0; page.goesSoon = () => gate.madeRests(true);
  page.step = () => {
    page.t += 16; frame(); if (phase.chipMakes()) return;
    const had = page.drawn; freeAt = Math.max(freeAt, page.t) + own; renderer.render(scene, eye);
    if (page.drawn > had) page.lots.push(page.drawn - had);
  };
  return page;
}

test("Safari's engine has no pace, but never more than 12 unfinished programs, and what the picture misses goes first (issue 909)", (t) => {
  const page = behindThePhoto(t, { vendor: 'Apple Computer, Inc.', things: 40, small: 30, far: 30, own: 20, each: 10, link: 200 });
  for (let i = 0; i < 2000 && page.links.length < 100; i++) page.step();
  const open = page.links.map((p) => page.links.filter((q) => q.at <= p.at && q.at + 200 > p.at).length);
  assert.equal(page.links.length, 100, 'each of them comes');
  assert.equal(Math.max(...open), MOST);
  assert.equal(page.links.findIndex((p) => p.needless), 40);
  for (let i = 0; i < 200 && page.drawn < 70; i++) page.step();
  assert.equal(page.drawn, 70, 'and all that the picture shows is drawn');
});

test('there a question waits for all that was sent before it: half a second at most, and in between the page has as much time for its own work', (t) => {
  const page = behindThePhoto(t, { vendor: 'Apple Computer, Inc.', things: 40, small: 60, far: 40, own: 5, each: 1, link: 95, stands: true });
  for (let i = 0; i < 3000 && page.drawn < 100; i++) page.step();
  assert.equal(page.drawn, 100);
  assert.deepEqual(page.stops.filter((s) => s.what === 'uniforms'), [], 'they are read before the next ones are sent');
  assert.ok(Math.max(...page.stops.map((s) => s.ms)) <= 600, `${page.stops.map((s) => s.ms)}`);
  const stood = page.stops.reduce((ms, s) => ms + s.ms, 0);
  assert.ok(stood < page.t * .55, `${stood} of ${page.t} ms`);
  assert.ok(page.t < 100 * 95 * 1.15, `the browser always has work: ${page.t} ms for 100 programs of 95 ms`);
});

test('and behind the photo nothing is drawn whose program it still has: a draw asks for it, and the page would stand still. The photo waits for the shadows too', (t) => {
  const page = behindThePhoto(t, { vendor: 'Apple Computer, Inc.', things: 10, free: 15, shades: 12, far: 60, own: 5, each: 1, link: 95, stands: true });
  page.step(); page.step(); // (what a picture lacks is known in the next frame)
  const waits = []; // (how many shadows are there, and does the photo wait?)
  for (let i = 0; i < 3000 && page.drawn < 37; i++) { waits.push([page.shaded, page.waits()]); page.step(); }
  assert.equal(page.drawn, 37, 'all come, some pictures later');
  assert.deepEqual(page.stops.filter((s) => s.what === 'uniforms'), []);
  assert.ok(page.links.findIndex((p) => p.needless) >= 25, 'and before what nobody misses');
  assert.ok(waits.some(([there]) => there < 12) && waits.every(([there, waited]) => waited || there === 12), 'the photo waits for the shadows');
  assert.equal(page.waits(), false);
  page.photoGoes(); page.newShade(); page.step(); page.step(); page.step();
  assert.deepEqual([page.shaded, page.waits()], [12, false], 'in the drive a new shadow comes some pictures later, and a race elsewhere does not wait for it');
  for (let i = 0; i < 200 && page.shaded < 13; i++) page.step();
  assert.equal(page.shaded, 13);
  assert.deepEqual(page.stops.filter((s) => s.what === 'uniforms'), []);
});

test("in a drive things in view whose materials change stay in the picture, in Safari's engine too", (t) => {
  // (after the drive's first five seconds a frame has 1 ms for such questions: START_FREE_MS, ASK_MS)
  const page = behindThePhoto(t, { vendor: 'Apple Computer, Inc.', things: 10, far: 10, own: 5, each: 1, link: 95, stands: true, costs: 1.2 });
  for (let i = 0; i < 400 && page.drawn < 10; i++) page.step();
  page.drives();
  for (let i = 0; i < 400; i++) page.step();
  const things = page.walls.map((wall) => wall.material), gone = [];
  for (let i = 0; i < 40; i++) { if (i % 10 === 0) for (const it of things) it.changes = true; page.step(); if (things.some((it) => it.shown !== page.pictures)) gone.push(i); }
  assert.deepEqual(gone, [], 'each is drawn in every frame');
  assert.equal(page.drawn, 50, 'with forty new programs');
});

test('graphics that the browser takes away behind the photo and gives back: all is made anew, and nothing waits for the old programs', async (t) => {
  for (const vendor of ['Apple Computer, Inc.', undefined]) for (const early of [false, true]) await t.test(`${vendor ? "Safari's engine" : 'another browser'}, ${early ? 'before the first programs are asked for' : 'in the middle of it'}`, (t) => {
    const page = behindThePhoto(t, { vendor, early, things: 40, small: 10, free: 5, shades: 5, far: 40, own: 5, each: 1, link: 95, stands: Boolean(vendor) });
    if (!early) {
      for (let i = 0; i < 400 && page.drawn < 20; i++) page.step();
      assert.ok(page.drawn >= 20 && page.drawn < 60, `in the middle of it: ${page.drawn}`);
      page.lose();
    }
    const from = page.t;
    for (let i = 0; i < 4000 && page.drawn < 60; i++) page.step();
    assert.equal(page.drawn, 60, 'everything is drawn again');
    assert.ok(page.t - from < 20000, `${page.t - from} ms`);
    assert.equal(page.unmade, 0, 'and with programs that the browser has');
  });
});

test('the loading bar hears whether the browser makes programs beside the page: a slow start is divided another way where it does not', (t) => {
  const told = () => loadSignals.marks().filter(([name]) => name === 'programs-beside').length, before = told();
  installShaderGate({ renderer: { getContext: () => ({}), extensions: { get: () => null } } }); // (Firefox)
  assert.equal(told(), before);
  behindThePhoto(t, { things: 1 });
  assert.equal(told(), before + 1);
  assert.match(readFileSync(new URL('../load-time/bar.js', import.meta.url), 'utf8'), /if \(name === 'programs-beside'\) programsBeside = true;/);
});

test('behind the photo a slow chip gets at least 24 new programs with a picture, in front of the start menu at least 4', (t) => {
  offerGame(); t.after(() => askForGame(AT_ONCE));
  const page = behindThePhoto(t, { things: 120, own: 300, each: 40 });
  // (the first pictures find out what a program costs. Then most of that seems to be the picture itself, and one or two went out with each)
  for (let i = 0; i < 1000 && page.drawn < 50; i++) page.step();
  assert.deepEqual(page.lots.slice(-4), Array(4).fill(MENU_AT_LEAST), `${page.lots}`);
  askForGame(AT_ONCE);
  const menu = page.lots.length;
  for (let i = 0; i < 1000 && page.drawn < 120; i++) page.step();
  assert.deepEqual(page.lots.slice(menu, -1), Array(page.lots.length - 1 - menu).fill(PHOTO_AT_LEAST), `${page.lots}`);
  assert.equal(page.drawn, 120);
});

test('in front of the start menu a slow computer\'s browser never has more than 4 new programs. With the press the ones that the photo waits for go at once', async (t) => {
  for (const slow of [true, false]) await t.test(slow ? 'a slow one' : 'on another one they go at once, as before', (t) => {
    offerGame(); t.after(() => askForGame(AT_ONCE));
    const page = behindThePhoto(t, { slow, things: 80, small: 40, far: 40, cars: 5, own: 100, each: 20, link: 300 });
    const open = () => page.links.filter((p) => p.at + 300 > page.t).length, seen = [];
    for (let i = 0; i < 60; i++) { page.step(); seen.push(open()); }
    if (!slow) return assert.ok(Math.max(...seen) >= 80, `${seen}`);
    assert.equal(Math.max(...seen), MOST_BEHIND_MENU, `${seen}`);
    const before = page.links.length;
    askForGame(AT_ONCE); page.step();
    assert.equal(page.links.filter((p) => !p.needless).length, 90, 'eighty in the picture and the ten cars');
    assert.ok(page.links.length - before > 3 * MOST);
  });
});

test('a slow computer has work between two pieces of the start, too, and a press there sends all that the photo waits for', (t) => {
  offerGame(); t.after(() => askForGame(AT_ONCE));
  const page = behindThePhoto(t, { slow: true, closed: true, things: 60, small: 20, far: 40, own: 100, each: 20, link: 300 });
  const open = () => page.links.filter((p) => p.at + 300 > page.t).length, seen = [];
  for (let i = 0; i < 12; i++) { page.pause(); seen.push(open()); }
  assert.ok(page.links.length >= 4 * MOST_BEHIND_MENU, `${page.links.length} after 1.2 s`);
  assert.equal(Math.max(...seen), MOST_BEHIND_MENU);
  askForGame(AT_ONCE); page.pause();
  assert.equal(page.links.filter((p) => !p.needless).length, 60);
});

test('when the photo has gone behind the start menu, a slow computer still gets few at once', (t) => {
  offerGame(); t.after(() => askForGame(AT_ONCE));
  const page = behindThePhoto(t, { slow: true, things: 8, far: 100, own: 20, each: 5, link: 300 });
  const open = () => page.links.filter((p) => p.at + 300 > page.t).length, seen = [];
  for (let i = 0; i < 400 && page.drawn < 8; i++) page.step();
  page.photoGoes();
  for (let i = 0; i < 1000 && page.links.length < 108; i++) { page.step(); seen.push(open()); }
  assert.equal(page.links.length, 108, 'the rest goes on');
  assert.equal(Math.max(...seen), MOST_BEHIND_MENU, `${seen}`);
});

test('the photo waits until the chip has made the programs of the last picture, not only until they were sent there', (t) => {
  const page = behindThePhoto(t, { things: 20, own: 300, each: 200 });
  let sent = 0;
  for (let i = 0; i < 2000 && !(sent && !page.waits()); i++) { page.step(); if (page.drawn === 20) sent ||= page.t; }
  assert.ok(sent < page.madeAt - 1000, 'they were on their way');
  assert.ok(page.t >= page.madeAt && page.t < page.madeAt + 40, `gone at ${page.t}, the chip was done at ${page.madeAt}`);
});

test('while somebody waits, what the photo does not need goes to the browser one at a time, when nothing else is there', async (t) => {
  for (const [asked, slow, most] of [[true, false, 1], [true, true, 1], [false, false, MOST_AHEAD + 10], [false, true, MOST_BEHIND_MENU]]) await t.test((asked ? 'somebody waits' : 'in front of the start menu nobody does') + (slow ? ', a slow computer' : ''), (t) => {
    if (!asked) { offerGame(); t.after(() => askForGame(AT_ONCE)); }
    const page = behindThePhoto(t, { slow, things: 20, small: 40, far: 40, cars: 5, own: 100, each: 20, link: 200 });
    for (let i = 0; i < 4000 && page.links.length < 110; i++) page.step();
    const others = page.links.filter((p) => p.needless), there = others.map((p) => page.links.filter((q) => q.at <= p.at && q.at + 200 > p.at).length);
    assert.equal(others.length, 80, 'none is forgotten: the photo may wait for something that nobody has thought of');
    assert.equal(Math.max(...there), most, `${there}`);
    if (asked) assert.equal(page.links.findIndex((p) => p.needless), 30, 'the photo waits for the race\'s ten cars, too: they go with what it shows');
  });
});

test('what nobody would miss does not hold the photo: its programs go out by what they cost, it waits for none of them, and none goes out in its last second', async (t) => {
  for (const which of ['hidden', 'small']) await t.test(which, (t) => {
    const page = behindThePhoto(t, { things: 10, [which]: 200, own: 300, each: 40 });
    for (let i = 0; i < 2000 && page.drawn < 10; i++) page.step();
    for (let i = 0; i < 200 && page.waits(); i++) page.step();
    const seen = page.lots.length, waited = [];
    for (let i = 0; i < 1000 && page.lots.length < seen + 8; i++) { page.step(); waited.push(page.waits()); }
    const lots = page.lots.slice(seen);
    // (work for PHOTO_COST_MS at most, and less with each picture: the picture itself is most of what a program seems to cost)
    assert.ok(lots.length === 8 && Math.max(...lots) <= PHOTO_COST_MS / 40 && Math.max(...lots.slice(-4)) <= 2, `${page.lots}`);
    assert.ok(!waited.includes(true));
    page.goesSoon(); for (let i = 0; i < 60; i++) page.step(); // (the last one that was asked for may still go)
    const had = page.drawn; for (let i = 0; i < 300; i++) page.step();
    assert.equal(page.drawn, had);
  });
});
