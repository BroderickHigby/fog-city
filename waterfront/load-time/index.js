// Load time for the waterfront game: what is downloaded before the start menu is playable, and when
// the rest comes (district loading). One import and one call in main.js:
//   import { trackLoads } from './load-time/index.js';     (installs the gate when the module loads)
//   trackLoads({ scene, camera, renderer });                (once, after the camera exists)
//
// The gate sits in front of window.fetch and three's ImageLoader (every GLTFLoader, FileLoader,
// ImageBitmapLoader and TextureLoader goes through one of them). A model or texture request is:
//   start   let through at once: what the first frame and the start sequence wait for
//           (policy.json "start", and anything that is not a heavy file).
//   ready   held until the near street is in, then fetched in the order of the nearest place it is
//           used, a few at a time.
//   near    held until the viewer comes within its radius of a place it is used (district loading:
//           a Marina house is fetched when the camera nears the Marina, from the street or the air).
// While the line rests, the bytes of a held file that has its turn soon come already (./beforehand.mjs).
// The held files of the near street itself (./near-first.mjs) go first: the loading picture waits for
// those, and for no others. Their turn comes as soon as the files of the first frame are in
// (firstFrameFilesIn), at the latest with that frame.
// policy.json is made by scripts/qa/waterfront/load-policy.mjs from a run that tags every loaded
// model and texture with its URL and reads where the scene uses it. A request the policy does not
// name is "ready". If the start sequence waits on a held file (nothing moves and the page is idle for 60 s before the
// first frame), the held files are let through and named in __loadGate.stalled(), so the
// game never hangs on the gate; the policy should then list them under "start".
//
// The gate is on in the built game (vite build) and off on the dev server unless ?loadGate=1, so
// the agents' captures on the dev server see every model at once, as before. ?loadGate=0 turns it
// off in a build. ?loadGate=learn (dev) tags loads for load-policy.mjs.
//
// Every GLTFLoader also gets the meshopt decoder here: the build ships meshopt-compressed models
// (scripts/assets/compress-glb.mjs) and some modules make a plain GLTFLoader.
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import POLICY from './policy.json';
import { HEAVY, assetKey as assetKeyOf, distanceTo, inReach, makeClassifier } from './policy.mjs';
import { unshuffleBytes } from '../../src/io/assets.ts';
import { applyQuality, installQualityMenu, pageQuality } from './quality.js';
import './quick-three.mjs'; // (the sums over whole shapes, sooner)
import { setWarmTarget } from './warm.js';
import { paceDelivery } from '../air-perf/deliveries.js';
import { countBody } from './signals.mjs';
import { NEAR_ALONE_MS, createNearFirst } from './near-first.mjs';
import { shareFetch, shareLoad, sharedImages, shareSources } from './shared-fetch.mjs';
import { createSmallPictures } from './small-pictures.mjs';
import { fetchAgain } from './second-try.mjs';
import { beforeTurn, createBeforehand, roomFor } from './beforehand.mjs';
import { watchLine } from './line-seen.mjs';
// (on lines of their own: a change of the line above, which names the same file, joins without a clash)
import { startView } from './near-first.mjs';
import { plainGet } from './shared-fetch.mjs';
import { releaseParser } from './release-parser.mjs';
import { modelMaps, smallDataMaps } from './data-maps.mjs';

const params = typeof location === 'undefined' ? new URLSearchParams() : new URLSearchParams(location.search);
const PROD = Boolean(import.meta.env?.PROD);
const MODE = params.get('loadGate') ?? (PROD ? '1' : '0');
const LEARN = MODE === 'learn';
const ON = MODE === '1' && typeof window !== 'undefined';
/**
 * Held files go nearest first once the near street is in, a few at a time (./near-first.mjs REST_AT_ONCE). Those within
 * NEAR_FIRST_M of the viewer (the spawn's landmark, the street fleet's tiers, the district) are fetched with priority high,
 * the others low. (Until 2026-12-25 all 250 started at once: a server that sends them side by side gave each a 250th of the
 * line. What a file costs once it is here is spread over the frames: air-perf/deliveries.js.)
 */
const NEAR_FIRST_M = 1500;
/** No request moving for this long before playable: the start waits on a held file. */
const STALL_MS = 60000;

