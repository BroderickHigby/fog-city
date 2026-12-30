// Does the first look at the street show anything without its pictures? A lawn, a hill or a sign whose picture is still to come is drawn all the same,
// pale, gray or black, and changes its color some seconds later. (reveal.mjs finds whole things that come late, not these.) Pass or fail, on a built
// site (issue 421, test 30).
//
// The page opens as a player's does, and nobody presses anything: the game loads behind the start menu. In the moment the photo goes
// (body.city-shown) the scene is read: all that the camera sees, and each picture that its graphics program reads. Missing is a picture that is not on
// the graphics chip. And a house whose program knows no pictures of walls and windows yet: it stands in plain paint, and changes when they come.
// Named, but no fault: what stands there and the picture leaves out (its program is still made, or it is hidden and the game knows that).
//
//   node scripts/qa/waterfront/first-look.mjs <built site> [start ...]     (waterfront/sticky/opening-starts.mjs; without one: the ten of a first visit)
//   DEVICE='Pixel 7 landscape'   on this phone or tablet (a name of Playwright's), not on a computer
//   GPU='Apple M5 Max'           the picture level of this graphics chip. A computer without one has the lowest, and that shows other pictures
//   MBPS=3                       a slow line. This finds what the photo does not wait for: on a quick one such a picture is there by luck, when the city
//                                takes long to build (a computer without a graphics chip)
//   OUT=<folder>                 a picture of each first look: LOOK AT THEM, a list does not see everything (nor that a picture is a small copy)
//   JOBS=2                       so many at once (each takes 5 GB of memory; one start takes one to two minutes)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium, devices } from '@playwright/test';
import { toLocal } from '../../../src/geo/project.ts';
import { sidewalkFinish } from '../../../waterfront/city-surfaces/neighborhoods.mjs';
import { MASK as PARK } from '../../../waterfront/ggp-ground/mask-codec.mjs';
import { REGION as SUTRO } from '../../../waterfront/golden-gate-set/region.mjs';
import { inPicture } from '../../../waterfront/load-time/near-first.mjs';
import { DRAWN_STARTS, FERRY_START, STARTS_KEY } from '../../../waterfront/sticky/opening-starts.mjs';
import { serveDir } from '../../serve-waterfront.mjs';

/** Meters. What is farther away is small, and most of it stands behind the houses. */
const NEAR_M = 450, MBPS = Number(process.env.MBPS) || 0, LIMIT_S = MBPS || process.env.GPU ? 480 : 240;
/** The smallest first look (Twin Peaks on a tablet) has 94 pictures. Far fewer: they were not read (a new version of three.js?), and that is no pass. */
const LEAST = 50;
/** Points every 100 m of a rectangle. */
const within = (x0, z0, x1, z1) => { const at = []; for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x += 100) for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z += 100) at.push([x, z]); return at; };
/** One shader draws all ground, or all sidewalks, and some of its pictures are for one place of the city: missing anywhere else, nobody sees it. The places
 *  come from the parts that draw there, never from the loader's own lists: those are what this check looks after. */
const [fortWest, fortEast] = [toLocal(37.804, -122.481), toLocal(37.813, -122.467)]; // (landscape/fort-point-cover.js)
const ONLY_AT = {
  fcFortCover: within(fortWest.x, fortWest.z, fortEast.x, fortEast.z),
  wharfDryMask: [[-2580, -1840, -1177, -1300], [-352, -563, 122, -95]].flatMap((box) => within(...box)), // (fishermans-wharf/shore.js)
  fcSutroMask: within(...SUTRO),
  parkOverview: within(PARK.x0, PARK.z0, PARK.x1, PARK.z1),
  // (roadside.js)
  uSidewalkBrick: JSON.parse(readFileSync(new URL('../../../public/tiles/sf/roads.json', import.meta.url), 'utf8')).edges
    .flatMap(({ name, points }) => points.filter(([x, z]) => sidewalkFinish(name, x, z) === -1)),
};

const [site, ...asked] = process.argv.slice(2), { DEVICE, GPU, OUT } = process.env, JOBS = Math.max(1, Number(process.env.JOBS) || 1);
if (!site) throw Error('Name a built site');
const starts = asked.length ? asked : [...DRAWN_STARTS];
const { defaultBrowserType, ...options } = DEVICE ? devices[DEVICE] ?? (() => { throw Error('No such device: ' + DEVICE); })() : { viewport: { width: 1280, height: 800 } };
if (OUT) mkdirSync(OUT, { recursive: true });

