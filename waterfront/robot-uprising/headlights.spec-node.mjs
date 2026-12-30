// A robot in the car's headlights at night. An upright body near the lamps gets ten times the light of the road, and steel throws it
// back: its plates, seams and red lines burnt out to white like plaster (issue 552, test 9).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { fcUniforms } from '../../src/render/materials.ts';
import { nightLevel } from '../night-lights/plan.mjs';
import { createEffects } from './effects.js';
import { robotCrowd, robotMaterial } from './skin.js';

const lib = T.ShaderLib.standard, compiled = (m) => { const s = { uniforms: {}, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader }; m.onBeforeCompile(s, null); return s; };
const near = compiled(robotMaterial(new T.MeshStandardMaterial())), far = compiled(robotCrowd(new T.MeshStandardMaterial()));

/** One of the shader's own functions of numbers, run here. */
function shader(name) {
  const [, words, text] = near.fragmentShader.match(new RegExp(`float ${name}\\(([^)]*)\\) \\{([\\s\\S]*?)\\n?\\}`)) ?? []; assert.ok(text, 'the skin has no answer to the headlights: ' + name);
  const run = new Function('pow', 'mix', 'smoothstep', ...words.replace(/float /g, '').split(', '), text);
  return run.bind(null, Math.pow, (a, b, t) => a + (b - a) * t, (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); });
}
/** What a plate throws back of so much light, for each unit of its own gray (`night`: the game's night, 0..1). */
const run = (lit, night = 1) => shader('robotInBeam')(lit, night);

/** What the screen shows of a gray light, 0 to 255 (the game's film curve at exposure 1: main.js sets ACES). */
function onScreen(v) { const x = v / .6, y = (x * (x + .0245786) - .000090537) / (x * (.983729 * x + .4329510) + .238081); return 255 * (y <= .0031308 ? 12.92 * y : 1.055 * Math.min(1, y) ** (1 / 2.4) - .055); }

test('in the headlights at night no plate burns out to white, and more light is still brighter', () => {
  assert.ok(onScreen(8 * .5) > 240, 'the light of the lamps itself burns a plate out: this test means something');
  for (const plate of [.26, .4, .53]) {
    let last = 0;
    for (const lit of [.1, .3, .5, 1, 2, 4, 8, 16, 25]) {
      const v = run(lit); assert.ok(v > last, `light ${lit} looks no brighter than less light`); last = v;
      assert.ok(onScreen(v * plate) < 225, `a plate of ${plate} in light ${lit} is white (${onScreen(v * plate).toFixed(0)})`);
    }
    assert.ok(onScreen(run(4) * plate) > 110, 'a plate in the headlights is bright, not dark');
  }
  assert.ok(onScreen(run(16) * .4) - onScreen(run(1) * .4) > 40, 'the shine of the metal stays: a plate is not flat like cloth');
});

test('the street lamps\' light is not touched, nor anything by day', () => {
  for (const lit of [0, .05, .15, .25]) assert.equal(run(lit), lit);
  for (const night of [0, .04, .35, .5]) for (const lit of [.5, 2, 8, 25]) assert.equal(run(lit, night), lit, `night ${night}`);
  for (const night of [.6, .82, 1]) { const all = run(9, 1), v = run(9, night); assert.ok(Math.abs(v - (9 + (all - 9) * nightLevel(night))) < 1e-6, `it comes with the dark like the lamps of the city (night ${night})`); }
});

test('in white light a plate shows its own metal, and the light of a fire stays warm on it', () => {
  const plain = shader('robotPlain'), white = (hex) => { const { r, g, b } = new T.Color(hex); return Math.min(r, g, b) / Math.max(r, g, b); };
  const colors = (file, name) => [...readFileSync(new URL(file, import.meta.url), 'utf8').matchAll(name)].flatMap((m) => m[0].match(/0x[0-9a-f]{6}/g).map(Number));
  const lamps = colors('../vehicle.js', /new T\.SpotLight\(led \? 0x\w+ : 0x\w+/g), fires = colors('./explosions.js', /new T\.SpotLight\(0x\w+/g);
  assert.equal(lamps.length, 2); assert.equal(fires.length, 1);
  for (const c of lamps) assert.ok(plain(white(c)) > .5, `a headlight of ${c.toString(16)} paints the metal`);
  for (const c of fires) assert.equal(plain(white(c)), 0, 'the fire no longer turns a robot warm');
});

test('both the near bodies and the far crowd have it, after all lights and before the sums, by the game\'s own night', () => {
  for (const s of [near, far]) {
    const f = s.fragmentShader, use = f.indexOf('robotInBeam(', f.indexOf('robotInBeam(') + 1);
    assert.ok(use > f.indexOf('#include <lights_fragment_end>') && use < f.indexOf('vec3 totalDiffuse ='), 'not between the lights and their sum');
    assert.equal(s.uniforms.robotNight, fcUniforms.fcNight); assert.equal(f.match(/uniform float robotNight;/g).length, 1);
  }
});

test('the plates and limbs that fly off, and the gun in a robot\'s arm, are the same steel in the headlights', () => {
  const scene = new T.Scene(), effects = createEffects(scene), found = [];
  scene.traverse((o) => { if (/^uprising:(plates|limbs|barrels|petals)$/.test(o.name)) found.push(o); }); assert.equal(found.length, 4);
  for (const mesh of found) {
    const f = compiled(mesh.material), use = f.fragmentShader.indexOf('robotInBeam(', f.fragmentShader.indexOf('robotInBeam(') + 1);
    assert.ok(use > f.fragmentShader.indexOf('#include <lights_fragment_end>'), mesh.name + ' burns out to white'); assert.equal(f.uniforms.robotNight, fcUniforms.fcNight);
    assert.notEqual(mesh.material.customProgramCacheKey(), new T.MeshStandardMaterial().customProgramCacheKey(), 'a program of its own');
  }
  effects.dispose?.();
});
