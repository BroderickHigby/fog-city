// node --test server/leaderboard/test/
// The provider mail adapters (mailer-resend.mjs, mailer-ses.mjs) against a fake fetch. No real
// request leaves the machine: every adapter here is given a fake fetch, the board listens on a
// loopback port, and every key below is made up.
import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { inspect } from 'node:util';
import { createApp } from '../app.mjs';
import { DEFAULT_RATES } from '../config.mjs';
import { CONSENT_TEXTS, CURRENT_CONSENT } from '../consent.mjs';
import { mailerFromEnv } from '../mailer-env.mjs';
import { RESEND_URL, resendMailer } from '../mailer-resend.mjs';
import { amzDate, sesMailer, signV4 } from '../mailer-ses.mjs';
import { MailError } from '../mailer-shared.mjs';
import { openSqliteStore } from '../store/sqlite.mjs';

const RESEND_KEY = 'made-up-resend-key-for-tests-0123456789';
const SES_KEY = { accessKeyId: 'NOTAREALKEYID0000001', secretAccessKey: 'not-a-real-secret-made-up-for-a-test', sessionToken: 'not-a-real-session-token' };
const FROM = 'Fog City <updates@mail.example.test>';
const WHEN = Date.UTC(2026, 11, 1, 9, 30, 0);
const MESSAGE = Object.freeze({
  to: 'player@example.test', subject: 'Confirm Fog City update emails', text: 'héllo\n',
  headers: { 'List-Unsubscribe': '<https://board.example.test/email/unsubscribe?token=abc>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
});

/** A fetch that records each call and answers with what `answer` gives (or throws what it throws). */
function fakeFetch(answer = () => ({ status: 200, json: { id: 'mail-1', MessageId: 'mail-1' } })) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method, headers: { ...init.headers }, body: init.body, redirect: init.redirect, signal: init.signal });
    const out = await answer({ url, init, n: calls.length });
    return { status: out.status, headers: new Headers(out.headers ?? {}), text: async () => out.text ?? JSON.stringify(out.json ?? {}) };
  };
  return { fetch, calls };
}

const ADAPTERS = [
  { name: 'resend', key: RESEND_KEY, secrets: [RESEND_KEY],
    make: (fetch, extra = {}) => resendMailer({ key: RESEND_KEY, fetch, from: FROM, ...extra }),
    headersOf: (call) => JSON.parse(call.body).headers },
  { name: 'ses', key: SES_KEY, secrets: Object.values(SES_KEY),
    make: (fetch, extra = {}) => sesMailer({ key: SES_KEY, fetch, from: FROM, now: () => WHEN, ...extra }),
    headersOf: (call) => Object.fromEntries(JSON.parse(call.body).Content.Simple.Headers.map((h) => [h.Name, h.Value])) },
];

/** A board on a loopback port with the given mailer. */
async function startBoard(t, mailer) {
  const store = openSqliteStore(':memory:');
  const config = { secret: 'test-secret-'.padEnd(40, 'x'), origins: [], publicUrl: 'https://board.example.test',
    clientIpHeader: null, rates: structuredClone(DEFAULT_RATES), runMaxAgeMs: 30 * 60_000, clockSlackMs: 3_000 };
  const server = http.createServer(createApp({ store, mailer, config }).handle);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); await store.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  // (the board is reached with the real fetch on loopback; the adapters only ever get a fake)
  async function req(method, path, { body, token, form } = {}) {
    const headers = {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (form !== undefined) headers['content-type'] = 'application/x-www-form-urlencoded';
    if (token) headers.authorization = 'Bearer ' + token;
    const res = await fetch(base + path, { method, headers, body: form ?? (body === undefined ? undefined : JSON.stringify(body)) });
    const text = await res.text();
    try { return { status: res.status, data: JSON.parse(text) }; } catch { return { status: res.status, data: text }; }
  }
  const signUp = (token, email) => req('PUT', '/players/me/email',
    { token, body: { email, consent: true, consentVersion: CURRENT_CONSENT, consentText: CONSENT_TEXTS[CURRENT_CONSENT] } });
  return { req, signUp, store, player: async () => (await req('POST', '/players')).data };
}

/** Everything written to the console while `run` runs, rendered as deeply as the console could show it. */
async function captureConsole(t, run) {
  const methods = ['log', 'info', 'warn', 'error', 'debug', 'trace'];
  const mocks = methods.map((m) => t.mock.method(console, m, () => {}));
  try { await run(); } finally { /* restored below, after reading the calls */ }
  const args = mocks.flatMap((m) => m.mock.calls.flatMap((c) => c.arguments));
  for (const m of mocks) m.mock.restore();
  const text = args.map((a) => [inspect(a, { depth: 20, showHidden: true, getters: true }), String(a?.stack ?? ''), String(a?.message ?? '')].join('\n')).join('\n');
  return { args, text };
}

