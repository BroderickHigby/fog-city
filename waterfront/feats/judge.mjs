// The judge: when is a feat done. Pure: no DOM, no clock, no storage; every timer is in sim ticks (60 a second), so a
// paused or stepped game counts the same. Two doors:
//
//   step(car, facts, ticks, rec, totals, out)   once a drawn frame: the car's air, the places, whole streets in one go,
//                                                the clean miles, the districts. Allocates nothing.
//   event(type, e, facts, rec, totals, out)     a fact from the game's event bus (a fare, a banked chain, a relic...).
//
// Both push the ids of feats that are done now (and not yet in rec.done) into `out`, and change `rec` (the save
// record's data: record.mjs) where a count goes up; `changed` tells the caller to save soon. Whoever calls marks the
// feat done, tells the career and shows the note (index.js).
// `facts` = { ok (the player drives: at the wheel, no autopilot), pause (a menu is open), weather (art/presets.js id),
// shift (a fare shift is on), relicSet(id) (the set of a relic, or null) }.
//
// What never counts: a frame where the player does not drive (the autopilot, the ride-along, on foot, a menu), and a
// place reached by a jump of the car (the map's "Jump there", R, a test placing it): the car must have driven
// RULES.since metres itself since. A teleport or a reset also ends every try in progress.
import { HILLTOPS, ROUTES, SIGHTS, WEATHERS } from './places.mjs';
import { FOOT, MILE } from '../units.mjs';

export const RULES = Object.freeze({
  // Air (ticks off the ground; the flow chain's own tiers are 20, 50 and 100): a jump counts from `jump` ticks.
  lift: 60, hang: 120, jump: 30, long: 80 * FOOT,
  // A stuck landing: after `stick` ticks of air, down this soft (m/s) and this level (rad, rad/s, sideways share of the
  // speed), then no scrape for `quiet` ticks.
  stick: 60, landing: 4.5, roll: 0.15, yaw: 0.5, slip: 0.2, quiet: 30,
  // Three jumps within this many ticks, no scrape between.
  triple: 1200,
  // Clean miles (m) in one drive, the lifetime miles.
  cleanShort: 2 * MILE, cleanLong: 6 * MILE, miles: 30,
  // Metres the car must have driven itself before a place counts (after a jump of the car, the autopilot, a menu).
  since: 60,
  // A jump of the car: further than it can drive (m, and a share of its speed), or a stand where it was fast.
  slack: 25, factor: 2, stop: 8, brake: 0.3,
  // The districts are looked at every this many ticks.
  districtEvery: 60,
  // Counts.
  fares10: 10, fares50: 50, shiftLong: MILE, shift: 5, requests: 5, happenings: 3, nightRelics: 3,
  medals5: 5, districts20: 20, courses: 3, jumps: 25,
  flowX3: 3, flowX5: 5, flowMoves: 20, flowCents: 5000,
  // Around town: lost items given back, the coin viewers (viewers/places.mjs has seven), a startup's exit multiple,
  // the stakes open at once (angel/ allows four).
  returns: 10, lookouts: 7, unicorn: 10, stakes: 4,
});

const size = (o) => { let n = 0; for (const k in o) if (o[k]) n++; return n; };
/** How many of `ids` are in the map `o` (an id list of the game's own, so a stale id in the record does not count). */
const among = (o, ids) => { let n = 0; for (const id of ids) if (o[id]) n++; return n; };

/**
 * The numbers the game decides (filled in by index.js from the Playground, the album, the relics and the districts):
 * the districts with a challenge, the album's pages, the relic sets, the city's districts. An empty list means "not
 * known yet": the feat waits.
 */
export function createTotals({ medalDistricts = [], albumPages = [], relicSets = [], cityDistricts = [] } = {}) {
  return { medalDistricts: [...medalDistricts], albumPages: [...albumPages], relicSets: [...relicSets], cityDistricts: [...cityDistricts] };
}

