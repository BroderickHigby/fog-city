// What the loading bar hears from the start (signals.mjs): the marks, and the bodies of the large
// files as the gate sees them arrive.
import test from 'node:test';
import assert from 'node:assert/strict';
import { countBody, countStreams, loadSignals, signalMark } from './signals.mjs';
import { markLoad } from './timings.js';

/** A response whose body comes in the given parts, each when the reader asks for it. */
function inParts(parts, init) {
  let i = 0;
  const body = new ReadableStream({
    pull(to) { if (i < parts.length) to.enqueue(new Uint8Array(parts[i++])); else to.close(); },
  }, { highWaterMark: 0 });
  return new Response(body, init);
}
const settle = () => new Promise((done) => setTimeout(done, 5));

test('marks reach a listener and stay for a bar that starts later', () => {
  const heard = [];
  const stop = loadSignals.listen((kind, name) => heard.push([kind, name]));
  loadSignals.listen(() => { throw new Error('a broken listener'); });
  const before = loadSignals.marks().length;
  signalMark('world', 1200);
  markLoad('streets'); // (main.js sets its marks through timings.js)
  assert.deepEqual(heard, [['mark', 'world'], ['mark', 'streets']]);
  const marks = loadSignals.marks().slice(before);
  assert.deepEqual(marks[0], ['world', 1200]);
  assert.equal(marks[1][0], 'streets');
  assert.ok(marks[1][1] >= 0);
  stop();
  signalMark('city', 1300);
  assert.equal(heard.length, 2);
});

test('the body of a file the bar asked for is counted as it arrives; the game reads its own copy whole', async () => {
  countStreams((url) => (url.endsWith('/cab.glb') ? 'assets/cab.glb' : null));
  const response = inParts([1000, 2000, 3000]);
  assert.equal(loadSignals.streamedAt(), 0, 'nothing has arrived yet');
  countBody('https://example.test/game/assets/cab.glb', response);
  const game = new Uint8Array(await response.arrayBuffer());
  assert.equal(game.byteLength, 6000);
  await settle();
  assert.equal(loadSignals.streamed('assets/cab.glb'), 6000);
  assert.equal(loadSignals.streamed('assets/other.glb'), 0);
  const grew = loadSignals.streamedAt();
  assert.ok(grew > 0 && grew <= performance.now(), 'the gate sees that a large body was still arriving');

  // A file the bar did not ask for, a failed response and a response without a body are left alone.
  const plain = inParts([500]);
  countBody('https://example.test/game/assets/other.glb', plain);
  assert.equal(plain.bodyUsed, false);
  countBody('https://example.test/game/assets/cab.glb', inParts([500], { status: 404 }));
  countBody('https://example.test/game/assets/cab.glb', new Response(null, { status: 204 }));
  countBody('https://example.test/game/assets/cab.glb', null);
  await settle();
  assert.equal(loadSignals.streamed('assets/cab.glb'), 6000);

  // After the first frame the bar stops the count.
  countStreams(null);
  assert.equal(loadSignals.streamed('assets/cab.glb'), 0);
  const after = inParts([700]);
  countBody('https://example.test/game/assets/cab.glb', after);
  assert.equal((await after.arrayBuffer()).byteLength, 700);
  await settle();
  assert.equal(loadSignals.streamed('assets/cab.glb'), 0);
});

test('the gate watches its own large files arrive, whether the bar counts them or not', async () => {
  // No bar (?loadBar=0, or before it starts), or a file below the bar's size: the body still tells the
  // gate that the line is busy, and the game reads it whole.
  countStreams(null);
  const from = performance.now();
  const crowd = inParts([800, 900]);
  countBody('https://example.test/game/city-assets/models/humanoid-crowd.glb', crowd, true);
  assert.equal((await crowd.arrayBuffer()).byteLength, 1700);
  await settle();
  assert.ok(loadSignals.streamedAt() >= from, 'a watched body moves the gate\'s clock');
  assert.equal(loadSignals.streamed('city-assets/models/humanoid-crowd.glb'), 0, 'the bar counts only what it asked for');
  // With the bar on, a watched file it does not count is not counted either.
  countStreams((url) => (url.endsWith('/cab.glb') ? 'assets/cab.glb' : null));
  countBody('https://example.test/game/city-assets/models/humanoid-crowd.glb', inParts([300]), true);
  await settle();
  assert.equal(loadSignals.streamed('city-assets/models/humanoid-crowd.glb'), 0);
  countStreams(null);
});

test('a body that was read already is only not counted', async () => {
  countStreams(() => 'assets/used.bin');
  const used = inParts([100]);
  await used.arrayBuffer();
  assert.doesNotThrow(() => countBody('https://example.test/assets/used.bin', used));
  await settle();
  assert.equal(loadSignals.streamed('assets/used.bin'), 0);
  countStreams(null);
});
