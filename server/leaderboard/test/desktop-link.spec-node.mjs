// The phone page's "email me the link": the address is stored, the mail carries the game link and a
// working remove-me link, the limits hold, and with no mail service the mail waits for the chore.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createApp } from '../app.mjs';
import { CURRENT_DESKTOP_LINK, DESKTOP_LINK_TEXTS } from '../consent.mjs';
import { cloudflareMailer, memoryMailer, parseFrom, resendMailer } from '../mailer.mjs';
import { mailerOf } from '../cloudflare/worker.mjs';
import { linkToken, startBoard } from './helpers.mjs';

const ask = (b, email, more = {}, headers = {}) => b.req('POST', '/desktop-link', { body: { email, consentVersion: CURRENT_DESKTOP_LINK, ...more }, headers });
const DAY = 24 * 60 * 60_000;

test('a request stores the address and mails the game link with a remove-me link', async () => {
  const b = await startBoard();
  try {
    const r = await ask(b, ' Rider@Example.COM ', { notify: true }, { origin: 'https://game.example' });
    assert.equal(r.status, 202);
    assert.deepEqual(r.data, { accepted: true, mailing: true });
    assert.equal(r.headers.get('access-control-allow-origin'), 'https://game.example');
    assert.equal(b.mailer.sent.length, 1);
    const mail = b.mailer.sent[0];
    assert.equal(mail.to, 'Rider@example.com');
    assert.match(mail.text, /https:\/\/fogcity\.fun\/\?utm_source=desktop-link/);
    assert.match(mail.text, /when Fog City comes to phones/);
    assert.equal(mail.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
    assert.deepEqual(await b.store.pendingDesktopLinks(10, 5), []);

    // (the remove-me link deletes the row: a later prune finds nothing, and a second request starts fresh)
    const token = linkToken(mail.text, '/email/unsubscribe');
    assert.equal((await b.req('POST', '/email/unsubscribe?token=' + token, { raw: 'List-Unsubscribe=One-Click', headers: { 'content-type': 'application/x-www-form-urlencoded' } })).status, 200);
    assert.equal(await b.store.unsubscribe('nope'), false);
    b.advance(40 * DAY);
    assert.equal(await b.store.pruneDesktopLinks(b.clock.t), 0);
  } finally { await b.close(); }
});

test('bad requests are refused and nothing is stored or sent', async () => {
  const b = await startBoard();
  try {
    for (const email of ['', 'nope', 'a@b', 'a b@c.de', 'x'.repeat(250) + '@example.com', 42, null])
      assert.equal((await ask(b, email)).data.error, 'bad_email', String(email));
    assert.equal((await b.req('POST', '/desktop-link', { body: { email: 'a@example.com', consentVersion: 'old' } })).data.error, 'bad_consent');
    assert.equal((await b.req('POST', '/desktop-link', { body: { email: 'a@example.com' } })).data.error, 'bad_consent');
    assert.equal((await ask(b, 'a@example.com', {}, { origin: 'https://evil.example' })).status, 403);
    assert.equal(b.mailer.sent.length, 0);
    assert.deepEqual(await b.store.pendingDesktopLinks(10, 5), []);
  } finally { await b.close(); }
});

test('one address gets three mails a day, and the answer stays the same', async () => {
  const b = await startBoard();
  try {
    for (let i = 0; i < 5; i++) assert.equal((await ask(b, i % 2 ? 'RIDER@example.com' : 'rider@example.com')).status, 202);
    assert.equal(b.mailer.sent.length, 3);
    b.advance(DAY + 1);
    assert.equal((await ask(b, 'rider@example.com')).status, 202);
    assert.equal(b.mailer.sent.length, 4);
  } finally { await b.close(); }
});

test('one client address gets twenty requests an hour', async () => {
  const b = await startBoard();
  try {
    for (let i = 0; i < 20; i++) assert.equal((await ask(b, `r${i}@example.com`)).status, 202);
    const over = await ask(b, 'late@example.com');
    assert.equal(over.status, 429);
    assert.ok(Number(over.headers.get('retry-after')) > 0);
    assert.equal(b.mailer.sent.length, 20);
  } finally { await b.close(); }
});

test('with no mail service the request is kept, and the chore mails it later', async () => {
  const b = await startBoard({}, { mailer: null });
  try {
    // (startBoard makes a memory mailer for a null one, so this board is built by hand on its store)
    const off = createApp({ store: b.store, mailer: null, config: b.config, now: () => b.clock.t, log: () => {} });
    const res = await new Promise((resolve) => {
      const body = Buffer.from(JSON.stringify({ email: 'wait@example.com', consentVersion: CURRENT_DESKTOP_LINK }));
      const req = { method: 'POST', url: '/desktop-link', headers: { 'content-type': 'application/json' }, socket: { remoteAddress: '10.0.0.1' },
        async *[Symbol.asyncIterator]() { yield body; } };
      const out = { headersSent: false, setHeader() {}, writeHead(status) { out.status = status; out.headersSent = true; return out; }, end(text) { resolve({ status: out.status, text }); } };
      off.handle(req, out);
    });
    assert.equal(res.status, 202);
    assert.deepEqual(JSON.parse(res.text), { accepted: true, mailing: false });
    assert.deepEqual(await off.desktopLinkChores(), { sent: 0, pruned: 0 });
    assert.equal((await b.store.pendingDesktopLinks(10, 5)).length, 1);

    const mailer = memoryMailer();
    const on = createApp({ store: b.store, mailer, config: b.config, now: () => b.clock.t, log: () => {} });
    assert.deepEqual(await on.desktopLinkChores(), { sent: 1, pruned: 0 });
    assert.equal(mailer.sent[0].to, 'wait@example.com');
    assert.match(mailer.sent[0].text, /We will not email you again/);
    assert.deepEqual(await on.desktopLinkChores(), { sent: 0, pruned: 0 });
    // (30 days after the mail the address is deleted, because it did not ask for launch news)
    b.advance(31 * DAY);
    assert.deepEqual(await on.desktopLinkChores(), { sent: 0, pruned: 1 });
  } finally { await b.close(); }
});

test('a failed send is retried by the chore, five times at most, and no log line holds the address', async () => {
  const lines = [];
  let fail = true;
  const sent = [];
  const mailer = { async send(m) { if (fail) throw Error('refused rider@example.com'); sent.push(m); } };
  const b = await startBoard({}, { mailer, log: (line) => lines.push(line) });
  try {
    assert.equal((await ask(b, 'rider@example.com', { notify: true })).status, 202);
    const app = createApp({ store: b.store, mailer, config: b.config, now: () => b.clock.t, log: (line) => lines.push(line) });
    for (let i = 0; i < 6; i++) await app.desktopLinkChores();
    assert.deepEqual(await b.store.pendingDesktopLinks(10, 5), []); // (given up: 1 try at the request and 4 by the chore)
    assert.equal(lines.length, 5);
    assert.ok(lines.every((line) => !line.includes('rider@')));
    fail = false;
    // (a new request starts the count again, and an address that asked for launch news is never pruned)
    assert.equal((await ask(b, 'rider@example.com', { notify: true })).status, 202);
    assert.equal(sent.length, 1);
    b.advance(400 * DAY);
    assert.deepEqual(await app.desktopLinkChores(), { sent: 0, pruned: 0 });
  } finally { await b.close(); }
});

test('the mail adapters send what the provider expects and hide the recipient in errors', async () => {
  assert.deepEqual(parseFrom('Fog City <hello@fogcity.fun>'), { email: 'hello@fogcity.fun', name: 'Fog City' });
  assert.deepEqual(parseFrom('hello@fogcity.fun'), { email: 'hello@fogcity.fun', name: '' });

  const calls = [];
  const resend = resendMailer({ apiKey: 're_key', from: 'Fog City <hello@fogcity.fun>', fetch: async (url, init) => { calls.push([url, init]); return { ok: calls.length === 1, status: 422 }; } });
  await resend.send({ to: 'a@example.com', subject: 'S', text: 'T', headers: { 'List-Unsubscribe': '<https://x.test/u>' } });
  assert.equal(calls[0][0], 'https://api.resend.com/emails');
  assert.equal(calls[0][1].headers.authorization, 'Bearer re_key');
  assert.deepEqual(JSON.parse(calls[0][1].body), { from: 'Fog City <hello@fogcity.fun>', to: ['a@example.com'], subject: 'S', text: 'T', headers: { 'List-Unsubscribe': '<https://x.test/u>' } });
  await assert.rejects(resend.send({ to: 'a@example.com', subject: 'S', text: 'T' }), (e) => /HTTP 422/.test(e.message) && !/a@example|re_key/.test(e.message));

  const bound = [];
  const binding = { async send(m) { if (m.to === 'bad@example.com') throw Object.assign(Error('no bad@example.com'), { code: 'E_RECIPIENT_SUPPRESSED' }); bound.push(m); } };
  const cf = cloudflareMailer({ binding, from: 'Fog City <hello@fogcity.fun>' });
  await cf.send({ to: 'a@example.com', subject: 'S', text: 'T' });
  assert.deepEqual(bound[0], { to: 'a@example.com', from: { email: 'hello@fogcity.fun', name: 'Fog City' }, subject: 'S', text: 'T', headers: {} });
  await assert.rejects(cf.send({ to: 'bad@example.com', subject: 'S', text: 'T' }), (e) => /E_RECIPIENT_SUPPRESSED/.test(e.message) && !/bad@/.test(e.message));

  assert.equal(mailerOf({}), null);
  assert.equal(typeof mailerOf({ RESEND_API_KEY: 're_x' }).send, 'function');
  assert.equal(typeof mailerOf({ EMAIL: binding }).send, 'function');
});

test('the phone page shows the consent line the server stores a version of', () => {
  const client = readFileSync(new URL('../../../waterfront/phone/gate.mjs', import.meta.url), 'utf8');
  const texts = DESKTOP_LINK_TEXTS[CURRENT_DESKTOP_LINK];
  assert.ok(client.includes(`'${CURRENT_DESKTOP_LINK}'`));
  assert.ok(client.includes(texts.line) && client.includes(texts.notify));
});
