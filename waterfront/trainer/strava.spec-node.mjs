// node --test waterfront/trainer/strava.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { newRide, addTick, toTcx, elapsedSeconds, movingSeconds, P, RIDE_GAP_S } from './ride-file.mjs';
import { createStrava, memoryStore, redirectFor, duplicateOf, localIso, KEY, AUTH_KEY, CURRENT_KEY, rideKey } from './strava.mjs';

const T0 = Date.UTC(2026, 11, 29, 3, 0, 0);
/** Rides `seconds` at 60 ticks a second through `tick`, moving the clock. */
function pedal(clock, tick, seconds, { watts = 200, speed = 9, cadence = 90, heartRate = 140, grade = 0 } = {}) {
  for (let k = 0; k < seconds * 60; k++) { clock.t += 1000 / 60; tick({ watts, speed, cadence, heartRate, grade, dt: 1 / 60, trainer: 'KICKR CORE 56E1' }); }
}

test('a ride is kept as one averaged point a second, with distance, energy and climbing', () => {
  const ride = newRide(T0);
  for (let k = 0; k < 120; k++) addTick(ride, { at: T0 + k * 1000 / 60, watts: k < 60 ? 100 : 300, cadence: 90, heartRate: 150, speed: 10, grade: 0.05, dt: 1 / 60 });
  const tcx = toTcx(ride);
  assert.equal(ride.points.length, 1); // (the second second is still being gathered; the file has it)
  assert.ok(Math.abs(ride.meters - 20) < 1e-9);
  assert.ok(Math.abs(ride.kj - 0.4) < 1e-9);
  assert.ok(ride.climbM > 0.9 && ride.climbM < 1.1);
  assert.equal(ride.points[0][P.watts], 100);
  assert.equal((tcx.match(/<Trackpoint>/g) ?? []).length, 2);
  assert.match(tcx, /<ns3:Watts>300<\/ns3:Watts>/);
  assert.match(tcx, /<Activity Sport="Biking">/);
  assert.match(tcx, /<HeartRateBpm><Value>150<\/Value><\/HeartRateBpm><Cadence>90<\/Cadence>/);
  assert.match(tcx, /<Time>2026-12-29T03:00:00Z<\/Time>/);
  assert.doesNotMatch(tcx, /<Position>/);
  assert.equal(ride.acc.second, 1, 'toTcx does not change the ride');
});
test('the TCX keeps the TCX order of a trackpoint\'s fields and leaves heart rate out when there is none', () => {
  const ride = newRide(T0, { trainer: 'KICKR <CORE>' });
  addTick(ride, { at: T0, watts: 150, cadence: 80, speed: 8, dt: 1 });
  const tcx = toTcx(ride);
  assert.match(tcx, /<Time>[^<]+<\/Time><AltitudeMeters>[^<]+<\/AltitudeMeters><DistanceMeters>8<\/DistanceMeters><Cadence>80<\/Cadence><Extensions>/);
  assert.match(tcx, /on KICKR &lt;CORE&gt;/);
});

