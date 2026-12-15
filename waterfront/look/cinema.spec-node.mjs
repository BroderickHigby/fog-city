// node --test waterfront/look/cinema.spec-node.mjs: the cinema level's settings and its per-frame rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { LOOK_LEVELS, lookSettings, lookLevelFromParams } from './settings.js';
import { bloomFor, dofShare, cocPx, shutterScale, shaftStrength, acesFit, acesFitInverse, bloomLight, karisAverage } from './cinema-math.mjs';
import { weatherLook } from '../city/surface.js';

test('cinema is a level of its own, picked by ?quality=cinema; every other level has it off', () => {
  assert.ok(LOOK_LEVELS.includes('cinema'));
  assert.equal(lookLevelFromParams(new URLSearchParams('quality=cinema')), 'cinema');
  assert.equal(lookLevelFromParams(new URLSearchParams('quality=high')), 'high');
  assert.equal(lookLevelFromParams(new URLSearchParams('look=medium&quality=cinema')), 'medium');
  for (const id of LOOK_LEVELS) assert.equal(lookSettings(id).cinema.on, id === 'cinema', id);
  const high = lookSettings('high');
  assert.equal(high.post, true);
  assert.deepEqual(Object.keys(high.cinema), ['on'], 'high carries no cinema numbers');
});

test('bloom is strong at night, small by day, wider in fog', () => {
  const b = lookSettings('cinema').cinema.bloom;
  const day = bloomFor(b, 0), night = bloomFor(b, 1), fog = bloomFor(b, 1, true);
  assert.ok(night.intensity > day.intensity * 3);
  assert.ok(night.threshold < day.threshold);
  assert.ok(fog.intensity > night.intensity);
  const half = bloomFor(b, 0.5);
  assert.ok(half.intensity > day.intensity && half.intensity < night.intensity);
});

test('depth of field only for low cameras; a long lens on a near subject blurs, a wide lens on a far one does not', () => {
  const d = lookSettings('cinema').cinema.dof;
  assert.equal(dofShare(d, 1.2), 1);
  assert.equal(dofShare(d, 50), 0);
  assert.equal(cocPx(d, 8, 8), 0);
  const chase = cocPx(d, 1e5, 7, { fov: 56 }), still = cocPx(d, 1e5, 14, { fov: 47 }), tele = cocPx(d, 1e5, 5, { fov: 25 });
  assert.ok(chase > 2 && chase < d.maxPx, `chase background ${chase}`);
  assert.ok(still < chase, 'a far subject keeps the background sharper');
  assert.equal(tele, d.maxPx, 'a long lens near a subject hits the cap');
  assert.ok(cocPx(d, 3, 8) > cocPx(d, 6, 8));
  assert.ok(Math.abs(cocPx(d, 1e5, 7, { height: 2160 }) - 2 * cocPx(d, 1e5, 7)) < 1e-9, 'scales with picture height');
  assert.equal(cocPx(d, 1e5, 7, { share: 0 }), 0);
});

test('the shutter is fixed in time: a slow frame does not smear more, a cut does not smear at all', () => {
  const m = lookSettings('cinema').cinema.motion;
  const at60 = shutterScale(m, 1 / 60), at15 = shutterScale(m, 1 / 15);
  assert.ok(Math.abs(at60 - m.strength * 0.5) < 1e-9);
  assert.ok(at15 < at60);
  assert.equal(shutterScale(m, 1.5), 0);
  assert.equal(shutterScale(m, 0), 0);
});

test('sun shafts follow the weather and fade as the sun leaves the frame or sets', () => {
  const s = lookSettings('cinema').cinema.shafts;
  const mid = { x: 0, y: 0.2, facing: true, sunUp: 0.3 };
  assert.ok(shaftStrength(s, 'fog', mid) > shaftStrength(s, 'clear', mid));
  assert.equal(shaftStrength(s, 'night', mid), 0);
  assert.equal(shaftStrength(s, 'clear', { ...mid, facing: false }), 0);
  assert.equal(shaftStrength(s, 'clear', { ...mid, x: 2 }), 0);
  assert.equal(shaftStrength(s, 'dusk', { ...mid, sunUp: -0.1 }), 0);
});

// --- bloom-hdr (2026-12-15): the bloom measures scene light, not display brightness ---

