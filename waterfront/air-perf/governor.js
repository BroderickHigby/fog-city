// The frame-rate watch (air-perf, 2026-12-01). One call in main.js, right after the look is made:
//   installAirPerf({ renderer, look });
// airWetPavement() gives the wet road's mirror (waterfront/wet-pavement) its Medium settings; the call also
// installs the shader gate (air-perf/shader-gate.js) and the opt-in every-second-frame sun shadow (?shadowEvery=2).
//
// On a page whose quality was chosen by the GPU class (no ?quality= flag and no saved menu choice,
// load-time/quality.js), the watch measures the frame interval once the city is playable. When the
// median frame takes longer than 22 ms (under some 45 fps) for three windows of 3 s in a row (after the
// first 10 s, and up to 30 s while files are still loading), it steps down:
//   1. a pixel ratio above 1 drops to 1 (the GPU fills fewer pixels: 2.25x fewer at 1.5). A phone or tablet goes from
//      2 to 1.4 first (half the pixels), then to 1, and a step that did not make its frames shorter is taken back: the
//      processor was the limit, or Low Power Mode, which holds every page to 30 frames a second;
//   2. the look's finishing picture drops its multisampling and ambient occlusion (shadows, grade stay).
// Way back (2026-12-25, 2026-12-29): a slow spell says little about the computer. The first minute of a first visit, or of a new
// version, is slow while the graphics programs are made; a new district may be, too. After five smooth windows with the smaller
// picture the page draws the full one again, on trial: when that is slow again, the smaller one is back at once. The next visit
// starts one quality level lower (localStorage fogcity.quality.auto) only after such a trial, or after a minute of driving with
// the smaller picture (half a minute in a try of Medium) of which a quarter was not smooth. A window in which many programs were
// made counts for nothing, unless it was smooth all the same. The page's last trial then comes after a minute, and three good
// minutes of it take the lower start back. From Low, Medium gets a try after smooth visits (load-time/quality-tries.mjs). Until
// then one slow first drive left a fast Mac at Low for ever.
// A window that is not in front may get few pictures, and a display that sleeps gives none: nothing is judged there.
// Step up (2026-12-03): a Medium page whose frames are healthy (median at most 18 ms and 95 of 100 frames
// at most 25 ms) for five windows in a row takes High's finishing picture (4x multisampling, 12 AO taps,
// 16x anisotropy) and High's 1 px detail limit, and the next visit starts on High. Safari hides the chip,
// so every Mac starts on Medium there: this is how a fast one gets to High. If frames then turn slow, the
// step up is undone first, the next visit is what it was before, and this page does not step up a second time. A hidden tab,
// the menu's fly-around before the city is ready, a ?quality= flag, a saved choice, ?trailer and
// ?quality=cinema are never touched. window.__airPerf.info() for tests.
import { pageQuality, qualityTries, LEVELS } from '../load-time/quality.js';
import { installShaderGate } from './shader-gate.js';
import { installUniformThrift } from './uniform-thrift.js';
import { installTextureGate } from './texture-gate.js';
import { installLookAroundDraws } from './look-around.js';
import { phase } from './ready.js';
import { Vector2 } from 'three';
import { HANDHELD_CROWD_PX, HANDHELD_FAR_M, HANDHELD_RATIO_SLOW, handheldDataPx, handheldTexturePx } from '../device-profile.mjs';
import { crowdAtlasesReleased, saveCrowdMemory } from '../../src/render/crowd-avatar-compact.ts';
import { installShadowProxies } from './shadow-proxy.js';
import { AIR_LITE } from './lite.js';
import { installHiddenMatrixSkip } from './hidden-matrix.js';
import { installSameWriteSkip } from './same-writes.mjs';
import { sizeHandheld } from './handheld-frame.js';
import { deliveryStats } from './deliveries.js';
import { installFastSkinnedSphere } from '../../src/render/skinned-points.ts';
import { BEAT_MS, createGeometryRelease } from './geometry-release.js';
import { loadListPacker } from './sleep-lists.js';
import { createPictureSleep } from './sleep-pictures.js';
import { lookSettings } from '../look/settings.js';


