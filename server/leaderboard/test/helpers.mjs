// A leaderboard on a loopback port with an in-memory SQLite store, a memory mailer and a clock the
// test moves by hand.
import http from 'node:http';
import { createApp } from '../app.mjs';
import { DEFAULT_RATES } from '../config.mjs';
import { memoryMailer } from '../mailer.mjs';
import { openD1Store } from '../store/d1.mjs';
import { openSqliteStore } from '../store/sqlite.mjs';
import { fakeD1 } from './fake-d1.mjs';

/**
 * `overrides` change the config. `parts` replace a piece of the board: { store, mailer, log } (log
 * takes the app's error lines; the default keeps them in `logged`).
 */
export async function startBoard(overrides = {}, parts = {}) {
  const clock = { t: Date.UTC(2026, 10, 30, 12) };
  // (BOARD_STORE=d1 runs every board test on the D1 store: `pnpm test:leaderboard` does both)
  const store = parts.store ?? (process.env.BOARD_STORE === 'd1' ? openD1Store(fakeD1()) : openSqliteStore(':memory:'));
  const mailer = parts.mailer ?? memoryMailer();
  const logged = [];
  const config = { secret: 'test-secret-'.padEnd(40, 'x'), origins: ['https://game.example'], publicUrl: 'http://board.test',
    clientIpHeader: null, rates: structuredClone(DEFAULT_RATES), runMaxAgeMs: 30 * 60_000, clockSlackMs: 3_000, ...overrides };
  const app = createApp({ store, mailer, config, now: () => clock.t, log: parts.log ?? ((line) => logged.push(String(line))) });
  const server = http.createServer(app.handle);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  async function req(method, path, { body, token, headers = {}, raw } = {}) {
    const h = { ...headers };
    if (body !== undefined && !raw) h['content-type'] = 'application/json';
    if (token) h.authorization = 'Bearer ' + token;
    const res = await fetch(base + path, { method, headers: h, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)), redirect: 'manual' });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, text, headers: res.headers };
  }

  return {
    base, port: server.address().port, store, mailer, clock, config, req, logged,
    advance(ms) { clock.t += ms; },
    async player() { const r = await req('POST', '/players'); return r.data; },
    close: async () => { if (!server.listening) return; server.closeAllConnections(); await new Promise((r) => server.close(r)); await store.close(); },
  };
}

/** The token in a mailed link: the last "?token=" value in the text for that path. */
export function linkToken(text, path) {
  const m = new RegExp(path.replace('/', '\\/') + '\\?token=([A-Za-z0-9_-]+)').exec(text);
  return m && m[1];
}
