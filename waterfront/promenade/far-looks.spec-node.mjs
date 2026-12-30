// node --test waterfront/promenade/far-looks.spec-node.mjs
// Somebody far away (one figure for the whole crowd) wears what the real body wears that takes over near the camera.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { characterFor } from '../../src/render/crowd-humans.ts';
import { paletteTable } from '../../assets/blender/runtime/humanoid-vat.ts';
import { RIDER_FILES } from '../occupants/roster.mjs';
import { outfitLook } from '../park-life/outfit-looks.mjs';
import { createWalkingLooks, dyeSlot, dyes } from './wardrobe.mjs';
import { brightLook, dyed, farLook, registerFarLooks } from './far-looks.mjs';

const SKIRT = /Female_Adult_(02|11)/;
const read = (f) => readFileSync(new URL('../../public/models/' + f, import.meta.url));
const original = JSON.parse(read('humanoid-vat.json')), meta = structuredClone(original);
registerFarLooks(meta);
const vat = { palette: paletteTable(meta) };
const linear = (hex) => [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const color = (look, slot) => linear(vat.palette.rows[look.palette][meta.slots.indexOf(slot)]);
const close = (a, b, text) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < .012, `${text}: ${a} for ${b}`));

test('300 walkers: skin, hair, shirt, trousers and shoes have the colors of the real body, dyed as it is', () => {
  for (let id = 10_000_000; id < 10_000_300; id++) {
    const body = outfitLook(RIDER_FILES[characterFor(id, RIDER_FILES.length)]), look = farLook(vat, id, true), dye = dyes[dyeSlot(id)];
    close(color(look, 'skin'), body.skin, id + ' skin'); close(color(look, 'hair'), body.hair, id + ' hair'); close(color(look, 'shoes'), body.shoes, id + ' shoes');
    close(color(look, 'top'), dyed(body.torso, dye), id + ' shirt'); close(color(look, 'bottom'), dyed(body.pants, dye), id + ' trousers');
    if (SKIRT.test(RIDER_FILES[characterFor(id, RIDER_FILES.length)])) assert.ok(Math.max(...color(look, 'bottom')) < .025, id + ': both skirts are nearly black, not the brown of cloth and bare legs together');
  }
});

test('people who keep their painted clothes (fares, riders) keep them from far too', () => {
  for (let id = 0; id < 60; id++) close(color(farLook(vat, id, false), 'top'), outfitLook(RIDER_FILES[characterFor(id, RIDER_FILES.length)]).torso, id + ' shirt');
});

test('the figures of the parks and crowds have the same skirts and hair as those of the walkers', () => {
  for (const file of RIDER_FILES) {
    const body = outfitLook(file), { weights } = meta.variants.find((v) => v.id === 'as_' + file.split('/').pop().replace('.glb', ''));
    assert.equal(body.skirt, SKIRT.test(file), file + ' skirt');
    assert.equal(body.style, weights.hair_none ? 3 : weights.hair_bun ? 2 : weights.hair_long ? 1 : 0, file + ' hair');
  }
});

test('a skirt, long hair and the height are those of the real body', () => {
  for (const [i, file] of RIDER_FILES.entries()) {
    const id = Array.from({ length: 400 }, (_, k) => k).find((k) => characterFor(k, RIDER_FILES.length) === i), look = farLook(vat, id, true), { weights } = meta.variants[look.variant];
    assert.equal(!!weights.skirt, SKIRT.test(file), file + ' skirt');
    assert.equal(!!(weights.hair_long || weights.hair_bun), /Female/.test(file), file + ' hair');
    const bytes = read(file.replace('models/', '')), gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
    const tall = Math.max(...gltf.meshes.flatMap((m) => m.primitives.map((p) => gltf.accessors[p.attributes.POSITION].max[1])));
    assert.ok(Math.abs(look.height * 1.78 - tall) < .02, `${file}: ${look.height * 1.78} m for ${tall} m`);
  }
});

test('the other figures keep their rows and bodies, and the table stays small', () => {
  assert.deepEqual(vat.palette.rows.slice(0, paletteTable(original).rows.length), paletteTable(original).rows);
  assert.deepEqual(meta.variants.slice(0, original.variants.length), original.variants);
  assert.ok(vat.palette.rows.length < 1024 && vat.palette.rows.flat().every((c) => /^#[0-9a-f]{6}$/.test(c)));
});

test('phones and Low, where nearly everybody stays a figure: the bright clothes of the walkers, on the skin and height of the real body', () => {
  const deal = createWalkingLooks(original.variants.map((v, i) => ({ ...v, i })).filter((v) => !v.child)), light = (c) => .3 * c[0] + .55 * c[1] + .15 * c[2];
  let bright = 0, bodies = 0, dark = 0, N = 300; const shirts = new Set();
  for (let id = 10_000_000; id < 10_000_000 + N; id++) {
    const { variant, outfit } = deal(id, .5), look = brightLook(vat, id, { variant: variant.i, outfit, hair: 'black', skin: 0, height: 1 }), own = farLook(vat, id, true);
    assert.equal(look.palette, vat.palette.rowOf(outfit, 'black', own.skin), id + ' clothes and skin');
    assert.equal(look.height, own.height); assert.equal(look.variant, variant.i);
    const top = color(look, 'top'), legs = color(look, 'bottom');
    bright += light(top) / N; bodies += light(color(own, 'top')) / N; shirts.add(top.join());
    if (Math.max(light(top), light(legs)) < .04) dark++;
  }
  assert.ok(bright > 1.4 * bodies, `shirts ${bright} for ${bodies}`);
  assert.ok(dark < .1 * N && shirts.size >= 6, `${dark} people all in black, ${shirts.size} shirts`);
});
