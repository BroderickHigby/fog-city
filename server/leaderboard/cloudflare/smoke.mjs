// A short check of a running board: `node server/leaderboard/cloudflare/smoke.mjs <board URL> [page origin]`.
// It makes one player, starts a race, reads the lists and deletes the player again, so it leaves
// no data behind. With a page origin it also checks that the board answers that page.
const [base, origin] = [String(process.argv[2] ?? '').replace(/\/$/, ''), process.argv[3]];
if (!/^https?:\/\//.test(base)) { console.error('Give the board URL.'); process.exit(2); }

async function call(method, path, { body, token } = {}) {
  const headers = {};
  if (origin) headers.origin = origin;
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = 'Bearer ' + token;
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  let data = null;
  try { data = await res.json(); } catch { /* no JSON body */ }
  return { status: res.status, data, headers: res.headers };
}

function expect(what, got, want) {
  if (JSON.stringify(got) !== JSON.stringify(want)) { console.error(`FAIL ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); process.exitCode = 1; }
  else console.log('ok   ' + what);
}

expect('health', (await call('GET', '/health')).data, { ok: true });
// (a bad address, so the check stores nothing and mails nobody)
expect('desktop link refuses a bad address', (await call('POST', '/desktop-link', { body: { email: 'nope', consentVersion: '2026-12-04' } })).data?.error, 'bad_email');
const made = await call('POST', '/players');
expect('new player', made.status, 201);
if (origin) expect('the page may read the answer', made.headers.get('access-control-allow-origin'), origin);
const token = made.data?.token;
try {
  expect('profile', (await call('GET', '/players/me', { token })).data?.name, made.data?.name);
  const run = await call('POST', '/runs', { token, body: { courseId: 'wharf' } });
  expect('race start', [run.status, typeof run.data?.runToken], [201, 'string']);
  const early = await call('POST', '/runs/finish', { token, body: { runToken: run.data?.runToken, courseId: 'wharf', timeMs: 40_000 } });
  expect('a time longer than the race took is refused', [early.status, early.data?.error], [422, 'too_fast']);
  const top = await call('GET', '/courses/wharf/top');
  expect('top list', [top.status, Array.isArray(top.data?.entries)], [200, true]);
  expect('daily', (await call('GET', '/daily')).status, 200);
  expect('my place', (await call('GET', '/courses/wharf/me', { token })).data?.rank, null);
} finally {
  expect('delete', (await call('DELETE', '/players/me', { token })).data, { deleted: true });
}
expect('deleted player is unknown', (await call('GET', '/players/me', { token })).status, 401);