// --- every GLTFLoader decodes meshopt -----------------------------------------------------------
// In workers: the start and the held files decode off the main thread (the menu stays smooth while the
// Ferry Building and the fleet come in).
if (typeof Worker !== 'undefined' && typeof navigator !== 'undefined' && params.get('meshoptWorkers') !== '0') { // ?meshoptWorkers=0: diagnosis
  try { MeshoptDecoder.useWorkers(Math.max(1, Math.min(4, (navigator.hardwareConcurrency ?? 4) - 2))); } catch {}
}
const parse = GLTFLoader.prototype.parse;
GLTFLoader.prototype.parse = function (data, path, onLoad, onError) {
  if (!this.meshoptDecoder) this.setMeshoptDecoder(MeshoptDecoder);
  if (!this.__fcMaps) { this.__fcMaps = true; this.register(pageQuality.handheld ? smallDataMaps : modelMaps); } // (a phone: smaller normal and roughness maps. A computer: large ones at half their size at Low)
  // (air-perf 4: in play, one loaded model is handed to the game per frame: air-perf/deliveries.js; the file's bytes go then)
  return parse.call(this, data, path, onLoad && ((gltf) => paceDelivery(() => { onLoad(gltf); releaseParser(gltf); })), onError);
};

// --- the policy ---------------------------------------------------------------------------------
const HOLD_ONLY = params.has('holdOnly') ? new RegExp(params.get('holdOnly')) : null; // diagnosis: hold only these keys
const rules = makeClassifier(POLICY, { base: typeof location === 'undefined' ? undefined : location.href, holdOnly: HOLD_ONLY });
export const classify = rules.classify;
const placesFor = rules.placesFor;
// Only the compressed distribution writes .s4 siblings. Portable releases and
// Vite serve the ordinary collider pack, which the player preloads at startup.
const SHUFFLED = typeof __FOGCITY_SHUFFLED__ !== 'undefined' && __FOGCITY_SHUFFLED__ ? rules.shuffled : new Set();
const assetKey = (url) => assetKeyOf(url, typeof location === 'undefined' ? undefined : location.href);

// --- the gate -----------------------------------------------------------------------------------
const held = []; // { key, kind, place, address: where its bytes may come from before its turn, release }
let playable = false, ahead = false, inflight = 0, lastMove = 0, viewer = null;
const stalled = [], log = { started: 0, held: 0, released: 0, done: 0 };
// The pictures of the start view come as small copies first, on every device (./small-pictures.mjs; not where the texture gate cannot change a picture
// later). The loading picture waits for the file that has them: the pictures themselves come last of all files.
const SMALL = typeof __SMALL_PICTURES__ === 'undefined' ? null : __SMALL_PICTURES__; // { file, keys, singles } (waterfront/build.mjs)
const small = createSmallPictures({
  keys: SMALL?.keys,
  load: () => street.track(fetch(SMALL.file, { priority: 'low' }).then((answer) => {
    if (!answer.ok) throw Error('Small pictures: ' + answer.status);
    return answer.arrayBuffer();
  })),
  singles: SMALL?.singles, slow: () => street.slow,
  loadSingle: (url, key) => street.track(fetch(url, { priority: 'high' }).then((answer) => {
    if (!answer.ok) throw Error('Small picture: ' + answer.status);
    return answer.blob();
  }), true, key),
  on: () => ON && Boolean(globalThis.__fcFullLater),
});
/** A small copy of a picture (a Blob), or null when there is none or its full picture is in. `full()` gets the file's bytes. */
export const smallPicture = (key, full) => (small.has(key)
  ? small.get(key, async () => new Blob([await full()])).catch(full) : null);
