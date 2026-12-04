// The phone gate: which browsers get the phone page, the address check, where the request goes,
// and that the game page's inline script and this page's tags stay in step with the modules.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PHONE_UA, emailProblem, linkServer, requestLink, wantsPhonePage, CURRENT_LINK_TEXT } from './gate.mjs';

const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1',
  iphoneInApp: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Twitter for iPhone/11.2',
  android: 'Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36',
  androidTablet: 'Mozilla/5.0 (Linux; Android 16; Pixel Tablet) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
  ipad: 'Mozilla/5.0 (iPad; CPU OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1',
  ipadDesktop: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Safari/605.1.15',
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
};

test('phones get the phone page; tablets and computers get the game', () => {
  for (const name of ['iphone', 'iphoneInApp', 'android']) assert.equal(wantsPhonePage({ userAgent: UA[name] }), true, name);
  for (const name of ['androidTablet', 'ipad', 'ipadDesktop', 'windows']) assert.equal(wantsPhonePage({ userAgent: UA[name] }), false, name);
  assert.equal(wantsPhonePage({ userAgent: UA.iphone, search: '?phone=0' }), false);
  assert.equal(wantsPhonePage({ userAgent: UA.windows, search: '?view=marina&phone=1' }), true);
});

test('the game page sends phones away with the same test, before its own code', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const inline = /<script>\s*\/\/ phone-gate([\s\S]*?)<\/script>/.exec(html);
  assert.ok(inline, 'index.html has the inline phone gate');
  assert.ok(inline[1].includes(PHONE_UA.toString()), 'the same phone test as gate.mjs');
  assert.ok(html.indexOf(inline[0]) < html.indexOf('<link rel="stylesheet"'), 'before the stylesheet and the modules');
  // (the script itself, run against a few browsers)
  const run = (userAgent, search) => {
    let went = null;
    new Function('navigator', 'location', inline[1])({ userAgent }, { search, replace(to) { went = to; } });
    return went;
  };
  assert.equal(run(UA.iphone, ''), './phone/');
  assert.equal(run(UA.android, '?view=marina'), './phone/?view=marina');
  assert.equal(run(UA.iphone, '?phone=0'), null);
  assert.equal(run(UA.ipad, ''), null);
  assert.equal(run(UA.windows, ''), null);
  assert.equal(run(UA.windows, '?phone=1'), './phone/?phone=1');
});

test('the phone page names the same board and analytics project as the game page', () => {
  const game = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const phone = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
  for (const name of ['fog-city-board', 'fog-city-analytics']) {
    const tag = new RegExp(`<meta name="${name}" (content="[^"]*"[^>]*)>`);
    assert.ok(tag.exec(game)[1]);
    assert.equal(tag.exec(phone)?.[1], tag.exec(game)[1], name);
  }
});

test('the address check', () => {
  for (const good of ['a@b.co', ' rider@example.com ', 'first.last+tag@mail.example.org']) assert.equal(emailProblem(good), null, good);
  for (const bad of ['', '   ', 'rider', 'rider@', 'rider@example', 'a b@example.com', 'x'.repeat(65) + '@example.com', null]) assert.ok(emailProblem(bad), String(bad));
});

test('a hosted page uses the board it names; a local page only a local board', () => {
  const meta = 'https://board.example';
  assert.equal(linkServer('', meta, 'fogcity.fun'), 'https://board.example');
  assert.equal(linkServer('?boardUrl=http://127.0.0.1:9999', meta, 'fogcity.fun'), 'https://board.example');
  assert.equal(linkServer('', meta, 'localhost'), 'http://127.0.0.1:8788');
  assert.equal(linkServer('?boardUrl=http://127.0.0.1:9999', meta, '127.0.0.1'), 'http://127.0.0.1:9999');
  assert.equal(linkServer('?boardUrl=https://evil.example', meta, '127.0.0.1'), 'http://127.0.0.1:8788');
});

test('a request sends the address, the text version and the tick, and never throws', async () => {
  const calls = [];
  const fetch = (status) => async (url, init) => { calls.push([url, init]); if (status === 0) throw Error('down'); return { status, json: async () => ({ accepted: true, mailing: false }) }; };
  assert.deepEqual(await requestLink({ base: 'https://b.example', email: ' rider@example.com ', notify: true, fetch: fetch(202) }), { ok: true, mailing: false });
  assert.equal(calls[0][0], 'https://b.example/desktop-link');
  assert.deepEqual(JSON.parse(calls[0][1].body), { email: 'rider@example.com', consentVersion: CURRENT_LINK_TEXT, notify: true });
  assert.equal((await requestLink({ base: 'https://b.example', email: 'nope', fetch: fetch(202) })).reason, 'bad_email');
  assert.equal(calls.length, 1, 'a bad address is not sent');
  assert.equal((await requestLink({ base: 'https://b.example', email: 'a@b.co', fetch: fetch(422) })).reason, 'bad_email');
  assert.equal((await requestLink({ base: 'https://b.example', email: 'a@b.co', fetch: fetch(429) })).reason, 'rate_limited');
  assert.equal((await requestLink({ base: 'https://b.example', email: 'a@b.co', fetch: fetch(500) })).reason, 'server');
  assert.equal((await requestLink({ base: 'https://b.example', email: 'a@b.co', fetch: fetch(0) })).reason, 'offline');
});
