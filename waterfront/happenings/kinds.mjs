// The kinds of happening (waterfront/happenings): what each asks, what it pays, how long its clock is, its lines,
// and how one is made from the city around the cab. Pure: no DOM, no three.js, no clock, no Math.random (the
// caller hands in its seeded `rand`).
//
//   drive-by   get to the place before the clock runs out
//   slow zone  drive the marked blocks of one street under 15 mph, no bump on the way
//   convoy     three stops in order along real streets
//   photo op   a sight with a street near it: take its photo (photo mode, P) from close enough
//   hot spot   a Playground challenge near the cab: a run of it in time pays double career XP
//   rush       pick up a rider in the named district in time: that fare pays a bonus at the drop-off
//
// Every place is 500 to 1,800 m from the cab (places.mjs pickCorner), every clock 2 to 5 minutes of play, every pay
// $15 to $40 (a fare pays about $20 to $40) and 40 to 250 XP. Nothing is put on the street: a happening is a ring
// on the map and a line on the HUD.
import { districtAt, nearestCorner, pickCorner, pointAlong, walkStreets } from './places.mjs';
import { distanceText, withinText } from '../units.mjs';
import { NEAR_M } from '../loops/offer.mjs';

/** 15 mph in metres a second: the slow zone's limit. */
export const SLOW_MPS = 6.7056;
/** How near (m) the cab must come to a drive-by's place or a convoy's stop. */
export const REACH_M = 30;
/** A rush's riders are anywhere this near (m) to its place. */
export const RUSH_M = 800;
/** A photo op's sight must be photographed from this near at most (m; nearer when the sight's own range is smaller). */
export const PHOTO_M = 450;
/** The photo hunt's sights a photo op never names: their names are a company's (the game keeps no brand in its own lines). */
export const PHOTO_SKIP = Object.freeze(new Set(['salesforce', 'oracle', 'transamerica']));
/** Every place is this far from the cab (m). */
export const RING = Object.freeze({ min: 500, max: 1800 });
/** A hot spot's challenge starts this far from the cab (m). */
export const HOT_RING = Object.freeze({ min: 500, max: 1800 });

const TONE = Object.freeze({ coral: '#ff8a6b', blue: '#62b8ff', violet: '#b99bff', pink: '#ff5fb4', gold: '#f7c774', mint: '#96f3d1' });

/**
 * The kinds. label: the card's word; ask: what to do, in a few words; glyph: one letter on the map and the notes;
 * weight: how often it is dealt (when it can be); lines: [title, the story, what to do] ({street}, {district}, {sight},
 * {challenge}, {clock} are filled in; the HUD shows the story alone, its card says what to do anyway). A photo op has its
 * own lines for fog.
 */
