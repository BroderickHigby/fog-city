// Phone picture cap and late decodes (air-perf/texture-gate.js, device-profile.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { imageSizeFromBytes, keptWithoutLoss, cappedSize, roomSize, farSize, withinTime, EVICT_MIN_PIXELS, HEAD_BYTES, PHONE_MIN_PIXELS } from './texture-gate.js';
import { handheldDataPx, handheldTexturePx, HANDHELD_TEXTURE_PX } from '../device-profile.mjs';

const png = (w, h) => {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const v = new DataView(b.buffer); v.setUint32(16, w); v.setUint32(20, h);
  return b;
};
const gif = (w, h) => {
  const b = new Uint8Array(13);
  b.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
  const v = new DataView(b.buffer); v.setUint16(6, w, true); v.setUint16(8, h, true);
  return b;
};
const riff = (kind, body) => {
  const b = new Uint8Array(20 + body.length), v = new DataView(b.buffer);
  b.set([0x52, 0x49, 0x46, 0x46]); v.setUint32(4, 12 + body.length, true);
  b.set([0x57, 0x45, 0x42, 0x50], 8); b.set([...kind].map((c) => c.charCodeAt(0)), 12);
  v.setUint32(16, body.length, true); b.set(body, 20);
  return b;
};
const vp8 = (w, h) => { const body = new Uint8Array(10); body.set([0, 0, 0, 0x9d, 0x01, 0x2a]); const v = new DataView(body.buffer); v.setUint16(6, w, true); v.setUint16(8, h, true); return riff('VP8 ', body); };
const vp8l = (w, h) => { const body = new Uint8Array(5); body[0] = 0x2f; new DataView(body.buffer).setUint32(1, (((w - 1) & 0x3fff) | (((h - 1) & 0x3fff) << 14)) >>> 0, true); return riff('VP8L', body); };
const vp8x = (w, h) => {
  const body = new Uint8Array(10);
  const put24 = (i, x) => { body[i] = x & 255; body[i + 1] = (x >> 8) & 255; body[i + 2] = (x >> 16) & 255; };
  put24(4, w - 1); put24(7, h - 1);
  return riff('VP8X', body);
};
const jpeg = (w, h, { progressive = false, tableFirst = false } = {}) => new Uint8Array([
  0xff, 0xd8,
  0xff, 0xe0, 0, 16, ...new Array(14).fill(0), // APP0
  ...(tableFirst ? [0xff, 0xc4, 0, 4, 0, 0] : []), // DHT: not a frame header
  0xff, progressive ? 0xc2 : 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3, ...new Array(9).fill(0),
]);

test('a picture file tells its size in its first bytes', () => {
  assert.deepEqual(imageSizeFromBytes(png(2048, 1024)), [2048, 1024]);
  assert.deepEqual(imageSizeFromBytes(gif(300, 200)), [300, 200]);
  assert.deepEqual(imageSizeFromBytes(vp8(1280, 402)), [1280, 402]);
  assert.deepEqual(imageSizeFromBytes(vp8l(2048, 1578)), [2048, 1578]);
  assert.deepEqual(imageSizeFromBytes(vp8x(4096, 2048)), [4096, 2048]);
  assert.deepEqual(imageSizeFromBytes(jpeg(1920, 1080)), [1920, 1080]);
  assert.deepEqual(imageSizeFromBytes(jpeg(3000, 900, { progressive: true, tableFirst: true })), [3000, 900]);
  assert.deepEqual(imageSizeFromBytes(png(512, 512).buffer), [512, 512], 'an ArrayBuffer too');
  assert.ok(HEAD_BYTES >= 4096);
});

test('unknown or cut bytes give no size', () => {
  assert.equal(imageSizeFromBytes(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])), null);
  assert.equal(imageSizeFromBytes(png(2048, 1024).subarray(0, 20)), null);
  assert.equal(imageSizeFromBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 4, 0, 0, 0, 0, 0])), null, 'a scan before any frame header');
  assert.equal(imageSizeFromBytes(png(0, 64)), null);
  assert.equal(imageSizeFromBytes(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')), null);
});

test('a picture over the cap is decoded at the cap; one at or under it keeps its size', () => {
  assert.deepEqual(cappedSize(2048, 2048, 1024), [1024, 1024]);
  assert.deepEqual(cappedSize(2048, 1024, 1024), [1024, 512]);
  assert.deepEqual(cappedSize(900, 3000, 1024), [307, 1024]);
  assert.deepEqual(cappedSize(4096, 300, 1024), [1024, 75]);
  assert.equal(cappedSize(1024, 1024, 1024), null);
  assert.equal(cappedSize(1416, 1336, 0), null, 'no cap off phones');
});

// (signs, lettering, the eight views of a far tree and the clouds are long and thin: a limit on the longest side took half of their sharpness for little room)
test('a small graphics chip of a computer: the room of a picture counts, not its longest side, and its shape stays (issue 939)', () => {
  assert.deepEqual([[2048, 2048], [2048, 1024], [1024, 2048], [2560, 1024], [1416, 1336], [4096, 4096]].map(([w, h]) => roomSize(w, h, 1024)),
    [[1024, 1024], [1449, 725], [725, 1449], [1620, 648], [1055, 995], [1024, 1024]]);
  for (const [w, h] of [[1024, 1024], [1536, 192], [2048, 512], [512, 2048], [1096, 376], [1536, 1024], [1408, 1152], [1100, 1340]]) assert.equal(roomSize(w, h, 1024), null, `${w} x ${h} stays as it is`);
  assert.equal(roomSize(2048, 2048, 0), null, 'no limit');
  for (const [w, h] of [[1024, 1024], [2048, 1024], [1536, 512], [1024, 683], [700, 2560]]) {
    const [a, b] = roomSize(w, h, 512);
    assert.ok(a * b >= EVICT_MIN_PIXELS && a * b < EVICT_MIN_PIXELS * 1.01, `${a} x ${b}: under that room the page would keep it open, and it would have no small copy for far away`);
  }
});

