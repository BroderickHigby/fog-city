// Load time for the waterfront game: what is downloaded before the start menu is playable, and when
// the rest comes (district loading). One import and one call in main.js:
//   import { trackLoads } from './load-time/index.js';     (installs the gate when the module loads)
//   trackLoads({ scene, camera, renderer });                (once, after the camera exists)
//
// The gate sits in front of window.fetch and three's ImageLoader (every GLTFLoader, FileLoader,
// ImageBitmapLoader and TextureLoader goes through one of them). A model or texture request is:
//   start   let through at once: what the first frame and the start sequence wait for
//           (policy.json "start", and anything that is not a heavy file).
//   ready   held until the start menu is playable (body.city-ready), then fetched in the order of
//           the nearest place it is used, a few at a time.
//   near    held until the viewer comes within its radius of a place it is used (district loading:
//           a Marina house is fetched when the camera nears the Marina, from the street or the air).
// On a slow start, a few "start" files that the first frame does not wait for are also kept until
// the menu is playable, and then go before all the others (./after-frame.mjs).
// policy.json is made by scripts/qa/waterfront/load-policy.mjs from a run that tags every loaded
// model and texture with its URL and reads where the scene uses it. A request the policy does not
// name is "ready". If the start sequence waits on a held file (nothing moves and the page is idle for 60 s before the
// menu is playable), the held files are let through and named in __loadGate.stalled(), so the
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
import { ios, guardedDecoder } from './ios.mjs';
import { applyQuality, installQualityMenu, pageQuality } from './quality.js';
import { setWarmTarget } from './warm.js';
import { paceDelivery } from '../air-perf/deliveries.js';
import { openingRigFiles } from './opening-rigs.mjs';
import { countBody, loadSignals } from './signals.mjs';
import { afterFrame, createLaterHold } from './after-frame.mjs';
import { FAST_LINE_BYTES_PER_S, lineRate } from './line-rate.mjs';
import { cityLoadMs } from '../menu-starts/online.js';
import { shareFetch } from './shared-fetch.mjs';
import { fetchAgain } from './second-try.mjs';
import { releaseParser } from './release-parser.mjs';
import { smallDataMaps } from './data-maps.mjs';
import { phonePictures, sharedImages, withCopy } from './phone-pictures.mjs';
import PHONE_PICTURES from './phone-pictures.json';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';

const params = typeof location === 'undefined' ? new URLSearchParams() : new URLSearchParams(location.search);
const PROD = Boolean(import.meta.env?.PROD);
const MODE = params.get('loadGate') ?? (PROD ? '1' : '0');
const LEARN = MODE === 'learn';
const ON = MODE === '1' && typeof window !== 'undefined';
/**
 * Held files let through after the menu is playable all start at once, nearest first, and those within
 * NEAR_FIRST_M of the viewer (the spawn's landmark, the street fleet's tiers, the district) are fetched with
 * priority high, the rest low: the browser gives its connections to the near ones first, so the Ferry
 * Building (19 MB) is not split with the 250 other held files (2026-11-30: they were let through in no
 * order and it came 4 s after the menu was playable, at load 24). Fewer at a time was tried: the far files
 * then decoded during the first seconds of driving (about 45 -> 20 fps on Low for those seconds).
 */
const NEAR_FIRST_M = 1500;
/**
 * The spawn's landmark (a policy.json "early" file within this many metres of the camera: the Ferry
 * Building at the Ferry start) is fetched from the first second with priority low, and the start does not
 * wait for it: while the start is busy building the city the network is mostly idle, so on a fast line it
 * is in when the menu is playable (it showed as a plain stand-in box for some 2.5 s after that before), and
 * on a slow line it yields to the start's own files.
 */
const EARLY_M = 400;
// Start the warm-up budget when the city is requested. Taking time to choose a
// platform must not defer the full landmark and walkers on a fast connection.
const WARMUP_BUDGET_MS = 5200;
const lightPhone = ios && pageQuality.level === 'low';
// diagnosis: ?slowStart=1 makes every start a slow one, ?slowStart=0 none
const FORCED_SLOW = params.get('slowStart') === '1' ? true : params.get('slowStart') === '0' ? false : null;
let slowOpening = false, slowKnown = false;
const mayHold = () => ON && !params.has('trailer') && !params.has('qa');
const overBudget = () => mayHold() && (FORCED_SLOW ?? Boolean(lightPhone || navigator.connection?.saveData || cityLoadMs() > WARMUP_BUDGET_MS));
/**
 * A slow start: past the budget, or on a slow line. The time the start's files take says as much about the
 * processor as about the line (a fast one brought 12 Mbit/s under the budget), so the line's speed is also
 * read from the downloads since Play Online themselves (./line-rate.mjs).
 */