const WINDOW_MS = 3000;
const SETTLE_MS = 10000;
const SLOW_MEDIAN_MS = 22;
/** How long a file on its way may put the first judgement off. A drive always has some on the way: without this
 *  limit a computer at 13 frames a second was never helped (Mac at a quarter of its speed, 2026-12-24). */
const LOADING_MS = 30000;

/** Whether the watch may judge the frame rate now, `since` ms after the city is ready (pure, for the spec). */
export const mayJudge = (since, loading) => since >= SETTLE_MS && (!loading || since >= LOADING_MS);

const SLOW_WINDOWS = 3;
/** The step the watch takes after `slowWindows` slow windows in a row (pure, for the spec). */
export function nextStep({ step, slowWindows, pixelRatio }) {
  if (slowWindows < SLOW_WINDOWS || step >= 2) return null;
  if (step === 0 && pixelRatio > 1) return 'pixel-ratio';
  return 'look';
}

/** The pixel ratio a phone or tablet goes to from this one when frames are slow (pure, for the spec). */
export const slowerRatio = (ratio) => (ratio > HANDHELD_RATIO_SLOW * 1.15 ? HANDHELD_RATIO_SLOW : 1);
/** Whether a smaller picture made the frames shorter: the median frame before and after, in ms (pure, for the spec). */
export const ratioHelped = (before, after) => after < before * 0.9;

const FAST_MEDIAN_MS = 18;
const FAST_P95_MS = 25;
const FAST_WINDOWS = 5;

/** True when a window of frame intervals is healthy enough to count toward a step up (pure, for the spec). */
export function fastWindow(intervals) {
  if (intervals.length < 60) return false;
  const s = intervals.slice().sort((a, b) => a - b);
  return s[s.length >> 1] <= FAST_MEDIAN_MS && s[Math.floor(s.length * 0.95)] <= FAST_P95_MS;
}

const SMOOTH_MEAN_MS = 21; // (47 pictures a second; a screen of 50 shows 50)
/** True when a window of frame intervals is smooth: enough to draw the full picture again, or to give Medium a try at the next
 *  visit, which measure again (pure, for the spec). A step up to High adds work and asks for more: fastWindow. */
export function smoothWindow(intervals) {
  return intervals.length >= 60 && intervals.reduce((sum, ms) => sum + ms, 0) <= SMOOTH_MEAN_MS * intervals.length;
}

/** Fast windows in a row, after one more (pure, for the spec). Only a drive says that a computer has time left: the city stands behind the start
 *  menu since 2026-12-29, its picture there is an easy one, and a computer that went up for that would drop frames in the race. */
export const fastInARow = (before, { fast, driving }) => (fast && driving ? before + 1 : 0);

/** True when the watch should step a page up to High (pure, for the spec). */
export function shouldRaise({ level, step, raised, wasRaised, lowered, fastWindows }) {
  return level === 'medium' && step === 0 && !raised && !wasRaised && !lowered && fastWindows >= FAST_WINDOWS;
}

/** Two frames that lie this far apart: the display slept, or the page did. That is no slow frame. */
const PAUSE_MS = 900;
/** As many new graphics programs in two windows explain slow frames (a drive makes one now and then). */
const MANY_PROGRAMS = 4;
/** This much driving with the smaller picture says something about the computer: too slow, when this part of it was not smooth.
 *  Half of it is enough in a try of Medium: that computer was at Low before. */
export const STEADY_MS = 60000;
const TRY_MS = 30000, ROUGH_PART = 1 / 4;
/** Smooth windows until the full picture is drawn again (one that is not smooth takes two away), and windows without a slow one
 *  until it holds. In a page that was too slow for its level: a minute, and three. */
