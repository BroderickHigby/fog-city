// The multiplayer directory: who the players are (accounts, sessions, what they have won) and which
// open rooms have space. One per server. `kv` is where it keeps things: { get(key), put(key, value),
// delete(key) }, all async (a Map in the local server and the tests, a Durable Object's storage on
// Cloudflare).
//
// An account is made the first time a device plays: a guest, known by a secret the device keeps.
// "Sign in with Google" turns that guest into a Google account (its races go with it), and brings
// the same account back on any other device. The server keeps Google's id for the person and the
// driver name: no email address, no picture.
import { friendlyName, nameProblem } from '../leaderboard/names.mjs';
import { MP, capacity, cleanRoomCode, isOpenRoom } from '../../waterfront/multiplayer/protocol.mjs';
import { googleKeySource, randomToken, readToken, sha256, signToken, verifyGoogleIdToken } from './auth.mjs';

const SESSION_MS = 180 * 24 * 60 * 60_000;
const OPEN_ROOMS = 20;
const FRESH_MS = 90_000;
const emptyStats = () => ({ races: 0, wins: 0, podiums: 0, best: {} });

/** A Google first name as a driver name ("Zoë" -> "Zo-4821"), or a friendly one. */
function nameFrom(given) {
  const plain = String(given ?? '').normalize('NFKD').replace(/[^A-Za-z0-9]/g, '').slice(0, 14);
  const name = plain.length >= 2 ? plain + '-' + String(Math.floor(Math.random() * 10_000)).padStart(4, '0') : '';
  return name && !nameProblem(name) ? name : friendlyName();
}

