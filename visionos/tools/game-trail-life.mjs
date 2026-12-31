// The web game's Marina trail as it stands, run in Node: the shared path the game fits along Marina
// Blvd and on west (waterfront/marina-trail/alignment.mjs makeMarinaTrail, on the game's own loaded
// city: world.mjs prepareWorld) and its life (view.js createTrailLife: the 26 riders on their bikes,
// motion.mjs; bikes.js's bicycles and the riders' pedalling bodies) built by vite for Node. The
// drive's own trail life (visionos/core/trail-life.mjs) is held to it rider for rider
// (tests/trail-life.spec-node.mjs), and the scene takes the bicycles' parts, the riders' bodies and
// their pedalling clip from it (export-scene.mjs exportTrailLife).
//
// In Node there is no page: its canvases record what they are told to draw (`calls`; the bikes'
// contact shadow is drawn from that record, trail-life-scene.mjs), its images never arrive (the
// trail's asphalt is the scenery capture's: capture-scenery.mjs pageTrailSurface), and its two
// cyclists' models are read from the repository as the page's loader reads them (without their
// pictures: three.js decodes none in Node; their colours are vertex colours and a picture each,
// which the scene takes from the file).
import { build } from 'vite';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { relative } from 'node:path';
import { makeSections } from '../../waterfront/marina-trail/sections.mjs';

const root = new URL('../../', import.meta.url);
export const TRAIL_VIEW_FILE = 'waterfront/marina-trail/view.js';
export const TRAIL_BIKES_FILE = 'waterfront/marina-trail/bikes.js';
export const TRAIL_MOTION_FILE = 'waterfront/marina-trail/motion.mjs';
export const TRAIL_ALIGNMENT_FILE = 'waterfront/marina-trail/alignment.mjs';
export const trailText = (file) => readFileSync(new URL(file, root), 'utf8');
/** Where the Node build is written (under node_modules, so that its `three` resolves to the repository's). */
const BUILT = new URL('node_modules/.cache/fog-city-vision/marina-trail.mjs', root);
/** The page's loader, as the build's bikes.js calls it: its file read from the repository (`globalThis` holds the reader while a tool runs). */
const LOADER = '\0fog-city-vision:gltf-loader';

let made = null;
/** The game's view.js module (createTrailLife) with bikes.js's loadCyclists and createBicycle, built once a process, and sections.mjs's makeSections. */
export function gameTrailModule() {
  made ??= (async () => {
    const result = await build({
      root: fileURLToPath(root), configFile: false, logLevel: 'warn', publicDir: false,
      plugins: [{
        name: 'fog-city-vision-trail',
        enforce: 'pre',
        resolveId(id, importer) {
          if (/\/gltf-loader\.ts$/.test(id)) return LOADER;
          if (id.endsWith('.glb?url') && importer) return `${fileURLToPath(new URL(id.slice(0, -4), new URL(importer, 'file://')))}?fcurl`;
          return null;
        },
        load(id) {
          // (since Dec 30 bikes.js registers crowd-avatar-compact.ts's onlyRead, which only marks its pictures for the texture gate: nothing here)
          if (id === LOADER) return 'export function createGltfLoader() { return { register() { return this; }, loadAsync: (url) => globalThis.__fogCityVisionLoad(url) }; }';
          if (id.endsWith('.glb?fcurl')) return `export default ${JSON.stringify('/' + relative(fileURLToPath(root), id.slice(0, -6)))};`;
          return null;
        },
      }],
      build: {
        ssr: fileURLToPath(new URL(TRAIL_VIEW_FILE, root)), write: false, minify: false, target: 'node22',
        rollupOptions: { output: { format: 'es', codeSplitting: false } },
      },
      ssr: { noExternal: [] },
    });
    const chunk = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output).find((o) => o.type === 'chunk');
    // (makeSections is sections.mjs's since Dec 24, and since Dec 30 main.js makes the sections and hands them to view.js:
    // it is plain arithmetic, taken from its own module below)
    for (const name of ['loadCyclists', 'createBicycle', 'createKites']) {
      if (!new RegExp(`\\bfunction ${name}\\(`).test(chunk.code)) throw new Error(`the build of ${TRAIL_VIEW_FILE} has no function ${name}`);
    }
    mkdirSync(new URL('.', BUILT), { recursive: true });
    writeFileSync(BUILT, `${chunk.code}\nexport { loadCyclists as gameLoadCyclists, createBicycle as gameCreateBicycle, createKites as gameCreateTrailKites };\n`);
    return { ...(await import(`${BUILT.href}?t=${Date.now()}`)), gameMakeSections: makeSections };
  })();
  return made;
}