/** Where the player looks from. Until the first frame's files are in, the camera stands nowhere yet: the start's own place tells it. */
const eye = () => (ahead ? null : startView(globalThis.__fcAirPhase?.way)) ?? viewer?.();
const street = createNearFirst({ policy: POLICY, rules, viewer: eye, way: () => globalThis.__fcAirPhase?.way ?? null, standIn: small.has, rate: () => line?.rate() ?? 0 });
/** The near city is in (city.js settledNear): the files that waited for it go. */
export const nearStreetIn = () => { street.finish(); };
/** Is the city round the player built, at this moment (main.js, once per frame)? The loading picture waits for no file that is asked for then. */
export const nearCityBuilt = (is) => { street.built = is; };
/** Has the near street the line to itself (until it is in)? What is far away then waits (city.js). */
export const nearStreetAlone = () => ON && !street.open;
/** Is the line too slow for more than the near street while the poster stands (line-seen.mjs QUICK)? main.js then waits for no more. */
export const slowLine = () => ON && street.slow;
/** Resolves when the near street is in. Null where nothing is held: then nothing waits for it either. */
export const afterNearStreet = () => (ON ? street.opened : null);

/** The menu is playable: held files start, and later objects warm their shaders against the lit scene. */
function becomePlayable() {
  if (playable) return;
  playable = ahead = true;
  if (tracked) setWarmTarget(tracked);
  // The near street's own files go now, everything else once the near street is in.
  street.begin(pump);
}

let picture = 0; // (since when a picture stands in front of the game; 0: none)
/**
 * main.js: the loading picture stands in front of the game, or it has gone. While it stands, only what it waits for goes, and
 * while the race counts after it (phase.ahead) the way of the first half minute. The rest of the city, 44 MB, is no small matter
 * for a quick line either: its models are unpacked on the same thread that builds the street, and the picture stood a second and
 * a half longer for it (a second visit, 2026-12-25). NEAR_ALONE_MS after the picture came the rest goes in any case.
 */
export function pictureStands(on) {
  picture = on ? performance.now() : 0;
  if (!on) { street.shown(); pump(); }
}

/** While the line has no room for the rest, the held files are looked through this often: the viewer may have come near one. */
const LOOK_MS = 500;
let lookedAt = 0;
/** May this held file go at all, is it one of the near street's (first), and which turn has it in the first half minute (next: near-first.mjs aheadOf)? */
function turnOf(h) {
  const v = eye(), next = street.aheadOf(h.key);
  return h.kind === 'near' && !inReach(h.place, v) && !next ? null : { h, first: street.is(h.key), next, metres: distanceTo(h.place, v) };
}
const inOrder = () => held.map(turnOf).filter(Boolean).sort((a, b) => b.first - a.first || b.next - a.next || a.metres - b.metres);
function letGo({ h, first, metres }) {
  held.splice(held.indexOf(h), 1);
  h.release(first || metres <= NEAR_FIRST_M, first);
}

/**
 * main.js: the files of the first frame are in. The line is free while that frame is built and drawn (2 s and more), so what
 * the loading picture waits for next takes it now: the held files of the near street.
 */
export function firstFrameFilesIn() {
  if (!ON || ahead) return;
  ahead = true;
  pump();
}

function pump() {
  if (!ahead || !held.length) return;
  const now = performance.now();
  if (!street.room && now - lookedAt < LOOK_MS) return;
  lookedAt = now;
  const when = { ahead: globalThis.__fcAirPhase?.ahead, behind: picture > 0 && now - picture < NEAR_ALONE_MS };
  for (const turn of inOrder()) {
    if (!street.lets(turn, when)) break;
    letGo(turn);
  }
}

// --- files that come before their turn (./beforehand.mjs) ---
// (not on a phone, not where the visitor saves data, and only where the browser tells of enough memory: Safari's engine, which tells
// nothing, is short of it in the whole city; ?beforehand=0: diagnosis)
const hand = ON && navigator.deviceMemory >= 4 && !pageQuality.handheld && !navigator.connection?.saveData && params.get('beforehand') !== '0' ? createBeforehand(fetchAgain(window.fetch.bind(window))) : null;
const line = ON ? watchLine() : null; // (everywhere: what goes behind the loading picture depends on it, too)
let looking = false;
/**
 * The line rests while the page builds the street: the held files that have a turn come now, the near street's in front, until the
 * loading picture has gone. Not before it is known where the start looks (phase.way).
 */