function assertNoSecret(text, secrets, what) {
  for (const secret of secrets) assert.ok(!text.includes(secret), `${what} holds a key`);
}

test('resend: one POST to the Resend API with the key as a bearer token and the message as JSON', async () => {
  const { fetch, calls } = fakeFetch();
  const out = await resendMailer({ key: RESEND_KEY, fetch, from: FROM }).send(MESSAGE);
  assert.deepEqual(out, { id: 'mail-1' });
  assert.equal(calls.length, 1);
  const [call] = calls;
  assert.equal(call.url, RESEND_URL);
  assert.equal(call.url, 'https://api.resend.com/emails');
  assert.equal(call.method, 'POST');
  assert.equal(call.redirect, 'error');
  assert.ok(call.signal instanceof AbortSignal);
  assert.equal(call.headers.authorization, 'Bearer ' + RESEND_KEY);
  assert.equal(call.headers['content-type'], 'application/json');
  assert.deepEqual(JSON.parse(call.body), { from: FROM, to: ['player@example.test'], subject: MESSAGE.subject, text: MESSAGE.text, headers: MESSAGE.headers });
});

test('ses: one signed POST to the SES v2 endpoint with the headers in the message', async () => {
  const { fetch, calls } = fakeFetch();
  const out = await sesMailer({ key: SES_KEY, fetch, from: FROM, now: () => WHEN }).send(MESSAGE);
  assert.deepEqual(out, { id: 'mail-1' });
  assert.equal(calls.length, 1);
  const [call] = calls;
  assert.equal(call.url, 'https://email.us-west-2.amazonaws.com/v2/email/outbound-emails');
  assert.equal(call.method, 'POST');
  assert.equal(call.redirect, 'error');
  assert.deepEqual(Object.keys(call.headers).sort(), ['authorization', 'content-type', 'x-amz-date', 'x-amz-security-token']);
  assert.equal(call.headers['x-amz-date'], '20261201T093000Z');
  assert.equal(call.headers['x-amz-security-token'], SES_KEY.sessionToken);
  // The secret access key signs the request and is never sent.
  assert.ok(!JSON.stringify(call).includes(SES_KEY.secretAccessKey));
  // This signature was compared with botocore's (SigV4Auth) for the same request, 2026-12-01.
  assert.equal(call.headers.authorization, 'AWS4-HMAC-SHA256 Credential=NOTAREALKEYID0000001/20261201/us-west-2/ses/aws4_request, '
    + 'SignedHeaders=content-type;host;x-amz-date;x-amz-security-token, Signature=6bb0ba507a3a7d9ea3db0a18fc12d583b3bf6216d0fbae18e8127c3519752e58');
  assert.deepEqual(JSON.parse(call.body), {
    FromEmailAddress: FROM,
    Destination: { ToAddresses: ['player@example.test'] },
    Content: { Simple: {
      Subject: { Data: MESSAGE.subject, Charset: 'UTF-8' },
      Body: { Text: { Data: MESSAGE.text, Charset: 'UTF-8' } },
      Headers: [{ Name: 'List-Unsubscribe', Value: MESSAGE.headers['List-Unsubscribe'] }, { Name: 'List-Unsubscribe-Post', Value: 'List-Unsubscribe=One-Click' }],
    } },
  });
});

test('ses: the key may be one "<id>:<secret>" string, and the region picks the endpoint', async () => {
  const { fetch, calls } = fakeFetch();
  await sesMailer({ key: 'NOTAREALKEYID0000001:not-a-real-secret/with:colon', fetch, from: FROM, region: 'eu-west-1', now: () => WHEN }).send(MESSAGE);
  assert.equal(calls[0].url, 'https://email.eu-west-1.amazonaws.com/v2/email/outbound-emails');
  assert.match(calls[0].headers.authorization, /^AWS4-HMAC-SHA256 Credential=NOTAREALKEYID0000001\/20261201\/eu-west-1\/ses\/aws4_request, SignedHeaders=content-type;host;x-amz-date, Signature=[0-9a-f]{64}$/);
  assert.ok(!('x-amz-security-token' in calls[0].headers));
});

test('Signature Version 4 gives the signature in the example AWS publishes', () => {
  // The values of the worked example in the AWS Signature Version 4 documentation (a GET to IAM
  // ListUsers on 2015-08-30). They are public documentation values, not a credential.
  const signed = signV4({
    method: 'GET', path: '/', query: 'Action=ListUsers&Version=2010-05-08',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8', Host: 'iam.amazonaws.com', 'X-Amz-Date': '20150830T123600Z' },
    body: '', region: 'us-east-1', service: 'iam', accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY',
  });
  assert.equal(signed.signature, '5d672d79c15b13162d9279b0855cfba6789a8edb4c82c400e06b5924a6f2b5d7');
  assert.equal(signed.authorization, 'AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/iam/aws4_request, '
    + 'SignedHeaders=content-type;host;x-amz-date, Signature=5d672d79c15b13162d9279b0855cfba6789a8edb4c82c400e06b5924a6f2b5d7');
  assert.equal(amzDate(Date.UTC(2015, 7, 30, 12, 36, 0)), '20150830T123600Z');
});