/** A canvas that records what it is told to draw: `calls` [[name, ...args]], `set` [[property, value]] in order. */
export function recordingCanvas() {
  const calls = [];
  const gradient = (kind, args) => ({ kind, args, stops: [], addColorStop(at, colour) { this.stops.push([at, colour]); } });
  const ctx = new Proxy({}, {
    get(target, k) {
      if (k in target) return target[k];
      if (k === 'createRadialGradient') return (...args) => { const g = gradient('radial', args); calls.push(['gradient', g]); return g; };
      if (k === 'createLinearGradient') return (...args) => { const g = gradient('linear', args); calls.push(['gradient', g]); return g; };
      return (...args) => { calls.push([k, ...args]); };
    },
    set(target, k, v) { target[k] = v; calls.push(['set', k, v]); return true; },
  });
  return { width: 300, height: 150, style: {}, calls, getContext: () => ctx, toDataURL: () => '', addEventListener() {}, removeEventListener() {}, setAttribute() {} };
}

/** `fn` under a stand-in document whose canvases record (recordingCanvas) and whose images never arrive. */
export async function withRecordingDocument(fn) {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const canvases = [];
  const element = (tag) => {
    if (String(tag).toLowerCase() === 'canvas') { const c = recordingCanvas(); canvases.push(c); return c; }
    return { style: {}, addEventListener() {}, removeEventListener() {}, setAttribute() {} };
  };
  Object.defineProperty(globalThis, 'document', { value: { createElement: element, createElementNS: (ns, tag) => element(tag) }, configurable: true, writable: true });
  try { return await fn(canvases); } finally { if (had) Object.defineProperty(globalThis, 'document', had); else delete globalThis.document; }
}

/** The game's whole loaded city, as its own tests load it (world.mjs prepareWorld on public/tiles/sf). */
export async function gameCity() {
  const { prepareWorld } = await import('../../waterfront/world.mjs');
  const data = (name) => readFileSync(new URL('public/tiles/sf/' + name, root));
  return prepareWorld(data('world.colliders.bin'), JSON.parse(data('roads.json')), JSON.parse(data('boundary.json')));
}

/** The game's trail as main.js makes it (`makeMarinaTrail(northRoute, roads)`), and the points it is drawn through (read back from its clearance strips). */
export async function gameTrail(city = null) {
  const { route, roads } = city ?? await gameCity();
  const { makeMarinaTrail, TRAIL_WIDTH } = await import('../../waterfront/marina-trail/alignment.mjs');
  const trail = makeMarinaTrail(route, roads);
  // (alignment.mjs: `clearance = samples.slice(1).map(([x, z], i) => [...samples[i], x, z, TRAIL_WIDTH / 2 + 0.2])`)
  const c = trail.clearance;
  const points = [[c[0][0], c[0][1]], ...c.map((s) => [s[2], s[3]])];
  return { trail, points, width: TRAIL_WIDTH };
}

/** The page's model loader for the build's bikes.js: the repository's file, without its pictures, parsed by the game's own loader. */
async function useRepositoryLoader() {
  const { withoutImages } = await import('./game-occupants.mjs');
  const { createGltfLoader } = await import('../../src/render/gltf-loader.ts');
  globalThis.__fogCityVisionLoad = async (url) => {
    const data = withoutImages(readFileSync(new URL('.' + url, root)));
    return createGltfLoader().parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '');
  };
}