const BACK_WINDOWS = 5, BACK_WINDOWS_SLOW = 20, HOLD_WINDOWS_SLOW = 60;

/**
 * What the windows of frames mean for this page's way back and for the next visit (pure, for the spec; one for each page).
 * window({ ms, slow, smooth, driving, programs, step, low }) after each window that may be judged:
 *   ms            its length
 *   slow, smooth  its frames were slow for the page's own level (SLOW_MEDIAN_MS), or smooth (smoothWindow)
 *   driving       the player drives (the menu is lighter than a drive)
 *   programs      many graphics programs were made or drawn for the first time in it
 *   step          the steps down that the page has taken: 0 (the full picture), 1, 2 (all)
 *   low           the page is at Low, where a step takes nothing away
 * -> { back: draw the full picture again, held: it is no longer on trial, lower: the next visit starts one level lower,
 *      smooth: this visit runs smoothly at its level (once) }.
 * stepped() after a step down -> whether the next visit starts one level lower.
 */
export function createWayBack({ handheld = false, enough = STEADY_MS } = {}) {
  let small = 0, rough = 0, // ms of driving with the smaller picture since the full one last held, and those of them not smooth
    calm = 0, // smooth windows
    steady = 0, // smooth windows of driving in a row at the page's own picture
    trial = false, // the full picture is drawn again and has to hold
    fair = false, // and the smaller one was smooth in the same drive before it
    good = 0, // windows of the trial since its last slow one (many programs explain a slow one)
    excused = false, // something else explains the slow windows now: many new programs, or the menu
    failed = 0, lowered = false, told = false;
  const lower = () => !lowered && (lowered = true);
  return {
    stepped() {
      calm = 0;
      const lost = trial && fair && !excused;
      trial = false;
      if (lost) failed++;
      return lost && lower();
    },
    window({ ms, slow, smooth, driving, programs, step, low = false }) {
      const verdict = { back: false, held: false, lower: false, smooth: false };
      if (smooth) calm++; else if (!programs) calm = Math.max(0, calm - 2);
      steady = smooth && driving && (step === 0 || low) ? steady + 1 : 0;
      excused = slow && (excused || programs || !driving);
      if (!told && steady >= FAST_WINDOWS) verdict.smooth = told = true;
      if (trial) {
        // (a page that was too slow has to show it in a drive)
        if (!slow) good += driving || !lowered ? 1 : 0; else if (!programs) good = 0;
        if (good >= (lowered ? HOLD_WINDOWS_SLOW : BACK_WINDOWS)) { trial = lowered = false; small = rough = failed = 0; verdict.held = true; }
      } else if (step > 0) {
        if (driving && !programs) {
          small += ms;
          if (!smooth) rough += ms;
          if (small >= enough && rough >= small * ROUGH_PART && !smooth) verdict.lower = lower();
        }
        if (!handheld && failed < 2 && calm >= (lowered ? BACK_WINDOWS_SLOW : BACK_WINDOWS)) { verdict.back = trial = true; fair = driving; good = calm = 0; }
      }
      return verdict;
    },
    info: () => ({ smallMs: Math.round(small), roughMs: Math.round(rough), trial, failed, lowered, smooth: told }),
  };
}

export function median(values) {
  if (!values.length) return 0;
  const s = values.slice().sort((a, b) => a - b);
  return s[s.length >> 1];
}

/**
 * Frames between two draws of the sun's shadow map (pure, for the spec). 1 at every level: the map follows
 * every frame. Drawing it on every second frame (Medium's default until 2026-12-03) left a moving car's
 * shadow, and the shading on its own body, one frame behind on alternate frames: at speed the player's
 * cab and the traffic flickered 30 times a second. ?shadowEvery=2 still asks for it on Medium, to measure.
 */
