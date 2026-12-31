// Rides to Strava: records each ride on a real trainer (ride-file.mjs), keeps it in this browser until it is on Strava,
// and sends it there through the Fog City Strava Worker (server/strava), which holds the app's secret and passes the
// browser's requests on to Strava's API.
//
//   Connect: Menu → Trainer → Connect Strava opens Strava's sign-in in a small window. Strava sends it back to
//   fogcity.fun/strava/ (strava/index.html), which hands the code to this page; the Worker trades it for tokens, and
//   they stay in this browser's local storage. Each computer connects once.
//   Rides: a ride ends after five minutes without pedalling (or Finish ride). It is sent at once when Strava is
//   connected, else it waits here and goes when Strava is connected. A ride shorter than a minute is not kept.
//   Earlier riding: what the totals counted before rides were recorded one by one can go to Strava as one manual entry.
import { newRide, addTick, flush, riding, toTcx, rideLabel, elapsedSeconds, movingSeconds, RIDE_GAP_S } from './ride-file.mjs';

export const WORKER = 'https://fog-city-strava.broderickhigby.workers.dev';
export const KEY = 'fogcity.strava.v1';
export const CURRENT_KEY = 'fogcity.ride.current';
export const AUTH_KEY = 'fogcity.strava.auth';
export const rideKey = (id) => 'fogcity.ride.' + id;
export const OWNER_ONLY = 'This Strava account cannot use this Strava app yet: a new app connects only its owner. The owner can raise it to 10 athletes on strava.com/settings/api (no review). Or use “Set up Strava” below with an app made in this account, or “Save file” on each ride and upload it at strava.com/upload.';
const MIN_MOVING_S = 60, MIN_METERS = 200, KEEP_SENT = 20;

export function localStore(ls = globalThis.localStorage) {
  return {
    get(key) { try { const raw = ls?.getItem(key); return raw == null ? null : JSON.parse(raw); } catch { return null; } },
    set(key, value) { try { ls?.setItem(key, JSON.stringify(value)); return true; } catch { return false; } },
    remove(key) { try { ls?.removeItem(key); } catch { /* (nothing kept) */ } },
  };
}
/** Tests: the same over a Map. */
export function memoryStore(map = new Map()) {
  return { map, get: (k) => (map.has(k) ? JSON.parse(map.get(k)) : null), set: (k, v) => (map.set(k, JSON.stringify(v)), true), remove: (k) => map.delete(k) };
}

/** Where Strava sends the sign-in back: strava/ beside the game's page. */
export function redirectFor(href) {
  const u = new URL(href);
  return u.origin + u.pathname.replace(/[^/]*$/, '') + 'strava/';
}