/**
 * The game's trail life made as main.js makes it (`createTrailLife(scene, { trail, sections, ground,
 * low, lane, laneTop })`, `sections` main.js bikeSections: sections.mjs makeSections, the paving's
 * heights, made here from `ground`, `curbTop`, `harborGrade` and `grass` when not given; `lane` the
 * bike lane's line: lane.mjs makeBikeLane), under a scene of its own: `update(dt, car, eye, walkers)` as main.js steps
 * it once a frame (awaiting the bikes' models where an update sent for them), `bikes()` each of its
 * pooled bicycles as the last update left them (visible, place, turn, the wheels', cranks' and
 * pedals' turns and places, the helmet's place, the body's bone turns), `info()` its own.
 */
export async function gameTrailLife({ trail, sections = null, ground, curbTop, harborGrade, grass, low = false, lane = null, laneTop = null }) {
  const T = await import('three');
  await useRepositoryLoader();
  const { createTrailLife, gameLoadCyclists, gameMakeSections } = await gameTrailModule();
  // (main.js: `const bikeSections = makeSections(bikeTrail, ground, south ? stoneTop(northSegments) : curbTop, harborGrade, groundCover.top);`)
  sections ??= gameMakeSections(trail, ground, curbTop, harborGrade, grass);
  // (the riders' models loaded ahead, as the app has them from the start: the page's first update to
  // see a rider near sends for them, and the pool fills before the next)
  await gameLoadCyclists();
  const scene = new T.Group();
  const life = await withRecordingDocument(() => createTrailLife(scene, { trail, sections, ground, low, lane, laneTop }));
  const group = scene.children.find((c) => c.name === 'waterfront:bicycles');
  if (!group) throw new Error('the game\'s trail life has no waterfront:bicycles group');
  return {
    life,
    scene,
    async update(dt, car, eye, walkers = []) {
      // (the bikes are made where the models arrive, their shadows drawn on a canvas: let them arrive)
      return withRecordingDocument(async () => {
        const out = life.update(dt, car, eye, walkers);
        for (let k = 0; k < 5; k++) await new Promise((r) => setImmediate(r));
        return out;
      });
    },
    info: () => life.info(),
    bikes() {
      return group.children.map((g) => {
        g.updateMatrixWorld(true);
        const meshes = g.children.filter((c) => c.isMesh && !c.isSkinnedMesh);
        return { name: g.name, visible: g.visible, position: g.position.toArray(), rotationY: g.rotation.y, group: g, meshes };
      });
    },
  };
}

/**
 * The trail's two kite fliers and their kites as view.js createKites makes them (createTrailLife
 * makes them first, on main.js's ground), under a scene of their own: `kites` each { person,
 * update(t, camera) } as createKites returns them, `drawn` each one's kite group and line as it
 * added them to the scene.
 */
export async function gameTrailKites(ground) {
  const T = await import('three');
  const { gameCreateTrailKites } = await gameTrailModule();
  const scene = new T.Group();
  const kites = gameCreateTrailKites(scene, ground);
  const drawn = kites.map((_, i) => ({ kite: scene.children[2 * i], line: scene.children[2 * i + 1] }));
  if (scene.children.length !== 2 * kites.length || drawn.some((d) => !d.kite?.isGroup || !d.line?.isLine)) throw new Error('view.js createKites adds its kites another way now');
  return { kites, drawn, scene };
}

/**
 * The game's cyclists' models and pedalling, as loadCyclists makes them (bikes.js: each body's idle
 * snapshot, its rig, the Pedal clip solved at 21 phases, the helmet's point on the head bone), and
 * the bicycles createBicycle builds for the pool's first `count` places (the frame's paint by the
 * place, the helmet's too, the body by the place as the view hands it out: `bodies[i % 2]`).
 */
export async function gameCyclists(count = 6) {
  await useRepositoryLoader();
  const { gameLoadCyclists, gameCreateBicycle } = await gameTrailModule();
  const prototypes = await gameLoadCyclists();
  return withRecordingDocument(async (canvases) => {
    const bikes = [];
    for (let i = 0; i < count; i++) bikes.push(gameCreateBicycle(i, prototypes[i % 2]));
    return { prototypes, bikes, canvases };
  });
}

