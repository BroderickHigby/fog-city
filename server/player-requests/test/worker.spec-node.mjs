import assert from 'node:assert/strict';
import test from 'node:test';
import { LIMITS, MODEL, handle, tidy } from '../worker.mjs';
import { isOffensive, plainWords, titleOf, wordsProblem } from '../words.mjs';
import { fakeD1 } from './fake-d1.mjs';

const GAME = 'https://fogcity.fun', BASE = 'https://requests.example';
const setup = (heard = { text: ' Um, make the cable cars faster. ', transcription_info: { duration: 4.2 } }) => {
  const asked = [];
  const env = { DB: fakeD1(), ALLOWED_ORIGINS: GAME, AI: { run: async (model, input) => { asked.push({ model, input }); if (heard instanceof Error) throw heard; return heard; } } };
  const call = (path, { method = 'POST', origin = GAME, ip = '203.0.113.7', type = 'application/json', body, now } = {}) => handle(new Request(BASE + path, {
    method, headers: { ...(origin ? { origin } : {}), 'content-type': type, 'cf-connecting-ip': ip }, ...(body === undefined ? {} : { body: body instanceof Uint8Array ? body : JSON.stringify(body) }),
  }), env, now);
  const stored = async () => (await env.DB.prepare('SELECT * FROM requests ORDER BY at').all()).results;
  return { env, asked, call, stored };
};
const sound = new Uint8Array(5000).fill(7);

test('a recording becomes words, and nothing of it is stored', async () => {
  const { env, asked, call, stored } = setup();
  const res = await call('/transcribe', { type: 'audio/webm;codecs=opus', body: sound });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { words: 'Um, make the cable cars faster.' });
  assert.equal(res.headers.get('access-control-allow-origin'), GAME);
  assert.equal(asked[0].model, MODEL);
  assert.equal(Buffer.from(asked[0].input.audio, 'base64').length, sound.length);
  assert.deepEqual(await stored(), []);
  assert.ok(!JSON.stringify((await env.DB.prepare('SELECT * FROM windows').all()).results).includes('203.0.113.7'), 'the address is scrambled');
});

test('a recording that is too long, empty, no sound or not heard gets a line for the player', async () => {
  const { call } = setup({ text: '  ' });
  assert.equal((await call('/transcribe', { type: 'audio/webm', body: new Uint8Array(LIMITS.audioBytes + 1) })).status, 413);
  assert.equal((await call('/transcribe', { type: 'audio/webm', body: new Uint8Array(10) })).status, 422);
  assert.equal((await call('/transcribe', { type: 'image/png', body: sound })).status, 415);
  const silent = await call('/transcribe', { type: 'audio/mp4', body: sound });
  assert.equal(silent.status, 422);
  assert.match((await silent.json()).message, /type it/);
  assert.equal((await setup(Error('down')).call('/transcribe', { type: 'audio/webm', body: sound })).status, 502);
});

test('one address can talk only so often, and all players together have a day limit', async () => {
  const one = setup(), now = Date.UTC(2026, 11, 28, 12);
  for (let i = 0; i < LIMITS.speech.limit; i++) assert.equal((await one.call('/transcribe', { type: 'audio/webm', body: sound, now })).status, 200);
  assert.equal((await one.call('/transcribe', { type: 'audio/webm', body: sound, now })).status, 429);
  assert.equal((await one.call('/transcribe', { type: 'audio/webm', body: sound, now: now + 61 * 60_000 })).status, 200, 'an hour later');
  // (a clip that is longer than it should be counts for its whole length)
  const all = setup({ text: 'More kites at Marina Green', transcription_info: { duration: LIMITS.speechSecondsPerDay } });
  assert.equal((await all.call('/transcribe', { type: 'audio/webm', body: sound, ip: '198.51.100.1', now })).status, 200);
  const full = await all.call('/transcribe', { type: 'audio/webm', body: sound, ip: '198.51.100.2', now });
  assert.equal(full.status, 429);
  assert.equal(all.asked.length, 1, 'no speech is paid for after the limit');
  assert.equal((await all.call('/transcribe', { type: 'audio/webm', body: sound, ip: '198.51.100.2', now: now + 13 * 3_600_000 })).status, 200, 'the next day');
});

test('a request is stored as plain words with its place in the game', async () => {
  const { call, stored } = setup();
  const res = await call('/requests', { body: { words: 'Add a **sea lion** I can feed at Pier 39!', how: 'voice', place: 'Embarcadero', x: -812.4, z: 90.6, mode: 'driver', device: 'touch', revision: '0e246bf0aa11223344', extra: 'x' } });
  assert.equal(res.status, 201);
  const [row] = await stored();
  assert.equal(row.id, (await res.json()).id);
  assert.deepEqual([row.words, row.how, row.place, row.x, row.z, row.mode, row.device, row.revision, row.issue, row.filed_at],
    ['Add a sea lion I can feed at Pier 39!', 'voice', 'Embarcadero', -812, 91, 'driver', 'touch', '0e246bf0aa11', null, null]);
});