function bringNext() {
  if (!globalThis.__fcAirPhase?.way) return;
  if (playable && !picture) { hand.plan([], 0); return; } // (the picture has gone)
  const rate = line.rate(), turns = beforeTurn(inOrder().filter(({ h }) => h.address), rate);
  hand.plan(turns.map(({ h }) => h.address), roomFor(rate), turns.filter(({ first }) => first).length);
}
/** A file was held: look at them all once, when the part of the game that asks has asked for all of its files. */
function lookSoon() {
  if (!hand || looking) return;
  looking = true;
  queueMicrotask(() => { looking = false; bringNext(); });
}

/** The file's turn: { near: used near the viewer?, first: one of the near street's (near-first.mjs)?, until(p): on the line until `p` ends }. */
function waitTurn(url, kind, address = url) {
  return new Promise((release) => {
    const key = assetKey(url);
    log.held++;
    const h = { key, kind, place: placesFor(key), address, release(near, first) {
      log.released++;
      let end;
      street.track(new Promise((r) => { end = r; }), first, key).then(pump); // (counted from now on: the next one looks for room before this one is asked for)
      release({ near, first, until: (p) => { p.then(end, end); return p; } });
    } };
    held.push(h);
    lookSoon();
    if (!ahead) return;
    const turn = turnOf(h);
    if (turn?.first) letGo(turn); else pump();
  });
}

function track(promise) {
  inflight++; lastMove = performance.now(); log.started++;
  const done = () => { inflight--; log.done++; lastMove = performance.now(); pump(); };
  promise.then(done, done);
  return promise;
}

/** The same response with its body already in hand: the promise ends when the whole file has arrived. */
const whole = (promise) => promise.then(async (r) => (r.status === 200
  ? new Response(await r.arrayBuffer(), { status: 200, headers: { 'content-type': r.headers.get('content-type') ?? 'application/octet-stream' } })
  : r));