test('rides start with the pedals, end after five minutes without riding, and a few strokes are not kept', async () => {
  const clock = { t: T0 }, storage = memoryStore();
  const s = createStrava({ storage, now: () => clock.t, fetchImpl: async () => { throw new Error('offline'); } });
  pedal(clock, s.tick, 20);
  clock.t += (RIDE_GAP_S + 1) * 1000;
  s.checkIdle();
  assert.deepEqual(s.view().rides, [], 'twenty seconds is not a ride');
  pedal(clock, s.tick, 90);
  clock.t += 60_000;                       // (a minute at a red light stays in the ride)
  s.tick({ watts: 0, speed: 0, dt: 1 / 60 });
  pedal(clock, s.tick, 90);
  assert.equal(s.current().seconds, 240);
  clock.t += (RIDE_GAP_S + 1) * 1000;
  s.checkIdle();
  const rides = s.view().rides;
  assert.equal(rides.length, 1);
  assert.equal(rides[0].status, 'waiting');
  const ride = storage.get(rideKey(rides[0].id));
  assert.equal(elapsedSeconds(ride), 240);
  assert.ok(movingSeconds(ride) >= 179 && movingSeconds(ride) <= 181, String(movingSeconds(ride)));
  assert.ok(Math.abs(ride.meters - 180 * 9) < 1);
  assert.equal(ride.trainer, 'KICKR CORE 56E1');
  assert.equal(storage.get(CURRENT_KEY), null);
});
test('a ride being recorded survives a reload, and one left over from yesterday is finished on load', () => {
  const clock = { t: T0 }, storage = memoryStore();
  const a = createStrava({ storage, now: () => clock.t });
  pedal(clock, a.tick, 120);
  a.saveCurrent();
  const b = createStrava({ storage, now: () => clock.t });
  assert.ok(b.current(), 'resumed after a reload');
  pedal(clock, b.tick, 30);
  assert.equal(b.current().seconds, 150);
  b.saveCurrent();
  clock.t += 86_400_000;
  const c = createStrava({ storage, now: () => clock.t });
  c.checkIdle();
  assert.equal(c.current(), null);
  assert.equal(c.view().rides.length, 1);
});

test('a tab in which nobody rode leaves the ride of another tab as it is', () => {
  const clock = { t: T0 }, storage = memoryStore(), saved = () => storage.get(CURRENT_KEY).meters;
  const first = createStrava({ storage, now: () => clock.t });
  pedal(clock, first.tick, 60);
  first.saveCurrent();
  const waits = createStrava({ storage, now: () => clock.t }), then = saved();
  pedal(clock, first.tick, 60);
  first.saveCurrent();
  const now = saved();
  assert.ok(now > then);
  waits.saveCurrent();
  assert.equal(saved(), now, 'the tab that only waited has an older one');
  pedal(clock, waits.tick, 5);
  waits.saveCurrent();
  assert.notEqual(saved(), now, 'who rides there goes on with it');
});

test('a tab that only waits does not end a ride that goes on in another one', () => {
  const clock = { t: T0 }, storage = memoryStore();
  const first = createStrava({ storage, now: () => clock.t });
  pedal(clock, first.tick, 60);
  first.saveCurrent();
  const waits = createStrava({ storage, now: () => clock.t });
  pedal(clock, first.tick, RIDE_GAP_S + 60);
  first.saveCurrent();
  waits.checkIdle();
  const { id, meters } = storage.get(CURRENT_KEY) ?? assert.fail('the ride was ended by the tab that waits');
  clock.t += (RIDE_GAP_S + 61) * 1000; // (the other tab was closed: nobody else ends it)
  waits.checkIdle();
  assert.equal(storage.get(CURRENT_KEY) ?? null, null);
  assert.equal(storage.get(rideKey(id)).meters, meters, 'the whole ride is kept, not the minute that this tab knew');
});

test('the tab that was ridden in ends its ride, with its last seconds, before one that only looks on', () => {
  const clock = { t: T0 }, storage = memoryStore();
  const looksOn = createStrava({ storage, now: () => clock.t }), ridden = createStrava({ storage, now: () => clock.t });
  pedal(clock, ridden.tick, 68);              // (the store has its first 60 seconds)
  clock.t += (RIDE_GAP_S - 1) * 1000;
  looksOn.checkIdle();
  const { id } = storage.get(CURRENT_KEY) ?? assert.fail('ended by the tab that looks on, without its last seconds');
  clock.t += 15_000;
  ridden.checkIdle();
  assert.equal(elapsedSeconds(storage.get(rideKey(id))), 68);
});