export const KINDS = Object.freeze({
  driveby: {
    id: 'driveby', toneName: 'coral', label: 'Swing by', ask: 'Get there', glyph: '!', tone: TONE.coral, weight: 3,
    lines: [
      ['Food-truck rally', 'A robot food-truck rally on {street}. The trucks are lost.', 'Be there in {clock}.'],
      ['Seed-round party', 'Two founders raised $40 million for an app that writes thank-you notes.', 'Their party on {street} ends in {clock}.'],
      ['Unicorn sighting', 'A startup on {street} just hit a billion-dollar valuation with nine users.', 'Swing by in {clock}.'],
      ['Robot dog meetup', 'Forty robot dogs and their product managers meet on {street}. None of them fetch.', 'Be there in {clock}.'],
      ['Pivot party', 'A crypto startup on {street} is pivoting to AI, then to kombucha.', 'The party lasts {clock}.'],
      ['Hackathon demo', 'A weekend hackathon on {street} just shipped its fourth to-do app.', 'Cheer them on: be there in {clock}.'],
    ],
  },
  slow: {
    id: 'slow', toneName: 'blue', label: 'Slow zone', ask: 'Under 15 mph', glyph: 'S', tone: TONE.blue, weight: 2,
    lines: [
      ['Launch line', 'The line for the Orbly Ring 2 (the Orbly Ring 1, in beige) runs down {street}.', 'Drive the blocks under 15 mph, no bumps.'],
      ['Street fair', 'A street fair on {street}: kettle corn, vinyl and a booth selling a subscription to the kettle corn.', 'Under 15 mph through it.'],
      ['Walking meeting', 'A Series B walking meeting fills {street}. They are "aligning".', 'Creep past under 15 mph, no bumps.'],
      ['Delivery-bot parade', 'Sixty delivery bots on a team-building walk down {street}.', 'Under 15 mph the whole way, no bumps.'],
      ['Sidewalk AI demo', 'A drone startup is demoing "sidewalk-aware AI" on {street}.', 'Show it how: under 15 mph, no bumps.'],
    ],
  },
  convoy: {
    id: 'convoy', toneName: 'violet', label: 'Convoy', ask: 'Lead the way', glyph: 'C', tone: TONE.violet, weight: 2,
    lines: [
      ['Lost robotaxi', 'Robotaxi Unit 7 is lost and too proud to ask.', 'Lead it: three stops in order, from {street}.'],
      ['Investor tour', 'A VC wants a "ground truth" tour of blocks he only knows from a slide.', 'Three stops in order, from {street}.'],
      ['Wedding limo', 'A self-driving wedding limo forgot the route.', 'Lead the way: three stops in order, from {street}.'],
      ['Press-tour bus', 'A driverless bus on a press tour lost its own map.', 'Lead it: three stops in order, from {street}.'],
    ],
  },
  photo: {
    id: 'photo', toneName: 'pink', label: 'Photo op', ask: 'Snap it', glyph: 'P', tone: TONE.pink, weight: 2,
    lines: [
      ['{sight} photo op', 'A growth hacker needs {sight} for a slide called "Why SF".', 'Take the photo in {clock}.'],
      ['{sight} photo op', 'An AI art startup wants one real photo of {sight} to learn from.', 'Take it in {clock}.'],
      ['{sight} photo op', 'A travel app with no travel in it needs a picture of {sight}.', 'Take it in {clock}.'],
    ],
    fog: [
      ['{sight} in the fog', 'Fog over {sight}. An influencer bot needs a real photo to prove it is not a bot.', 'Take it in {clock}.'],
      ['{sight} in the fog', 'The fog is in. A weather startup with no weather data wants {sight} in it.', 'Take the photo in {clock}.'],
    ],
  },
  hotspot: {
    id: 'hotspot', toneName: 'gold', label: 'Hot spot', ask: 'Double XP', glyph: '×2', tone: TONE.gold, weight: 2,
    lines: [
      ['Hot spot: {challenge}', '{challenge} is trending on a leaderboard app with no other features.', 'Double XP for a run in {clock}.'],
      ['Hot spot: {challenge}', 'A scout from a self-driving startup is watching {challenge}.', 'Double XP for a run in {clock}.'],
      ['Hot spot: {challenge}', 'A fitness-band startup streams {challenge} live to eleven viewers.', 'Double XP for a run in {clock}.'],
    ],
  },
  rush: {
    id: 'rush', toneName: 'mint', label: 'Rush', ask: 'Pick up a rider', glyph: 'R', tone: TONE.mint, weight: 2,
    lines: [
      ['Demo day rush', 'Demo day just ended in {district}: riders everywhere.', 'Pick one up there in {clock} for a bonus.'],
      ['All-hands rush', 'A 900-person all-hands just let out in {district}. Nobody read the agenda.', 'Pick up a rider there in {clock}.'],
      ['Offsite rush', 'A "flat hierarchy" offsite just ended in {district}.', 'Pick up a rider there in {clock} for a bonus.'],
    ],
  },
});
export const KIND_IDS = Object.freeze(Object.keys(KINDS));

/** The kinds whose place is a part of the city, not a spot (loops/offer.mjs). */
export const AREAS = Object.freeze(new Set(['photo', 'rush']));

/** Seconds as the clock reads: "2:41". */
export function clockText(ticks) {
  const s = Math.max(0, Math.ceil((Number.isFinite(ticks) ? ticks : 0) / 60));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}
export { distanceText, withinText };
/** A line with its {words} filled in (a word with no value is left as it is: a spec catches it). */
export function fill(text, words) {
  return String(text).replace(/\{(\w+)\}/g, (m, k) => (words[k] !== undefined && words[k] !== null ? String(words[k]) : m));
}

// ---------------------------------------------------------------- what the HUD's card says
export const MPH = 2.23694;
/** What the second line says now, from the live happening and the car. */
export function askText(h, car, paused) {
  const k = KINDS[h.kind];
  if (h.state === 'done') return h.xp ? 'Made it · ' + h.xp + ' XP' : 'Made it';
  if (h.state === 'missed') return 'Another comes soon.';
  if (paused) return h.kind === 'rush' && h.aboard ? 'Rider aboard: bonus at the drop-off' : 'Paused while you are busy';
  switch (h.kind) {
    case 'slow': return h.pass ? Math.round(Math.abs(car?.speed ?? 0) * MPH) + ' mph' + (Math.abs(car?.speed ?? 0) > SLOW_MPS ? ': slow down' : ': keep it under 15') : 'Drive the blocks under 15 mph';
    case 'convoy': return 'Stop ' + Math.min(3, (h.next ?? 0) + 1) + ' of 3';
    case 'photo': return car && Math.hypot(car.x - h.x, car.z - h.z) <= h.r ? 'In range: take the photo' : 'Get within ' + withinText(h.r) + ', take a photo';
    case 'rush': return h.aboard ? 'Rider aboard: bonus at the drop-off' : car && Math.hypot(car.x - h.x, car.z - h.z) <= h.r ? 'Pick up a rider here' : 'Pick up a rider in ' + (h.district?.name ?? 'the area');
    case 'hotspot': return 'Double XP for a run';
    default: return k?.ask ?? '';
  }
}