for (const adapter of ADAPTERS) {
  test(`${adapter.name}: the List-Unsubscribe and List-Unsubscribe-Post headers are sent, for the mail the board writes`, async (t) => {
    const { fetch, calls } = fakeFetch();
    const board = await startBoard(t, adapter.make(fetch));
    const player = await board.player();
    const signedUp = await board.signUp(player.token, 'Player@Example.TEST');
    assert.equal(signedUp.status, 202);
    assert.equal(calls.length, 1);
    const headers = adapter.headersOf(calls[0]);
    assert.deepEqual(Object.keys(headers), ['List-Unsubscribe', 'List-Unsubscribe-Post']);
    assert.match(headers['List-Unsubscribe'], /^<https:\/\/board\.example\.test\/email\/unsubscribe\?token=[A-Za-z0-9_-]+>$/);
    assert.equal(headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
    // The header's link is the one-click link: a POST to it removes the address.
    const path = new URL(headers['List-Unsubscribe'].slice(1, -1)).pathname + new URL(headers['List-Unsubscribe'].slice(1, -1)).search;
    assert.equal((await board.req('POST', path, { form: 'List-Unsubscribe=One-Click' })).status, 200);
    assert.equal(await board.store.getEmail(player.id), null);
  });

  const failures = {
    'the request does not get through': () => { throw Object.assign(new TypeError('fetch failed with ' + JSON.stringify(adapter.key)), { cause: { code: 'ECONNREFUSED', key: adapter.key } }); },
    'the provider answers 500 and repeats the key': () => ({ status: 500, json: { name: 'internal_server_error', message: 'failed for ' + JSON.stringify(adapter.key) + ' player@example.test' } }),
    'the provider answers 401 with a page': () => ({ status: 401, headers: { 'x-amzn-errortype': 'UnrecognizedClientException:http://internal/' }, text: '<html>denied ' + JSON.stringify(adapter.key) + '</html>' }),
    'the provider never answers': ({ init }) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason))),
  };

  for (const [why, answer] of Object.entries(failures)) {
    test(`${adapter.name}: a failure does not crash the server, and nothing private is logged (${why})`, async (t) => {
      let failing = true;
      const { fetch, calls } = fakeFetch((call) => (failing ? answer(call) : { status: 200, json: { id: 'ok', MessageId: 'ok' } }));
      const board = await startBoard(t, adapter.make(fetch, { timeoutMs: 40 }));
      const player = await board.player();

      let answerToPlayer;
      const logged = await captureConsole(t, async () => { answerToPlayer = await board.signUp(player.token, 'player@example.test'); });

      // The player gets a plain server error, not a hung request and not the provider's words.
      assert.deepEqual(answerToPlayer, { status: 500, data: { error: 'server', message: 'Server error.' } });
      assert.equal(calls.length, 1);
      // The server logged the failure once, as a MailError that names the provider only.
      const errors = logged.args.filter((a) => a instanceof MailError);
      assert.equal(errors.length, 1, logged.text);
      assert.match(errors[0].message, new RegExp('^' + (adapter.name === 'ses' ? 'SES' : 'Resend') + ' did not take the mail: '));
      assertNoSecret(logged.text, adapter.secrets, 'the log');
      assert.ok(!logged.text.includes('player@example.test'), 'the log holds the address');
      assert.ok(!/token=/.test(logged.text), 'the log holds a mailed link');
      // (the request itself carried the key, so the check above is not empty)
      assert.ok(adapter.secrets.slice(0, 1).every((s) => JSON.stringify(calls[0].headers).includes(s)));

      // The server is still up and works again once the provider does.
      assert.deepEqual(await board.req('GET', '/health'), { status: 200, data: { ok: true } });
      failing = false;
      assert.equal((await board.signUp(player.token, 'player@example.test')).status, 202);
      assert.equal(calls.length, 2);
    });
  }

  test(`${adapter.name}: a failed send rejects with a MailError that is safe to print`, async () => {
    const cases = [
      [() => ({ status: 422, json: { name: 'validation_error', message: 'to: player@example.test' }, headers: { 'x-amzn-errortype': 'MessageRejected' } }), { status: 422, code: adapter.name === 'ses' ? 'MessageRejected' : 'validation_error' }],
      [() => ({ status: 429, json: { name: adapter.secrets[0] }, headers: { 'x-amzn-errortype': adapter.secrets[0] } }), { status: 429, code: null }],
      [() => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }); }, { status: null, code: 'network' }],
    ];
    for (const [answer, want] of cases) {
      const { fetch } = fakeFetch(answer);
      const error = await adapter.make(fetch).send(MESSAGE).then(() => null, (e) => e);
      assert.ok(error instanceof MailError);
      assert.equal(error.status, want.status);
      assert.equal(error.code, want.code);
      const shown = inspect(error, { depth: 20, showHidden: true }) + error.stack;
      assertNoSecret(shown, adapter.secrets, 'the error');
      assert.ok(!shown.includes('player@example.test'));
      assert.equal(error.cause, undefined);
    }
  });

  test(`${adapter.name}: a message that could smuggle a header or a second recipient is refused before any request`, async () => {
    const { fetch, calls } = fakeFetch();
    const mailer = adapter.make(fetch);
    const bad = [
      { ...MESSAGE, to: 'a@example.test, b@example.test' },
      { ...MESSAGE, to: 'a@example.test\r\nBcc: b@example.test' },
      { ...MESSAGE, subject: 'Hello\r\nBcc: b@example.test' },
      { ...MESSAGE, headers: { 'List-Unsubscribe': '<https://x.example.test>\r\nBcc: b@example.test' } },
      { ...MESSAGE, headers: { 'Bad Name:': 'x' } },
      { ...MESSAGE, text: '' },
    ];
    for (const message of bad) {
      const error = await mailer.send(message).then(() => null, (e) => e);
      assert.ok(error instanceof MailError, JSON.stringify(message));
      assert.equal(error.code, 'bad_message');
      assert.ok(!error.message.includes('example.test'));
    }
    assert.equal(calls.length, 0);
  });

  test(`${adapter.name}: the key lives in a closure and a wrong set-up fails without repeating it`, () => {
    const mailer = adapter.make(fakeFetch().fetch);
    assert.deepEqual(Object.keys(mailer), ['send']);
    assertNoSecret(inspect(mailer, { depth: 20, showHidden: true }) + JSON.stringify(mailer) + String(mailer.send), adapter.secrets, 'the mailer object');
    const build = adapter.name === 'ses' ? sesMailer : resendMailer;
    for (const options of [{ key: adapter.key, from: FROM }, { key: adapter.key, fetch: () => {}, from: 'not an address' }, { key: adapter.key, fetch: () => {} }]) {
      assert.throws(() => build(options), (error) => { assertNoSecret(String(error.stack), adapter.secrets, 'the set-up error'); return true; });
    }
    for (const key of [undefined, '', 'short', 'has space in it', { accessKeyId: 'x' }])
      assert.throws(() => build({ key, fetch: () => {}, from: FROM }), /key is missing or malformed/);
  });
}