const learnUrls = new Map(); // ArrayBuffer -> url (learn mode)
if (ON || LEARN) {
  const fetch0 = hand?.fetch ?? fetchAgain(window.fetch.bind(window)); // (a file the server refuses is asked for again: second-try.mjs)
  if (!params.has('noFetch')) window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : input?.url ?? String(input);
    const kind = ON ? classify(url) : 'start';
    // A file the build also wrote byte-shuffled (<file>.s4: gzips smaller): fetch that, hand back the bytes as they were.
    const shuffled = ON && !params.has('noShuffle') && SHUFFLED.has(assetKey(url)) && typeof input === 'string';
    const go = (turn) => {
      if (turn) init = { ...init, priority: turn.near ? 'high' : 'low' };
      if (shuffled) {
        return track(fetch0(url + '.s4', init).then(async (r) => {
          if (!r.ok || r.headers.get('content-type')?.includes('text/html')) return fetch0(input, init);
          const bytes = unshuffleBytes(new Uint8Array(await r.arrayBuffer()), 4);
          return new Response(bytes, { status: 200, headers: { 'content-type': 'application/octet-stream' } });
        }).catch(() => fetch0(input, init)));
      }
      const p = track(fetch0(input, init));
      // (the loading bar counts the start's large files as they arrive)
      if (!playable) p.then((r) => countBody(url, r), () => {});
      if (LEARN && HEAVY.test(url)) p.then((r) => { const ab = r.arrayBuffer.bind(r); r.arrayBuffer = () => ab().then((b) => (learnUrls.set(b, url), b)); });
      return p;
    };
    if (kind === 'start') return go();
    // Held files go through the queue: the near street's, then nearest first.
    // (a file of the near street counts until all of it is here: stats().firstFlying)
    return waitTurn(url, kind, shuffled ? url + '.s4' : plainGet(input, init) ? url : null).then((turn) => turn.until(whole(go(turn))));
  };
  // Several parts of the game ask for the same crowd body at once: one download each (shared-fetch.mjs).
  if (ON && !params.has('noShare')) window.fetch = shareFetch(window.fetch);
  const imageLoad = T.ImageLoader.prototype.load;
  // air-perf 2: with the texture gate on, a picture comes as bytes (kept on the <img> as __fcBlob), so the gate decodes it
  // off the main thread without asking the server again (air-perf/texture-gate.js). Parts of the game that ask for the same
  // picture at once share one <img>, and so one download, one decode and one copy on the graphics chip.
  const file = async (url, init) => {
    const answer = await fetch0(url, init);
    if (!answer.ok) throw new Error(String(answer.status));
    return answer.blob();
  };
  const element = async (blob, manager) => {
    const u = URL.createObjectURL(blob);
    try {
      const img = await new Promise((resolve, reject) => imageLoad.call(new T.ImageLoader(manager), u, resolve, undefined, reject));
      img.__fcBlob = blob;
      return img;
    } finally { URL.revokeObjectURL(u); }
  };
  const picture = shareLoad(async (url, init, manager) => element(await file(url, init), manager), undefined, { whileUsed: true });
  const priority = (turn) => ({ priority: turn.near ? 'high' : 'low' });
  // (the pictures that the city asks for while it is built, before the texture gate is there: one <img> for each file too)
  const early = sharedImages((loader, url, ...then) => imageLoad.call(loader, url, ...then));
  // (one <img> for all who ask for a small copy, and one request for its whole file)
  const copies = new Map();
  const copyOf = (url, key, manager) => {
    if (!copies.has(key)) copies.set(key, small.get(key, () => waitTurn(url, classify(url))
      .then((turn) => turn.until(track(file(url, priority(turn)))))).then((blob) => element(blob, manager)));
    return copies.get(key);
  };
  if (!params.has('noImg')) T.ImageLoader.prototype.load = function (url, onLoad, onProgress, onError) {
    const full = this.path ? this.path + url : url;
    const kind = ON ? classify(full) : 'start';
    const go = (turn) => {
      let settle;
      const p = new Promise((r) => { settle = r; });
      track(p);
      turn?.until(p);
      const loaded = (img) => { settle(); onLoad?.(img); };
      const plain = () => early(this, url, full, loaded, onProgress, (e) => { settle(); onError?.(e); });
      if (!globalThis.__fcBlobImages || typeof full !== 'string' || /^(data|blob):/.test(full)) return plain();
      picture(full, turn ? priority(turn) : undefined, this.manager).then(loaded, plain);
      return undefined;
    };
    if (kind === 'start') return go();
    // Held: the caller gets its image through onLoad, as TextureLoader expects; the element itself
    // is returned only for a load that starts at once.
    const key = assetKey(full), wait = () => { waitTurn(full, kind, globalThis.__fcBlobImages ? full : null).then(go); };
    if (small.has(key)) copyOf(full, key, this.manager).then((img) => onLoad?.(img), wait);
    else wait();
    return undefined;
  };
  // One <img> is one picture on the graphics chip too: three keeps a copy for each Source, and its own loader makes a new Source each time.
  if (!params.has('noImg')) T.TextureLoader.prototype.load = shareSources(T);
  if (LEARN) {
    const load = GLTFLoader.prototype.load;
    GLTFLoader.prototype.load = function (url, onLoad, onProgress, onError) {
      const full = (this.path || '') + url;
      return load.call(this, url, (gltf) => { tagGltf(gltf, full); onLoad?.(gltf); }, onProgress, onError);
    };
    GLTFLoader.prototype.parse = function (data, path, onLoad, onError) {
      if (!this.meshoptDecoder) this.setMeshoptDecoder(MeshoptDecoder);
      const url = data instanceof ArrayBuffer ? learnUrls.get(data) : null;
      return parse.call(this, data, path, (gltf) => { if (url) tagGltf(gltf, url); onLoad?.(gltf); }, onError);
    };
    const texLoad = T.TextureLoader.prototype.load;
    T.TextureLoader.prototype.load = function (url, ...rest) {
      const tex = texLoad.call(this, url, ...rest);
      tex.userData.src = (this.path || '') + url;
      return tex;
    };
  }
  if (ON) {
    const playableNow = () => document.body?.classList.contains('city-ready');
    // A stall: the start waits on a held file. Seen as: not playable, files held, nothing in flight,
    // no request or body has moved, and the main thread idle (the 100 ms timer runs on time) for
    // STALL_MS. A busy main thread (building the scene) is not a stall.
    const stepping = params.has('stallStep'); // diagnosis: let one held file through per stall
    const noStall = params.has('noStall'); // diagnosis: never let held files through before playable
    let lastTick = performance.now(), lastBusy = lastTick;
    const tick = () => {
      const now = performance.now();
      if (now - lastTick > 250) lastBusy = now;
      lastTick = now;
      if (!playable && playableNow()) becomePlayable();
      if (!playable && !noStall && held.length && inflight === 0 && now - lastMove > STALL_MS && now - lastBusy > STALL_MS) {
        for (const h of held.splice(0, stepping ? 1 : held.length)) { stalled.push(h.key); h.release(false, false); }
        lastMove = now;
      }
      pump();
      if (hand) bringNext();
    };
    setInterval(tick, 100);
    // The moment the menu is playable (not at the next tick, which a long task can delay): the held files start.
    try {
      const seen = new MutationObserver(() => { if (!playable && playableNow()) { seen.disconnect(); becomePlayable(); } });
      const watch = () => seen.observe(document.body, { attributes: true, attributeFilter: ['class'] });
      if (document.body) watch(); else addEventListener('DOMContentLoaded', watch, { once: true });
    } catch {}
    lastMove = performance.now();
    // A body still streaming is movement too: resource entries are written when a body completes.
    try {
      new PerformanceObserver(() => { lastMove = performance.now(); }).observe({ type: 'resource', buffered: false });
    } catch {}
  }
}

