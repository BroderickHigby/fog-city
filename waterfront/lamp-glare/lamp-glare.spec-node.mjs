// node --test waterfront/lamp-glare/lamp-glare.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { GLARE_KINDS, GLARE_PULL, GLARE_PX, LAMP_LIGHT, TURN_ON, glareEnergy, glarePull, glareShaders, glareSprite, lampLight, lampsNight, turnOn } from './plan.mjs';
import { GLOW_GLSL, HEAD_HALO, headGlow, lampGlow } from '../night-lights/plan.mjs';
import { WEATHER_LOOKS } from '../city/surface.js';
import { WEATHER_CHOICES } from '../art/presets.js';
import { fcUniforms } from '../../src/render/materials.ts';
import { createLampGlare, glareMaterial, PARKED_Y } from './index.js';

// The lamps' levels before (per lamps id, switched when the weather was picked): the turn-on keeps them at each weather.
const OLD = {
  glare: { clear: 0, fog: 0.5 / 0.8, dusk: 1 },   // sprite opacity 0.5 and 0.8 (dusk now the strength's 1)
  lens: { clear: 0, fog: 0.55, dusk: 1 },
  emitMast: { clear: 0, fog: 0.55, dusk: 0.94 },
  emitLantern: { clear: 0, fog: 0.42, dusk: 0.86 },
  wash: { clear: 0, fog: 0.23, dusk: 0.4 },
  ferryGlass: { clear: 0, fog: 0.48, dusk: 2.4 },
};

test('turn-on: at every weather\'s own night value each lamp part has its old level', () => {
  assert.deepEqual(Object.keys(LAMP_LIGHT).sort(), Object.keys(OLD).sort());
  // the knots are the weathers' values: morning (lamps off), marine fog, wet dusk
  assert.equal(TURN_ON.day, WEATHER_LOOKS.morning.night);
  assert.equal(TURN_ON.fog, WEATHER_LOOKS.fog.night);
  assert.equal(TURN_ON.dusk, WEATHER_LOOKS.dusk.night);
  for (const [id, { night }] of Object.entries(WEATHER_LOOKS)) {
    const lamps = WEATHER_CHOICES[id].lamps, light = lampLight(night);
    for (const part of Object.keys(OLD)) assert.ok(Math.abs(light[part] - OLD[part][lamps]) < 1e-9, `${id} ${part}: ${light[part]}`);
    // setWeather's instant value for the lamps id is the same
    for (const part of Object.keys(OLD)) assert.ok(Math.abs(lampLight(lampsNight(lamps))[part] - OLD[part][lamps]) < 1e-9, `${lamps} ${part}`);
  }
  assert.equal(lampsNight('something-else'), TURN_ON.dusk, 'an unknown lamps id is lit, as before');
  for (const v of Object.values(lampLight(NaN))) assert.equal(v, 0);
});

test('turn-on: eased with the dusk, never a step, never down while the sky darkens', () => {
  for (const [part, levels] of Object.entries(LAMP_LIGHT)) {
    let last = 0;
    for (let i = 0; i <= 1000; i++) {
      const v = turnOn(i / 1000, levels);
      assert.ok(v >= last - 1e-12, `${part} rises with the night`);
      assert.ok(v - last <= 0.006 * levels[1], `${part} no step at ${i / 1000}`);
      last = v;
    }
    // smooth at the knots: flat into the fog level and into full
    for (const knot of [TURN_ON.day, TURN_ON.fog, TURN_ON.dusk]) {
      const slope = (turnOn(knot + 0.004, levels) - turnOn(knot - 0.004, levels)) / 0.008;
      assert.ok(Math.abs(slope) < 0.05 * levels[1] / 0.26, `${part} eased at ${knot}: ${slope}`);
    }
  }
  // the city eases the night value toward the weather's (city.js: k = 1 - exp(-dt / 1.2)): a clear afternoon picked
  // into a wet dusk brings the glare up over seconds, not in one frame
  let night = WEATHER_LOOKS.clear.night, t = 0, at10 = null, at90 = null, prev = 0, jump = 0;
  for (let f = 0; f < 60 * 12; f++) {
    night += (WEATHER_LOOKS.dusk.night - night) * (1 - Math.exp(-(1 / 60) / 1.2)); t += 1 / 60;
    const g = lampLight(night).glare;
    jump = Math.max(jump, g - prev); prev = g;
    if (at10 === null && g >= 0.1) at10 = t;
    if (at90 === null && g >= 0.9) at90 = t;
  }
  assert.ok(jump < 0.03, `largest step a frame ${jump}`);
  assert.ok(at90 - at10 > 1.5, `10 % to 90 % over ${(at90 - at10).toFixed(2)} s`);
  assert.ok(prev > 0.99);
});