test('a ride that goes on in another tab is not ended by the one that it began in', () => {
  const clock = { t: T0 }, storage = memoryStore();
  const began = createStrava({ storage, now: () => clock.t });
  pedal(clock, began.tick, 60);
  began.saveCurrent();
  const goesOn = createStrava({ storage, now: () => clock.t });
  pedal(clock, goesOn.tick, RIDE_GAP_S + 60);
  goesOn.saveCurrent();
  began.checkIdle();
  const { id, meters } = storage.get(CURRENT_KEY) ?? assert.fail('the ride was ended with its first minute');
  clock.t += (RIDE_GAP_S + 1) * 1000;
  goesOn.checkIdle(); began.checkIdle();
  assert.equal(storage.get(rideKey(id)).meters, meters);
});

test('the first pedal stroke in a tab goes on with the ride as it is now, not as it was when the tab was opened', () => {
  const clock = { t: T0 }, storage = memoryStore();
  const first = createStrava({ storage, now: () => clock.t });
  pedal(clock, first.tick, 60);
  first.saveCurrent();
  const second = createStrava({ storage, now: () => clock.t });
  pedal(clock, first.tick, RIDE_GAP_S + 60);
  first.saveCurrent();
  second.tick({ watts: 0, speed: 0, dt: 1 / 60 });
  pedal(clock, second.tick, 60);
  assert.equal(second.current().seconds, RIDE_GAP_S + 180);
  assert.deepEqual(second.view().rides, [], 'nothing was ended on the way');
});

/** A fake Fog City Worker in front of a fake Strava. */
function fakeWorker({ uploadError = null, tokenFails = false } = {}) {
  const calls = [];
  const res = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
  let polls = 0;
  const fetchImpl = async (url, init = {}) => {
    const path = url.replace('https://w.test', '');
    calls.push({ path, init });
    if (path === '/config') return res({ clientId: '4242' });
    if (path === '/token') {
      if (tokenFails) return res({ message: 'Bad Request' }, 400);
      const body = JSON.parse(init.body);
      return res({ access_token: 'acc-' + body.grant_type, refresh_token: 'ref', expires_at: Math.floor(T0 / 1000) + 21600, athlete: { firstname: 'Bro', lastname: 'H' } });
    }
    if (path === '/api/uploads') return res({ id: 1, id_str: '99', status: 'Your activity is still being processed.', activity_id: null, error: null }, 201);
    if (path === '/api/uploads/99') return res(++polls < 2 ? { id_str: '99', activity_id: null, error: null } : uploadError ? { id_str: '99', error: uploadError } : { id_str: '99', activity_id: 777 });
    if (path === '/api/activities') return res({ id: 555 }, 201);
    return res({ message: 'Not found' }, 404);
  };
  return { calls, fetchImpl };
}
async function connected(opts = {}) {
  const clock = { t: T0 }, storage = memoryStore(), w = fakeWorker(opts);
  const s = createStrava({ storage, now: () => clock.t, fetchImpl: w.fetchImpl, worker: 'https://w.test', sleep: async () => {} });
  const url = new URL(await s.authorizeUrl('https://fogcity.fun/?trainer=1'));
  assert.equal(url.searchParams.get('redirect_uri'), 'https://fogcity.fun/strava/');
  assert.equal(url.searchParams.get('client_id'), '4242');
  assert.equal(url.searchParams.get('scope'), 'read,activity:write');
  storage.set(AUTH_KEY, { code: 'c0de', scope: 'read,activity:write', state: url.searchParams.get('state') });
  assert.equal(await s.completeAuth(), true);
  return { clock, storage, w, s };
}