/** The feats that count toward a number: id -> (rec, totals) => [have, need]. The page shows the same numbers. */
export const COUNTS = Object.freeze({
  'air-25': (r) => [r.n.jumps, RULES.jumps],
  'hills-4': (r) => [among(r.hills, HILL_IDS), 4],
  'hills-8': (r) => [among(r.hills, HILL_IDS), HILLTOPS.length],
  'st-50k': (r) => [Math.floor(r.n.metres / MILE), RULES.miles],
  'sky-all-weather': (r) => [among(r.weathers, WEATHERS), WEATHERS.length],
  'cab-10': (r) => [r.n.fares, RULES.fares10],
  'cab-50': (r) => [r.n.fares, RULES.fares50],
  'cab-requests': (r) => [r.n.requests, RULES.requests],
  'cab-happenings': (r) => [r.n.happenings, RULES.happenings],
  'city-medals-5': (r, t) => [t.medalDistricts.length ? among(r.medals, t.medalDistricts) : size(r.medals), RULES.medals5],
  'city-medals-all': (r, t) => [among(r.medals, t.medalDistricts), t.medalDistricts.length],
  'city-album': (r, t) => [among(r.pages, t.albumPages), t.albumPages.length],
  'city-relic-sets': (r, t) => [among(r.sets, t.relicSets), t.relicSets.length],
  'city-districts-20': (r, t) => [t.cityDistricts.length ? among(r.districts, t.cityDistricts) : size(r.districts), RULES.districts20],
  'city-districts-all': (r, t) => [among(r.districts, t.cityDistricts), t.cityDistricts.length],
  'city-dax': (r) => [size(r.courses), RULES.courses],
  'lost-ten': (r) => [r.n.returns, RULES.returns],
  'grip-both': (r) => [among(r.legs, LEGS), LEGS.length],
  'view-all': (r) => [size(r.lookouts), RULES.lookouts],
});
const HILL_IDS = HILLTOPS.map((h) => h.id);
/** The cable car's two directions (gripman/goals.mjs LEGS). */
const LEGS = Object.freeze(['outbound', 'inbound']);
const COUNT_IDS = Object.keys(COUNTS);

/** [have, need] for a feat that counts toward a number, or null. `need` 0: not known yet. */
export function progressOf(id, rec, totals) {
  const f = COUNTS[id];
  if (!f) return null;
  const [have, need] = f(rec, totals);
  return [Math.max(0, Math.min(have, need || have)), need];
}

/** The count feats of `feats` that are begun and not done, the nearest to done first: [{ feat, have, need }]. */
export function begunFeats(feats, rec, totals) {
  const out = [];
  for (const feat of feats) {
    const p = rec.done[feat.id] ? null : progressOf(feat.id, rec, totals);
    if (p && p[0] > 0 && p[0] < p[1]) out.push({ feat, have: p[0], need: p[1] });
  }
  return out.sort((a, b) => b.have / b.need - a.have / a.need);
}

/** Every count feat whose number is reached (after a record was read or filled in from the game). */
export function countFeats(rec, totals, out) {
  for (const id of COUNT_IDS) {
    if (rec.done[id]) continue;
    const [have, need] = COUNTS[id](rec, totals);
    if (need > 0 && have >= need) out.push(id);
  }
  return out;
}

/** Is the segment a-b within r of point g? (the car's way since the last frame: a slow frame does not jump a gate) */
export function nearSegment(ax, az, bx, bz, gx, gz, r) {
  const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
  let t = len2 > 1e-9 ? ((gx - ax) * dx + (gz - az) * dz) / len2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const px = ax + dx * t - gx, pz = az + dz * t - gz;
  return px * px + pz * pz <= r * r;
}

/** Ray casting (src/sim/world.ts pointInPolygon, here so this file has no TypeScript import). */
function inRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
/** Is (x, z) in the district `d` = { bbox: [x0, z0, x1, z1], polygons: [[outer, ...holes]] }? */
export function inDistrict(d, x, z) {
  const b = d.bbox;
  if (!b || x < b[0] || x > b[2] || z < b[1] || z > b[3]) return false;
  for (const [outer, ...holes] of d.polygons ?? []) {
    if (!outer || !inRing(x, z, outer)) continue;
    let hole = false;
    for (const h of holes) if (inRing(x, z, h)) { hole = true; break; }
    if (!hole) return true;
  }
  return false;
}

const ROUTE_FEAT = Object.freeze({ filbert: 'hill-filbert', '22nd': 'hill-22nd', lombard: 'hill-lombard', hyde: 'st-hyde', market: 'st-market', embarcadero: 'st-embarcadero', 'great-hwy': 'st-great-hwy' });
const SIGHT_FEAT = Object.freeze({ coit: 'sky-coit-night', 'gg-south': 'sky-gg-dusk', 'peaks-fog': 'sky-peaks-fog' });
const BEACH = ROUTES.find((r) => r.id === 'great-hwy');

