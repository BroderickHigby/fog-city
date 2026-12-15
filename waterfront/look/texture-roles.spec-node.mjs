// node --test waterfront/look/texture-roles.spec-node.mjs
// Texture filtering by role (look/texture-roles.mjs): the role table at every level, the Low budget kept, the
// renderer's maximum respected, colour against data, and the city's loaders reading the running level.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as T from 'three';
import { LOOK_LEVELS, lookSettings } from './settings.js';
import { TEXTURE_ROLES, LOW_SURFACE_ANISOTROPY, textureRole, useTextureLevel, roleAnisotropy, applyTextureRole } from './texture-roles.mjs';

const at = (role, level, max = 16, colour = true) => textureRole(role, { level, anisotropy: lookSettings(level).anisotropy, maxAnisotropy: max, colour });
const source = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('ground gets the renderer maximum on Medium and up, facades the level, Low keeps the city its 8', () => {
  assert.deepEqual(LOOK_LEVELS.map((l) => at('ground', l).anisotropy), [8, 16, 16, 16, 16]);
  assert.deepEqual(LOOK_LEVELS.map((l) => at('facade', l).anisotropy), [8, 8, 16, 16, 16]);
  assert.deepEqual(LOOK_LEVELS.map((l) => at('sign', l).anisotropy), [4, 8, 16, 16, 16]);
  assert.deepEqual(LOOK_LEVELS.map((l) => at('prop', l).anisotropy), [4, 8, 8, 8, 8]);
  for (const l of LOOK_LEVELS) {
    assert.equal(at('sprite', l).anisotropy, 1, 'a camera-facing texture gains nothing from anisotropy');
    assert.equal(at('lookup', l).anisotropy, 1);
  }
  // (Low: exactly the 8 the city's road, sidewalk and facade scans had before roles, so Low costs the same)
  assert.equal(LOW_SURFACE_ANISOTROPY, 8);
  assert.equal(at('ground', 'low').anisotropy, LOW_SURFACE_ANISOTROPY);
});

test('a grazing role is never less sharp than a role seen face on, at any level', () => {
  const order = ['ground', 'facade', 'sign', 'prop', 'sprite'];
  for (const l of LOOK_LEVELS) for (let i = 1; i < order.length; i++)
    assert.ok(at(order[i - 1], l).anisotropy >= at(order[i], l).anisotropy, `${order[i - 1]} >= ${order[i]} at ${l}`);
});

test('the renderer maximum caps every role; nonsense input stays a whole number from 1 to 16', () => {
  for (const role of TEXTURE_ROLES) for (const max of [1, 2, 4, 8, 16]) for (const l of LOOK_LEVELS)
    assert.ok(at(role, l, max).anisotropy <= max, `${role} ${l} max ${max}`);
  assert.equal(at('ground', 'high', 4).anisotropy, 4, 'a GPU with 4x gets 4x');
  for (const bad of [undefined, null, NaN, 0, -3, 'x', Infinity]) {
    const r = textureRole('ground', { level: 'high', anisotropy: bad, maxAnisotropy: bad });
    assert.ok(Number.isInteger(r.anisotropy) && r.anisotropy >= 1 && r.anisotropy <= 16, String(bad));
  }
  assert.equal(textureRole('ground', { level: 'high', anisotropy: 64, maxAnisotropy: 64 }).anisotropy, 16);
  assert.equal(textureRole('ground', { level: 'nonsense' }).anisotropy, 8, 'an unknown level counts as Low');
  assert.equal(textureRole('nonsense', { level: 'high' }).role, 'sprite', 'an unknown role is the cheapest');
});

test('colour is sRGB, data is linear; every role but lookup is trilinear with mipmaps', () => {
  for (const role of TEXTURE_ROLES) {
    assert.equal(textureRole(role).colorSpace, T.SRGBColorSpace, role);
    assert.equal(textureRole(role, { colour: false }).colorSpace, T.NoColorSpace, role);
    const r = textureRole(role);
    assert.equal(r.magFilter, T.LinearFilter);
    if (role === 'lookup') { assert.equal(r.generateMipmaps, false); assert.equal(r.minFilter, T.LinearFilter); }
    else { assert.equal(r.generateMipmaps, true); assert.equal(r.minFilter, T.LinearMipmapLinearFilter, `${role}: anisotropy needs a mipmapped trilinear filter`); }
  }
});