function slowNow() {
  const rate = typeof performance === 'undefined' ? null
    : lineRate(performance.getEntriesByType?.('resource') ?? [], performance.now() - cityLoadMs());
  log.lineRate = rate === null ? null : Math.round(rate);
  return overBudget() || (mayHold() && FORCED_SLOW === null && rate !== null && rate < FAST_LINE_BYTES_PER_S);
}
/** Once the start's own files are in (main.js): the choice for the rest of the start. */
export function prioritizeStreet() {
  slowOpening = slowNow();
  slowKnown = true;
  return slowOpening;
}
/**
 * A slow opening, also before main.js asks (the held files are asked for while the city is built, after the
 * choice; one asked for before it is held by the reading then, and goes at the first frame or once the line is free).
 */
const slowStart = () => (slowKnown ? slowOpening : slowNow());
const EARLY = (POLICY.early ?? []).map((s) => new RegExp(s));
/** No request moving for this long before playable: the start waits on a held file. */
const STALL_MS = 60000;

// --- every GLTFLoader decodes meshopt -----------------------------------------------------------
// In workers: the start and the held files decode off the main thread (the menu stays smooth while the
// Ferry Building and the fleet come in).
if (typeof Worker !== 'undefined' && typeof navigator !== 'undefined' && params.get('meshoptWorkers') !== '0') { // ?meshoptWorkers=0: diagnosis
  try { MeshoptDecoder.useWorkers(Math.max(1, Math.min(4, (navigator.hardwareConcurrency ?? 4) - 2))); } catch {}
}
const decoder = ios ? guardedDecoder(MeshoptDecoder) : MeshoptDecoder;
const parse = GLTFLoader.prototype.parse;
GLTFLoader.prototype.parse = function (data, path, onLoad, onError) {
  if (!this.meshoptDecoder || this.meshoptDecoder === MeshoptDecoder) this.setMeshoptDecoder(decoder);
  if (pageQuality.handheld && !this.__fcDataMaps) { this.__fcDataMaps = true; this.register(smallDataMaps); } // (a phone: smaller normal and roughness maps)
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
/** On a phone or tablet at Low: the address of a large picture's small copy, else null. ?phonePictures=0 turns the copies off. */
const smallCopy = phonePictures(params.get('phonePictures') === '0' ? [] : PHONE_PICTURES, CITY_ASSET_ROOT);
const phoneCopy = (url) => (pageQuality.handheld ? smallCopy(assetKey(url)) : null);

// --- the gate -----------------------------------------------------------------------------------
const held = []; // { url, kind, place, release }
let playable = false, inflight = 0, inflightNear = 0, lastMove = 0, viewer = null;
const stalled = [], log = { started: 0, held: 0, released: 0, early: 0, later: 0, lineRate: null };
// On a slow start, what the first frame does not wait for comes after it (./after-frame.mjs).
// The line is busy while a large file still arrives: the street pack and the data packs the page
// fetches itself (build.mjs counts their bytes in the plan: the gate does not see those requests), and
// the bodies the bar counts or the gate watches (./signals.mjs).
let packGot = 0, packAt = 0;
const later = createLaterHold({
  busy: () => inflight,
  idleFor: () => {
    const now = performance.now(), plan = window.__fcOpeningPlan;
    let got = plan?.got ?? 0;
    for (const bytes of Object.values(plan?.seen ?? {})) got += bytes;
    if (got !== packGot) { packGot = got; packAt = now; }
    return now - Math.max(lastMove, packAt, loadSignals.streamedAt());
  },
});
/** A foreground rig from the opening pose or a policy "early" file near the camera. */
function early(url) {
  // The full Ferry Building and skinned walkers share bandwidth with the last
  // street files. On a slow cold start let their existing preview and animated
  // bodies cover the grid, then upgrade them as soon as the grid is playable.
  if (slowOpening) return false;
  const v = viewer?.(), key = assetKey(url);
  return openingRigFiles.has(key) || Boolean(v && key && EARLY.some((r) => r.test(key)) && distanceTo(placesFor(key), v) <= EARLY_M);
}

/** The menu is playable: held files start, and later objects warm their shaders against the lit scene. */
function becomePlayable() {
  if (playable) return;
  playable = true;
  if (tracked) setWarmTarget(tracked);
  // What a slow start kept back goes first, with the line to itself: the driver's seat is empty until then.
  later.open(pump);
}

function pump() {
  if (!playable || later.alone()) return;
  const v = viewer?.();
  const ready = held.filter((h) => h.kind === 'ready' || (h.kind === 'near' && inReach(h.place, v)));
  if (!ready.length) return;
  ready.sort((a, b) => distanceTo(a.place, v) - distanceTo(b.place, v));
  for (const h of ready) {
    held.splice(held.indexOf(h), 1);
    h.release(distanceTo(h.place, v) <= NEAR_FIRST_M);
  }
}

function waitTurn(url, kind) {
  return new Promise((release) => {
    log.held++;
    held.push({ url, kind, place: placesFor(assetKey(url)), release: (near) => { log.released++; release({ near }); } });
    pump();
  });
}

/** `near`: a held file let through for a place near the viewer (a start waits for those: stats().inflightNear). */
function track(promise, near = false) {
  inflight++; lastMove = performance.now(); log.started++;
  if (near) inflightNear++;
  const done = () => { inflight--; if (near) inflightNear--; lastMove = performance.now(); pump(); };
  promise.then(done, done);
  return promise;
}

/** The same response with its body already in hand: the promise ends when the whole file has arrived. */
const whole = (promise) => promise.then(async (r) => (r.status === 200
  ? new Response(await r.arrayBuffer(), { status: 200, headers: { 'content-type': r.headers.get('content-type') ?? 'application/octet-stream' } })
  : r));

const learnUrls = new Map(); // ArrayBuffer -> url (learn mode)
if (ON || LEARN) {
  const fetch0 = fetchAgain(window.fetch.bind(window)); // (a file the server refuses is asked for again: second-try.mjs)
  if (!params.has('noFetch')) window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : input?.url ?? String(input);
    const kind = ON ? classify(url) : 'start';
    const go = (turn) => {
      if (turn) init = { ...init, priority: turn.near ? 'high' : 'low' };
      // A file the build also wrote byte-shuffled (<file>.s4: gzips smaller): fetch that, hand back the bytes as they were.
      if (ON && !params.has('noShuffle') && SHUFFLED.has(assetKey(url)) && typeof input === 'string') {
        return track(fetch0(url + '.s4', init).then(async (r) => {
          if (!r.ok || r.headers.get('content-type')?.includes('text/html')) return fetch0(input, init);
          const bytes = unshuffleBytes(new Uint8Array(await r.arrayBuffer()), 4);
          return new Response(bytes, { status: 200, headers: { 'content-type': 'application/octet-stream' } });
        }).catch(() => fetch0(input, init)), turn?.near === true);
      }
      const copy = typeof input === 'string' ? phoneCopy(url) : null;
      const p = track(withCopy((address) => fetch0(address, init), copy, input), turn?.near === true);
      // (the loading bar counts the start's large files as they arrive; the hold above watches the models and pictures)
      if (!playable) p.then((r) => countBody(url, r, HEAVY.test(url)), () => {});
      if (LEARN && HEAVY.test(url)) p.then((r) => { const ab = r.arrayBuffer.bind(r); r.arrayBuffer = () => ab().then((b) => (learnUrls.set(b, url), b)); });
      return p;
    };
    if (kind === 'start') {
      if (!playable && afterFrame(assetKey(url)) && slowStart()) {
        log.later++;
        return later.wait().then((first) => (first ? whole(go({ near: true })).finally(later.arrived) : go({ near: true })));
      }
      return go();
    }
    if (!playable && kind === 'ready' && early(url)) { log.early++; return go({ near: false }); }
    // Held files, and after the menu is playable any held kind, go through the queue: nearest first.
    return waitTurn(url, kind).then(go);
  };
  // Several parts of the game ask for the same crowd body at once: one download each (shared-fetch.mjs).
  if (ON && !params.has('noShare')) window.fetch = shareFetch(window.fetch);
  const imageLoad = T.ImageLoader.prototype.load, shareImage = sharedImages();
  if (!params.has('noImg')) T.ImageLoader.prototype.load = function (url, onLoad, onProgress, onError) {
    const full = this.path ? this.path + url : url;
    const kind = ON ? classify(full) : 'start';
    const copy = globalThis.__fcBlobImages && typeof full === 'string' ? phoneCopy(full) : null;
    if (copy) { // (several parts of the game ask for the same leaves, bark and boards)
      shareImage(copy, (done, failed) => loadImage.call(this, url, full, kind, copy, done, onProgress, failed), (img) => onLoad?.(img), (e) => onError?.(e));
      return undefined;
    }
    return loadImage.call(this, url, full, kind, null, onLoad, onProgress, onError);
  };
  function loadImage(url, full, kind, copy, onLoad, onProgress, onError) {
    const go = (turn) => {
      let settle;
      const p = new Promise((r) => { settle = r; });
      track(p, turn?.near === true);
      // air-perf 2: with the texture gate on, the file comes as bytes (kept on the <img> as __fcBlob), so the
      // gate decodes it off the main thread without asking the server again (air-perf/texture-gate.js).
      if (globalThis.__fcBlobImages && typeof full === 'string' && !/^(data|blob):/.test(full)) {
        const plain = () => imageLoad.call(this, url, (img) => { settle(); onLoad?.(img); }, onProgress, (e) => { settle(); onError?.(e); });
        withCopy((address) => fetch0(address, turn ? { priority: turn.near ? 'high' : 'low' } : undefined), copy, full)
          .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
          .then((blob) => {
            const u = URL.createObjectURL(blob), path = this.path;
            this.path = '';
            try {
              imageLoad.call(this, u, (img) => { img.__fcBlob = blob; URL.revokeObjectURL(u); settle(); onLoad?.(img); }, onProgress, (e) => { URL.revokeObjectURL(u); settle(); onError?.(e); });
            } finally { this.path = path; }
          }, plain);
        return undefined;
      }
      return imageLoad.call(this, url, (img) => { settle(); onLoad?.(img); }, onProgress, (e) => { settle(); onError?.(e); });
    };
    if (kind === 'start') return go();
    // Held: the caller gets its image through onLoad, as TextureLoader expects; the element itself
    // is returned only for a load that starts at once.
    waitTurn(full, kind).then(go);
    return undefined;
  }
  if (LEARN) {
    const load = GLTFLoader.prototype.load;
    GLTFLoader.prototype.load = function (url, onLoad, onProgress, onError) {
      const full = (this.path || '') + url;
      return load.call(this, url, (gltf) => { tagGltf(gltf, full); onLoad?.(gltf); }, onProgress, onError);
    };
    GLTFLoader.prototype.parse = function (data, path, onLoad, onError) {
      if (!this.meshoptDecoder || this.meshoptDecoder === MeshoptDecoder) this.setMeshoptDecoder(decoder);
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
        for (const h of held.splice(0, stepping ? 1 : held.length)) { stalled.push(assetKey(h.url)); h.release(); }
        lastMove = now;
      }
      pump();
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
    }
    if (!keys.size || !o.geometry) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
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
/** kind: 'landmarks' | 'surfaces' | 'facades' | 'palms' | 'windows'. */
export function deferStartAssets(kind) {
  return ON && !DEFER_WAIT_EXCEPT.has(kind) && !KEEP_WAITS.has(kind);
}
/** The one call from main.js: the viewer for district loading, the quality level's settings. */
export function trackLoads({ scene, camera, renderer }) {
  tracked = { scene, camera, renderer };
  viewer = () => camera.position;
  if (ON && playable) setWarmTarget(tracked);
  // The built copy does not read every shader's compile log on its first use (three's debug check: it
  // makes each program's compile synchronous). ?shaderErrors=1 turns the check back on.
  if (ON && renderer?.debug && !params.has('shaderErrors')) renderer.debug.checkShaderErrors = false;
  applyQuality({ scene, camera, renderer });
}

if (typeof window !== 'undefined') {
  installQualityMenu();
  window.__loadGate = Object.freeze({
    on: ON, mode: MODE,
    pending: () => held.length + inflight,
    held: () => held.map((h) => ({ key: assetKey(h.url), kind: h.kind })),
    stalled: () => [...stalled],
    stats: () => ({ ...log, held: held.length, laterHeld: later.held(), inflight, inflightNear, playable }),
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