export function shadowEveryFor({ level, cinema = false, trailer = false, flag = null }) {
  if (level !== 'medium' || cinema || trailer) return 1;
  return Math.max(1, Math.floor(Number(flag ?? 1)) || 1);
}

/**
 * Wet-road mirror options for this page's level (spread into createWetPavement's options). Medium (the
 * MacBook Air level): the mirror starts at the wet pass's smaller steps (0.3 of the screen, objects within
 * 500 m, then 0.25 and 280 m) with 2x MSAA: the stock first step drew some 700 objects again (a second
 * city render) at dusk. High and Low are unchanged.
 */
export function airWetPavement(level = pageQuality.level) {
  if (level !== 'medium' || pageQuality.cinema || (typeof location !== 'undefined' && new URLSearchParams(location.search).has('trailer'))) return {};
  return { steps: [{ scale: 0.3, far: 500 }, { scale: 0.25, far: 280 }], samples: 2 };
}

/** A setting from the address as a number, or undefined (the default) when it is not there. */
const numberFrom = (params, name) => { const v = params.has(name) ? Number(params.get(name)) : NaN; return v >= 0 ? v : undefined; };

/** Large pictures in strips (strip-upload.mjs), in every browser. ?texStrips=0 sends them in one piece.
 *  Do not turn them off for Safari's engine alone to save its copies: each strip there copies the picture back from the
 *  graphics process, and those buffers are what makes the engine clear its memory often. Without them the page of a race
 *  rose to 9 to 21 GB in 8 of 10 runs, with them it stayed under 8 GB in all 8 (Mac, 2026-12-24). */
export function stripsAllowed(params) {
  return params.get('texStrips') !== '0';
}

/** Packing what waits in the page, the shapes before their first draw (geometry-release.js) and the pictures that the page has
 *  painted (sleep-pictures.js): the most of a frame it takes (ms), also where frames are long, and when its code is asked for. */
const SLEEP_MS = 4, SLEEP_CODE_AFTER_MS = 2000;
export function letSleep(kinds) {
  if (!kinds.length) return;
  setTimeout(() => { loadListPacker().then((packer) => { for (const { it, check } of kinds) it.sleepWith(packer, { check }); }).catch((error) => console.warn('Shapes and pictures stay awake', error)); }, SLEEP_CODE_AFTER_MS);
  const line = [...kinds];
  const frame = () => {
    requestAnimationFrame(frame);
    // (behind the loading picture every millisecond belongs to the start)
    const seen = !phase.settling, one = seen ? line.find(({ it }) => it.sleepy()) : null, room = one ? phase.room('sleeping shapes', SLEEP_MS) : 0;
    let took = 0;
    // One kind in a frame, in turn: a first step is taken however long it is, and two of them could be over the limit.
    for (const kind of line) took += kind.it.sleep(kind === one ? room : 0, seen);
    if (room > 0) line.push(...line.splice(line.indexOf(one), 1));
    if (took > 0) phase.spend(took);
  };
  requestAnimationFrame(frame);
}

