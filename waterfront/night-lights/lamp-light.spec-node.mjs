import assert from 'node:assert/strict';
import test from 'node:test';
import { SHINE_LAMPS, createLampChoice, drawLampMap, wallShare } from './lamp-light.js';
import { cellKey, lampLit } from './plan.mjs';

const lamp = (x, z, more = {}) => ({ x, z, y: 10, nx: 1, nz: 0, cell: cellKey(x, z), ...more });
const byCell = (lamps) => { const cells = new Map(); for (const l of lamps) cells.set(l.cell, [...(cells.get(l.cell) ?? []), l]); return cells; };
const at = (pixels, x, z, left, top) => pixels[((z - top) * 256 + x - left) * 2];

test('a lamp lights what stands near it, less with each metre, and nothing past its reach', () => {
  const shares = [0, 3, 6, 10, 15, 20].map(wallShare);
  assert.equal(shares[0], 1);
  assert.ok(shares.every((s, i) => !i || s < shares[i - 1]));
  assert.equal(wallShare(21), 0);
});

test('the map is dark between lamps, holds the height of the street, and shows no lamp without a post', () => {
  const pixels = new Uint8Array(256 * 256 * 2), cells = byCell([lamp(100, 100), lamp(180, 100, { post: false }), lamp(100, 180, { out: true })]);
  drawLampMap(pixels, cells, 0, 0, 0);
  assert.ok(at(pixels, 98, 100, 0, 0) > 180);
  for (const [x, z] of [[178, 100], [98, 180], [140, 140]]) assert.equal(at(pixels, x, z, 0, 0), 0, `${x}, ${z}`);
  const height = pixels[(100 * 256 + 98) * 2 + 1];
  assert.ok(Math.abs((height / 255 - 128 / 255) * 128 - 10) < 0.6, 'ten metres over the camera\'s street');
});

test('many lamps on one corner stay inside the byte', () => {
  const pixels = new Uint8Array(256 * 256 * 2);
  drawLampMap(pixels, byCell(Array.from({ length: 9 }, (_, i) => lamp(100 + i, 100))), 0, 0, 0);
  assert.ok(at(pixels, 102, 100, 0, 0) > 240, 'no wrap past 255');
});

test('every pool of light has a lamp: its own post, or the lamp of another layer beside it', () => {
  assert.equal(lampLit(lamp(0, 0, { post: true })), true);
  assert.equal(lampLit(lamp(0, 0, { post: false })), false);
  assert.equal(lampLit(lamp(0, 0, { post: false, beside: true })), true);
  assert.equal(lampLit(lamp(0, 0, { post: true, out: true })), false);
  assert.equal(lampLit(lamp(0, 0), () => false), false, 'asks the posts when they know');
});

test('the shine goes to the nearest lamps, and none comes or goes in one step', () => {
  const out = new Float32Array(SHINE_LAMPS * 4), choice = createLampChoice(out);
  const row = Array.from({ length: 30 }, (_, i) => lamp(i * 14, 0)), cells = byCell(row), east = { x: 1, z: 0 };
  choice.update(cells, { x: 0, z: 0 }, east, 1);
  const shares = () => Array.from({ length: SHINE_LAMPS }, (_, i) => out[i * 4 + 3]);
  assert.ok(shares().every((s) => s === 1));
  let before = new Map(shares().map((s, i) => [out[i * 4], s]));
  for (let x = 1; x < 200; x += 1) {
    choice.update(cells, { x, z: 0 }, east, 1 / 30);
    const now = new Map(shares().map((s, i) => [out[i * 4], s]));
    for (const [where, share] of now) if (share > 0) assert.ok(Math.abs(share - (before.get(where) ?? 0)) < 0.21, `lamp at ${where}, eye at ${x}`);
    for (const [where, share] of before) if (!now.get(where)) assert.ok(share < 0.21, `lamp at ${where} went out at ${x}`);
    before = now;
  }
});