const toLin = (x) => x ** 2.2;   // the shaders' display to linear
// the display-scale rule before bloom-hdr, the reference for "a lamp keeps its halo"
const OLD_BLOOM = { day: { threshold: 0.9, knee: 0.08, intensity: 0.12 }, night: { threshold: 0.72, knee: 0.25, intensity: 0.45 }, fogBoost: 1.5 };
function oldLight(b, display) {
  let rq = Math.min(Math.max(display - b.threshold + b.knee, 0), 2 * b.knee);
  rq = (rq * rq) / (4 * b.knee + 1e-4);
  return toLin(display) * (Math.max(rq, display - b.threshold) / display) * b.intensity;
}
// what a little scene light adds on the display over a background (the composite adds the bloom before the curve)
const slope = (display) => { const v = acesFitInverse(toLin(display)); return (acesFit(v + 0.01) - acesFit(v)) / 0.01; };

test('the film curve and its inverse: exact round trip, finite at black and white, rising', () => {
  for (let i = 0; i <= 1000; i++) {
    const y = i / 1000, v = acesFitInverse(y);
    assert.ok(Number.isFinite(v) && v > 0, `inverse at ${y}`);
    assert.ok(Math.abs(acesFit(v) - y) < 1e-9, `round trip at ${y}`);
    if (i) assert.ok(v > acesFitInverse((i - 1) / 1000), 'rising');
  }
  assert.ok(Math.abs(acesFitInverse(1) - 25.67) < 0.01, 'display white is 25.7 scene units');
  assert.equal(acesFitInverse(2), acesFitInverse(1), 'clamped above white');
  assert.equal(acesFitInverse(-1), acesFitInverse(0), 'clamped below black');
  assert.equal(acesFitInverse(Number.NaN), acesFitInverse(0), 'no NaN out of a NaN');
  // three's ACESFilmicToneMapping fit (r186), the curve the picture came through
  for (const v of [0, 0.18, 1, 4, 30]) {
    const fit = (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081);
    assert.ok(Math.abs(acesFit(v) - Math.max(fit, -1)) < 1e-12);
  }
});

test('lamps keep their halo; a lit stone front, pale smoke and a bright sky lose most of theirs', () => {
  const b = lookSettings('cinema').cinema.bloom;
  for (const [weather, fog] of [['clear', false], ['morning', false], ['dusk', false], ['blue-hour', false], ['night', false], ['fog', true]]) {
    const night = weatherLook(weather).night;
    const now = bloomFor(b, night, fog), then = bloomFor(OLD_BLOOM, night, fog);
    const bg = night > 0.5 ? 0.3 : 0.55;   // the frame round a lamp: dark at night, mid grey by day
    const lamp = (bloomLight(now, 1) * now.intensity * slope(bg)) / oldLight(then, 1);
    assert.ok(lamp > 0.85 && lamp < 1.25, `${weather}: a lamp head's halo ${lamp.toFixed(2)} x what it was`);
    for (const [display, most] of [[0.95, 0.3], [0.93, 0.22], [0.9, 0.15], [0.8, 0.07]]) {
      const was = oldLight(then, display), is = bloomLight(now, toLin(display)) * now.intensity * slope(bg);
      assert.ok(is <= most * was + 1e-12, `${weather}: display ${display} keeps ${(is / was).toFixed(2)} of its old halo (at most ${most})`);
    }
    // a lamp head gives six times or more the light of a lit wall at display 0.93 (the old rule: under 2 times from dusk on)
    if (night > 0.5) assert.ok(oldLight(then, 1) < 2 * oldLight(then, 0.93));
    assert.ok(bloomLight(now, 1) >= 6 * bloomLight(now, toLin(0.93)), weather);
  }
  // the numbers stay safe for the shader: a knee inside the threshold (black gives nothing), a cap above it
  for (const end of [b.day, b.night]) {
    assert.ok(end.threshold - end.knee > acesFitInverse(0) + 0.05);
    assert.ok(b.cap > end.threshold + end.knee);
  }
  assert.equal(bloomLight(bloomFor(b, 1), 0), 0);
  assert.equal(bloomLight(bloomFor(b, 1), 1), bloomLight(bloomFor(b, 1), 0.995), 'clipped light stops at the cap');
});