// The light a lamp's sprite puts on screen: its pixels summed (the fragment shader's rule, plan.mjs glareSprite + lampGlow).
const scale = 540 / Math.tan((56 * Math.PI) / 360);   // 1080 px tall, the game's 56 degree camera
function spriteLight(kind, d, fog = 0) {
  const s = glareSprite(kind, d, scale), n = Math.max(2, Math.ceil(s.size)), k = GLARE_KINDS[kind];
  let sum = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const cx = ((x + 0.5) / n) * 2 - 1, cy = ((y + 0.5) / n) * 2 - 1;
    const g = lampGlow(cx * cx + cy * cy, s.coreRatio, d, fog);
    sum += (g.core + g.halo) * k.strength * s.energy;
  }
  return sum * (s.size / n) ** 2;
}

test('distance: a lamp dims smoothly into the distance, no pop and no bright far dot', () => {
  for (const kind of Object.keys(GLARE_KINDS)) {
    let last = spriteLight(kind, 3);
    for (let d = 3 * 1.02; d < 4000; d *= 1.02) {
      const v = spriteLight(kind, d);
      assert.ok(v <= last * 1.0001, `${kind} never brighter further off (${d.toFixed(1)} m)`);
      assert.ok(v >= last * 0.93, `${kind} no pop at ${d.toFixed(1)} m: ${(v / last).toFixed(3)}`);
      last = v;
    }
    // past the floor a far lamp keeps its light, not its brightness: (true size / drawn size)^2
    const floor = (k) => (k.core * scale) / GLARE_PX.min;
    const d0 = floor(GLARE_KINDS[kind]);
    assert.ok(Math.abs(glareEnergy((GLARE_KINDS[kind].core * scale) / (2 * d0)) - 0.25) < 1e-9);
    assert.ok(spriteLight(kind, 4 * d0) < 0.2 * spriteLight(kind, d0), `${kind}: far lamps fade`);
  }
  assert.equal(glareEnergy(GLARE_PX.min * 3), 1);
  assert.equal(glareEnergy(0), 0);
  assert.equal(glareEnergy(Infinity), 1);
  // the old sprites kept 5 px at full brightness at any distance: a 1.5 km lamp was as bright a dot as one at 250 m
  const s = glareSprite('mast', 1500, scale);
  assert.ok(s.energy < 0.2 && s.size <= HEAD_HALO.maxPx);
});

test('the far heads\' core, halo and fog: the same code, fog dims the core and grows the halo', () => {
  // the heads are lampGlow with their own distance weighting
  for (const [q, r, d, f] of [[0, 1, 300, 0], [0.3, 3, 800, 0.0003], [0.1, 2, 140, 0.0072]]) {
    const h = headGlow(q, r, d, f), g = lampGlow(q, r, d, f);
    const far = Math.min(1, Math.max(0, (d - 150) / 750)), kf = far * far * (3 - 2 * far), k = 1.3 - 0.55 * kf;
    assert.ok(Math.abs(h.core - g.core * k) < 1e-12 && Math.abs(h.halo - g.halo * (1 - 0.45 * kf) * k) < 1e-12);
  }
  const { fragmentShader, vertexShader } = glareShaders();
  assert.ok(fragmentShader.includes(GLOW_GLSL), 'the glare calls the heads\' nlGlow');
  // marine fog (density 0.0072): a lamp 200 m off is a dim core (Beer-Lambert, floor 0.15) in a glow the air scatters
  const fogged = lampGlow(0, 1, 200, 0.0072), clear = lampGlow(0, 1, 200, 0.0002);
  assert.ok(Math.abs(fogged.core / clear.core - 0.15) < 0.01, 'core dimmed to the floor');
  assert.ok(lampGlow(0.2, 1, 200, 0.0072).halo > 1.3 * lampGlow(0.2, 1, 200, 0.0002).halo, 'the halo grows in fog');
  assert.ok(fogged.halo / fogged.core > 5 * (clear.halo / clear.core), 'and the lamp reads as a glow more than a point');
  // shader invariants: no discard on the sprites, no texture, constant uniform indices only (ANGLE on Metal)
  for (const src of [vertexShader, fragmentShader]) {
    assert.doesNotMatch(src, /discard|texture2D|texture\(/);
    assert.doesNotMatch(src, /u(Kinds|Colors)\[(?![012]\]|3\];)/);   // (the [3] of the declarations)
  }
  assert.equal((vertexShader.match(/gl_PointSize =/g) ?? []).length, 2, 'every path sets the point size');
  assert.match(vertexShader, /mv\.xyz \*= \(d - pull\) \/ d;/);
});