/** The local start time Strava's manual entry wants ("2026-12-28T19:05:00"). */
export function localIso(ms) {
  const d = new Date(ms), p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
/** The ride's name on Strava (owner, 2026-12-30): a ride with a race in it is a race. */
export const rideName = (ride) => (ride.race ? 'Fog City Race' : 'Fog City Ride');
/** The Strava activity id in an upload error such as "… duplicate of <a href='/activities/123'>…</a>". */
export function duplicateOf(error) {
  const m = /duplicate of.*?(?:activities\/|activity )(\d+)/i.exec(String(error ?? ''));
  return m ? m[1] : null;
}

export function createStrava({ storage = localStore(), fetchImpl = (...a) => globalThis.fetch(...a), now = () => Date.now(), worker = WORKER,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)), onChange = () => {}, log = () => {} } = {}) {
  const state = () => ({ tokens: null, clientId: '', clientSecret: '', rides: {}, earlier: null, ...(storage.get(KEY) ?? {}) });
  const write = (fn) => { const s = state(); fn(s); storage.set(KEY, s); onChange(); return s; };
  let message = '', busy = false;
  const say = (m) => { message = m; onChange(); };

  // ------------------------------------------------------------ recording
  let current = storage.get(CURRENT_KEY), sinceSave = 0, rode = false, mine = false; // (mine: ridden in this tab)
  function finish() {
    if (!current) return null;
    const ride = flush(current);
    current = null;
    storage.remove(CURRENT_KEY);
    if (movingSeconds(ride) < MIN_MOVING_S || ride.meters < MIN_METERS) return null;
    delete ride.acc;
    storage.set(rideKey(ride.id), ride);
    write((s) => { s.rides[ride.id] = { status: 'waiting', start: ride.start, last: ride.last, meters: ride.meters, trainer: ride.trainer }; prune(s); });
    queueMicrotask(() => sendWaiting());
    return ride;
  }
  function prune(s) {
    const sent = Object.entries(s.rides).filter(([, r]) => r.status === 'sent').sort((a, b) => b[1].start - a[1].start);
    for (const [id] of sent.slice(KEEP_SENT)) { delete s.rides[id]; storage.remove(rideKey(id)); }
  }
  /** One tick of riding on a real trainer. */
  function tick(sample) {
    const at = now();
    if (!mine) {
      if (!riding(sample)) return;
      mine = true; current = storage.get(CURRENT_KEY); // (as another tab has left it)
    }
    if (current && at - current.last > RIDE_GAP_S * 1000) finish();
    if (!riding(sample)) return;
    if (!current) current = newRide(at, { trainer: sample.trainer ?? '' });
    if (sample.trainer && !current.trainer) current.trainer = sample.trainer;
    addTick(current, { ...sample, at });
    rode = true;
    if ((sinceSave += sample.dt) > 10) { sinceSave = 0; saveCurrent(); }
  }
  /** (only what was ridden in this tab: one that waits on its start menu has the ride as it was when it opened, and another one may go on with it) */
  function saveCurrent() { if (current && rode) { rode = false; storage.set(CURRENT_KEY, current); } }
  /** Ends the ride once the legs have stopped for five minutes (called now and then, also when not driving). Somebody may ride on in another
   *  tab: that tab ends the ride then, since it alone knows the last seconds. If it was closed, this one does so a minute later. */
  function checkIdle() {
    const over = () => current && now() - current.last > (RIDE_GAP_S + (mine ? 0 : 60)) * 1000;
    if (!mine || over()) {
      const kept = storage.get(CURRENT_KEY);
      if (!mine || (kept?.id === current.id && kept.last > current.last)) { mine = false; current = kept; }
    }
    if (over()) finish();
  }

  // ------------------------------------------------------------ the earlier total
  /** Notes, once, what was ridden before rides were recorded one by one. */
  function noteEarlier(lifetime) {
    const s = state();
    if (s.earlier) return;
    write((x) => { x.earlier = lifetime.meters > 100 ? { meters: lifetime.meters, seconds: lifetime.seconds, kj: lifetime.kj, at: now(), status: 'waiting' } : { status: 'none', at: now() }; });
  }
  function skipEarlier() { write((s) => { if (s.earlier) s.earlier.status = 'skipped'; }); }

  // ------------------------------------------------------------ the Worker and Strava
  async function call(path, init = {}) {
    const res = await fetchImpl(worker + path, init);
    let body = null;
    try { body = await res.json(); } catch { /* (no JSON) */ }
    if (!res.ok) { const e = new Error(body?.message || body?.error || `Strava answered ${res.status}`); e.status = res.status; e.body = body; throw e; }
    return body;
  }
  const creds = (s) => (s.clientId && s.clientSecret ? { client_id: s.clientId, client_secret: s.clientSecret } : {});
  async function token(body) {
    const t = await call('/token', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, ...creds(state()) }) });
    const tokens = { access: t.access_token, refresh: t.refresh_token, expiresAt: t.expires_at * 1000,
      athlete: t.athlete ? [t.athlete.firstname, t.athlete.lastname].filter(Boolean).join(' ') : state().tokens?.athlete ?? '', scope: body.scope ?? state().tokens?.scope ?? '' };
    write((s) => { s.tokens = tokens; });
    return tokens;
  }
  async function access() {
    const t = state().tokens;
    if (!t?.refresh) throw Object.assign(new Error('Strava is not connected'), { status: 401 });
    if (t.expiresAt - now() > 120_000) return t.access;
    return (await token({ grant_type: 'refresh_token', refresh_token: t.refresh })).access;
  }
  async function api(path, init = {}, retried = false) {
    const bearer = await access();
    try {
      return await call('/api' + path, { ...init, headers: { ...(init.headers ?? {}), authorization: 'Bearer ' + bearer } });
    } catch (e) {
      if (e.status === 401 && !retried) { write((s) => { if (s.tokens) s.tokens.expiresAt = 0; }); return api(path, init, true); }
      throw e;
    }
  }

  /** The Strava app's client id: typed in here, else the Worker's own. */
  let workerId = null; // (the Worker's answer, once asked: '' = it has no app)
  async function clientId() {
    const s = state();
    if (s.clientId) return s.clientId;
    if (workerId) return workerId;
    // (a Worker that cannot be reached cannot sign anyone in either: '' until it answers, asked again next time)
    try { workerId = (await call('/config')).clientId || ''; } catch { workerId = ''; }
    return workerId;
  }
  /** Whether a Strava app is known now: true, false, or null while the Worker has not answered yet. */
  function knownApp() { return state().clientId ? true : workerId === null ? null : Boolean(workerId); }
  /** The address of Strava's sign-in, and the state that must come back with the code. */
  async function authorizeUrl(href) {
    const id = await clientId();
    if (!id) return null;
    const st = 'fc' + Math.random().toString(36).slice(2, 12);
    write((s) => { s.pending = { state: st, at: now() }; });
    const u = new URL('https://www.strava.com/oauth/authorize');
    u.search = new URLSearchParams({ client_id: id, redirect_uri: redirectFor(href), response_type: 'code', approval_prompt: 'auto', scope: 'read,activity:write', state: st }).toString();
    return u.toString();
  }
  /** strava/index.html left Strava's answer in storage: trade the code for tokens. */
  async function completeAuth() {
    const got = storage.get(AUTH_KEY);
    if (!got) return false;
    storage.remove(AUTH_KEY);
    const s = state();
    if (!s.pending || got.state !== s.pending.state) { say('That Strava sign-in did not come from this game. Try Connect Strava again.'); return false; }
    write((x) => { delete x.pending; });
    if (got.error) { say(got.error === 'access_denied' ? 'Strava was not connected (cancelled).' : 'Strava said: ' + got.error); return false; }
    if (!/activity:write/.test(got.scope ?? '')) { say('Strava needs “Upload your activities to Strava” ticked. Connect again and leave it ticked.'); return false; }
    try {
      busy = true; say('Connecting Strava…');
      await token({ grant_type: 'authorization_code', code: got.code, scope: got.scope });
      say('Strava connected.');
    } catch (e) {
      // (a new Strava app lets only its owner connect until Strava raises its limit)
      if (/limit|capacity/i.test(JSON.stringify(e.body ?? '') + e.message)) say(OWNER_ONLY);
      else say('Strava could not be connected: ' + e.message);
      return false;
    } finally { busy = false; onChange(); }
    sendWaiting();
    return true;
  }
  function disconnect() { write((s) => { s.tokens = null; }); say('Strava disconnected on this computer.'); }
  function setCredentials(id, secret) { write((s) => { s.clientId = String(id ?? '').trim(); s.clientSecret = String(secret ?? '').trim(); }); }

  async function upload(id) {
    const ride = storage.get(rideKey(id));
    if (!ride) { write((s) => { delete s.rides[id]; }); return; }
    write((s) => { s.rides[id].status = 'sending'; delete s.rides[id].error; });
    try {
      const form = new FormData();
      form.append('file', new Blob([toTcx(ride)], { type: 'application/vnd.garmin.tcx+xml' }), `fogcity-${id}.tcx`);
      form.append('data_type', 'tcx');
      form.append('sport_type', 'VirtualRide');
      form.append('trainer', '1');
      form.append('name', rideName(ride));
      form.append('description', `Ridden in Fog City (fogcity.fun) through San Francisco${ride.trainer ? ' on ' + ride.trainer : ''}.`);
      form.append('external_id', `fogcity-${id}`);
      let up = await api('/uploads', { method: 'POST', body: form });
      for (let k = 0; k < 40 && !up.activity_id && !up.error; k++) {
        await sleep(1500);
        up = await api('/uploads/' + (up.id_str ?? up.id));
      }
      const activityId = up.activity_id ? String(up.activity_id) : duplicateOf(up.error);
      if (activityId) write((s) => { Object.assign(s.rides[id], { status: 'sent', activityId }); });
      else if (up.error) write((s) => { Object.assign(s.rides[id], { status: 'failed', error: String(up.error).replace(/<[^>]*>/g, '') }); });
      else write((s) => { Object.assign(s.rides[id], { status: 'waiting', error: 'Strava is still processing it; it will be checked again.' }); });
    } catch (e) {
      log('Strava upload', e);
      // (a dropped network or Strava down: it waits and goes next time)
      write((s) => { if (s.rides[id]) Object.assign(s.rides[id], { status: 'waiting', error: e.message }); });
    }
  }
  async function sendEarlier() {
    const s = state(), e = s.earlier;
    if (e?.status !== 'waiting' && e?.status !== 'failed') return;
    write((x) => { x.earlier.status = 'sending'; });
    try {
      const body = new URLSearchParams({ name: 'Fog City rides (before rides were logged one by one)', sport_type: 'VirtualRide',
        start_date_local: localIso((e.at ?? now()) - e.seconds * 1000), elapsed_time: String(Math.max(60, Math.round(e.seconds))),
        distance: e.meters.toFixed(1), trainer: '1', description: `Total of the smart-trainer riding Fog City counted before ${new Date(e.at ?? now()).toDateString()}: distance and time only.` });
      const act = await api('/activities', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: body.toString() });
      write((x) => { Object.assign(x.earlier, { status: 'sent', activityId: String(act.id) }); });
    } catch (err) {
      write((x) => { Object.assign(x.earlier, { status: 'failed', error: err.message }); });
    }
  }
  let sending = null;
  /** Sends every ride that is waiting (one at a time). */
  function sendWaiting() {
    if (sending) return sending;
    if (!state().tokens?.refresh) return Promise.resolve();
    const run = (async () => {
      busy = true; onChange();
      const waiting = Object.entries(state().rides).filter(([, r]) => r.status === 'waiting' || r.status === 'sending').sort((a, b) => a[1].start - b[1].start);
      for (const [id] of waiting) await upload(id);
    })();
    // (cleared after it is set: a run with nothing to send finishes before the assignment)
    sending = run.finally(() => { busy = false; sending = null; onChange(); });
    return sending;
  }
  function retry(id) { write((s) => { if (s.rides[id]) { s.rides[id].status = 'waiting'; delete s.rides[id].error; } }); return sendWaiting(); }

  return {
    tick, checkIdle, finish, saveCurrent, noteEarlier, skipEarlier, sendEarlier, sendWaiting, retry,
    authorizeUrl, completeAuth, disconnect, setCredentials, knownApp, askApp: () => clientId(),
    /** The ride's TCX file, for saving by hand. */
    tcx: (id) => { const r = id === 'current' ? current : storage.get(rideKey(id)); return r ? toTcx(r) : null; },
    current: () => (current ? { id: current.id, start: current.start, meters: current.meters, seconds: elapsedSeconds(current) } : null),
    view(units = 'mi') {
      const s = state();
      return {
        connected: Boolean(s.tokens?.refresh), athlete: s.tokens?.athlete ?? '', hasOwnApp: Boolean(s.clientId), busy, message,
        rides: Object.entries(s.rides).sort((a, b) => b[1].start - a[1].start)
          .map(([id, r]) => ({ id, ...r, label: rideLabel({ start: r.start, last: r.last, meters: r.meters }, units) })),
        earlier: s.earlier,
      };
    },
  };
}