/** The record the drive core takes for the trail's riders (core/trail-life.mjs createTrailLife): the trail's own points and the heights its paving was drawn at. */
export const TRAIL_RECORD_FORMAT = 'fog-city-trail-life';

/**
 * The drive core's record of the trail (core/trail-life.mjs): the points the game draws its path
 * through (`points`, as gameTrail reads them; the core makes the path through them again as
 * alignment.mjs does, to the bit), its width, and the paving's height at each of its sections
 * (`rows`: [inner, outer] tops, as the scenery capture read them off the drawn paving:
 * capture-scenery.mjs trailSections); and, given `bodies` (each rider body's cyclistRig `joints`
 * without their inverse binds, and its `pedal`), the skeletons the core poses a thrown rider on
 * (core/trail-falls.mjs).
 */
export function trailRecord({ trail, points, width }, rows, bodies = null) {
  const count = Math.ceil(trail.length / 2.5);
  if (rows.length !== count + 1) throw new Error(`the scenery's trail has ${rows.length} sections' heights, the game's trail ${count + 1}: recapture the scenery`);
  return {
    format: TRAIL_RECORD_FORMAT, version: bodies ? 2 : 1,
    source: bodies ? [TRAIL_ALIGNMENT_FILE, TRAIL_VIEW_FILE, TRAIL_MOTION_FILE, TRAIL_BIKES_FILE] : [TRAIL_ALIGNMENT_FILE, TRAIL_VIEW_FILE, TRAIL_MOTION_FILE],
    length: trail.length, width, points, rows,
    ...(bodies ? { bodies: bodies.map(({ joints, pedal }) => ({ joints: joints.map(({ name, parent, rest }) => ({ name, parent, rest })), pedal })) } : {}),
  };
}

/** A CSS colour as the bikes' shadow canvas is given it ('rgba(r,g,b,a)' or 'rgb(r,g,b)'): [r, g, b, a], r g b 0..255. */
function cssColour(text) {
  const m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(String(text).trim());
  if (!m) throw new Error(`a colour the shadow's canvas is given that this does not read: ${text}`);
  return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
}

/**
 * What a recording canvas was told to draw (recordingCanvas), drawn: RGBA bytes, row 0 the
 * canvas's top, colours straight (not premultiplied) as the page's texture upload gives them. It
 * draws what the bikes' contact shadow draws (bikes.js contactShadow): rectangles under scale and
 * translation filled with a radial gradient from a point, whose edges fall on whole pixels, laid
 * one over the other (source-over); each pixel takes the gradient at its centre, its stops mixed
 * in straight colour. Anything else it is told throws, so that a change to the canvas is seen.
 */