test('pull: the sprite clears its own lamp head at every distance, same place and size on screen', () => {
  const near = 0.15, far = 14000;   // the game's camera (main.js)
  const ndc = (z) => (far + near) / (far - near) - (2 * far * near) / ((far - near) * z);   // depth at view distance z
  for (let d = 2; d < 3000; d *= 1.1) {
    const pull = glarePull(d), step = (d * d) / (near * 2 ** 24);
    assert.ok(pull >= 0.6 && pull <= 0.5 * d, `${d}`);
    assert.ok(pull >= 2 * step, `twice the depth step at ${d.toFixed(0)} m`);
    // the head's near face 0.4 m in front of the lens centre stays behind the sprite by more than a depth step
    assert.ok(ndc(d - 0.4) - ndc(d - pull) > 2 ** -23, `no depth fight at ${d.toFixed(0)} m`);
  }
  assert.equal(glarePull(1), 0.5);
  // moving along the view ray keeps the screen position (the shader scales the view-space point)
  const cam = new T.PerspectiveCamera(56, 16 / 9, near, far);
  cam.position.set(0, 1.6, 0); cam.lookAt(200, 8, -300); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  const p = new T.Vector3(200, 7.3, -300).applyMatrix4(cam.matrixWorldInverse), d = -p.z;
  const pulled = p.clone().multiplyScalar((d - glarePull(d)) / d);
  const a = p.clone().applyMatrix4(cam.projectionMatrix), b = pulled.clone().applyMatrix4(cam.projectionMatrix);
  assert.ok(Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9 && b.z < a.z);
  assert.ok(GLARE_PULL.k >= 2 / (near * 2 ** 24));
});

test('one glare draw for every roadside kind; it follows the night uniform each render and is off by day', () => {
  const scene = new T.Scene();
  const night = fcUniforms.fcNight.value;
  try {
    const glare = createLampGlare(scene, { mast: 3, lantern: 2, ferry: 4 });
    const points = scene.getObjectByName('waterfront-lamp-glare');
    assert.equal(scene.children.filter((o) => o.isPoints).length, 1);
    assert.equal(points, glare.points);
    const m = glareMaterial();
    for (const material of [m, points.material]) {
      assert.equal(material.blending, T.AdditiveBlending);
      assert.equal(material.depthWrite, false);
      assert.equal(material.fog, false);
      assert.equal(material.transparent, true);
    }
    assert.deepEqual(Object.keys(m.uniforms).sort(), ['uColors', 'uFog', 'uHalo', 'uKinds', 'uLevel', 'uScale']);
    assert.equal(m.uniforms.uKinds.value[GLARE_KINDS.ferry.index].x, GLARE_KINDS.ferry.core);
    // slots: mast 0..2, lantern 3..4, ferry 5..8; kinds 0, 0.5, 1 as bytes; all parked at first
    assert.deepEqual(Array.from(points.geometry.getAttribute('kind').array), [0, 0, 0, 128, 128, 255, 255, 255, 255]);
    const pos = points.geometry.getAttribute('position');
    for (let i = 0; i < 9; i++) assert.equal(pos.getY(i), PARKED_Y);
    // by day: no draw
    fcUniforms.fcNight.value = WEATHER_LOOKS.clear.night;
    scene.onBeforeRender({}, scene, new T.PerspectiveCamera(), null);
    assert.equal(points.visible, false);
    const seen = [];
    glare.onLight((light) => seen.push(light.wash));
    glare.follow('ferry', (slot) => { for (let i = 0; i < slot.count; i++) slot.set(i, i, 6.2, -i); });
    glare.follow('lantern', (slot) => { slot.set(0, 9, 4, 9); slot.hide(1); });
    // the city eases toward dusk: each render the levels follow, and the sprites take their places
    fcUniforms.fcNight.value = 0.7;
    scene.onBeforeRender({}, scene, new T.PerspectiveCamera(), null);
    assert.ok(points.visible && points.material.uniforms.uLevel.value > 0.625 && points.material.uniforms.uLevel.value < 1);
    assert.ok(seen.at(-1) > 0.23 && seen.at(-1) < 0.4, 'listeners get the eased levels');
    assert.equal(pos.getY(5), Math.fround(6.2)); assert.equal(pos.getX(8), 3);
    assert.equal(pos.getY(3), 4); assert.equal(pos.getY(4), PARKED_Y);
    assert.equal(pos.getY(0), PARKED_Y, 'a kind with no writer stays parked');
    // nothing moved: no upload
    const version = pos.version;
    glare.tick();
    assert.equal(pos.version, version);
    // a lamp id sets the levels at once (before the first frame)
    glare.setWeather('clear');
    assert.equal(points.visible, false);
    assert.equal(seen.at(-1), 0);
    glare.setWeather('dusk');
    assert.equal(points.material.uniforms.uLevel.value, 1);
    // per render: the pixel scale of the target drawn and the scene's fog
    scene.fog = new T.FogExp2(0x888888, 0.0072);
    const camera = new T.PerspectiveCamera(56, 16 / 9, 0.15, 14000);
    points.onBeforeRender({ getRenderTarget: () => null, getDrawingBufferSize: (v) => v.set(1920, 1080) }, scene, camera);
    assert.ok(Math.abs(points.material.uniforms.uScale.value - scale) < 1e-9);
    assert.equal(points.material.uniforms.uFog.value, 0.0072);
    points.onBeforeRender({ getRenderTarget: () => ({ height: 540 }) }, scene, camera);
    assert.ok(Math.abs(points.material.uniforms.uScale.value - scale / 2) < 1e-9);
  } finally {
    fcUniforms.fcNight.value = night;
  }
});
