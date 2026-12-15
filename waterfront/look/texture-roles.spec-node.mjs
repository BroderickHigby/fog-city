// node --test waterfront/look/texture-roles.spec-node.mjs
// Texture filtering by role (look/texture-roles.mjs): the role table at every level, the Low budget kept, the
// renderer's maximum respected, colour against data, and the city's loaders reading the running level.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
