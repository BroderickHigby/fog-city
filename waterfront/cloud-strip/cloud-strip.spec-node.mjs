// node --test waterfront/cloud-strip/cloud-strip.spec-node.mjs
// The baked cumulus: the picture matches the layout, the sky uses it only once it is loaded, fog keeps its flat
// bank, and phones (Low) never ask for it. What the clouds look like needs a GPU.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { STRIP } from './layout.mjs';
import { STRIP_FUNCS, STRIP_PARS, stripTexture } from './shader.js';
import { PRESETS, WEATHER_IDS } from '../art/presets.js';
import { SKY_FUNCS, SKY_PARS } from '../art/sky.js';

const file = new URL('./cumulus.webp', import.meta.url);

test('the picture is the size the shader expects, and small', () => {
  const b = readFileSync(file);
  assert.equal(b.toString('latin1', 0, 4) + b.toString('latin1', 8, 12), 'RIFFWEBP');
  assert.equal(b.toString('latin1', 12, 16), 'VP8X', 'light in three channels needs the cover in a fourth');
  assert.equal(b.readUIntLE(24, 3) + 1, STRIP.width);
  assert.equal(b.readUIntLE(27, 3) + 1, STRIP.height);
  assert.ok(statSync(file).size < 256 * 1024);
  assert.ok(Math.abs(2 * Math.PI / STRIP.span % 1) < 1e-9, 'the strip closes after a whole turn');
});

test('the sky and its reflections share the strip', () => {
  assert.ok(SKY_PARS.includes(STRIP_PARS.trim()) || SKY_PARS.includes('tStrip'));
  assert.ok(SKY_FUNCS.includes(STRIP_FUNCS.trim()));
  assert.ok(!/texture2D\(\s*tStrip/.test(SKY_FUNCS), 'the bearing jumps behind the viewer, so the mip level is always given');
});

test('the wave that sizes the clouds closes behind the viewer', () => {
  const [, rate] = STRIP_FUNCS.match(/tCloud, vec2\(u \* ([\d.]+) \+/);
  const turns = 2 * Math.PI / STRIP.span * Number(rate);
  assert.ok(Math.abs(turns - Math.round(turns)) < 1e-9, `${turns} waves in a whole turn`);
  // the back bank goes round twice, and so does the wave that clears parts of a calm sky
  const [, some] = STRIP_FUNCS.match(/tCloud, vec2\(back \* ([\d.]+) \+/);
  const calm = 2 * 2 * Math.PI / STRIP.span * Number(some);
  assert.ok(Math.abs(calm - Math.round(calm)) < 1e-9, `${calm} waves in a whole turn`);
});

test('far from the middle of the map the clouds keep their shape', () => {
  const slides = [...STRIP_FUNCS.matchAll(/past \/ ([\d.]+)/g)].map((m) => Number(m[1]));
  assert.equal(slides.length, 2);
  for (const d of slides) assert.ok(12000 / d < 0.4, 'the slide changes with the bearing: at 1 a cloud becomes a band');
});

test('fog keeps its flat bank; the other weathers take the strip', () => {
  for (const id of WEATHER_IDS) {
    const share = PRESETS[id].clouds?.strip ?? 1;
    assert.equal(share, id === 'fog' ? 0 : 1, id);
  }
});

test('a clear day is calm: no near bank, few low clouds; the other weathers keep theirs', () => {
  assert.equal(PRESETS.clear.clouds.near, 0);
  assert.ok(PRESETS.clear.clouds.low.cover <= 0.15);
  for (const id of WEATHER_IDS) if (id !== 'clear') assert.equal(PRESETS[id].clouds?.near ?? 1, 1, id);
});

test('without a page the texture is ready and clear', () => {
  const t = stripTexture();
  assert.equal(t.userData.ready, true);
  assert.equal(t.image.data[3], 0);
});

test('Low draws its own plain sky and never loads the picture', () => {
  const low = readFileSync(new URL('../low-sky.js', import.meta.url), 'utf8');
  assert.ok(!/cloud-strip|tStrip/.test(low));
});