/** What a house's program calls itself (src/render/materials.ts), and what its pictures add to that name (facade-textures.ts, window-atlas.ts). */
const HOUSE = { name: 'fc:building:', pictures: { 'the pictures of its walls': '|fc:facade-kit:', 'the pictures of its windows': '|fc:window-atlas:' } };

/** In the page, before its scripts: window.__firstLook = { eye, there: pictures on the graphics chip, houses: pieces of houses, rows: [[what misses one, the
 *  picture's name in the shader, meters, how many]], out: [[what the picture leaves out, '', meters, how many]] }, read as the photo goes. */
function install({ start, key, ferry, house, gpu }) {
  if (gpu) { // (airWatch: this slow computer must not lower the level)
    const { get } = URLSearchParams.prototype, said = { gpu, airWatch: '0' };
    URLSearchParams.prototype.get = function (name) { return said[name] ?? get.call(this, name); };
  }
  if (start !== ferry) {
    localStorage.setItem(key, JSON.stringify({ last: 'none', left: [start] }));
    Object.defineProperty(navigator, 'webdriver', { get: () => false }); // (a test browser starts at the Ferry Building)
  }
  let renderer = null, scene = null, camera = null, now = null; // (now: what the picture that is being drawn has drawn so far)
  const views = new Map(); // a camera that drew the game's scene -> { pictures, drew: what its last one drew }
  const tools = window.__THREE_DEVTOOLS__ = new EventTarget(); // (three.js tells it of every renderer and scene)
  tools.addEventListener('observe', ({ detail }) => {
    if (!detail.properties?.get || !detail.render) return;
    const { render, renderBufferDirect } = detail;
    detail.render = function (what, from) {
      // (not a mirror, not a picture of one layer alone: look/late.js)
      if (!what.isScene || !from.isPerspectiveCamera || from.userData.mirror || !(from.layers.mask & 1) || (scene && what.children.length < scene.children.length)) return render.call(this, what, from);
      if (scene !== what) views.clear();
      renderer = this; scene = what;
      const view = views.get(from) ?? { pictures: 0 }, before = now;
      views.set(from, view);
      now = new Set();
      try { return render.call(this, what, from); } finally { view.pictures++; view.drew = now; now = before; }
    };
    // (the game's own gates stand in front of this one: what they leave out does not come here. Without a scene it is a shadow)
    detail.renderBufferDirect = function (from, what, shape, material, thing, group) { const out = renderBufferDirect.call(this, from, what, shape, material, thing, group); if (what) now?.add(thing); return out; }; // (a program that is not ready ends the draw with an error: air-perf/behind-photo.mjs)
  });
  /** The six sides of what the camera sees, each a plane [x, y, z, w] of length 1. */
  function sidesOf() {
    const m = camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse).elements, row = (k) => [m[k], m[k + 4], m[k + 8], m[k + 12]], w = row(3);
    return [0, 1, 2].flatMap((k) => [1, -1].map((s) => row(k).map((v, n) => w[n] + s * v))).map((p) => { const l = Math.hypot(p[0], p[1], p[2]); return p.map((v) => v / l); });
  }
  /** Meters to a thing, or null when the camera does not see it. */
  function metresTo(o, sides) {
    const many = o.isInstancedMesh || o.isBatchedMesh, own = many ? o : o.geometry;
    if (!own.boundingSphere) own.computeBoundingSphere();
    if (!(own.boundingSphere?.radius >= 0)) return 0; // (it does not say how large it is)
    const c = own.boundingSphere.center.clone().applyMatrix4(o.matrixWorld), r = own.boundingSphere.radius * o.matrixWorld.getMaxScaleOnAxis(), e = camera.matrixWorld.elements;
    if (o.frustumCulled && sides.some((p) => p[0] * c.x + p[1] * c.y + p[2] * c.z + p[3] < -r)) return null;
    return Math.max(0, Math.hypot(c.x - e[12], c.y - e[13], c.z - e[14]) - r);
  }
  /** Meters to the nearest part of a thing that the camera really sees, a triangle or one of its copies, or null. (A thing may be as large as a block of
   *  streets, and none of its parts in the picture: src/render/pass-cull.ts leaves it out then.) */
  function partSeen(o, sides) {
    const at = o.isInstancedMesh ? o.instanceMatrix?.array : o.geometry.getAttribute('position'), e = camera.matrixWorld.elements, v = camera.position.clone(), one = o.matrixWorld.clone();
    if (!at || o.isBatchedMesh || o.isSkinnedMesh) return 0; // (nobody can tell)
    let nearest = null;
    const near = (x, y, z, r) => { const m = Math.max(0, Math.hypot(x - e[12], y - e[13], z - e[14]) - r); if (nearest === null || m < nearest) nearest = m; };
    if (o.isInstancedMesh) {
      const own = o.geometry.boundingSphere ?? (o.geometry.computeBoundingSphere(), o.geometry.boundingSphere);
      for (let i = 0; i < o.count; i++) {
        one.fromArray(at, i * 16).premultiply(o.matrixWorld);
        v.copy(own.center).applyMatrix4(one);
        const r = own.radius * one.getMaxScaleOnAxis();
        if (r > 0 && !sides.some((p) => p[0] * v.x + p[1] * v.y + p[2] * v.z + p[3] < -r)) near(v.x, v.y, v.z, r);
      }
      return nearest;
    }
    const index = o.geometry.getIndex(), { start, count } = o.geometry.drawRange, end = Math.min(start + count, index ? index.count : at.count);
    for (let t = start; t + 2 < end; t += 3) {
      const corners = [0, 1, 2].map((k) => v.fromBufferAttribute(at, index ? index.getX(t + k) : t + k).applyMatrix4(o.matrixWorld).toArray());
      if (sides.some((p) => corners.every((c) => p[0] * c[0] + p[1] * c[1] + p[2] * c[2] + p[3] < 0))) continue;
      // (its corners may lie outside of different sides: so one of these points has to be in the picture, the corners, the middle of each side and its own)
      const [a, b, c] = corners, mid = (...of) => [0, 1, 2].map((k) => of.reduce((sum, q) => sum + q[k], 0) / of.length);
      for (const q of [a, b, c, mid(a, b), mid(b, c), mid(c, a), mid(a, b, c)]) if (!sides.some((p) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2] + p[3] < 0)) near(...q, 0);
    }
    return nearest;
  }
  function read() {
    const [[most, { drew }]] = [...views].sort((a, b) => b[1].pictures - a[1].pictures);
    camera = most;
    const sides = sidesOf(), rows = new Map(), out = new Map(), there = new Set(), tall = innerHeight / 2 * camera.projectionMatrix.elements[5];
    let houses = 0;
    scene.traverseVisible((o) => {
      if (!o.geometry || !o.material || (o.isInstancedMesh && !o.count) || !o.layers.test(camera.layers)) return;
      const metres = metresTo(o, sides);
      if (metres === null) return;
      const names = [];
      for (let q = o; q && names.length < 2; q = q.parent) if (q.name) names.push(q.name);
      const miss = (name, list = rows, far = metres) => {
        const id = `${names.join(' of ')} ${name}`, row = list.get(id) ?? [names.join(' of '), name, far, 0];
        row[2] = Math.min(row[2], far); row[3]++;
        list.set(id, row);
      };
      const size = (o.boundingSphere ?? o.geometry.boundingSphere)?.radius * o.matrixWorld.getMaxScaleOnAxis() || 0;
      // (larger than 16 points of the screen. What only throws a shadow is in no picture: air-perf/shadow-proxy.js)
      if (!drew.has(o) && !o.userData.airShadowProxy && [o.material].flat().some((m) => m.visible) && size * tall / Math.max(1, metres) > 8) {
        const far = partSeen(o, sides);
        if (far !== null) miss('', out, far);
      }
      for (const material of [o.material].flat()) {
        const { currentProgram, uniforms = {} } = material?.visible ? renderer.properties.get(material) : {};
        if (!currentProgram) continue; // (nobody has drawn it yet: it is not seen at all)
        for (const [name, uniform] of Object.entries(uniforms)) for (const picture of [uniform?.value].flat()) {
          if (!picture?.isTexture || picture.isRenderTargetTexture) continue;
          if (renderer.properties.get(picture).__webglTexture) there.add(picture); else miss(name);
        }
        if (!currentProgram.cacheKey.includes(house.name)) continue;
        houses++;
        for (const [name, sign] of Object.entries(house.pictures)) if (!currentProgram.cacheKey.includes(sign)) miss(name);
      }
    });
    const e = camera.matrixWorld.elements, l = Math.hypot(e[8], e[10]); // (near-first.mjs inPicture: the camera, its way over the ground, how far it sees to each side)
    return { eye: { x: e[12], z: e[14], dx: -e[8] / l, dz: -e[10] / l, side: 1 / camera.projectionMatrix.elements[0] }, there: there.size, houses, rows: [...rows.values()].sort((a, b) => a[2] - b[2]), out: [...out.values()].sort((a, b) => a[2] - b[2]) };
  }
  new MutationObserver((_, me) => {
    if (!document.body?.classList.contains('city-shown')) return;
    me.disconnect();
    try { window.__firstLook = read(); } catch (error) { window.__firstLook = { error: String(error?.stack ?? error) }; }
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
}

const server = await serveDir(site, 0, { compress: /\.(html|js|mjs|css|json|svg|bin)$/ }), passed = new Set();
async function look(start) {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--mute-audio', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), began = Date.now();
  try {
    const page = await (await browser.newContext(options)).newPage(), errors = [];
    page.on('pageerror', (error) => errors.push(error.message.split('\n')[0]));
    if (MBPS) {
      const line = await page.context().newCDPSession(page);
      await line.send('Network.enable');
      await line.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: MBPS * 125_000, uploadThroughput: MBPS * 125_000 });
    }
    await page.addInitScript(install, { start, key: STARTS_KEY, ferry: FERRY_START, house: HOUSE, gpu: GPU });
    await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'load' });
    const opened = await page.evaluate(() => window.__fcStart);
    if (opened !== start) throw Error(`the page opened ${opened}`); // (a name that is no start of a first visit: it takes any)
    await page.waitForFunction(() => window.__firstLook, null, { timeout: LIMIT_S * 1000, polling: 250 });
    const { eye, there, houses, rows, out, error } = await page.evaluate(() => window.__firstLook);
    if (error) throw Error(error);
    if (!(there >= LEAST)) throw Error(`only ${there} pictures were read`);
    if (!houses) throw Error(`no house was seen, and each of the ten starts has some: does its program still call itself ${HOUSE.name}?`);
    if (OUT) {
      await page.addStyleTag({ content: '#intro, #intro * { visibility: hidden !important } #intro { background: none !important }' });
      writeFileSync(`${OUT}/${start}.png`, await page.screenshot({ timeout: 120_000 }));
    }
    const elsewhere = ([, name]) => ONLY_AT[name] && !ONLY_AT[name].some((at) => Math.hypot(at[0] - eye.x, at[1] - eye.z) <= NEAR_M && inPicture(at, eye));
    const near = rows.filter((row) => row[2] <= NEAR_M && !elsewhere(row)), other = [...new Set(rows.filter(elsewhere).map(([, name]) => name))], far = rows.filter((row) => row[2] > NEAR_M && !elsewhere(row)).length;
    if (!near.length && !errors.length) passed.add(start);
    console.log(`${passed.has(start) ? 'pass' : 'FAIL'} ${start}: ${there} pictures are there (${houses} pieces of houses seen), ${near.length} are missing within ${NEAR_M} m, ${far} farther away; not looked for here: ${other.join(', ') || 'none'}; the photo went after ${Math.round((Date.now() - began) / 1000)} s`);
    for (const [what, name, metres, many] of near) console.log(`     ${Math.round(metres)} m: ${name} of ${what || 'something without a name'}${many > 1 ? ` (${many} times)` : ''}`);
    const left = out.filter((row) => row[2] <= NEAR_M);
    if (left.length) console.log(`     left out of the picture within ${NEAR_M} m: ${left.slice(0, 12).map(([what, , metres, many]) => `${what || 'no name'}${many > 1 ? ` (${many})` : ''} ${Math.round(metres)} m`).join('; ')}${left.length > 12 ? ` and ${left.length - 12} more` : ''}`);
    for (const message of new Set(errors)) console.log('     page error: ' + message);
  } catch (error) {
    console.log(`FAIL ${start}: ${String(error.message).split('\n')[0]}`);
  } finally { await browser.close(); }
}
const left = [...starts];
await Promise.all(Array.from({ length: JOBS }, async () => { while (left.length) await look(left.shift()); }));
server.close?.();
const failed = starts.filter((start) => !passed.has(start));
console.log(failed.length ? `FAIL: ${failed.join(', ')}` : `pass: ${passed.size} first looks${DEVICE ? ' on a ' + DEVICE : ''} show nothing without its pictures`);
process.exit(failed.length ? 1 : 0);