test('the running look sets the level: default anisotropy as before, roles follow, textures take them', () => {
  for (const l of LOOK_LEVELS) {
    const s = lookSettings(l);
    assert.equal(useTextureLevel(s, 16), Math.max(1, Math.min(16, s.anisotropy)), `${l}: Texture.DEFAULT_ANISOTROPY unchanged`);
    assert.equal(roleAnisotropy('ground'), at('ground', l).anisotropy);
    assert.equal(roleAnisotropy('facade'), at('facade', l).anisotropy);
  }
  assert.equal(useTextureLevel(lookSettings('high'), 8), 8);
  assert.equal(roleAnisotropy('ground'), 8, 'the renderer maximum recorded with the level caps the roles');
  useTextureLevel(lookSettings('medium'), 16);
  const normal = applyTextureRole(new T.Texture(), 'ground', { colour: false });
  assert.equal(normal.anisotropy, 16);
  assert.equal(normal.colorSpace, T.NoColorSpace);
  assert.equal(normal.minFilter, T.LinearMipmapLinearFilter);
  assert.equal(applyTextureRole(new T.Texture(), 'ground').colorSpace, T.SRGBColorSpace);
  useTextureLevel(lookSettings('low'), 16);
  assert.equal(roleAnisotropy('ground'), 8);
});