test('the environment picks the mailer: the console by default, never the console in production', async () => {
  const { fetch, calls } = fakeFetch();
  assert.equal(mailerFromEnv({}, { fetch }).label, 'mail goes to this console');
  assert.equal(mailerFromEnv({ MAIL_SENDER: 'console' }, { fetch }).label, 'mail goes to this console');
  assert.throws(() => mailerFromEnv({ NODE_ENV: 'production' }, { fetch }), /MAIL_SENDER must be "resend" or "ses" in production/);
  assert.throws(() => mailerFromEnv({ NODE_ENV: 'production', MAIL_SENDER: 'console' }, { fetch }), /in production/);
  assert.throws(() => mailerFromEnv({ MAIL_SENDER: 'pigeon' }, { fetch }), /MAIL_SENDER must be/);
  assert.throws(() => mailerFromEnv({ MAIL_SENDER: 'resend', MAIL_FROM: FROM }, { fetch }), /MAIL_KEY must be set/);
  assert.throws(() => mailerFromEnv({ MAIL_SENDER: 'ses', MAIL_KEY: 'NOTAREALKEYID0000001:not-a-real-secret' }, { fetch }), /MAIL_FROM must be set/);

  const resend = mailerFromEnv({ NODE_ENV: 'production', MAIL_SENDER: 'Resend', MAIL_KEY: RESEND_KEY, MAIL_FROM: FROM }, { fetch });
  assert.equal(resend.label, 'mail goes out through Resend');
  await resend.mailer.send(MESSAGE);
  assert.equal(calls.at(-1).url, RESEND_URL);

  const ses = mailerFromEnv({ NODE_ENV: 'production', MAIL_SENDER: 'ses', MAIL_KEY: 'NOTAREALKEYID0000001:not-a-real-secret', MAIL_FROM: FROM, MAIL_REGION: 'us-east-1' }, { fetch });
  assert.equal(ses.label, 'mail goes out through SES');
  await ses.mailer.send(MESSAGE);
  assert.equal(calls.at(-1).url, 'https://email.us-east-1.amazonaws.com/v2/email/outbound-emails');
  assert.equal(calls.length, 2);
});