test('connecting: the code comes back with the state it went out with and becomes tokens', async () => {
  const { s, storage } = await connected();
  assert.equal(s.view().connected, true);
  assert.equal(s.view().athlete, 'Bro H');
  assert.equal(storage.get(KEY).tokens.refresh, 'ref');
  // (a code with someone else's state is refused, and so is a sign-in without upload rights)
  storage.set(AUTH_KEY, { code: 'x', scope: 'read,activity:write', state: 'forged' });
  assert.equal(await s.completeAuth(), false);
  const fresh = createStrava({ storage: memoryStore(), fetchImpl: fakeWorker().fetchImpl, worker: 'https://w.test' });
  const st = new URL(await fresh.authorizeUrl('https://fogcity.fun/')).searchParams.get('state');
  const store2 = memoryStore();
  const g = createStrava({ storage: store2, fetchImpl: fakeWorker().fetchImpl, worker: 'https://w.test' });
  const st2 = new URL(await g.authorizeUrl('https://fogcity.fun/')).searchParams.get('state');
  store2.set(AUTH_KEY, { code: 'x', scope: 'read', state: st2 });
  assert.equal(await g.completeAuth(), false);
  assert.match(g.view().message, /Upload your activities/);
  assert.ok(st);
});
test('a ride with a race in it is called a race on Strava', async () => {
  const { s, w, clock } = await connected();
  pedal(clock, s.tick, 60);
  pedal(clock, (x) => s.tick({ ...x, race: true }), 30);
  pedal(clock, s.tick, 60);
  s.finish();
  await new Promise((r) => setTimeout(r, 0));
  await s.sendWaiting();
  assert.equal(w.calls.find((c) => c.path === '/api/uploads').init.body.get('name'), 'Fog City Race');
});

test('a finished ride is uploaded as a virtual ride and marked with its Strava activity', async () => {
  const { s, w, clock } = await connected();
  pedal(clock, s.tick, 120);
  s.finish();
  await new Promise((r) => setTimeout(r, 0));
  await s.sendWaiting();
  const up = w.calls.find((c) => c.path === '/api/uploads');
  assert.equal(up.init.headers.authorization, 'Bearer acc-authorization_code');
  const form = up.init.body;
  assert.equal(form.get('data_type'), 'tcx');
  assert.equal(form.get('sport_type'), 'VirtualRide');
  assert.equal(form.get('name'), 'Fog City Ride');
  assert.equal(form.get('trainer'), '1');
  assert.match(form.get('external_id'), /^fogcity-/);
  assert.match(await form.get('file').text(), /<ns3:Watts>200<\/ns3:Watts>/);
  const [ride] = s.view().rides;
  assert.equal(ride.status, 'sent');
  assert.equal(ride.activityId, '777');
});
test('a duplicate counts as sent; a broken file is marked; no network leaves it waiting', async () => {
  const dup = await connected({ uploadError: "data.tcx duplicate of <a href='/activities/31337' target='_blank'>Ride</a>" });
  pedal(dup.clock, dup.s.tick, 90); dup.s.finish(); await dup.s.sendWaiting();
  assert.deepEqual([dup.s.view().rides[0].status, dup.s.view().rides[0].activityId], ['sent', '31337']);
  const bad = await connected({ uploadError: 'Time information is missing from file.' });
  pedal(bad.clock, bad.s.tick, 90); bad.s.finish(); await bad.s.sendWaiting();
  assert.equal(bad.s.view().rides[0].status, 'failed');
  const clock = { t: T0 }, storage = memoryStore();
  const off = createStrava({ storage, now: () => clock.t, fetchImpl: async () => { throw new Error('Failed to fetch'); } });
  storage.set(KEY, { tokens: { access: 'a', refresh: 'r', expiresAt: T0 + 1e7 } });
  pedal(clock, off.tick, 90); off.finish(); await off.sendWaiting();
  assert.equal(off.view().rides[0].status, 'waiting');
});
test('an expired token is refreshed before sending', async () => {
  const { s, w, clock, storage } = await connected();
  clock.t += 7 * 3600_000;
  pedal(clock, s.tick, 90); s.finish(); await s.sendWaiting();
  assert.ok(w.calls.some((c) => c.path === '/token' && JSON.parse(c.init.body).grant_type === 'refresh_token'));
  assert.equal(storage.get(KEY).tokens.access, 'acc-refresh_token');
});
test('the riding counted before rides were recorded goes as one manual entry, once', async () => {
  const { s, w } = await connected();
  s.noteEarlier({ meters: 16093.44, seconds: 2700, kj: 500 });
  s.noteEarlier({ meters: 99999, seconds: 9999, kj: 9 });
  assert.equal(s.view().earlier.meters, 16093.44);
  await s.sendEarlier();
  const call = w.calls.find((c) => c.path === '/api/activities');
  const body = Object.fromEntries(new URLSearchParams(call.init.body));
  assert.equal(body.sport_type, 'VirtualRide');
  assert.equal(body.distance, '16093.4');
  assert.equal(body.elapsed_time, '2700');
  assert.equal(body.trainer, '1');
  assert.equal(s.view().earlier.status, 'sent');
  assert.equal(s.view().earlier.activityId, '555');
  const none = createStrava({ storage: memoryStore() });
  none.noteEarlier({ meters: 0, seconds: 0, kj: 0 });
  assert.equal(none.view().earlier.status, 'none');
});
test('a second Strava account meets the app\'s owner-only limit and is told what to do', async () => {
  const storage = memoryStore();
  const fetchImpl = async (url) => url.endsWith('/config') ? { ok: true, status: 200, json: async () => ({ clientId: '1' }) }
    : { ok: false, status: 403, json: async () => ({ message: 'Authorization Error', errors: [{ resource: 'Application', code: 'limit of connected athletes exceeded' }] }) };
  const s = createStrava({ storage, fetchImpl, worker: 'https://w.test' });
  const st = new URL(await s.authorizeUrl('https://fogcity.fun/')).searchParams.get('state');
  storage.set(AUTH_KEY, { code: 'c', scope: 'read,activity:write', state: st });
  assert.equal(await s.completeAuth(), false);
  assert.match(s.view().message, /only its owner/);
});
test('helpers: the sign-in address beside the game, duplicates, local time', () => {
  assert.equal(redirectFor('https://fogcity.fun/?x=1#y'), 'https://fogcity.fun/strava/');
  assert.equal(redirectFor('http://127.0.0.1:5173/waterfront/index.html'), 'http://127.0.0.1:5173/waterfront/strava/');
  assert.equal(duplicateOf('a.tcx duplicate of activity 123'), '123');
  assert.equal(duplicateOf('nope'), null);
  assert.match(localIso(T0), /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/);
});