test('the Karis average keeps an even lamp and damps a lone hot pixel', () => {
  assert.ok(Math.abs(karisAverage([5, 5, 5, 5, 5]) - 5) < 1e-12);
  assert.equal(karisAverage([0, 0, 0, 0, 0]), 0);
  const plain = (x) => 0.5 * x[0] + 0.125 * (x[1] + x[2] + x[3] + x[4]);
  const lone = [0, 10, 0, 0, 0];
  assert.ok(Math.abs(karisAverage(lone, 0) - plain(lone)) < 1e-12, 'karis 0 is the plain 13-tap average');
  assert.ok(karisAverage(lone, 1) < 0.15 * plain(lone), 'a glint in one corner box mostly goes');
  const lamp = [8, 2, 2, 2, 2];
  assert.ok(karisAverage(lamp, 1) > 0.6 * plain(lamp), 'a lamp in the middle keeps most of its light');
});

// The cinema passes against a stub renderer: what each level builds, and what the cinema level draws.
async function lookWithStub(level) {
  globalThis.window ??= undefined;
  const { createLook } = await import('./index.js');
  const draws = [];
  const renderer = {
    capabilities: { getMaxAnisotropy: () => 16 }, shadowMap: { enabled: true, type: 0 },
    info: { render: { calls: 0, triangles: 0, points: 0, lines: 0 } },
    getRenderTarget: () => null, setRenderTarget(rt) { this.target = rt; }, getDrawingBufferSize: (v) => v.set(64, 36),
    setPixelRatio() {}, getPixelRatio: () => 1,
    render(scene, cam) { draws.push({ scene, cam, target: this.target ?? null }); },
  };
  return { look: createLook(renderer, { level }), draws };
}

test('low, medium, high and ultra build no cinema passes; the cinema level builds them', async () => {
  for (const level of ['low', 'medium', 'high', 'ultra']) {
    const { look } = await lookWithStub(level);
    assert.equal(look.parts.cinema, null, level);
    assert.equal(look.info().cinema, null, level);
  }
  const { look } = await lookWithStub('cinema');
  assert.ok(look.parts.cinema, 'cinema');
});

test('the cinema bloom: a Karis-averaged scene-light prefilter, the mip chain, added back before the curve', async () => {
  const { fcUniforms } = await import('../../src/render/materials.ts');
  const { look, draws } = await lookWithStub('cinema');
  const scene = new T.Scene();
  const sun = new T.DirectionalLight(); sun.name = 'atmosphere-sun';
  scene.add(sun);
  look.attach(scene, { weather: 'dusk', sunDirection: new T.Vector3(-1, 0.1, 0).normalize() });
  const cam = new T.PerspectiveCamera(46, 64 / 36, 0.5, 30000);
  cam.position.set(-125, 6, 17); cam.lookAt(1, 27, 0); cam.updateMatrixWorld();
  fcUniforms.fcNight.value = weatherLook('dusk').night;
  draws.length = 0;
  look.render(scene, cam);
  const shaders = draws.map((d) => d.scene.children?.[0]?.material).filter((m) => m?.isShaderMaterial);
  const prefilter = shaders.find((m) => m.uniforms.uKaris);
  assert.ok(prefilter, 'the prefilter ran');
  const src = prefilter.fragmentShader;
  assert.equal(src.match(/tapLight\(vec2\(/g).length, 13, 'thirteen taps');
  assert.match(src, /karisW\(b0, 0\.5\)/);
  assert.match(src, /acesInv\(/);
  const b = bloomFor(look.settings.cinema.bloom, fcUniforms.fcNight.value);
  const u = prefilter.uniforms.uBloom.value;
  assert.deepEqual([u.x, u.y, u.z].map((x) => +x.toFixed(6)), [b.threshold, b.knee, b.cap].map((x) => +x.toFixed(6)));
  assert.equal(prefilter.uniforms.uKaris.value, b.karis);
  // the chain: one prefilter, five downsamples, five upsamples (six levels)
  const levels = look.settings.cinema.bloom.levels;
  assert.equal(shaders.filter((m) => m.uniforms.tBase).length, levels - 1, 'upsamples');
  const final = shaders.at(-1);
  assert.ok(final.uniforms.tBloom, 'the final pass is last');
  assert.match(final.fragmentShader, /l = acesFit\(acesInv\(l\) \+ texture2D\(tBloom, vUv\)\.rgb \* uBloomI\.x/);
  assert.ok(Math.abs(final.uniforms.uBloomI.value.x - b.intensity) < 1e-9);
  assert.equal(final.uniforms.uBloomI.value.y, 1);
  assert.equal(draws.at(-1).target, null, 'to the screen');
});