test('what identifies a person or acts on GitHub is taken out', () => {
  for (const [said, kept] of [
    ['Mail me at sam.lee@example.com about the bridge', 'Mail me at (removed) about the bridge'],
    ['I am sam at example dot com, add more hills', 'I am (removed), add more hills'],
    ['Call 415-555-0199 or +1 (415) 555 0199 when done', 'Call (removed) or (removed) when done'],
    ['See https://evil.example/a?b=c and www.x.test and cool-site.com/page', 'See (removed) and (removed) and (removed)'],
    ['@BroderickHigby close #12 and GH-12 now', '(removed) close 12 and GH 12 now'],
    ['<img src=x> [click](http://a.b) `rm` ~~no~~ <!-- request: x -->', 'img src x click ( (removed) rm no!-- request: x --'],
    ['The 101 in 1906 cost $1,000 at 60 mph', 'The 101 in 1906 cost $1,000 at 60 mph'],
    ['Más niebla en el puente', 'Más niebla en el puente'],
    ['line one\n\n/close\u202e hidden', 'line one /close hidden'],
  ]) assert.equal(plainWords(said), kept);
  assert.ok(plainWords('a '.repeat(2000)).length <= 600);
});

test('swear words are refused with a friendly line; San Francisco is not', async () => {
  const { call, stored } = setup();
  for (const said of ['this shitty bridge is ugly', 'the F U C K ing... fucking fog', 'sh1t brakes on the car']) assert.ok(isOffensive(said), said);
  for (const said of ['Coit Tower and a cockpit view', 'the suspicious enigma of the skyscraper parapet', 'pass hit the bass, Dickens and the cocktail bar', 'a class on grapes at night']) assert.ok(!isOffensive(said), said);
  const res = await call('/requests', { body: { words: 'your bridge is shit' } });
  assert.equal(res.status, 422);
  assert.match((await res.json()).message, /swear words, please/);
  assert.match(wordsProblem('uh'), /a little more/);
  assert.match(wordsProblem('see https://spam.example'), /a little more/);
  assert.equal(wordsProblem('More fog please'), null);
  assert.deepEqual(await stored(), []);
});

test('only the game may ask, and requests have a limit too', async () => {
  const { call } = setup(), body = { words: 'More fog on the bridge' }, now = 1e12;
  assert.equal((await call('/requests', { origin: 'https://evil.example', body })).status, 403);
  assert.equal((await call('/requests', { origin: null, body })).status, 403);
  assert.equal((await call('/requests', { origin: 'http://127.0.0.1:5173', body })).status, 201);
  assert.equal((await call('/requests', { origin: 'http://127.0.0.1.evil.example', body })).status, 403);
  assert.equal((await call('/requests', { method: 'OPTIONS' })).status, 204);
  assert.equal((await call('/requests', { method: 'GET' })).status, 405);
  assert.equal((await call('/admin', { body })).status, 404);
  assert.equal(await (await call('/health', { method: 'GET', origin: null })).text(), 'ok');
  assert.equal((await call('/requests', { body: { words: 7 } })).status, 400);
  assert.equal((await call('/requests', { body: { words: 'x'.repeat(LIMITS.jsonBytes) } })).status, 413);
  for (let i = 0; i < LIMITS.send.limit; i++) assert.equal((await call('/requests', { ip: '192.0.2.9', body, now })).status, 201);
  assert.equal((await call('/requests', { ip: '192.0.2.9', body, now })).status, 429);
});

test('filed requests go after 30 days, waiting ones stay', async () => {
  const { env, call, stored } = setup(), day = 86_400_000;
  await call('/requests', { body: { words: 'Kites over Crissy Field' }, now: day });
  await call('/requests', { body: { words: 'A ferry I can board' }, now: day + 1 });
  env.DB.exec("UPDATE requests SET filed_at = 86400000, issue = 5 WHERE words LIKE 'Kites%'");
  await tidy(env, 20 * day);
  assert.equal((await stored()).length, 2);
  await tidy(env, 32 * day);
  assert.deepEqual((await stored()).map((r) => r.words), ['A ferry I can board']);
  assert.deepEqual((await env.DB.prepare('SELECT * FROM windows').all()).results, []);
});

test('a title is the first thought, without the ums', () => {
  assert.equal(titleOf('Um, hey, so please add a dog to the back seat. It should bark.'), 'Add a dog to the back seat');
  assert.equal(titleOf('More fog'), 'More fog');
  assert.ok(titleOf('I would like it if ' + 'the cars were quicker and '.repeat(10)).length <= 93);
});
