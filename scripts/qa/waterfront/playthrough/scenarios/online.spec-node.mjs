import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { homeLine, raceFaults, worstJump } from './online.mjs';

/** A server that sends back what it gets. */
const echo = () => new Promise((resolve) => { const server = net.createServer((s) => { s.on('error', () => {}); s.pipe(s); }).listen(0, '127.0.0.1', () => resolve(server)); });
/** A connection through the line, and all that came back. */
function call(url) {
  const { hostname, port } = new URL(url), socket = net.connect(Number(port), hostname), got = { text: '', closed: false, socket };
  socket.on('data', (d) => { got.text += d; }); socket.on('close', () => { got.closed = true; }); socket.on('error', () => {});
  return got;
}
const until = async (done) => { for (let n = 0; n < 200 && !done(); n++) await new Promise((r) => setTimeout(r, 10)); assert.ok(done()); };

test('the line brings everything, later and in order; a quiet one keeps it back, a broken one lets nobody in', async (t) => {
  const server = await echo(), line = await homeLine(`http://127.0.0.1:${server.address().port}`, { delay: 5, jitter: 20 });
  t.after(async () => { await line.close(); server.close(); });
  const a = call(line.url), words = Array.from({ length: 20 }, (_, n) => `${n},`);
  for (const w of words) a.socket.write(w);
  await until(() => a.text === words.join(''));
  line.quiet();
  a.socket.write('late');
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(a.text, words.join(''), 'nothing comes through while the line is quiet');
  line.mend();
  await until(() => a.text.endsWith('late'));
  line.cut();
  await until(() => a.closed);
  const b = call(line.url);
  await until(() => b.closed);
  line.mend();
  const c = call(line.url);
  c.socket.write('back');
  await until(() => c.text === 'back');
});

test('a car that keeps its speed does not jump, however far apart the pictures are; one that is put ahead does', () => {
  const at = (t) => [t * 1000, 10 * t, 0];
  assert.equal(worstJump([0, .1, .5, .6, 1.4].map(at), 10).feet, 0);
  const jump = worstJump([at(0), at(.1), [200, 4, 0]], 10);
  assert.ok(Math.abs(jump.feet - 2 * 3.28) < .1, `2 m too far is ${jump.feet} feet`);
  assert.equal(jump.pictures, 2);
  assert.equal(jump.tookSeconds, .1);
});

test('a race with others of the room: what the screen has to say, and what it said until the end of December', () => {
  const good = { loops: true, door: '', hail: '', offer: '', out: false, words: 'Hold E to leave the race', says: 'Leave race', left: true };
  assert.equal(raceFaults(good), null);
  const old = raceFaults({ loops: false, door: 'F Get out', hail: 'Find a fare · X', offer: '', out: true, words: '', says: 'Start a fare', left: false });
  for (const part of [/loops do not know/, /names "F Get out"/, /button for a rider/, /says "Start a fare"/, /let the player out/]) assert.match(old, part);
  assert.match(raceFaults({ ...good, offer: 'Hill climb' }), /"Hill climb" is offered/);
  assert.match(raceFaults({ ...good, words: '' }), /door key only says ""/);
  assert.match(raceFaults({ ...good, left: false }), /did not leave it/);
});
