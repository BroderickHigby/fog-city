// The postcard album, pure part (no DOM, no three.js): the album's pages, the rule that says when a
// photo collects a postcard, the hint for an empty frame and the rewards. Tested by album.spec-node.mjs.
//
// A postcard is a camera of waterfront/menu-postcards/postcards.json (the loading stills and the menu
// pan use the same views). The player collects it by reaching the place and taking a photo there:
//   1. the postcard's subject (its camera target) is in the photo's frame, and
//   2. the camera is near the postcard's own camera, or (for a sight a few hundred metres away or less)
//      near enough to the subject itself, and
//   3. an air postcard is taken from the air (fly mode), and
//   4. a night, dusk or fog postcard is taken in that weather. A daylight postcard takes any weather.

import { flightAvailable } from '../flight-access.mjs';

/** The pages of the album, in order. Each page has six frames. A view not named here goes on "More". */
export const PAGES = Object.freeze([
  { id: 'embarcadero', title: 'The Embarcadero', views: ['ferry-front', 'ferry-front-night', 'ferry-arcade-north', 'ferry-arcade-south', 'embarcadero-north-fog', 'bay-bridge-under'] },
  { id: 'wharf', title: 'The Wharf and Russian Hill', views: ['pier39-garage', 'jefferson-street', 'aquatic-park-fog', 'hyde-turnaround', 'cable-car-hill', 'alcatraz-headlands'] },
  { id: 'marina', title: 'The Marina', views: ['marina-blvd-day', 'marina-blvd-west-dusk', 'marina-blvd-houses', 'yacht-harbor-air', 'palace-fine-arts', 'crissy-to-bridge'] },
  { id: 'bridge', title: 'The Bridge and the Hills', views: ['golden-gate-fort-point', 'golden-gate-fort-point-dusk', 'golden-gate-air-800', 'coit-north-beach', 'coit-night', 'downtown-air-800'] },
  { id: 'civic', title: 'Civic Center and Alamo Square', views: ['city-hall', 'residential-dusk', 'alamo-postcard', 'alamo-postcard-night', 'alamo-air-300', 'sutro-hill'] },
  { id: 'park', title: 'Golden Gate Park', views: ['ggp-conservatory', 'ggp-de-young', 'ggp-bandshell', 'ggp-academy-100', 'ggp-concourse-air', 'panhandle-fell'] },
]);

/** Postcards taken from the air: only fly mode reaches their camera. */
export const AIR = Object.freeze(['yacht-harbor-air', 'golden-gate-air-800', 'downtown-air-800', 'ggp-concourse-air', 'alamo-air-300', 'ggp-academy-100', 'alcatraz-headlands', 'oracle-park-air']);

export function playableViews(views, params) {
  const flight = flightAvailable(params);
  return views.filter(v => v.eye && v.target && (flight || !AIR.includes(v.id)));
}

/** The badge and My photos show the same list. Keep captured aerial photos
 * accessible after they leave the recent roll, even in a street-only album. */
export function galleryPhotos(roll, found, available) {
  const photos = new Map();
  for (const photo of roll.slice().reverse()) {
    if (!photos.has(photo.key)) photos.set(photo.key, photo);
  }
  for (const id of AIR) {
    const photo = found[id];
    if (!available.has(id) && typeof photo?.key === 'string' && !photos.has(photo.key)) {
      photos.set(photo.key, { ...photo, postcards: [id] });
    }
  }
  return [...photos.values()];
}

/** Rewards, in cents, booked once each on the taxi meter (meter.adjust is idempotent by id). */
export const REWARD = Object.freeze({ postcard: 2500, page: 10000 });
export const rewardId = (id) => 'album:' + id;
export const pageRewardId = (pageId) => 'album-page:' + pageId;

/** The weathers in which a postcard can be taken. Daylight postcards take any weather. */
const WEATHER_OK = Object.freeze({ night: ['night'], dusk: ['dusk', 'blue-hour'], fog: ['fog'] });
export const weatherOk = (view, weather) => !WEATHER_OK[view.weather] || WEATHER_OK[view.weather].includes(weather);

export const MIN_AIR_HEIGHT = 40;      // metres above the ground for an air postcard
export const FRAME_SHARE = 0.92;       // the subject must sit inside this share of the half frame
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** The postcard's own camera distance (eye to subject). */
export const viewDistance = (view) => len(sub(view.target, view.eye));
/** How near the photo's camera must be to the postcard's camera. */
export const reachRadius = (view) => clamp(0.3 * viewDistance(view), 35, 250);
/** How near the camera must be to the subject itself (sights up to 300 m away; 0 for long views). */
export const subjectRadius = (view) => (viewDistance(view) <= 300 ? Math.max(30, 1.6 * viewDistance(view)) : 0);

/**
 * Where the subject sits in a camera's frame: { along, off } with off 0 at the centre and 1 at the
 * nearer frame edge (the short side), or null when it is behind the camera.
 * shot: { eye: [x,y,z], forward: unit [x,y,z], fov: vertical degrees, aspect }.
 */