export function drawRecording(canvas) {
  const { width, height, calls } = canvas;
  const px = new Float64Array(width * height * 4); // premultiplied r, g, b (0..1), a
  let m = [1, 0, 0, 1, 0, 0], fill = null;
  const stack = [];
  for (const [name, ...args] of calls) {
    if (name === 'save') stack.push({ m: m.slice(), fill });
    else if (name === 'restore') ({ m, fill } = stack.pop());
    else if (name === 'translate') m = [m[0], m[1], m[2], m[3], m[4] + m[0] * args[0] + m[2] * args[1], m[5] + m[1] * args[0] + m[3] * args[1]];
    else if (name === 'scale') m = [m[0] * args[0], m[1] * args[0], m[2] * args[1], m[3] * args[1], m[4], m[5]];
    else if (name === 'gradient') { /* made; set as the fill below */ }
    else if (name === 'set' && args[0] === 'fillStyle') fill = args[1];
    else if (name === 'fillRect') {
      if (m[1] !== 0 || m[2] !== 0) throw new Error('the shadow canvas turns a rectangle');
      if (!fill || fill.kind !== 'radial') throw new Error('the shadow canvas fills with other than a radial gradient');
      const [x0, y0, r0, x1, y1, r1] = fill.args;
      if (r0 !== 0 || x0 !== x1 || y0 !== y1) throw new Error('the shadow canvas\'s gradient is not from a point');
      const stops = fill.stops.map(([at, c]) => [at, cssColour(c)]).sort((a, b) => a[0] - b[0]);
      const [rx, ry, rw, rh] = args;
      const left = m[4] + m[0] * Math.min(rx, rx + rw), right = m[4] + m[0] * Math.max(rx, rx + rw);
      const top = m[5] + m[3] * Math.min(ry, ry + rh), bottom = m[5] + m[3] * Math.max(ry, ry + rh);
      for (const e of [left, right, top, bottom]) if (Math.abs(e - Math.round(e)) > 1e-9) throw new Error('the shadow canvas\'s rectangle does not fall on whole pixels');
      for (let y = Math.max(0, Math.round(top)); y < Math.min(height, Math.round(bottom)); y++)
        for (let x = Math.max(0, Math.round(left)); x < Math.min(width, Math.round(right)); x++) {
          const ux = (x + 0.5 - m[4]) / m[0], uy = (y + 0.5 - m[5]) / m[3];
          const t = Math.min(1, Math.max(0, Math.hypot(ux - x1, uy - y1) / r1));
          let c = stops[stops.length - 1][1];
          for (let k = 1; k < stops.length; k++)
            if (t <= stops[k][0]) {
              const [a0, c0] = stops[k - 1], [a1, c1] = stops[k], f = a1 > a0 ? (t - a0) / (a1 - a0) : 1;
              c = c0.map((v, j) => v + (c1[j] - v) * f);
              break;
            }
          const a = c[3], i = (y * width + x) * 4;
          for (let j = 0; j < 3; j++) px[i + j] = (c[j] / 255) * a + px[i + j] * (1 - a);
          px[i + 3] = a + px[i + 3] * (1 - a);
        }
    } else throw new Error(`the shadow canvas is told ${name === 'set' ? 'to set ' + args[0] : name}, which drawRecording does not draw`);
  }
  const out = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const a = px[i * 4 + 3];
    for (let j = 0; j < 3; j++) out[i * 4 + j] = a > 0 ? Math.round(Math.min(1, px[i * 4 + j] / a) * 255) : 0;
    out[i * 4 + 3] = Math.round(a * 255);
  }
  return out;
}

/**
 * A cyclist's body and pedalling as the game's view poses it (bikes.js createBicycle: a clone of
 * the prototype's `root` in the bike's group, its mixer playing the Pedal clip at the pedals'
 * phase), for a skin file (fcskin.mjs) and the pedalling the app poses it with:
 *  - `joints`: the skeleton's bones, each with its parent (-1: the top, its place in the bike's
 *    frame), inverse bind and rest (the pose at the clip's start);
 *  - `parts`: each skinned mesh's vertices before skinning, its uvs (FCMesh's origin), triangles
 *    and material name, the joints and weights of each vertex;
 *  - `pedal`: the clip's keys as the mixer mixes them: `times`; `top` (the top bone's place is the
 *    clip's `.position` of the body's root, `positions`, then `chain`, the nodes from the root to
 *    the top bone, which the clip does not move); `turns`, each bone the clip turns with its keys;
 *    `head`, the head bone and the helmet's point in its frame (createBicycle `pose`: the helmet
 *    sits there, unturned).
 */