function tagGltf(gltf, url) {
  const key = assetKey(url);
  gltf.scene?.traverse((o) => {
    if (o.geometry) o.geometry.userData.src ??= key;
    for (const m of [o.material].flat()) if (m) m.userData.src ??= key;
  });
}

const MAPS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap', 'bumpMap', 'displacementMap', 'specularMap'];
const WIDE_M = 100;
/** learn mode: where each tagged URL is used in the scene: points on a 50 m grid and the largest size. */
function learn(scene) {
  const out = {};
  const box = new T.Box3(), m = new T.Matrix4(), c = new T.Vector3(), s = new T.Vector3();
  const add = (key, x, z, size) => {
    if (!key) return;
    const e = (out[key] ??= { p: new Set(), size: 0 });
    e.p.add(`${Math.round(x / 50) * 50},${Math.round(z / 50) * 50}`);
    e.size = Math.max(e.size, size);
  };
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    if (!o.isMesh && !o.isPoints && !o.isLine) return;
    const keys = new Set();
    if (o.geometry?.userData.src) keys.add(o.geometry.userData.src);
    for (const mat of [o.material].flat()) {
      if (!mat) continue;
      if (mat.userData?.src) keys.add(mat.userData.src);
      for (const k of MAPS) if (mat[k]?.userData?.src) keys.add(assetKey(mat[k].userData.src));
      // (a picture that only the material's own shader reads: the mask that draws the park's paths)
      for (const { value } of Object.values(tracked.renderer?.properties.get(mat).uniforms ?? {})) {
        for (const t of [value].flat()) if (t?.isTexture && t.userData?.src) keys.add(assetKey(t.userData.src));
      }
    }
    if (!keys.size || !o.geometry) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    // (a long pier or a wall round a block: its middle says little, so its own corners do)
    const corners = o.geometry.attributes.position;
    if (!o.isInstancedMesh && !o.isBatchedMesh && o.geometry.boundingBox.getSize(s).length() > WIDE_M && corners) {
      const size = Math.max(s.x, s.y, s.z);
      for (let i = 0, step = Math.ceil(corners.count / 5000); i < corners.count; i += step) {
        c.fromBufferAttribute(corners, i).applyMatrix4(o.matrixWorld);
        for (const k of keys) add(k, c.x, c.z, size);
      }
      return;
    }
    const count = o.isInstancedMesh ? o.count : 1;
    const step = Math.max(1, Math.floor(count / 400));
    for (let i = 0; i < count; i += step) {
      box.copy(o.geometry.boundingBox);
      if (o.isInstancedMesh) { o.getMatrixAt(i, m); box.applyMatrix4(m); }
      box.applyMatrix4(o.matrixWorld);
      if (box.isEmpty()) continue;
      box.getCenter(c); box.getSize(s);
      for (const k of keys) add(k, c.x, c.z, Math.max(s.x, s.y, s.z));
    }
  });
  return Object.fromEntries(Object.entries(out).map(([k, e]) => [k, { p: [...e.p].map((q) => q.split(',').map(Number)), size: Math.round(e.size) }]));
}

