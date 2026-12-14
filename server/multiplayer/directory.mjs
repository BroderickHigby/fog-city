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
import { MP, REPORT_WHY, capacity, cleanRoomCode, isOpenRoom } from '../../waterfront/multiplayer/protocol.mjs';
import { googleKeySource, randomToken, readToken, sha256, signToken, verifyGoogleIdToken } from './auth.mjs';

const SESSION_MS = 180 * 24 * 60 * 60_000;
const OPEN_ROOMS = 20;
const FRESH_MS = 90_000;
const emptyStats = () => ({ races: 0, wins: 0, podiums: 0, best: {} });

// Reports (the Report button beside another driver's name). A name that this many different drivers
// report as offensive goes back to a friendly one at once; after this many such resets the account
// keeps its friendly name (the owner can unlock it). Only reporters whose accounts are a day old count
// toward a reset, so new accounts made to gang up on a name do nothing until the owner looks. Every
// report is kept for the owner to review (GET /mp/admin/reports).
export const REPORTS = Object.freeze({
  toReset: 3,
  resetsToLock: 3,
  /** How old a reporter's account must be to count toward a reset. */
  reporterAgeMs: 24 * 60 * 60_000,
  /** Reports one driver may send in an hour. */
  perHour: 20,
  /** Accounts the review list keeps, the latest first. */
  listed: 500,
  /** Different names one account's record keeps; past that, a report counts under the driver's name now. */
  names: 12,
  /** The reasons a player can pick (protocol.mjs). */
  why: REPORT_WHY,
});