export function framing(target, shot) {
  const v = sub(target, shot.eye), d = len(v);
  if (d < 1e-6) return null;
  const along = dot(v, shot.forward) / d;
  if (along <= 0) return null;
  const angle = Math.acos(clamp(along, -1, 1));
  const half = (shot.fov * Math.PI) / 360;
  const halfH = Math.atan(Math.tan(half) * (shot.aspect ?? 1));
  return { along, off: angle / Math.min(half, halfH), distance: d };
}

/**
 * Whether one photo collects one postcard, and how well: { ok, score, why }.
 * shot: { eye, forward, fov, aspect, weather, height (camera metres above the ground) }.
 */
export function judge(view, shot) {
  if (!view?.eye || !view?.target) return { ok: false, score: 0, why: 'no camera' };
  const f = framing(view.target, shot);
  if (!f || f.off > FRAME_SHARE) return { ok: false, score: 0, why: 'frame' };
  const toEye = len(sub(shot.eye, view.eye)), reach = reachRadius(view), near = subjectRadius(view);
  const close = toEye <= reach || (near > 0 && f.distance <= near);
  if (!close) return { ok: false, score: 0, why: 'far' };
  if (AIR.includes(view.id) && !((shot.height ?? 0) >= MIN_AIR_HEIGHT)) return { ok: false, score: 0, why: 'air' };
  if (!weatherOk(view, shot.weather)) return { ok: false, score: 0, why: 'weather' };
  const score = 1 - 0.5 * f.off - 0.5 * Math.min(1, toEye / Math.max(reach, near || reach));
  return { ok: true, score: Math.round(score * 1000) / 1000, why: 'ok' };
}

/** Every postcard one photo collects, best first: [{ id, score }]. */
export function matchShot(views, shot) {
  const hits = [];
  for (const view of views) {
    const j = judge(view, shot);
    if (j.ok) hits.push({ id: view.id, score: j.score });
  }
  return hits.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}

/**
 * The postcards near enough to frame from here (the photo mode's guide): views whose closeness and
 * weather and air rules are met, with where the subject is in the frame. [{ id, off, inFrame }].
 */
export function framable(views, shot) {
  const out = [];
  for (const view of views) {
    const j = judge(view, { ...shot, forward: unitTo(shot.eye, view.target) });
    if (!j.ok) continue;
    const f = framing(view.target, shot);
    out.push({ id: view.id, off: f ? f.off : Infinity, inFrame: Boolean(f && f.off <= FRAME_SHARE) });
  }
  return out.sort((a, b) => a.off - b.off || a.id.localeCompare(b.id));
}
function unitTo(a, b) { const v = sub(b, a), d = len(v) || 1; return [v[0] / d, v[1] / d, v[2] / d]; }

/** The album's pages with the views of the postcards file filled in; a "More" page takes the rest. */
export function albumPages(views) {
  const byId = new Map(views.map(v => [v.id, v]));
  const used = new Set();
  const pages = PAGES.map(p => ({ ...p, views: p.views.filter(id => byId.has(id)).map(id => (used.add(id), byId.get(id))) }));
  const rest = views.filter(v => !used.has(v.id));
  if (rest.length) pages.push({ id: 'more', title: 'More of the city', views: rest });
  return pages.filter(p => p.views.length);
}

/** Progress: { found, total, pages: [{ id, found, total, done }] }. found: a Set or an object of ids. */
export function progress(pages, found) {
  const has = (id) => (found instanceof Set ? found.has(id) : Object.hasOwn(found ?? {}, id));
  const list = pages.map(p => {
    const n = p.views.filter(v => has(v.id)).length;
    return { id: p.id, found: n, total: p.views.length, done: n === p.views.length };
  });
  return { found: list.reduce((s, p) => s + p.found, 0), total: list.reduce((s, p) => s + p.total, 0), pages: list };
}

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
/** Compass word from a to b in the game frame (north is -z). */
export function compass(from, to) {
  const bearing = Math.atan2(to[0] - from[0], -(to[2] - from[2]));
  return COMPASS[((Math.round(bearing / (Math.PI / 4)) % 8) + 8) % 8];
}
export function distanceWords(m) {
  return m < 950 ? Math.max(10, Math.round(m / 10) * 10) + ' m' : (m / 1000).toFixed(m < 9950 ? 1 : 0) + ' km';
}

/** The hint under an empty frame: how and when to take it, and where it is from the player. */
export function hint(view, from) {
  const when = { night: 'at night', dusk: 'at dusk', fog: 'in the fog' }[view.weather];
  const how = AIR.includes(view.id) ? 'Take it from the air (Fly around)' : 'Stop there and take a photo';
  const parts = [when ? how + ' ' + when : how];
  if (from) {
    const spot = AIR.includes(view.id) ? view.target : view.eye;
    const d = Math.hypot(spot[0] - from[0], spot[2] - from[2]);
    parts.push(d < 60 ? 'You are here' : distanceWords(d) + ' ' + compass(from, spot) + ' of you');
  }
  return parts.join(' · ');
}