test('phones and tablets cap pictures at 512 px, maps without colour at 256; ?texMax= sets them for measurements', () => {
  assert.equal(HANDHELD_TEXTURE_PX, 512);
  assert.equal(handheldTexturePx(), 512);
  assert.equal(handheldTexturePx(new URLSearchParams('texMax=1024')), 1024);
  assert.equal(handheldTexturePx(new URLSearchParams('texMax=100')), 512, 'under 256: the default');
  assert.equal(handheldTexturePx(new URLSearchParams('texMax=8192')), 512, 'over 4096: the default');
  assert.equal(handheldDataPx(), 256);
  assert.equal(handheldDataPx(new URLSearchParams('texMax=1024')), 512);
  assert.equal(handheldDataPx(new URLSearchParams('texMax=256')), 256);
});

test('on a phone a 512 px or 256 px picture has a small far copy too', () => {
  assert.deepEqual(farSize(512, 512, PHONE_MIN_PIXELS), [128, 128]);
  assert.deepEqual(farSize(256, 256, PHONE_MIN_PIXELS), [128, 128]);
  assert.equal(farSize(256, 256), null, 'elsewhere: not worth a second decode');
  assert.equal(farSize(128, 128, PHONE_MIN_PIXELS), null);
  assert.deepEqual(farSize(512, 128, PHONE_MIN_PIXELS), [128, 128]);
});

test('a decode in time is used; a decode after its wait is closed and not used', async () => {
  const bitmap = () => ({ closed: false, close() { this.closed = true; } });
  const fast = bitmap();
  assert.equal(await withinTime(new Promise((r) => setTimeout(() => r(fast), 5)), 200), fast);
  assert.equal(fast.closed, false);
  const slow = bitmap();
  let late = null, arrived;
  const done = new Promise((r) => { arrived = r; });
  await assert.rejects(withinTime(new Promise((r) => setTimeout(() => r(slow), 60)), 10, (b) => { late = b; arrived(); }), /slow/);
  await done;
  assert.equal(late, slow);
  assert.equal(slow.closed, true, 'its pixels do not wait for the garbage collector');
  await assert.rejects(withinTime(Promise.reject(new Error('bad file')), 50), /bad file/);
});

test('a phone gate decodes a large picture file at the cap and leaves other calls as they are', async () => {
  const calls = [];
  globalThis.window = globalThis; // (the gate replaces window.createImageBitmap)
  globalThis.createImageBitmap = async (...args) => { calls.push(args); const o = args[1] ?? {}; return { width: o.resizeWidth ?? 1, height: o.resizeHeight ?? 1, close() {} }; };
  globalThis.requestAnimationFrame = () => 0;
  const { installTextureGate } = await import('./texture-gate.js');
  const stats = installTextureGate({ capPx: 1024, dataPx: 256 });
  assert.equal(stats.on, true);
  await window.createImageBitmap(new Blob([png(2048, 1024)], { type: 'image/png' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  assert.deepEqual(calls.at(-1)[1], { premultiplyAlpha: 'none', colorSpaceConversion: 'none', resizeWidth: 1024, resizeHeight: 512, resizeQuality: 'medium' });
  await window.createImageBitmap(new Blob([png(2048, 1024)]), { premultiplyAlpha: 'none', fcData: true });
  assert.deepEqual([calls.at(-1)[1].resizeWidth, calls.at(-1)[1].resizeHeight], [256, 128], 'a map without colour (load-time/data-maps.mjs)');
  await window.createImageBitmap(new Blob([vp8x(512, 512)], { type: 'image/webp' }));
  assert.equal(calls.at(-1)[1], undefined, 'a small picture: no resize');
  await window.createImageBitmap(new Blob([png(4096, 4096)]), { resizeWidth: 64, resizeHeight: 64 });
  assert.equal(calls.at(-1)[1].resizeWidth, 64, "the caller's own size wins");
  await window.createImageBitmap(new Blob([new Uint8Array([1, 2, 3])]));
  assert.equal(calls.at(-1)[1], undefined, 'an unknown file: decoded as it is');
  assert.equal(stats.capped, 2);
});

test('a map that a shader reads as numbers is known by its file, kept without loss, or says it itself (issue 939)', () => {
  const root = new URL('../../', import.meta.url), head = (name) => new Uint8Array(readFileSync(new URL(name, root))).subarray(0, HEAD_BYTES);
  for (const name of ['waterfront/bay-water/shore-distance.png', 'waterfront/fishermans-wharf/shore-mask.png', 'waterfront/ggp-ground/mask.png', 'waterfront/golden-gate-set/sutro-ground.png',
    'waterfront/alamo-square/park-paths.png', 'public/textures/far-city/city-mask.webp']) assert.equal(keptWithoutLoss(head(name)), true, name);
  for (const name of ['waterfront/landscape/turf-detail.webp', 'public/textures/vegetation/leaf-atlas-broadleaf-normal.webp', 'waterfront/art/marin-cover.webp']) assert.equal(keptWithoutLoss(head(name)), false, name);
  assert.equal(keptWithoutLoss(vp8x(512, 512)), false, 'a file with more parts, none of them without loss');
  assert.equal(keptWithoutLoss(new Uint8Array([1, 2, 3])), false);
  for (const file of ['waterfront/cloud-strip/shader.js', 'waterfront/robot-uprising/explosions.js']) assert.ok(/userData\.fcNumbers = true/.test(readFileSync(new URL(file, root), 'utf8')), file); // (theirs are kept with loss)
});