test('the city reads its surface, facade and deck anisotropy from the roles, and the loaders let 16 through', () => {
  const city = source('../city.js');
  assert.match(city, /loadSurfaceTextures\(shared, bytes, \{ anisotropy: roleAnisotropy\('ground'\)/);
  assert.match(city, /loadFacadeTextures\(shared, bytes, \{ anisotropy: roleAnisotropy\('facade'\) \}\)/);
  assert.match(source('../deck-surfaces/index.js'), /applyTextureRole\(texture, 'ground', \{ colour: i === 0 \}\)/);
  for (const file of ['surface-textures.ts', 'facade-textures.ts'])
    assert.match(source(`../../src/render/${file}`), /Math\.min\(16, Math\.floor\(options\.anisotropy/, file);
  // (the look records the level where it sets three's default, at start and on a level change)
  assert.equal(source('./index.js').match(/DEFAULT_ANISOTROPY = useTextureLevel\(s, maxAniso\)/g)?.length, 2);
});

test('the race canvas textures hold sRGB colour (they read washed out as linear data)', () => {
  const race = source('../race/index.js');
  for (const name of ['nameTag', 'finishGate']) {
    const body = race.slice(race.indexOf(`function ${name}(`));
    const fn = body.slice(0, body.indexOf('\n}\n'));
    assert.match(fn, /Object\.assign\(new T\.CanvasTexture\(canvas\), \{ colorSpace: T\.SRGBColorSpace \}\)/, name);
  }
});

test('a site that had its own number keeps it on Low and never goes under it; Medium and up lift it to the role', () => {
  const lifted = (role, before) => LOOK_LEVELS.map((l) => textureRole(role, { level: l, anisotropy: lookSettings(l).anisotropy, maxAnisotropy: 16, before }).anisotropy);
  // (LOOK_LEVELS: low, medium, high, ultra, cinema)
  assert.deepEqual(lifted('ground', 4), [4, 16, 16, 16, 16], 'a plaza at 4: Low as before, Medium and up the maximum');
  assert.deepEqual(lifted('ground', 8), [8, 16, 16, 16, 16]);
  assert.deepEqual(lifted('facade', 4), [4, 8, 16, 16, 16]);
  assert.deepEqual(lifted('facade', 8), [8, 8, 16, 16, 16]);
  assert.deepEqual(lifted('sign', 4), [4, 8, 16, 16, 16]);
  assert.deepEqual(lifted('sign', 8), [8, 8, 16, 16, 16], 'a sign at 8 is not cut to the level\'s 4 on Low');
  assert.deepEqual(lifted('prop', 4), [4, 8, 8, 8, 8]);
  assert.deepEqual(lifted('prop', 8), [8, 8, 8, 8, 8]);
  assert.deepEqual(lifted('sprite', 2), [2, 2, 2, 2, 2]);
  for (const role of TEXTURE_ROLES) for (const before of [1, 2, 4, 6, 8, 16]) {
    const v = lifted(role, before);
    assert.equal(v[0], before, `${role} ${before}: Low keeps the site's number`);
    for (let i = 1; i < v.length; i++) {
      assert.ok(v[i] >= before, `${role} ${before} at ${LOOK_LEVELS[i]}: never under the site's number`);
      assert.equal(v[i], Math.max(before, at(role, LOOK_LEVELS[i]).anisotropy));
    }
  }
  // (no number, or nonsense: the role alone; the renderer maximum still caps; 64 is 16)
  for (const none of [undefined, null, 0, NaN, -2, 'x']) assert.deepEqual(lifted('ground', none), LOOK_LEVELS.map((l) => at('ground', l).anisotropy), String(none));
  assert.equal(textureRole('ground', { level: 'low', anisotropy: 4, maxAnisotropy: 4, before: 8 }).anisotropy, 4);
  assert.equal(textureRole('sign', { level: 'high', anisotropy: 16, maxAnisotropy: 16, before: 64 }).anisotropy, 16);
  useTextureLevel(lookSettings('medium'), 16);
  assert.equal(roleAnisotropy('ground', 4), 16);
  assert.equal(roleAnisotropy('sign', 4), 8);
  useTextureLevel(lookSettings('low'), 16);
  assert.equal(roleAnisotropy('ground', 4), 4);
  assert.equal(roleAnisotropy('sign', 8), 8);
});

test('the window atlas takes the facade role and its loader lets 16 through to the colour sheets', () => {
  assert.match(source('../city.js'), /loadWindowAtlas\(shared, bytes, \{ anisotropy: roleAnisotropy\('facade'\), tier:/);
  const atlas = source('../../src/render/window-atlas.ts');
  assert.match(atlas, /const anisotropy = Math\.max\(1, Math\.min\(16, Math\.floor\(options\.anisotropy/);
  assert.match(atlas, /texture\.anisotropy = colour \? anisotropy : 1;/, 'the depth sheet (data read several times per pixel) stays 1x');
});

// ---- Static audit of the city's texture sites (waterfront/**/*.js|mjs, specs aside) -------------------------
// A site hard-codes anisotropy when it assigns `anisotropy` a value with a number in it that is not a role call
// (`t.anisotropy = 8`, `anisotropy: 4`, `anisotropy = Math.min(8, max)`, `low ? 4 : 8`). The renderer's own
// maximum (`getMaxAnisotropy()`) is not a hard-coded number. New code takes a role from look/texture-roles.mjs;
// the files below keep theirs on purpose, at most this many each. Lower a count when a site moves to a role.
const ALLOWED_HARD_CODED = {
  // foliage cards and sprays (alpha-tested; more taps would sharpen the cut-out edges into shimmer and add cost
  // where overdraw is highest): left as tuned
  'alamo-square/park.js': 2, 'city-hall/plaza.js': 1, 'embarcadero/pier-wing-materials.js': 1, 'golden-gate-park/groves.js': 1,
  'hyde-pier/vegetation.js': 1, 'palace/close-leaves.js': 1, 'palace/grove.js': 2, 'panhandle/index.js': 1,
  'pier45/skystar-planes.js': 1, 'soma-streets/magnolia.js': 1, 'street-canopy/tree-crowns.js': 1, 'sutro-baths/heights.js': 1,
  // camera-facing or not a surface: tyre smoke sprite, a 1 px white placeholder, a reflection probe read by direction,
  // the far skyline's mask (seen face on from kilometres away)
  'race/tyre-smoke-view.js': 1, 'bay-water/index.js': 1, 'city-facades/saigonese.js': 1, 'far-city/index.js': 1,
  // water and cloud noise: default parameters; atmosphere.js passes its own (a hot file tonight: see below)
  'art/noise.js': 2,
  // other owners' files tonight (open PRs, hands-off files, other areas): follow-ups, one token each
  'atmosphere.js': 1, 'landscape/ground.js': 1, 'marina-landmarks/index.js': 1, 'city-surfaces/road-paint.js': 1,
  'street-repairs/wear.mjs': 1, 'roadside.js': 2, 'street-furniture-kit/index.js': 1, 'street-furniture-layer.js': 1,
};
const WATERFRONT = new URL('../', import.meta.url);
function cityFiles(dir = WATERFRONT, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const url = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir);
    if (entry.isDirectory()) cityFiles(url, out);
    else if (/\.(js|mjs)$/.test(entry.name) && !/\.spec-node\.mjs$/.test(entry.name)) out.push(url);
  }
  return out;
}
const relative = (url) => url.href.slice(WATERFRONT.href.length);
function hardCodedSites(text) {
  const sites = [];
  for (const line of text.split('\n')) for (const m of line.matchAll(/\banisotropy\s*(?:=(?!=)|:)\s*([^;\n]*)/g)) {
    const value = m[1].trim();
    if (/^(roleAnisotropy|textureRole)\(/.test(value) || /^[\w?.]*getMaxAnisotropy/.test(value) || !/\d/.test(value)) continue;
    sites.push(line.trim());
  }
  return sites;
}

test('audit: no new hard-coded anisotropy in the city; every role call names a role and keeps Low', () => {
  const found = {}, roleCalls = [];
  for (const url of cityFiles()) {
    const file = relative(url);
    if (file === 'look/texture-roles.mjs' || file === 'look/settings.js') continue; // (the role table and the level table)
    const text = readFileSync(url, 'utf8');
    const sites = hardCodedSites(text);
    if (sites.length) found[file] = sites;
    for (const m of text.matchAll(/roleAnisotropy\(\s*([^,)]*?)\s*(?:,\s*([^)]*?))?\s*\)/g)) roleCalls.push({ file, role: m[1], before: m[2] });
  }
  for (const [file, sites] of Object.entries(found))
    assert.ok(sites.length <= (ALLOWED_HARD_CODED[file] ?? 0),
      `${file} hard-codes anisotropy (${sites.length}, allowed ${ALLOWED_HARD_CODED[file] ?? 0}): use roleAnisotropy(role, old number) from look/texture-roles.mjs\n  ${sites.join('\n  ')}`);
  const total = Object.values(found).reduce((n, s) => n + s.length, 0);
  assert.ok(total <= 29, `hard-coded anisotropy sites: ${total} (29 after the role pass)`);
  // Every role named in a call is a real role (a typo would silently be a sprite, 1x), and every literal number
  // passed as `before` comes back unchanged on Low.
  assert.ok(roleCalls.length >= 130, `role calls: ${roleCalls.length}`);
  for (const { file, role, before } of roleCalls) {
    // (a choice `k==='paving'?'ground':'facade'` names its roles after the `?`)
    const names = (role.slice(role.indexOf('?') + 1).match(/'([^']*)'/g) ?? []).map((s) => s.slice(1, -1));
    assert.ok(names.length || /^\w+$/.test(role), `${file}: roleAnisotropy(${role}): name the role`);
    for (const name of names) assert.ok(TEXTURE_ROLES.includes(name), `${file}: unknown role '${name}'`);
    const n = Number(before);
    if (before !== undefined && Number.isInteger(n)) {
      for (const r of names) {
        assert.equal(textureRole(r, { level: 'low', anisotropy: 4, maxAnisotropy: 16, before: n }).anisotropy, n, `${file}: ${r} ${n} on Low`);
        assert.ok(textureRole(r, { level: 'medium', anisotropy: 8, maxAnisotropy: 16, before: n }).anisotropy >= n, `${file}: ${r} ${n} on Medium`);
      }
    }
  }
});

test('audit: grazing sites seen while driving take the ground or facade role', () => {
  const uses = (file, pattern) => assert.match(source(`../${file}`), pattern, file);
  uses('embarcadero/plaza-paving.js', /texture\.anisotropy=roleAnisotropy\('ground',4\)/);
  uses('pier41/plaza.js', /roleAnisotropy\('ground',4\)/);
  uses('pier45/skystar-boarding.js', /roleAnisotropy\('ground',4\)/);
  uses('hyde-pier/pier.js', /roleAnisotropy\('ground',8\)/);
  uses('crossings/view.js', /grid\.anisotropy=roleAnisotropy\('ground',4\)/);
  uses('soma-streets/transit-lane.js', /letters\.anisotropy=roleAnisotropy\('ground',4\)/);
  uses('drift-visuals/skid-marks-view.js', /roleAnisotropy\('ground',4\)/);
  uses('embarcadero/pier-seventeen.js', /roleAnisotropy\(t===tin\|\|t===paint\?'facade':'ground',6\)/);
  uses('embarcadero/pier-fifteen.js', /roleAnisotropy\(mat===paving\?'ground':'facade',8\)/);
  uses('embarcadero/pier-nine-south.js', /roleAnisotropy\(name==='paving'\?'ground':'facade',8\)/);
  uses('pier45/sheds.js', /roleAnisotropy\('facade',8\)/);
  uses('embarcadero/ferry-lamps.js', /roleAnisotropy\('sign',4\)/);
  uses('promenade/ferry-stalls.js', /roleAnisotropy\('sign',4\)/);
  uses('city.js', /grassDetail\.anisotropy=roleAnisotropy\('ground',8\)/);
});

// Colour canvases must be sRGB (as linear data they read washed out); these draw white shapes read for their alpha,
// or linear data, or live in a hot file tonight (progress/index.js: the garage tag, a follow-up).
const CANVAS_WITHOUT_COLOUR_SPACE = {
  'drift-visuals/skid-marks-view.js': 1, 'race/pickups-view.js': 2, 'race/fx.js': 1, 'roadside.js': 1, 'tire-trails.js': 1,
  'south-waterfront/ferry-gable.js': 1, 'soma-streets/transit-lane.js': 1, 'progress/index.js': 1,
};
// A DataTexture is nearest-filtered without mipmaps unless told otherwise: it shimmers and steps at a distance.
// These are 1 px placeholders, or in a hot file tonight.
const DATA_WITHOUT_FILTER = { 'far-city/index.js': 1, 'landscape/ground.js': 1, 'bay-water/index.js': 1 };

test('audit: colour canvases are sRGB and data textures are filtered, apart from the listed ones', () => {
  const canvas = {}, data = {};
  for (const url of cityFiles()) {
    const file = relative(url), lines = readFileSync(url, 'utf8').split('\n');
    lines.forEach((line, i) => {
      const near = lines.slice(i, i + 6).join('\n');
      if (/new (?:T\.|THREE\.)?CanvasTexture\(/.test(line) && !/colorSpace|applyTextureRole/.test(near)) canvas[file] = (canvas[file] ?? 0) + 1;
      if (/new (?:T\.|THREE\.)?DataTexture\(/.test(line) && !/minFilter|applyTextureRole/.test(lines.slice(i, i + 8).join('\n'))) data[file] = (data[file] ?? 0) + 1;
    });
  }
  for (const [file, n] of Object.entries(canvas)) assert.ok(n <= (CANVAS_WITHOUT_COLOUR_SPACE[file] ?? 0), `${file}: CanvasTexture without a colour space (${n}): colour is SRGBColorSpace`);
  for (const [file, n] of Object.entries(data)) assert.ok(n <= (DATA_WITHOUT_FILTER[file] ?? 0), `${file}: DataTexture without a min filter (${n}): LinearMipmapLinearFilter, or applyTextureRole`);
  assert.match(source('../bay-bridge/bridge.js'), /applyTextureRole\(new T\.DataTexture\(data, n, n\), 'sprite'\)/, 'the Bay Bridge lamp halo is mipmapped');
});
