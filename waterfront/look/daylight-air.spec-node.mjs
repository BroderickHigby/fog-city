import test from 'node:test';
import assert from 'node:assert/strict';
import { AIR, airGlsl, airShare, installDaylightAir } from './daylight-air.js';

const CLEAR = 0.00006 * 2.6; // clear weather's scene fog density (art/presets.js × look/settings.js haze)
const DAY = 0.6, NIGHT = 0.05; // fog colour luminance by day and by night

test('the haze starts at once and builds slowly along a street', () => {
  const at = (d) => airShare(2, 2, d, CLEAR, DAY);
  assert.ok(at(150) > 0.04 && at(150) < 0.1, `150 m: ${at(150)}`);
  assert.ok(at(1000) > 0.25 && at(1000) < 0.4, `1 km: ${at(1000)}`);
  assert.ok(at(300) < at(1000) && at(1000) < at(5000));
});

test('the haze never covers more than its cap, so far landmarks keep their colour', () => {
  for (const d of [1e3, 5e3, 2e4, 1e5]) assert.ok(airShare(2, 2, d, CLEAR * 10, DAY) <= AIR.cap + 1e-9);
});

test('a hilltop looks through thinner air than a street at the same distance', () => {
  const street = airShare(10, 10, 1500, CLEAR, DAY);
  const hilltop = airShare(280, 40, 1500, CLEAR, DAY);
  assert.ok(hilltop < street * 0.7, `hilltop ${hilltop} street ${street}`);
  // Twin Peaks toward downtown (about 5 km): downtown keeps more than half its colour (seen in the fixed-camera picture).
  assert.ok(airShare(280, 60, 5000, CLEAR, DAY) < 0.45);
});

test('dark night air carries no haze', () => {
  assert.equal(airShare(2, 2, 3000, CLEAR, NIGHT), 0);
});

test('the shader text adds a varying and only touches exp2 fog, mixing toward the fog colour', () => {
  const g = airGlsl();
  assert.match(g.parsVertex, /varying vec3 vAirRel/);
  assert.match(g.fragment, /#ifdef FOG_EXP2/);
  assert.match(g.fragment, /mix\( gl_FragColor\.rgb, fogColor/);
  assert.match(g.parsFragment, /float airAmount\(/);
});

test('installs once into the fog chunks, and ?air=0 leaves them alone', () => {
  const chunks = () => ({ fog_pars_vertex: '', fog_vertex: '', fog_pars_fragment: '', fog_fragment: '' });
  const off = chunks();
  installDaylightAir(new URLSearchParams('air=0'), off);
  assert.equal(off.fog_fragment, '');
  const on = chunks();
  assert.equal(installDaylightAir(new URLSearchParams(''), on), true);
  const once = on.fog_fragment;
  installDaylightAir(new URLSearchParams(''), on);
  assert.equal(on.fog_fragment, once);
  assert.match(on.fog_fragment, /airAmount/);
});
