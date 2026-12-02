// Configuration from the environment. Every value has a safe local default; nothing here is a secret
// that ships in the repo. See README.md for the table.
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const DEFAULT_RATES = Object.freeze({
  ip: { limit: 120, windowMs: 60_000 },          // any request, per client IP
  player: { limit: 60, windowMs: 60_000 },       // any signed-in request, per player
  create: { limit: 10, windowMs: 60 * 60_000 },  // new players, per IP
  email: { limit: 5, windowMs: 60 * 60_000 },    // email sign-ups, per player
  emailLink: { limit: 20, windowMs: 60 * 60_000 }, // confirm and unsubscribe links, per IP
  dailyRun: { limit: 60, windowMs: 10 * 60_000 }, // daily shift starts, per player
});

export function readConfig(env = process.env, warn = console.warn) {
  let secret = env.LEADERBOARD_SECRET ?? '';
  if (secret.length < 32) {
    if (env.NODE_ENV === 'production') throw Error('LEADERBOARD_SECRET must be set (32+ characters) in production.');
    if (secret) warn('LEADERBOARD_SECRET is shorter than 32 characters; using a random one for this run.');
    secret = randomBytes(32).toString('hex');
  }
  const port = Number(env.PORT ?? 8788);
  const host = env.HOST ?? '127.0.0.1';
  return {
    port, host, secret,
    dbFile: env.LEADERBOARD_DB ?? fileURLToPath(new URL('./data/leaderboard.sqlite', import.meta.url)),
    origins: (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    publicUrl: (env.LEADERBOARD_PUBLIC_URL ?? `http://${host}:${port}`).replace(/\/$/, ''),
    clientIpHeader: env.CLIENT_IP_HEADER?.toLowerCase() || null,
    rates: DEFAULT_RATES,
    runMaxAgeMs: 30 * 60_000,
    clockSlackMs: 3_000,
  };
}