export async function cyclistRig(prototype) {
  const T = await import('three');
  const root = prototype.root, clip = prototype.clip;
  const meshes = [];
  root.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); });
  const bones = meshes[0].skeleton.bones, inverses = meshes[0].skeleton.boneInverses;
  for (const m of meshes) {
    if (m.skeleton.bones.length !== bones.length || m.skeleton.bones.some((b, i) => b !== bones[i])) throw new Error(`${m.name}: the cyclist's skins share no one skeleton`);
    if (m.bindMode !== 'attached' || !m.bindMatrix.equals(new T.Matrix4())) throw new Error(`${m.name}: bound away from the mesh's own frame`);
  }
  if (!root.quaternion.equals(new T.Quaternion()) || !root.scale.equals(new T.Vector3(1, 1, 1))) throw new Error('the cyclist\'s root is turned or scaled: the clip moves its place only');
  const tops = bones.filter((b) => !bones.includes(b.parent));
  if (tops.length !== 1) throw new Error(`the cyclist's skeleton has ${tops.length} top bones`);
  const top = tops[0];
  const path = [];
  for (let o = top; o !== root; o = o.parent) { if (!o) throw new Error('the top bone is not under the body\'s root'); path.unshift(o); }
  const chain = new T.Matrix4();
  for (const o of path) { o.updateMatrix(); chain.multiply(o.matrix); }
  const t = new T.Vector3(), r = new T.Quaternion(), s = new T.Vector3();
  chain.decompose(t, r, s);
  const times = Array.from(clip.tracks[0].times);
  let positions = null;
  const turns = new Map();
  for (const track of clip.tracks) {
    if (track.times.length !== times.length || track.times.some((v, i) => v !== times[i])) throw new Error(`${track.name}: the Pedal clip's tracks are keyed apart`);
    if (track.getInterpolation() !== T.InterpolateLinear) throw new Error(`${track.name}: not interpolated linearly`);
    if (track.name === '.position') { positions = Array.from(track.values); continue; }
    const [bone, property] = track.name.split('.');
    const j = bones.findIndex((b) => b.name === bone);
    if (j < 0 || property !== 'quaternion') throw new Error(`the Pedal clip moves ${track.name}, which the app does not pose`);
    if (bones[j] === top) throw new Error('the Pedal clip turns the top bone');
    turns.set(j, Array.from(track.values));
  }
  if (!positions) throw new Error('the Pedal clip does not move the body\'s root');
  if (times[0] !== 0 || clip.duration !== 1) throw new Error('the Pedal clip is not a second from 0');
  // (the rest: the clip's first key; the bones it does not move as the prototype holds them)
  const joints = bones.map((b, i) => {
    const parent = b === top ? -1 : bones.indexOf(b.parent);
    if (parent >= i) throw new Error(`${b.name} comes before its parent`);
    let rest;
    if (b === top) rest = { t: [positions[0] + t.x, positions[1] + t.y, positions[2] + t.z], r: r.toArray(), s: s.toArray() };
    else rest = { t: b.position.toArray(), r: turns.has(i) ? turns.get(i).slice(0, 4) : b.quaternion.toArray(), s: b.scale.toArray() };
    return { name: b.name, parent, inverseBind: Array.from(inverses[i].elements), rest };
  });
  const parts = meshes.map((m) => {
    const g = m.geometry, pos = g.getAttribute('position'), nrm = g.getAttribute('normal'), uv = g.getAttribute('uv'), si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight');
    const n = pos.count, jointsOf = new Array(n * 4), weights = new Array(n * 4);
    for (let v = 0; v < n; v++) for (let k = 0; k < 4; k++) { jointsOf[v * 4 + k] = si.getComponent(v, k); weights[v * 4 + k] = sw.getComponent(v, k); }
    return {
      name: m.name, material: m.material.name,
      positions: Array.from(pos.array), normals: Array.from(nrm.array),
      // (glTF's uv origin is top-left, FCMesh's bottom-left; three.js keeps glTF's)
      uvs: uv ? Array.from(uv.array, (v, i) => (i % 2 ? 1 - v : v)) : null,
      indices: g.index ? Array.from(g.index.array) : Array.from({ length: n }, (_, i) => i),
      joints: jointsOf, weights,
    };
  });
  const head = bones.findIndex((b) => b.name === 'Bip01_Head');
  if (head < 0) throw new Error('the cyclist has no head for the helmet');
  return {
    joints, parts,
    pedal: {
      times,
      top: { joint: bones.indexOf(top), chain: { t: t.toArray(), r: r.toArray(), s: s.toArray() }, positions },
      turns: [...turns].sort(([a], [b]) => a - b).map(([joint, values]) => ({ joint, values })),
      head: { joint: head, point: prototype.head.toArray() },
    },
  };
}