test('whether a Strava app is known: typed in, from the Worker, or not yet asked', async () => {
  const { createStrava, memoryStore } = await import('./strava.mjs');
  let answer = { clientId: '' };
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => answer });
  const s = createStrava({ storage: memoryStore(), fetchImpl });
  assert.equal(s.knownApp(), null);
  await s.askApp();
  assert.equal(s.knownApp(), false);
  assert.equal(await s.authorizeUrl('https://fogcity.fun/'), null);
  s.setCredentials('123', 'a'.repeat(40));
  assert.equal(s.knownApp(), true);
  const t = createStrava({ storage: memoryStore(), fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ clientId: '777' }) }) });
  await t.askApp();
  assert.equal(t.knownApp(), true);
  assert.match(await t.authorizeUrl('https://fogcity.fun/'), /client_id=777/);
});

test('a Worker that cannot be reached counts as no app, and is asked again later', async () => {
  const { createStrava, memoryStore } = await import('./strava.mjs');
  let up = false;
  const fetchImpl = async () => { if (!up) throw new TypeError('Failed to fetch'); return { ok: true, status: 200, json: async () => ({ clientId: '55' }) }; };
  const s = createStrava({ storage: memoryStore(), fetchImpl });
  await s.askApp();
  assert.equal(s.knownApp(), false);
  up = true;
  await s.askApp();
  assert.equal(s.knownApp(), true);
});