let tracked = null;
/**
 * city.js asks before its start waits for the spawn's landmark models, the surface and facade
 * scans, the palms and the window atlas: with the gate on they come right after the menu is
 * playable (nearest first), so the start does not wait for them. Until they arrive the landmark's
 * plain building and the plain materials stand in (src/render/landmarks.ts fallbacks).
 */
/** Start waits city.js keeps even with the gate on (their files are let through at once: policy.json start). */
const DEFER_WAIT_EXCEPT = new Set(POLICY.keepWaits ?? []);
const KEEP_WAITS = new Set((params.get('keepWaits') ?? '').split(',').filter(Boolean)); // diagnosis
/** Waits whose pictures come with the start, as small copies: the street is built, and its programs are made, with them. */
const SMALL_WAITS = { surfaces: 'textures/surfaces/asphalt_albedo.webp', facades: 'textures/facades/facade-kit-albedo-low.webp', windows: 'textures/facades/window-atlas-day.webp' };
/** kind: 'landmarks' | 'surfaces' | 'facades' | 'palms' | 'windows'. */
export function deferStartAssets(kind) {
  return ON && !DEFER_WAIT_EXCEPT.has(kind) && !KEEP_WAITS.has(kind) && !small.has(SMALL_WAITS[kind]);
}
/** Do the walls begin with their small strips (city.js)? */
export const smallWallsFirst = () => small.has(SMALL_WAITS.facades);
/** main.js, before the first program: the built copy does not read every shader's compile log on its first use (three's debug check: it makes each
 *  program's compile synchronous, and three takes none of those that the page has made ahead). ?shaderErrors=1 turns the check back on. */
export function withoutShaderLogs(renderer) { if (ON && !params.has('shaderErrors')) renderer.debug.checkShaderErrors = false; }
/** The one call from main.js: the viewer for district loading, the quality level's settings. */
export function trackLoads({ scene, camera, renderer }) {
  tracked = { scene, camera, renderer };
  // (near-first.mjs inPicture: what stands behind the player is not waited for)
  viewer = () => {
    const { x, y, z } = camera.position, e = camera.matrixWorld.elements, p = camera.projectionMatrix.elements;
    const over = Math.hypot(e[8], e[10]); // (the camera looks along its own -z)
    return { x, y, z, dx: -e[8] / over, dz: -e[10] / over, side: over > .5 ? 1 / p[0] : Infinity };
  };
  if (ON && playable) setWarmTarget(tracked);
  applyQuality({ scene, camera, renderer });
}

if (typeof window !== 'undefined') {
  installQualityMenu();
  window.__loadGate = Object.freeze({
    on: ON, mode: MODE,
    pending: () => held.length + inflight,
    held: () => held.map(({ key, kind }) => ({ key, kind })),
    stalled: () => [...stalled],
    stats: () => ({ ...log, beforehand: hand?.count ?? 0, held: held.length, inflight, firstLeft: street.left, firstFlying: street.flying, restLeft: street.rest, nearFirst: !street.open, playable }),
    /** Files that are here; those that the picture may wait for (the near street's, and on a line that is not slow the full models), on the line or held. */
    done: () => log.done,
    left: () => street.left + (street.slow ? 0 : street.leftAhead(held.map((h) => h.key), 3)),
    /** The full models of the start's own view that the picture still waits for, and all files of the first half minute (near-first.mjs). */
    fullLeft: () => street.waitsFull(held.map((h) => h.key)),
    aheadLeft: () => street.leftAhead(held.map((h) => h.key)),
    learn: () => (tracked ? learn(tracked.scene) : null),
    // diagnosis: what the camera sees at a screen point (-1..1): object names and materials, nearest first
    pick: (nx, ny) => {
      if (!tracked) return null;
      const r = new T.Raycaster(); r.setFromCamera(new T.Vector2(nx, ny), tracked.camera);
      return r.intersectObject(tracked.scene, true).slice(0, 4).map((h) => ({ name: h.object.name, parent: h.object.parent?.name, material: [h.object.material].flat()[0]?.name, map: Boolean([h.object.material].flat()[0]?.map), d: Math.round(h.distance) }));
    },
    classify,
  });
}