export function createDirectory({ kv, now = Date.now, googleClientId = '', googleKeys = googleKeySource() }) {
  let secret = null;
  async function key() {
    if (secret) return secret;
    let kept = await kv.get('meta:key');
    if (!kept) { kept = randomToken(48); await kv.put('meta:key', kept); kept = await kv.get('meta:key') ?? kept; }
    secret = kept;
    return secret;
  }
  const mint = async (account) => signToken(await key(), { a: account.id, exp: now() + SESSION_MS });
  const profile = (account) => ({ id: account.id, name: account.name, signedIn: account.kind === 'google', stats: account.stats ?? emptyStats(), since: account.created });
  async function accountOf(token) {
    const payload = await readToken(await key(), token, now());
    return payload && typeof payload.a === 'string' ? await kv.get('acct:' + payload.a) ?? null : null;
  }
  async function guestOf(guest) {
    if (!guest || typeof guest.id !== 'string' || typeof guest.secret !== 'string' || guest.id.length > 40 || guest.secret.length > 80) return null;
    const account = await kv.get('acct:' + guest.id);
    return account && account.kind === 'guest' && account.secretHash === await sha256(guest.secret) ? account : null;
  }

  /** Open rooms the rooms have told us about: code -> { count, at }. Kept in memory: a room says it again every half minute. */
  const open = new Map();

  return {
    googleClientId,

    /**
     * Start or continue a session: { token?, guest?: { id, secret }, google?: Google's ID token }.
     * Returns { token, account, guest? } (guest: a new device's id and secret, given once), or
     * { error, message }.
     */
    async session(body = {}) {
      let account = null, guest;
      const known = await accountOf(body.token) ?? await guestOf(body.guest);
      if (body.google) {
        const who = await verifyGoogleIdToken(body.google, { clientId: googleClientId, keys: googleKeys, now: now() });
        if (!who) return { error: 'google', message: 'Google did not confirm that sign-in. Try again.' };
        const id = await kv.get('google:' + who.sub);
        account = id ? await kv.get('acct:' + id) : null;
        if (!account) {
          // (the guest this device has played as becomes the Google account: its races go with it)
          account = known?.kind === 'guest'
            ? { ...known, kind: 'google', sub: who.sub, secretHash: undefined }
            : { id: randomToken(12), name: nameFrom(who.name), kind: 'google', sub: who.sub, created: now(), stats: emptyStats() };
          await kv.put('google:' + who.sub, account.id);
        }
      } else if (known) account = known;
      else {
        const made = { id: randomToken(12), secret: randomToken(24) };
        account = { id: made.id, name: friendlyName(), kind: 'guest', secretHash: await sha256(made.secret), created: now(), stats: emptyStats() };
        guest = made;
      }
      account = { ...account, seen: now() };
      await kv.put('acct:' + account.id, account);
      return { token: await mint(account), account: profile(account), ...(guest ? { guest } : {}) };
    },

    /** Whether session(body) would continue an account this server has, so no new one is made. */
    async known(body = {}) { return Boolean(await accountOf(body.token) ?? await guestOf(body.guest)); },

    /** Who a session token is, for a room: { account, name, signedIn } or null. */
    async verify(token) {
      const account = await accountOf(token);
      return account ? { account: account.id, name: account.name, signedIn: account.kind === 'google' } : null;
    },
    async me(token) {
      const account = await accountOf(token);
      return account ? profile(account) : null;
    },
    async rename(token, name) {
      const account = await accountOf(token);
      if (!account) return { error: 'auth', message: 'Sign in again.' };
      const problem = nameProblem(name);
      if (problem) return { error: 'name', message: problem };
      const next = { ...account, name };
      await kv.put('acct:' + account.id, next);
      return { account: profile(next) };
    },
    /** "Delete my data": the account, its results and its link to Google. True when there was one. */
    async remove(token) {
      const account = await accountOf(token);
      if (!account) return false;
      await kv.delete('acct:' + account.id);
      if (account.sub) await kv.delete('google:' + account.sub);
      return true;
    },

    /** A room's finished race: { course, field, rows: [{ account, place, ms }] }. */
    async record(result) {
      if (!result || !Array.isArray(result.rows)) return;
      for (const row of result.rows.slice(0, MP.maxPlayers)) {
        if (typeof row.account !== 'string') continue;
        const account = await kv.get('acct:' + row.account);
        if (!account) continue;
        const stats = { ...emptyStats(), ...account.stats, best: { ...account.stats?.best } };
        stats.races++;
        // (a win needs someone to beat)
        if (result.field >= 2 && row.ms !== null && row.place === 1) stats.wins++;
        if (result.field >= 2 && row.ms !== null && row.place <= 3) stats.podiums++;
        if (row.ms !== null && typeof result.course === 'string' && !(stats.best[result.course] <= row.ms)) stats.best[result.course] = row.ms;
        await kv.put('acct:' + account.id, { ...account, stats, seen: now() });
      }
    },

    /** An open room says how many are in it. */
    report(code, count) {
      if (!isOpenRoom(code)) return;
      if (count > 0) open.set(code, { count, at: now() }); else open.delete(code);
    },
    /** An open room with space: the fullest one, else the first empty one. `not`: codes that were full. */
    quick(not = []) {
      const skip = new Set(not.map(cleanRoomCode));
      let best = null, empty = null;
      for (let n = 1; n <= OPEN_ROOMS; n++) {
        const code = 'OPEN' + n;
        if (skip.has(code)) continue;
        const entry = open.get(code), count = entry && now() - entry.at < FRESH_MS ? entry.count : 0;
        if (count >= capacity(code)) continue;
        if (count > 0 && (!best || count > best.count)) best = { code, count };
        if (count === 0) empty ??= { code, count };
      }
      return best ?? empty ?? { code: 'OPEN1', count: 0 };
    },
    openRooms: () => [...open].filter(([, e]) => now() - e.at < FRESH_MS).map(([code, e]) => ({ code, count: e.count })),
  };
}

/** A Map as the directory's store (the local server, the tests). */
export function memoryKv() {
  const map = new Map();
  return {
    get: async (k) => (map.has(k) ? structuredClone(map.get(k)) : undefined),
    put: async (k, v) => { map.set(k, structuredClone(v)); },
    delete: async (k) => { map.delete(k); },
    size: () => map.size,
  };
}