export function installAirPerf({ renderer, look }) {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(location.search);
  const watch = pageQuality.source === 'auto' && !pageQuality.cinema && !params.has('trailer') && params.get('airWatch') !== '0';
  const state = { level: pageQuality.level, source: pageQuality.source, watching: watch, step: 0, steps: [], slowWindows: 0, fastWindows: 0, raised: false, wasRaised: false, lastMedian: 0 };
  // (the innermost of the draw hooks: it sees only what the gates let through)
  const thrift = installUniformThrift({ renderer, enabled: !pageQuality.cinema && !params.has('trailer') && params.get('thrift') !== '0', sort: params.get('programSort') !== '0' });
  // (what stands around the car is prepared before the camera turns to it: its counters sit inside and outside the two gates)
  const looksAround = !pageQuality.cinema && !pageQuality.handheld && !params.has('trailer') && params.get('lookAround') !== '0';
  const around = installLookAroundDraws({ renderer, enabled: looksAround });
  const shaderGate = installShaderGate({ renderer, lookAround: looksAround, enabled: !pageQuality.cinema && !params.has('trailer') && params.get('shaderGate') !== '0' });
  // (a phone or tablet: what the page has painted itself sleeps packed once the chip has it: sleep-pictures.js)
  const paintedSleep = params.get('canvasSleep') ?? '1', pictures = pageQuality.handheld && paintedSleep !== '0' ? createPictureSleep() : null;
  const textureGate = installTextureGate({ renderer, enabled: !pageQuality.cinema && !params.has('trailer') && params.get('texGate') !== '0', evict: params.get('texEvict') !== '0', far: params.get('texFar') !== '0', strips: stripsAllowed(params), // (on since 2026-12-04: 16 frozen views on a real GPU matched; ?texFar=0 turns it off)
    farM: Number(params.get('texFar')) >= 50 ? Number(params.get('texFar')) : pageQuality.handheld ? HANDHELD_FAR_M : undefined, // (?texFar=1: on at the default distance; 50 or more: that many metres)
    halve: (pageQuality.level === 'low' || (pageQuality.level === 'medium' && params.get('texHalf') === '1')) && params.get('texHalf') !== '0', // (air-perf 3: half-size large maps; 2026-12-03: Low only, Medium on ?texHalf=1)
    capPx: pageQuality.handheld ? handheldTexturePx(params) : 0, dataPx: pageQuality.handheld ? handheldDataPx(params) : 0, // (a phone or tablet at Low: no picture is decoded larger: device-profile.mjs)
    keepMs: numberFrom(params, 'texKeep'), openMB: numberFrom(params, 'texOpen'), canvasFar: pageQuality.handheld && params.get('canvasFar') !== '0', pictures }); // (for measurements: how long a picture stays open after its upload, and the MB of open pictures where decodes wait)
  around.install();
  phase.leftOut = around.leftOut;
  // (the page lets the people's pictures go once the graphics chip holds them, on every device: ?crowdFree=0 keeps them)
  if (params.get('crowdFree') !== '0') saveCrowdMemory({ side: pageQuality.handheld ? HANDHELD_CROWD_PX : undefined, releaseBytes: true });
  // (a phone or tablet at Low: the page lets a shape's numbers go once the graphics chip holds them: geometry-release.js)
  const sleeps = params.get('geomSleep') ?? '1';
  const shapes = (params.get('geomFree') ?? (pageQuality.handheld ? '1' : '0')) !== '0' ? createGeometryRelease(renderer.getContext(), { thin: params.get('geomThin') !== '0', restMs: sleeps === '0' ? null : undefined }) : null;
  if (shapes) setInterval(() => shapes.beat(undefined, !phase.settling), BEAT_MS);
  // After a lost graphics context: whether the page has to load again, because shapes or pictures were on the chip only.
  // (Pictures too since 2026-12-29: the texture gate closes them on a computer as well, and a game that "went on by itself" was black.)
  state.shapesLost = () => (shapes?.lost() ?? false) || crowdAtlasesReleased() > 0 || (textureGate.evicted ?? 0) > 0;
  letSleep([shapes && sleeps !== '0' && { it: shapes, check: sleeps === 'check' }, pictures && { it: pictures, check: paintedSleep === 'check' }].filter(Boolean));
  // (the detail pass reads every large shape once, by and by: it takes those first whose numbers leave the page soon, and they wait
  // for it, as do those that came after its last look at the scene)
  if (shapes) import('../../src/render/pass-cull.ts').then(({ cellReads }) => { cellReads.where = shapes.where; shapes.waitFor((list, at) => at > cellReads.listedAt || cellReads.wanted.has(list)); }).catch(() => {});
  const shadowProxies = installShadowProxies({ renderer, enabled: AIR_LITE && params.get('shadowProxy') !== '0' });
  installFastSkinnedSphere();
  const hiddenSkip = installHiddenMatrixSkip({ enabled: AIR_LITE && params.get('hiddenSkip') !== '0' }); // air-perf 3
  installSameWriteSkip({ enabled: params.get('sameWrites') !== '0' }); // (texts and hidden states that did not change)
  // What is still arriving for the picture on screen (air-perf/ready.js): a short reason, or null.
  const orPrograms = (why) => (shaderGate.leftOver?.(why !== null) ? 'programs' : why);
  state.busy = () => orPrograms(textureGate.waiting > 0 ? 'textures' : (shaderGate.busy?.() ?? 0) > 0 ? 'shaders' : (window.__loadGate?.stats?.().inflight ?? 0) > 0 ? 'files' : null);
  // What is still arriving near the viewer (a start waits for this: ready.js), as busy() is for everything. Of the files, only
  // those of the near street count (load-time/near-first.mjs): the detailed cars and the wall pictures may take minutes. Of the
  // programs and pictures, only what somebody would miss in this view: far and small things may follow.
  const viewLacks = () => phase.view?.camera !== undefined && phase.leftOut.lacks(phase.view.camera);
  state.busyNear = () => orPrograms((textureGate.wantedNear ?? textureGate.waiting) > 0 ? 'textures' : (shaderGate.busyNear?.() ?? 0) > 0 ? 'shaders' : (window.__loadGate?.stats?.().firstLeft ?? 0) > 0 ? 'files' : viewLacks() ? 'view' : null);
  state.programsDrawn = () => shaderGate.programsDrawn?.() ?? 0;
  state.makesPrograms = () => shaderGate.makes?.() ?? false;
  state.madeLeft = (all) => shaderGate.madeLeft?.(all) ?? 0;
  state.madeRests = (on) => { shaderGate.madeRests?.(on); };
  state.programsLeft = () => (shaderGate.menuLeft ?? 0) + (shaderGate.soon?.left ?? 0);
  // What the start shows stands there in its full model, where the line brings these quickly (load-time/near-first.mjs waitsFull).
  state.busyFull = () => ((window.__loadGate?.fullLeft?.() ?? 0) > 0 ? 'full models' : (phase.leftOut?.handing ?? 0) > 0 ? 'hand-over' : null);
  // And along the way of the first half minute (first-stretch.mjs): its files, and each thing there drawn once out of view.
  state.busyAhead = () => ((window.__loadGate?.aheadLeft?.() ?? 0) > 0 ? 'files' : around.waitsAhead?.() ? 'things' : shaderGate.waitsSoon?.() ? 'programs' : null);
  window.__airPerf = { info: () => ({ ...state, fit: undefined, wayBack: state.wayBack?.() ?? null, tries: qualityTries.info(), busy: state.busy(), busyNear: state.busyNear(), ahead: { ...around.ahead }, pixelRatio: renderer.getPixelRatio(), shadowEvery, loadStretch: Math.round((globalThis.__fcAirPhase?.stretch ?? 1) * 10) / 10, lookAround: { ...around.stats }, shaderGate: { ...shaderGate }, thrift: { ...thrift }, textureGate: { ...textureGate }, shadowProxies: { ...shadowProxies }, hiddenSkip: { ...hiddenSkip }, deliveries: { ...deliveryStats }, share: globalThis.__fcAirPhase?.purse?.() ?? null, shapesLost: state.shapesLost(), geometry: shapes?.info() ?? null }), shapes, pictures }; // (shapes, pictures: for the tools that measure the page's memory)
  // The sun's shadow map is drawn on every frame. ?shadowEvery=2 on Medium draws it on every second frame
  // (a measurement flag, shadowEveryFor above): it was Medium's default until 2026-12-03 and made moving cars flicker.
  const shadowEvery = shadowEveryFor({ level: pageQuality.level, cinema: pageQuality.cinema, trailer: params.has('trailer'), flag: params.get('shadowEvery') });
  if (shadowEvery > 1 && renderer.shadowMap) {
    let n = 0;
    const sm = renderer.shadowMap;
    sm.autoUpdate = false; sm.needsUpdate = true;
    const beat = () => { requestAnimationFrame(beat); if (++n % shadowEvery === 0) sm.needsUpdate = true; };
    requestAnimationFrame(beat);
  }
  // Medium: meshes under 2 px on screen are left out of the frame (the detail cull's limit is 1 px;
  // src/render/pass-cull.ts). ?detailPx= sets the multiplier.
  const detailPx = Number(params.get('detailPx') ?? (pageQuality.level === 'medium' && !pageQuality.cinema && !params.has('trailer') ? 2 : 1)) || 1;
  const setDetailPx = (px) => { state.detailPx = px; import('../../src/render/pass-cull.ts').then(({ DetailCull }) => { DetailCull.pxScale = px; }).catch(() => {}); };
  if (detailPx !== 1) setDetailPx(detailPx);
  state.detailPx = detailPx;
  if (!watch) return state;
  let readyAt = 0, start = 0, prev = 0;
  const intervals = [];
  const wayBack = createWayBack({ handheld: pageQuality.handheld, enough: qualityTries.trying() ? TRY_MS : STEADY_MS });
  state.wayBack = wayBack.info;
  /** Grows with each graphics program that is made, or that a picture asks for the first time. */
  const programsMet = () => (shaderGate.met ?? 0) + (renderer.info?.programs ?? []).reduce((most, p) => Math.max(most, p.id), 0);
  let met = 0, metBefore = 0, undoLower = null, undoRaise = null;
  /** The system may give a window behind another one few pictures. (A phone shows one page.) */
  const inFront = () => pageQuality.handheld || document.hasFocus?.() !== false;
  // (graphics that stopped during a try of Medium: it did not work)
  renderer.domElement?.addEventListener('webglcontextlost', () => qualityTries.stopped());
  function lowerNextVisit() {
    const i = LEVELS.indexOf(state.level);
    state.lowered = true;
    if (i > 0) undoLower = qualityTries.lower(LEVELS[i - 1]);
  }
  // The steps down are taken back: the picture this page began with. `had`: what a trial that is slow again goes back to.
  let full = null, had = 0;
  function goBack() {
    look.setLevel(full.look);
    had = state.step;
    state.step = 0; state.slowWindows = 0; state.fastWindows = 0;
    state.steps.push('back');
    if (!state.dropped) return;
    state.dropped = false;
    renderer.setPixelRatio(full.ratio);
    if (state.fit) state.fit(); // (main.js: the window's size now, and Play Online's pixel budget)
    else renderer.setSize(innerWidth, innerHeight, false);
  }
  // Step up to High's finishing picture and detail limit; unraise() puts this page's own back.
  let mediumLook = null;
  function raise() {
    mediumLook = structuredClone(look.settings);
    const high = lookSettings('high'), next = structuredClone(look.settings);
    next.msaa = high.msaa; next.ao = { ...next.ao, samples: high.ao.samples }; next.anisotropy = high.anisotropy;
    look.setLevel(next);
    setDetailPx(1);
    state.raised = state.wasRaised = true;
    state.steps.push('raise');
    undoRaise = qualityTries.raise();
  }
  function unraise() {
    if (mediumLook) look.setLevel(mediumLook);
    setDetailPx(detailPx);
    state.raised = false; state.slowWindows = 0; state.fastWindows = 0;
    state.steps.push('unraise');
    undoRaise?.();
  }
  function setHandheldRatio(ratio) {
    const size = renderer.getSize(new Vector2());
    state.mostRatio = ratio; // (main.js keeps it on rotation)
    sizeHandheld(renderer, size.x, size.y, ratio);
  }
  function take(kind) {
    full ??= { look: structuredClone(look.settings), ratio: renderer.getPixelRatio() };
    state.step++;
    state.steps.push(kind);
    if (wayBack.stepped()) lowerNextVisit();
    if (kind === 'pixel-ratio' && pageQuality.handheld) {
      const from = renderer.getPixelRatio(), to = slowerRatio(from);
      state.trial = { from, before: state.lastMedian, windows: 0 };
      if (to > 1) state.step--; // (the next step is the pixel ratio again)
      setHandheldRatio(to);
    } else if (kind === 'pixel-ratio') {
      state.dropped = true; // (main.js keeps it on a resize)
      renderer.setPixelRatio(1);
      renderer.setSize(innerWidth, innerHeight, false); // CSS keeps sizing the canvas on rotation.
    } else {
      const s = structuredClone(look.settings);
      s.msaa = 0; s.ao = { ...s.ao, on: false };
      look.setLevel(s);
      state.step = 2; // the last step
    }
    state.slowWindows = 0;
  }
  function tick(t) {
    if (state.step < 2 || !pageQuality.handheld) requestAnimationFrame(tick);
    // (the city round the player is being built, behind the loading picture, or since 2026-12-29 behind the start menu: its long frames say
    // nothing about the drive, nor do the first ones after it)
    if (!document.body.classList.contains('city-shown') || globalThis.__fcAirPhase?.settling) { readyAt = 0; prev = start = t; intervals.length = 0; return; }
    readyAt ||= t;
    // (the start's held files come first: their decode and upload are not the steady frame rate)
    const loading = (window.__loadGate?.pending?.() ?? 0) > 0;
    if (document.hidden || !inFront() || t - prev >= PAUSE_MS || globalThis.__fcAirPhase?.resting?.() || !mayJudge(t - readyAt, loading)) { prev = t; start = t; intervals.length = 0; return; }
    intervals.push(t - prev); prev = t;
    if (t - start < WINDOW_MS) return;
    state.lastMedian = +median(intervals).toFixed(1);
    const slow = state.lastMedian > SLOW_MEDIAN_MS, smooth = smoothWindow(intervals), ms = t - start;
    state.slowWindows = slow ? state.slowWindows + 1 : 0;
    const driving = document.body.classList.contains('playing');
    state.fastWindows = fastInARow(state.fastWindows, { fast: fastWindow(intervals), driving });
    intervals.length = 0; start = t;
    const now = programsMet(), programs = now - metBefore >= MANY_PROGRAMS; // (new in this window or in the one before: its first draws may come a little later)
    metBefore = met; met = now;
    // (a page that stepped up is slow at High's picture: it goes back to its own first, below)
    const verdict = wayBack.window({ ms, slow: slow && !state.raised, smooth, driving, programs, step: state.step, low: state.level === 'low' });
    if (verdict.lower) lowerNextVisit();
    if (verdict.smooth) qualityTries.smooth(state.level);
    if (verdict.held) { had = 0; undoLower?.(); undoLower = null; }
    if (verdict.back) { goBack(); return; }
    if (state.trial) {
      state.slowWindows = 0;
      if (++state.trial.windows < 2) return; // (the first window after a change holds the change itself)
      const { from, before } = state.trial;
      state.trial = null;
      if (!ratioHelped(before, state.lastMedian)) { setHandheldRatio(from); state.step = 2; state.steps.push('pixel-ratio-back'); }
      return;
    }
    if (state.raised) { if (state.slowWindows >= 3) unraise(); return; }
    if (shouldRaise(state)) { raise(); return; }
    const kind = nextStep({ step: state.step, slowWindows: state.slowWindows, pixelRatio: renderer.getPixelRatio() });
    if (kind) take(kind);
    if (kind && had > state.step) take('look');
  }
  document.addEventListener('visibilitychange', () => { intervals.length = 0; start = prev = performance.now(); });
  requestAnimationFrame(tick);
  return state;
}