/** How far the player is from what to do next (m), or null when the place is not the point now. */
export function awayOf(h, car) {
  if (!car || h.state !== 'live') return null;
  if (h.kind === 'rush' && h.aboard) return null;
  if (h.kind === 'slow') return h.pass ? null : Math.max(0, h.off ?? Math.hypot(car.x - h.x, car.z - h.z));
  if (h.kind === 'photo' || h.kind === 'rush') return Math.max(0, Math.hypot(car.x - h.x, car.z - h.z) - h.r);
  const t = h.kind === 'convoy' ? h.stops[h.next] ?? h.target : h;
  return Math.hypot(car.x - t.x, car.z - t.z);
}
/** A phone's one line: the title, then what to do once the player is there (a phone has no second line). */
export function lineText(h, car) {
  if (h.state !== 'live') return h.title;
  switch (h.kind) {
    case 'slow': return h.pass || (awayOf(h, car) ?? Infinity) <= NEAR_M ? 'Under 15 mph' : h.title;
    case 'convoy': return h.next ? 'Stop ' + Math.min(3, h.next + 1) + ' of 3' : h.title;
    case 'photo': return awayOf(h, car) === 0 ? 'Take the photo' : h.title;
    case 'rush': return h.aboard ? 'Bonus at the drop-off' : awayOf(h, car) === 0 ? 'Pick up a rider here' : h.title;
    default: return h.title;
  }
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round5 = (s) => Math.round(s / 5) * 5;
/** The clock for a place `d` m away (straight): the streets are about 1.4 times longer, driven at about 10 m/s, and 30 s to spare. */
export function clockSeconds(d, extra = 0, lo = 120, hi = 300) {
  return clamp(round5(30 + (d * 1.4) / 10 + extra), lo, hi);
}
/** A drive-by's pay: $15 at 500 m to $30 at 1,800 m, in whole dollars. */
export const drivebyCents = (d) => clamp(Math.round((15 + (15 * (d - RING.min)) / (RING.max - RING.min))) * 100, 1500, 3000);
/** The XP each kind names (a hot spot names the run's own XP: double, with what the career pays for the run). */
export const XP = Object.freeze({ driveby: (d) => clamp(Math.round(60 + (40 * (d - RING.min)) / (RING.max - RING.min)), 60, 100), slow: 110, convoy: 150, photo: 90, rush: 80 });
export const CENTS = Object.freeze({ slow: 3000, convoy: 4000, photo: 2500, hotspot: 2000, rush: 2500 });

/** A run's career XP from its challenge event (career/xp.mjs: 15 a run, 40 a new best, the medal steps 150, 250, 400). */
export function runXp(e) {
  const TIER = { bronze: 1, silver: 2, gold: 3 }, STEP = [0, 150, 250, 400];
  let xp = e?.isNew ? 40 : 15;
  const had = TIER[e?.previousMedal] ?? 0, got = TIER[e?.medal] ?? 0;
  for (let t = had + 1; t <= got; t++) xp += STEP[t];
  return xp;
}

const pickOf = (list, rand) => list[Math.min(list.length - 1, Math.floor(rand() * list.length))];
const words = (h, extra = {}) => ({ street: h.street ?? 'the street', district: h.district?.name ?? 'this part of town', clock: clockText(h.total), ...extra });

/**
 * Make one happening of `kind` from the city around the cab, or null when the city has none here now.
 * env: { here {x, z}, streets (places.mjs), water(x, z), districts (districts.json), sights ([{ id, name, x, z, range,
 * corner }]: places.mjs photoSights), photo (the album's photo mode is there), challenges ([{ id, name, x, z }]
 * near the cab), weather, avoid ([{x, z}]: the last places) }.
 * Returns { kind, title, story, line (the story and what to do), x, z, r, street, district, total (ticks), cents, xp, target {x, z} | {id}, ...the kind's parts }.
 */
export function makeHappening(kind, env, rand) {
  const k = KINDS[kind], here = env?.here;
  if (!k || !here || !Number.isFinite(here.x) || !Number.isFinite(here.z)) return null;
  const corner = () => pickCorner(env.streets, here, rand, { ...RING, water: env.water, avoid: env.avoid ?? [] });
  const base = (c, extra) => ({ kind, x: c.x, z: c.z, street: c.street ?? null, district: districtAt(env.districts, c.x, c.z), ...extra });
  const finish = (h, set = k.lines, more = {}) => {
    const [title, story, ask] = pickOf(set, rand);
    const w = words(h, more);
    return { ...h, title: fill(title, w), story: fill(story, w), line: fill(story + ' ' + ask, w) };
  };
  switch (kind) {
    case 'driveby': {
      const c = corner();
      if (!c) return null;
      const d = Math.hypot(c.x - here.x, c.z - here.z);
      return finish(base(c, { r: REACH_M, total: clockSeconds(d) * 60, cents: drivebyCents(d), xp: XP.driveby(d), target: { x: c.x, z: c.z } }));
    }
    case 'slow': {
      // (a few corners: not every corner has 220 m of one street the legal way)
      for (let t = 0; t < 4; t++) {
        const c = corner();
        if (!c) return null;
        const zone = walkStreets(env.streets, c.node, rand, { want: 320, most: 420, least: 220, sameName: true });
        if (!zone) continue;
        const d = Math.hypot(c.x - here.x, c.z - here.z);
        return finish(base(c, { street: zone.streets[0] ?? c.street, r: 14, zone, pass: null, share: 0, total: clockSeconds(d, zone.length / 5, 150, 300) * 60, cents: CENTS.slow, xp: XP.slow, target: { x: c.x, z: c.z } }));
      }
      return null;
    }
    case 'convoy': {
      for (let t = 0; t < 4; t++) {
        const c = corner();
        if (!c) return null;
        const way = walkStreets(env.streets, c.node, rand, { want: 900, most: 1100, least: 650, sameName: false });
        if (!way) continue;
        const stops = [0, way.length / 2, way.length].map((s) => pointAlong(way, s));
        const d = Math.hypot(c.x - here.x, c.z - here.z);
        return finish(base(c, { r: REACH_M, way, stops, next: 0, total: clockSeconds(d, (way.length * 1.2) / 9, 180, 300) * 60, cents: CENTS.convoy, xp: XP.convoy, target: { x: stops[0].x, z: stops[0].z } }));
      }
      return null;
    }
    case 'photo': {
      if (!env.photo) return null;
      const ring = (env.sights ?? []).filter((s) => {
        if (PHOTO_SKIP.has(s.id)) return false;
        const d = Math.hypot(s.x - here.x, s.z - here.z);
        return d >= RING.min && d <= RING.max && !(env.avoid ?? []).some((p) => p && Math.hypot(p.x - s.x, p.z - s.z) < 250);
      });
      if (!ring.length) return null;
      const s = pickOf(ring, rand);
      // (from close enough: never farther than the sight's own range, and always reachable from its street)
      const reach = Math.round(Math.min(s.range ?? PHOTO_M, Math.max(PHOTO_M, s.corner.d + 120)));
      const d = Math.hypot(s.x - here.x, s.z - here.z);
      const fog = env.weather === 'fog' && k.fog;
      return finish({ kind, x: s.x, z: s.z, street: null, district: districtAt(env.districts, s.x, s.z), r: reach, sight: { id: s.id, name: s.name }, total: clockSeconds(Math.max(0, d - reach), 45, 150, 300) * 60, cents: CENTS.photo, xp: XP.photo, target: { x: s.corner.x, z: s.corner.z } }, fog ? k.fog : k.lines, { sight: s.name });
    }
    case 'hotspot': {
      const ring = (env.challenges ?? []).filter((c) => {
        const d = Math.hypot(c.x - here.x, c.z - here.z);
        return c.id && c.name && d >= HOT_RING.min && d <= HOT_RING.max;
      });
      if (!ring.length) return null;
      const c = pickOf(ring, rand);
      return finish({ kind, x: c.x, z: c.z, street: null, district: districtAt(env.districts, c.x, c.z), r: 25, challenge: { id: c.id, name: c.name }, total: 240 * 60, cents: CENTS.hotspot, xp: 0, target: { id: c.id } }, k.lines, { challenge: c.name });
    }
    case 'rush': {
      const c = corner();
      if (!c) return null;
      const district = districtAt(env.districts, c.x, c.z);
      if (!district) return null;
      const d = Math.hypot(c.x - here.x, c.z - here.z);
      return finish({ ...base(c, {}), district, r: RUSH_M, aboard: null, wait: 0, total: clockSeconds(Math.max(0, d - RUSH_M / 2), 60, 150, 300) * 60, cents: CENTS.rush, xp: XP.rush, target: { x: c.x, z: c.z } });
    }
    default: return null;
  }
}

/** The nearest street corner to a point (the waypoint of a place that is not on a street itself). */
export const cornerNear = (streets, x, z) => nearestCorner(streets, x, z, 300);