/** The name a reporter says they saw, as plain text: no control or direction characters, at most 24 long. */
const seenName = (name) => typeof name === 'string'
  ? name.replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]/g, '').trim().slice(0, 24)
  : '';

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
  const profile = (account) => ({ id: account.id, name: account.name, signedIn: account.kind === 'google', stats: account.stats ?? emptyStats(), since: account.created,
    ...(account.nameLocked ? { nameLocked: true } : {}) });
  async function accountOf(token) {
    const payload = await readToken(await key(), token, now());
    return payload && typeof payload.a === 'string' ? await kv.get('acct:' + payload.a) ?? null : null;
  }
  /**
   * The id other players see for an account (to hide or report a driver): made from the account id with
   * this server's key, so it cannot be turned back into the account id, and it stays the same across rooms.
   */
  const publicIdOf = async (id) => (await sha256((await key()) + ':pid:' + id)).slice(0, 12);
  /** The account behind an account id or a public id, or null. */
  async function findAccount(idOrPid) {
    if (typeof idOrPid !== 'string' || !idOrPid || idOrPid.length > 40) return null;
    const direct = await kv.get('acct:' + idOrPid);
    if (direct) return direct;
    const id = await kv.get('pid:' + idOrPid);
    return id ? await kv.get('acct:' + id) ?? null : null;
  }
  /** Reports sent in the last hour, by reporter (kept in memory: the directory is one object). */
  const sent = new Map();
  function mayReport(by) {
    const t = now(), list = (sent.get(by) ?? []).filter((at) => t - at < 60 * 60_000);
    if (list.length >= REPORTS.perHour) { sent.set(by, list); return false; }
    list.push(t);
    sent.set(by, list);
    if (sent.size > 5000) for (const [k, v] of sent) if (!v.some((at) => t - at < 60 * 60_000)) sent.delete(k);
    return true;
  }
  async function guestOf(guest) {
    if (!guest || typeof guest.id !== 'string' || typeof guest.secret !== 'string' || guest.id.length > 40 || guest.secret.length > 80) return null;
    const account = await kv.get('acct:' + guest.id);
    return account && account.kind === 'guest' && account.secretHash === await sha256(guest.secret) ? account : null;
  }
  /**
   * Delete an account and what the server keeps about it: the account with its results, its link to Google,
   * its public id, the reports about it, and its id on the reports it sent (they stay, with their counts,
   * but no longer name it).
   */
  async function erase(account) {
    await kv.delete('acct:' + account.id);
    if (account.sub) await kv.delete('google:' + account.sub);
    if (account.pid) await kv.delete('pid:' + account.pid);
    await kv.delete('flag:' + account.id);
    const listed = await kv.get('flags') ?? [];
    if (listed.includes(account.id)) await kv.put('flags', listed.filter((id) => id !== account.id));
    for (const id of listed) {
      const record = await kv.get('flag:' + id);
      const sentHere = record ? Object.values(record.names).filter((entry) => entry.by.includes(account.id) || entry.nameBy?.includes(account.id)) : [];
      for (const entry of sentHere) {
        entry.by = entry.by.filter((by) => by !== account.id);
        if (entry.nameBy) entry.nameBy = entry.nameBy.filter((by) => by !== account.id);
      }
      if (sentHere.length) await kv.put('flag:' + id, record);
    }
    sent.delete(account.id); // (its reports this hour, kept in memory for the limit)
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
      // (an account the owner closed for abuse plays online no more)
      if (account.banned) return { error: 'banned', message: 'This account can no longer play online.' };
      if (!account.pid) { account = { ...account, pid: await publicIdOf(account.id) }; await kv.put('pid:' + account.pid, account.id); }
      account = { ...account, seen: now() };
      await kv.put('acct:' + account.id, account);
      return { token: await mint(account), account: profile(account), ...(guest ? { guest } : {}) };
    },

    /** Who a session token is, for a room: { account, name, signedIn, pid }, { banned: true }, or null. */
    async verify(token) {
      let account = await accountOf(token);
      if (!account) return null;
      if (account.banned) return { banned: true };
      // (an account from before public ids gets its record here, so a report by pid finds it before its page starts over)
      if (!account.pid) {
        account = { ...account, pid: await publicIdOf(account.id) };
        await kv.put('pid:' + account.pid, account.id);
        await kv.put('acct:' + account.id, account);
      }
      return { account: account.id, name: account.name, signedIn: account.kind === 'google', pid: account.pid };
    },
    async me(token) {
      const account = await accountOf(token);
      return account ? profile(account) : null;
    },
    async rename(token, name) {
      const account = await accountOf(token);
      if (!account) return { error: 'auth', message: 'Sign in again.' };
      if (account.banned) return { error: 'banned', message: 'This account can no longer play online.' };
      if (account.nameLocked) return { error: 'locked', message: 'Other drivers reported your names too often. Your driver name stays as it is.' };
      const problem = nameProblem(name);
      if (problem) return { error: 'name', message: problem };
      const next = { ...account, name };
      await kv.put('acct:' + account.id, next);
      return { account: profile(next) };
    },
    /**
     * "Delete my data": the account, its results, its link to Google, the reports about it, and its id on
     * the reports it sent (they stay, with their counts, but no longer name it). True when there was one.
     */
    async remove(token) {
      const account = await accountOf(token);
      if (!account) return false;
      await erase(account);
      return true;
    },

    /**
     * A player reports another driver. by: the reporter's account id; target: the reported account's id
     * or public id; name: the name the reporter saw; why: one of REPORTS.why; where: 'room', 'race', 'map'.
     * Returns { ok: true, renamed (the driver's new friendly name, or null) } or { ok: false, error } (error: 'auth' when
     * the reporter's account is gone or banned, 'unknown' for no such driver, 'rate' past the hourly limit).
     */
    async flag({ by, target, name = null, why = 'other', where = 'room' }) {
      if (typeof by !== 'string' || !by) return { ok: false, error: 'auth' };
      // (only a live account reports: a deleted or banned one with a room socket still open does not)
      const reporter = await kv.get('acct:' + by);
      if (!reporter || reporter.banned) return { ok: false, error: 'auth' };
      const account = await findAccount(target);
      if (!account || account.id === by) return { ok: false, error: 'unknown' };
      if (!mayReport(by)) return { ok: false, error: 'rate' };
      const reason = REPORTS.why.includes(why) ? why : 'other';
      const record = await kv.get('flag:' + account.id) ?? { id: account.id, count: 0, why: {}, names: {}, first: now() };
      // (each name is kept under "n:" and the name, so no name a player sends is an object's own key such as
      // "__proto__"; past REPORTS.names different names, a new one counts under the driver's name now)
      let shown = seenName(name) || account.name;
      if (!record.names['n:' + shown] && Object.keys(record.names).length >= REPORTS.names) shown = account.name;
      const entry = record.names['n:' + shown] ?? { count: 0, by: [] };
      entry.count++;
      if (!entry.by.includes(by)) entry.by = [...entry.by, by].slice(-20);
      // (who counts toward a reset: drivers who chose "Offensive name", with accounts at least a day old)
      if (reason === 'name' && !entry.nameBy?.includes(by) && now() - (reporter.created ?? 0) >= REPORTS.reporterAgeMs) {
        entry.nameBy = [...(entry.nameBy ?? []), by].slice(-20);
      }
      record.names['n:' + shown] = entry;
      record.count++;
      record.why[reason] = (record.why[reason] ?? 0) + 1;
      record.last = now();
      record.where = String(where).slice(0, 12);
      let renamed = null;
      // (a name several drivers find offensive goes back to a friendly one at once; the owner still sees the report)
      if (reason === 'name' && shown === account.name && (entry.nameBy?.length ?? 0) >= REPORTS.toReset) {
        renamed = friendlyName();
        const resets = (account.resets ?? 0) + 1;
        await kv.put('acct:' + account.id, { ...account, name: renamed, resets, ...(resets >= REPORTS.resetsToLock ? { nameLocked: true } : {}) });
        entry.reset = now();
      }
      await kv.put('flag:' + account.id, record);
      const list = [account.id, ...(await kv.get('flags') ?? []).filter((id) => id !== account.id)];
      await kv.put('flags', list.slice(0, REPORTS.listed));
      // (a record that falls off the review list is deleted with it, so no report is kept out of sight)
      for (const dropped of list.slice(REPORTS.listed)) await kv.delete('flag:' + dropped);
      return { ok: true, renamed };
    },

    // ------------------------------------------------------------- the owner's review (app.mjs /mp/admin/)
    /** The reported accounts, the latest report first. */
    async reports(limit = 100) {
      const out = [];
      for (const id of (await kv.get('flags') ?? []).slice(0, Math.max(1, Math.min(REPORTS.listed, limit)))) {
        const record = await kv.get('flag:' + id);
        if (!record) continue;
        const account = await kv.get('acct:' + id);
        out.push({ id, pid: account?.pid ?? null, name: account?.name ?? null, gone: !account, banned: Boolean(account?.banned), nameLocked: Boolean(account?.nameLocked),
          count: record.count, why: record.why, first: record.first, last: record.last,
          names: Object.entries(record.names).map(([key, e]) => ({ name: key.slice(2), count: e.count, reporters: e.by.length, nameReporters: e.nameBy?.length ?? 0,
            ...(e.reset ? { reset: e.reset } : {}) })) });
      }
      return out;
    },
    /**
     * The owner acts on an account (its id or public id): 'ban', 'unban', 'reset-name', 'unlock' (the driver can
     * rename again and the reset count starts over), 'dismiss' (the report is closed) or 'delete' (the account and
     * its data are deleted, as "Delete my data" does: for a player who asks by email and cannot use the button).
     * A delete also ends a ban: the server then knows nothing about the device, so it gets a new account.
     */
    async moderate(idOrPid, action) {
      const account = await findAccount(idOrPid);
      if (!account) return { error: 'unknown', message: 'No such account.' };
      if (action === 'delete') { await erase(account); return { id: account.id, pid: account.pid ?? null, deleted: true }; }
      let next = account;
      if (action === 'ban') next = { ...account, banned: true };
      else if (action === 'unban') { next = { ...account }; delete next.banned; }
      else if (action === 'reset-name') next = { ...account, name: friendlyName() };
      else if (action === 'unlock') { next = { ...account }; delete next.nameLocked; delete next.resets; }
      else if (action === 'dismiss') {
        await kv.delete('flag:' + account.id);
        await kv.put('flags', (await kv.get('flags') ?? []).filter((id) => id !== account.id));
      } else return { error: 'action', message: 'Use ban, unban, reset-name, unlock, dismiss or delete.' };
      if (next !== account) await kv.put('acct:' + account.id, next);
      return { id: account.id, pid: account.pid ?? null, name: next.name, banned: Boolean(next.banned), nameLocked: Boolean(next.nameLocked) };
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