/**
 * A judge. `districts`: the city's districts ([{ id, bbox, polygons }]: ctx.geography.districts.districts) or empty;
 * `inline`: look them up in step() (true), or leave it to lookNow() when wantsLook() (the game does it in an idle
 * slice: a district's outline is up to 3,000 points). The lists are the game's (places.mjs); a test may hand in its own.
 */
export function createJudge({ hills = HILLTOPS, routes = ROUTES, sights = SIGHTS, districts = [], inline = true } = {}) {
  const s = {
    fresh: true, tick: 0, x: 0, z: 0, v: 0, hits: 0, people: 0,
    since: 0, clean: 0,
    air: 0, airDead: false, takeX: 0, takeZ: 0, gx: 0, gz: 0, stickWait: 0,
    jumpsAt: [-1e9, -1e9],
    routes: routes.map(() => ({ dir: 0, next: 0, idle: 0 })),
    slow: 0, district: -1, want: false, wantX: 0, wantZ: 0,
    shiftOn: false, shiftFares: 0, shiftMetres: 0, shiftClean: true,
    nightRelics: 0, lastWeather: null,
    changed: false, soft: false,
  };
  const push = (rec, out, id) => { if (!rec.done[id] && !out.includes(id)) out.push(id); };
  const hillIds = hills.map((h) => h.id);

  /** Forget every try in progress (a jump of the car, the autopilot, a menu, on foot). */
  function drop() {
    s.since = 0; s.clean = 0;
    s.air = 0; s.airDead = false; s.stickWait = 0;
    s.jumpsAt[0] = s.jumpsAt[1] = -1e9;
    for (const t of s.routes) t.dir = 0;
  }
  function baseline(car, v) {
    s.x = car.x; s.z = car.z; s.v = v;
    s.hits = car.hits ?? 0; s.people = car.personBumps ?? 0;
    s.gx = car.x; s.gz = car.z;
  }

  function land(car, v, hit, rec, totals, out) {
    const air = s.air;
    s.air = 0;
    if (s.airDead || hit) { s.airDead = false; s.jumpsAt[0] = s.jumpsAt[1] = -1e9; return; }
    if (air < RULES.jump) return;
    rec.n.jumps++; s.changed = true;
    if (rec.n.jumps >= RULES.jumps) push(rec, out, 'air-25');
    if (Math.hypot(car.x - s.takeX, car.z - s.takeZ) >= RULES.long) push(rec, out, 'air-long');
    // (three jumps: the two before this one are remembered, and all three fit in RULES.triple ticks)
    if (s.tick - s.jumpsAt[0] <= RULES.triple) push(rec, out, 'air-triple');
    s.jumpsAt[0] = s.jumpsAt[1]; s.jumpsAt[1] = s.tick;
    const lateral = car.lateral ?? 0;
    if (air >= RULES.stick && (car.landingSpeed ?? 99) <= RULES.landing && Math.abs(car.roll ?? 0) <= RULES.roll
      && Math.abs(car.yawRate ?? 0) <= RULES.yaw && Math.abs(lateral) <= RULES.slip * Math.max(v, 1)) s.stickWait = RULES.quiet;
  }

  function places(px, pz, x, z, ticks, hit, facts, rec, totals, out) {
    const ok = s.since >= RULES.since;
    // Hilltops (once each, kept in the record).
    if (ok) {
      for (const h of hills) {
        if (rec.hills[h.id] || !nearSegment(px, pz, x, z, h.x, h.z, h.r)) continue;
        rec.hills[h.id] = 1; s.changed = true;
        if (h.id === 'twin-peaks') push(rec, out, 'hill-twin');
        const n = among(rec.hills, hillIds);
        if (n >= 4) push(rec, out, 'hills-4');
        if (n >= hills.length) push(rec, out, 'hills-8');
      }
      // Sights at a time of day.
      for (const g of sights) {
        const id = SIGHT_FEAT[g.id];
        if (!id || rec.done[id] || !g.weathers.includes(facts.weather)) continue;
        if (nearSegment(px, pz, x, z, g.x, g.z, g.r)) push(rec, out, id);
      }
      if (facts.weather === 'morning' && BEACH && !rec.done['sky-dawn-beach']) {
        for (const [gx, gz] of BEACH.gates) if (nearSegment(px, pz, x, z, gx, gz, BEACH.r)) { push(rec, out, 'sky-dawn-beach'); break; }
      }
    }
    // Whole streets in one go: the next gate in order; a gate missed for too long, or a scrape on a clean one, ends it.
    for (let k = 0; k < routes.length; k++) {
      const route = routes[k], t = s.routes[k], gates = route.gates, n = gates.length;
      if (t.dir !== 0) {
        if (route.clean && hit) t.dir = 0;
        else {
          t.idle += ticks;
          let passed = false;
          while (t.dir !== 0 && nearSegment(px, pz, x, z, gates[t.next][0], gates[t.next][1], route.r)) {
            passed = true;
            t.next += t.dir;
            if (t.next < 0 || t.next >= n) { t.dir = 0; push(rec, out, ROUTE_FEAT[route.id]); }
          }
          if (passed) t.idle = 0;
          else if (t.idle > route.gap) t.dir = 0;
        }
      }
      if (t.dir === 0 && ok) {
        if (nearSegment(px, pz, x, z, gates[0][0], gates[0][1], route.r)) { t.dir = 1; t.next = 1; t.idle = 0; }
        else if (!route.oneWay && nearSegment(px, pz, x, z, gates[n - 1][0], gates[n - 1][1], route.r)) { t.dir = -1; t.next = n - 2; t.idle = 0; }
      }
    }
  }

  function lookDistrict(x, z, rec, totals, out) {
    let at = -1;
    if (s.district >= 0 && inDistrict(districts[s.district], x, z)) at = s.district;
    else for (let i = 0; i < districts.length; i++) if (i !== s.district && inDistrict(districts[i], x, z)) { at = i; break; }
    s.district = at;
    if (at < 0) return;
    const id = districts[at].id;
    if (rec.districts[id]) return;
    rec.districts[id] = 1; s.changed = true;
    countFeats(rec, totals, out);
  }

  /**
   * One drawn frame. `car`: the sim's car (x, z, speed, lateral, grounded, airTicks, hits, personBumps, sinceContact,
   * landingSpeed, roll, yawRate); `ticks` the sim ticks since the last frame. Returns `out`.
   */
  function step(car, facts, ticks, rec, totals, out) {
    if (facts.weather !== s.lastWeather) { s.lastWeather = facts.weather; if (facts.weather !== 'night') s.nightRelics = 0; }
    if (!car || !(ticks > 0)) return out;
    s.tick += ticks;
    const speed = car.speed ?? 0, v = Math.hypot(speed, car.lateral ?? 0);
    if (s.fresh) { s.fresh = false; baseline(car, v); return out; }
    const hits = car.hits ?? 0, people = car.personBumps ?? 0;
    const touched = (car.sinceContact ?? 9999) < ticks;
    const moved = Math.hypot(car.x - s.x, car.z - s.z);
    // A jump of the car (the map's Jump there, R, a reset out of the water, a test placing it), or counters that
    // started again (another car).
    if (moved > RULES.slack + RULES.factor * Math.max(v, s.v) * ticks / 60 || hits < s.hits || people < s.people
      || (v < 0.5 && !touched && s.v - v > RULES.stop + RULES.brake * ticks)) {
      drop(); baseline(car, v);
      return out;
    }
    // (a bump into a person on the way is no clean drive either: they step aside, the try ends)
    const hit = hits > s.hits || people > s.people;
    // A fare shift: five fares in it without a scrape.
    if (facts.shift) { if (!s.shiftOn) { s.shiftOn = true; s.shiftFares = 0; s.shiftMetres = 0; s.shiftClean = true; } if (hit) s.shiftClean = false; }
    else s.shiftOn = false;
    // (a menu over the game: nothing counts, nothing is lost; the autopilot, the ride-along or on foot: every try ends)
    if (facts.pause) { baseline(car, v); return out; }
    if (!facts.ok) { drop(); baseline(car, v); return out; }
    const px = s.x, pz = s.z;

    // The miles: this drive's clean ones and the lifetime ones.
    s.since += moved;
    s.clean = hit ? 0 : s.clean + moved;
    if (s.clean >= RULES.cleanShort) push(rec, out, 'st-clean-3');
    if (s.clean >= RULES.cleanLong) push(rec, out, 'st-clean-10');
    rec.n.metres += moved; s.soft = true;
    if (rec.n.metres >= RULES.miles * MILE) push(rec, out, 'st-50k');

    // Air.
    if (car.grounded === false) {
      const a = car.airTicks > 0 ? car.airTicks : s.air + ticks;
      // (a count that fell: it came down and left the ground again between two frames)
      if (s.air === 0 || a < s.air) { s.takeX = s.gx; s.takeZ = s.gz; s.airDead = false; }
      s.air = a;
      if (hit) s.airDead = true;
      // (time in the air is time in the air, a mirror clipped on the way or not; the jump itself needs a clean flight)
      if (s.air >= RULES.lift) push(rec, out, 'air-1s');
      if (s.air >= RULES.hang) push(rec, out, 'air-2s');
    } else {
      if (s.air > 0) land(car, v, hit, rec, totals, out);
      else if (hit) s.jumpsAt[0] = s.jumpsAt[1] = -1e9;
      s.gx = car.x; s.gz = car.z;
      if (s.stickWait > 0) {
        if (hit) s.stickWait = 0;
        else if ((s.stickWait -= ticks) <= 0) { s.stickWait = 0; push(rec, out, 'air-stick'); }
      }
    }

    places(px, pz, car.x, car.z, ticks, hit, facts, rec, totals, out);

    if ((s.slow += ticks) >= RULES.districtEvery) {
      s.slow = 0;
      if (districts.length && s.since >= RULES.since) {
        if (inline) lookDistrict(car.x, car.z, rec, totals, out);
        else { s.want = true; s.wantX = car.x; s.wantZ = car.z; }
      }
    }
    baseline(car, v);
    return out;
  }

  /** A fact from the event bus. Returns `out`. */
  function event(type, e, facts, rec, totals, out) {
    if (!e || typeof e !== 'object') return out;
    switch (type) {
      case 'fare': {
        // (a ride-along fare is the game's driving, not the player's)
        if (e.mode === 'ride_along') break;
        rec.n.fares++; s.changed = true;
        if (WEATHERS.includes(facts.weather)) {
          rec.weathers[facts.weather] = 1;
          if (facts.weather === 'fog') push(rec, out, 'sky-fog-fare');
        }
        if (s.shiftOn) { s.shiftFares++; s.shiftMetres += e.metres ?? 0; if (s.shiftMetres >= RULES.shiftLong) push(rec, out, 'cab-long'); if (s.shiftClean && s.shiftFares >= RULES.shift) push(rec, out, 'cab-clean-shift'); }
        break;
      }
      case 'race':
        if (e.won && typeof e.course === 'string' && e.course) { rec.courses[e.course] = 1; s.changed = true; }
        break;
      case 'challenge':
        if (e.medal && typeof e.district === 'string' && e.district) { if (!rec.medals[e.district]) { rec.medals[e.district] = 1; s.changed = true; } }
        break;
      case 'postcard':
        if (typeof e.page === 'string' && e.page && !rec.pages[e.page]) { rec.pages[e.page] = 1; s.changed = true; }
        break;
      case 'relic': {
        const set = facts.relicSet?.(e.id) ?? null;
        if (set && !rec.sets[set]) { rec.sets[set] = 1; s.changed = true; }
        if (facts.weather === 'night' && ++s.nightRelics >= RULES.nightRelics) push(rec, out, 'sky-night-relics');
        break;
      }
      case 'flow': {
        const c = e.counts ?? {};
        if (e.chain >= RULES.flowX3) push(rec, out, 'flow-x3');
        if (e.chain >= RULES.flowX5) push(rec, out, 'flow-x5');
        if (e.moves >= RULES.flowMoves) push(rec, out, 'flow-20');
        if (e.cents >= RULES.flowCents) push(rec, out, 'flow-50');
        if (c.thread >= 1) push(rec, out, 'flow-thread');
        if ((c.near ?? 0) + (c.thread ?? 0) >= 1 && c.drift >= 1 && c.air >= 1 && c.speed >= 1) push(rec, out, 'flow-mix');
        break;
      }
      case 'request':
        if (e.met) { rec.n.requests++; s.changed = true; }
        break;
      case 'happening':
        rec.n.happenings++; s.changed = true;
        break;
      // ---- around town (wave 4): a regular's story, a lost item, the cable car, a coin viewer, a startup
      case 'regular':
        if ((e.ending === 'a' || e.ending === 'b') && typeof e.id === 'string' && e.id) {
          push(rec, out, 'reg-story');
          const key = e.id + ':' + e.ending;
          if (!rec.endings[key]) { rec.endings[key] = 1; s.changed = true; }
          if (rec.endings[e.id + ':a'] && rec.endings[e.id + ':b']) push(rec, out, 'reg-both');
        }
        break;
      case 'lost':
        if (e.returned) { rec.n.returns++; s.changed = true; push(rec, out, 'lost-first'); }
        break;
      case 'grip':
        if (e.full && e.cents > 0) {
          if (e.medal === 'gold') push(rec, out, 'grip-gold');
          if (LEGS.includes(e.leg) && !rec.legs[e.leg]) { rec.legs[e.leg] = 1; s.changed = true; }
          if (e.letgoCount > 0 && e.letgos >= e.letgoCount) push(rec, out, 'grip-override');
        }
        break;
      case 'viewer':
        if (e.cents > 0) {
          if (typeof e.place === 'string' && e.place && !rec.lookouts[e.place]) { rec.lookouts[e.place] = 1; s.changed = true; }
          if (e.flagged >= 1 && !(e.missed > 0) && !(e.falseFlags > 0)) push(rec, out, 'view-sharp');
        }
        break;
      case 'angel':
        if (e.kind === 'exit' && e.cents > 0 && e.mult > 1) push(rec, out, 'angel-exit');
        if (e.kind === 'exit' && e.mult >= RULES.unicorn) push(rec, out, 'angel-10x');
        if (e.kind === 'stake' && e.open >= RULES.stakes) push(rec, out, 'angel-four');
        break;
      // ---- the cold chain runs: `day` is the city's calendar day of the run
      case 'coldchain':
        if (e.delivered && e.cents > 0) {
          if (e.run === 'dough' && e.grade === 'A') push(rec, out, 'cold-rise');
          if (e.run === 'bricks' && e.utilization >= 100 && e.inBand >= 1) push(rec, out, 'cold-cool'); // (the utilization is rounded)
          if (Number.isSafeInteger(e.day) && (e.run === 'dough' || e.run === 'bricks')) {
            const day = e.day + ':';
            // (only today's runs are kept: another day's are dropped)
            for (const k in rec.coldruns) if (!k.startsWith(day)) { delete rec.coldruns[k]; s.changed = true; }
            if (!rec.coldruns[day + e.run]) { rec.coldruns[day + e.run] = 1; s.changed = true; }
            if (rec.coldruns[day + 'dough'] && rec.coldruns[day + 'bricks']) push(rec, out, 'cold-day');
          }
        }
        break;
      // ---- out of the investor mixer
      case 'mixer':
        if (e.escaped) {
          if (e.unseen) push(rec, out, 'mixer-ghost');
          if (e.clean && (e.weather === 'clear' || e.weather === 'morning' || e.weather === 'golden')) push(rec, out, 'mixer-sun');
          if (e.clock > 0 && e.seconds <= e.clock / 2) push(rec, out, 'mixer-quick');
        }
        break;
      default: return out;
    }
    return countFeats(rec, totals, out);
  }

  return {
    step, event, drop,
    /** With `inline: false`: a district look is due (the place is kept); lookNow() does it, outside the frame. */
    wantsLook: () => s.want,
    lookNow(rec, totals, out) { if (s.want) { s.want = false; lookDistrict(s.wantX, s.wantZ, rec, totals, out); } return out; },
    /** The judge's own state (tests and pictures): the tries in progress. */
    info: () => ({
      since: Math.round(s.since), clean: Math.round(s.clean), air: s.air, jumps: s.jumpsAt.filter((t) => t > -1e9).length,
      routes: Object.fromEntries(routes.map((r, k) => [r.id, s.routes[k].dir ? (s.routes[k].dir > 0 ? s.routes[k].next : r.gates.length - 1 - s.routes[k].next) + ' of ' + r.gates.length : null])),
      district: s.district >= 0 ? districts[s.district].id : null, shift: s.shiftOn ? s.shiftFares + (s.shiftClean ? '' : ' (scraped)') : null, nightRelics: s.nightRelics,
    }),
    nightRelics: () => s.nightRelics,
    /** True once since the last call when a count went up (save soon); `soft()` the miles only (save seldom). */
    changed() { const c = s.changed; s.changed = false; return c; },
    soft() { const c = s.soft; s.soft = false; return c; },
  };
}
