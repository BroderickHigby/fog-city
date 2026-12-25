// Smooth cargo: an open jar of sourdough starter rides in the cab from A to B and must not spill. The
// opposite of a time trial: the hills, the crests, the crooked blocks and the cable car tracks that make this
// city fun to throw a car around now ask for a gentle foot. Pure: no DOM, no three.js, no clock.
//
// The slosh meter fills with what would slosh a jar: hard launches, hard braking and hard cornering (the
// push the jar feels past what it takes calmly), the bumps of a crest, a dip or a curb, a landing after
// air, a hit. It drains slowly while the driving is smooth. Full is a spill: the run fails. The score is the
// time (1,000 at par, more when faster) plus a calm bonus when the meter never passed half; gold needs par
// and that calm jar.
//
// The routes are the race's (buildItinerary along the streets, one-way streets the legal way), built here
// with bounds round their own stops: race/courses.mjs buildCourse routes inside the race's bounds only, and
// two of these runs are far west and south of them.
import { buildItinerary, makeRoute } from '../../route.mjs';
import { COURSE_RULES, windowedRoute } from '../../race/courses.mjs';
import { advanceProgress, createProgress, crossed, wrongWay } from '../../race/course.mjs';
import { clock, makeRun, medalFor, parClock } from './shared.mjs';
import { countdownText, miles } from '../../units.mjs';

/**
 * The jar (tuned on the game's own car on these routes and on recorded drives in the game, cargo.spec-node.mjs):
 * the starter follows the car `tau` s behind, so it feels the car's push smoothed over that time; up to
 * `free` g it takes it calmly; past it the meter fills at `fill` x (g past free)^2 a second. Vertical
 * pushes (a crest, a dip, a curb) count `vertical` times as much. While nothing sloshes it drains `drain` a
 * second. A landing adds (landingSpeed - from) x per at once, a hit (impactSpeed - from) x per.
 */
export const SLOSH = Object.freeze({
  tau: 0.3, free: 0.3, fill: 0.8, vertical: 1, drain: 0.04,
  landing: Object.freeze({ from: 1, per: 0.3 }), impact: Object.freeze({ from: 1.5, per: 0.08 }),
  // (a sample farther than this from the last, or later than this, is a new start: the car was put there)
  jump: 40, gap: 1.5,
});
const G = 9.81;

/** A jar at rest. The meter is `level` (1 = spilled), `peak` the most it reached. */
export function createSlosh() {
  return {
    level: 0, peak: 0, g: 0, cause: null, add: 0, lump: null,
    parts: { launch: 0, brake: 0, corner: 0, bump: 0, landing: 0, impact: 0 },
    // (the car at the last sample, and the push the starter feels, m/s²; plain numbers, nothing made per frame)
    has: false, x: 0, z: 0, vx: 0, vy: 0, vz: 0, sp: 0, air: false, hits: 0, landingSpeed: 0, fx: 0, fy: 0, fz: 0,
  };
}

/**
 * One sample of the car (one drawn frame). `wallDt`: the frame's seconds. The sim time a sample covers is
 * taken from the car's own travel (distance over mean speed: exact for a steady change of speed), so the
 * meter is the same at 60 or 20 frames a second, and a paused game or a frame with no sim tick changes
 * nothing; standing still, the frame's time drains it. Sets st.add (meter added by this sample), st.cause
 * ('launch', 'brake', 'corner', 'bump', 'landing', 'impact' or null) and st.lump (a landing or hit that
 * added at once: { cause, add, speed }, else null). Returns st.
 */
export function stepSlosh(st, car, wallDt, P = SLOSH) {
  const h = car.heading ?? 0, s = Math.sin(h), c = Math.cos(h), fwd = car.speed ?? 0, lat = car.lateral ?? 0;
  const vx = s * fwd + c * lat, vz = -c * fwd + s * lat, vy = car.vy ?? 0, sp = Math.hypot(vx, vz);
  const air = car.grounded === false || (car.airTicks ?? 0) > 0;
  const hits = car.hits ?? 0, landingSpeed = car.landingSpeed ?? 0;
  st.add = 0; st.cause = null; st.lump = null;
  const dist = st.has ? Math.hypot(car.x - st.x, car.z - st.z) : 0, mean = (sp + st.sp) / 2;
  const moving = mean > 0.3;
  // (no sim tick since the last frame, or a paused game: nothing happened)
  if (st.has && moving && dist < 1e-4 && vx === st.vx && vz === st.vz && vy === st.vy) return st;
  const dt = moving && dist >= 1e-4 ? dist / mean : Math.max(0, Math.min(0.2, wallDt));
  const fresh = !st.has || dist > P.jump || dt > P.gap;
  if (!fresh && dt > 0) {
    let lump = 0;
    // the car's mean push over the sample (m/s²)
    let ax = (vx - st.vx) / dt, ay = (vy - st.vy) / dt, az = (vz - st.vz) / dt;
    // a hit: what it adds at once (its own push is not counted twice)
    if (hits > st.hits && hits - st.hits < 5) {
      const k = Math.max(0, ((car.impactSpeed ?? 0) - P.impact.from) * P.impact.per);
      if (k > 0) { lump += k; st.parts.impact += k; st.lump = { cause: 'impact', add: k, speed: car.impactSpeed }; }
      ax = ay = az = 0;
    }
    // a landing: in the air at the last frame and down now, or a new landing speed (a short hop between frames)
    const landed = !air && ((st.air && landingSpeed > 0) || (landingSpeed > 0 && landingSpeed !== st.landingSpeed));
    if (landed) {
      const k = Math.max(0, (landingSpeed - P.landing.from) * P.landing.per);
      if (k > 0) { lump += k; st.parts.landing += k; if (!st.lump || k > st.lump.add) st.lump = { cause: 'landing', add: k, speed: landingSpeed }; }
    }
    // (in the air jar and starter fall together: nothing pushes it up or down; a landing is its lump)
    if (air || st.air || landed) ay = 0;
    // the push the starter feels: the car's, smoothed over tau (exact for a velocity that changes
    // steadily between two samples, so 20 or 60 frames a second read the same)
    const E = Math.exp(-dt / P.tau), w = 1 - E;
    st.fx = st.fx * E + ax * w; st.fy = st.fy * E + ay * w; st.fz = st.fz * E + az * w;
    const fx = st.fx, fy = st.fy, fz = st.fz;
    const long = (fx * s - fz * c) / G, side = (fx * c + fz * s) / G, vert = fy * P.vertical / G;
    const g = Math.hypot(long, side, vert), e = g - P.free;
    st.g = g;
    let add = lump;
    if (e > 0) {
      const k = P.fill * e * e * dt;
      add += k;
      const al = Math.abs(long), as = Math.abs(side), av = Math.abs(vert);
      const why = av >= al && av >= as ? 'bump' : as >= al ? 'corner' : long > 0 ? 'launch' : 'brake';
      st.parts[why] += k;
      st.cause = st.lump?.cause ?? why;
    } else if (lump) st.cause = st.lump.cause;
    if (add > 0) st.level += add;
    else st.level = Math.max(0, st.level - P.drain * dt);
    st.add = add;
    st.peak = Math.max(st.peak, st.level);
  } else { st.fx = 0; st.fy = 0; st.fz = 0; }
  st.has = true; st.x = car.x; st.z = car.z; st.vx = vx; st.vy = vy; st.vz = vz; st.sp = sp; st.air = air; st.hits = hits; st.landingSpeed = landingSpeed;
  return st;
}

const RULES = Object.freeze({
  start: 15, runOut: 20, // m: the car stands this far along the route; the finish is this far before its end
  pad: 350, // m: the streets a route may take, round its stops
  calm: 0.5, // gold, and the calm bonus, keep the meter under this the whole run
  bonus: 250, // points: the calm bonus
  medals: Object.freeze([1.6, 1.25, 1]), // x par: bronze, silver, gold
  limit: 3, // x par: out of time
  lump: 0.08, // a landing or a hit that adds this much at once has a toast
  hint: 1.5, // s: the hint line stays this long after the meter last rose
});

/**
 * Cargo points: 1,000 at par, more when faster, plus RULES.bonus when the meter never passed half.
 * Medals by time (x par: RULES.medals); gold also needs the calm jar (a run at gold pace past half is silver).
 */
export function cargoScore(seconds, par, peak) {
  const calm = peak < RULES.calm;
  const score = Math.round(1000 * par / Math.max(1, seconds)) + (calm ? RULES.bonus : 0);
  let medal = medalFor(seconds, RULES.medals.map((k) => k * par), true);
  if (medal === 'gold' && !calm) medal = 'silver';
  const detail = `${clock(seconds)} · par ${parClock(par)} · slosh peak ${Math.round(Math.min(1, peak) * 100)}%` + (calm ? ` · calm +${RULES.bonus}` : '');
  return { score, medal, detail };
}

const nodeMaps = new WeakMap();
function nodeOf(roads, id) {
  let m = nodeMaps.get(roads);
  if (!m) nodeMaps.set(roads, (m = new Map(roads.nodes.map((n) => [n.id, n]))));
  return m.get(id);
}

/**
 * A cargo run's course on `roads` along road `stops` (race/courses.mjs format: [[node id, name], ...]), in
 * the streets within RULES.pad of the stops: { route (nearest takes the car's counted metre as a hint), start,
 * finish, gates, length, startPose (in the start lane, facing along the route) }, or null when a stop is not
 * on the graph. Throws when the stops do not join.
 */
export function cargoCourse(roads, stops) {
  const pts = stops.map(([id]) => nodeOf(roads, id));
  if (pts.some((p) => !p)) return null;
  const xs = pts.map((p) => p.x), zs = pts.map((p) => p.z), pad = RULES.pad;
  const bounds = [Math.min(...xs) - pad, Math.max(...xs) + pad, Math.min(...zs) - pad, Math.max(...zs) + pad];
  const route = windowedRoute(makeRoute(buildItinerary(roads, stops, bounds)));
  const start = RULES.start, finish = route.length - RULES.runOut, gates = [];
  for (let s = start + COURSE_RULES.gateFirst; s < finish - 100; s += COURSE_RULES.gateEvery) gates.push(Math.round(s));
  return { route, start, finish, gates: Object.freeze(gates), length: finish - start, startPose: route.at(start, route.lane(start)) };
}

const HINT = Object.freeze({ launch: 'Easy on the gas', brake: 'Easy on the brake', corner: 'Easy in the bends', bump: 'Easy over the bumps' });
const MARK = Object.freeze({ 0.5: 'gold is gone', 0.75: 'at the rim' });

/**
 * The challenges (par: the game's car driven quick but smooth on each route in Node, cargo.spec-node.mjs;
 * the fastest of those drives that kept the meter under 30 % (Dolores St 34 %, since its lanes swing round the ends of
 * the palm strip), plus 8 %, rounded up to 5 s).
 */
const CHALLENGES = [
  { id: 'cargo-california', kind: 'cargo', district: 'nob', name: 'Nob Hill to the Ferry Building', par: 90,
    line: 'Take a toast startup\'s only asset, a 1906 starter, down California St. Spill it, spill the round.',
    stops: [['n25091000', 'California St at Jones St'], ['n25088000', 'Grace Cathedral'], ['n30049000', 'Drumm St']] },
  { id: 'cargo-lombard', kind: 'cargo', district: 'russian', name: 'Lombard Street, gently', par: 80,
    line: 'Take the starter down the crooked block to the bay. It has a board seat and no lid.',
    stops: [['n25566000', 'Lombard St at Larkin St'], ['n25565000', 'Lombard St at Hyde St'], ['n25530000', 'Leavenworth St'],
      ['n25531000', 'Leavenworth St at Chestnut St'], ['n25597000', 'Leavenworth St at Beach St']] },
  { id: 'cargo-vermont', kind: 'cargo', district: 'potrero-hill', name: 'Vermont Street bends', par: 65,
    line: 'Round every bend of the other crooked street. The starter just raised a round. Don\'t let it fall.',
    stops: [['n23767000', 'Vermont St at 18th St'], ['n23757000', 'Vermont St at 20th St'], ['n54345000', 'The bends'], ['n33072000', 'The bends'], ['n33067000', 'Vermont St at 22nd St']] },
  { id: 'cargo-elcamino', kind: 'cargo', district: 'lincoln-park', name: 'Legion of Honor to Seacliff', par: 125,
    line: 'Take a seed-stage starter to a Seacliff garden party: cliff curves all the way. Keep it in the jar.',
    stops: [['n51489000', 'Legion of Honor'], ['n51486000', 'Lincoln Blvd']] },
  { id: 'cargo-seventeenth', kind: 'cargo', district: 'castro-upper-market', name: 'Twin Peaks to the Castro', par: 110,
    line: 'Take a starter in stealth mode down 17th St to the Castro. Stealth ends if it hits the seat.',
    stops: [['n26199000', 'Clayton St at Carmel St'], ['n26200000', 'Clayton St at 17th St'], ['n26205000', '17th St at Roosevelt Way'], ['n26162000', '17th St at Douglass St'], ['n25814000', 'Castro St']] },
  { id: 'cargo-dolores', kind: 'cargo', district: 'mission', name: 'Over Dolores Heights', par: 105,
    line: 'Take the starter over the hump on Dolores St to a picnic in the park. It is pre-revenue and pre-lid.',
    stops: [['n25614000', 'Dolores St at 24th St'], ['n25631000', 'Dolores St at 22nd St'], ['n25679000', 'Dolores St at 20th St'], ['n25684000', 'Dolores Park']] },
].map((c) => Object.freeze(c));

export const cargo = Object.freeze({
  id: 'cargo', label: 'Smooth cargo', colour: '#c3e86b', glyph: 'C',
  plural: 'smooth cargo runs',
  rules: RULES,
  placed: true,
  countsUp: true,
  icon(g) { // an open jar of starter, sloshing: the starter tilted in the jar, a drop over the rim
    g.beginPath(); g.moveTo(-0.42, -0.4); g.lineTo(-0.42, 0.42); g.quadraticCurveTo(-0.42, 0.58, -0.26, 0.58);
    g.lineTo(0.26, 0.58); g.quadraticCurveTo(0.42, 0.58, 0.42, 0.42); g.lineTo(0.42, -0.4); g.stroke();
    g.beginPath(); g.moveTo(-0.42, 0.14); g.quadraticCurveTo(-0.14, -0.1, 0.08, 0.06); g.quadraticCurveTo(0.26, 0.2, 0.42, -0.06);
    g.lineTo(0.42, 0.42); g.quadraticCurveTo(0.42, 0.58, 0.26, 0.58); g.lineTo(-0.26, 0.58); g.quadraticCurveTo(-0.42, 0.58, -0.42, 0.42); g.closePath(); g.fill();
    g.beginPath(); g.arc(0.6, -0.58, 0.12, 0, Math.PI * 2); g.fill();
  },

  /** Road `stops` and `par` (s). With `env.roads`: the course and the start in its lane; without, no start (null). */
  resolve(c, { roads = null } = {}) {
    if (!roads) return null;
    const course = cargoCourse(roads, c.stops);
    if (!course) return null;
    const p = course.startPose;
    return { ...c, course, start: { x: p.x, z: p.z, heading: p.heading } };
  },
  goal: (c, where) => (where === 'card' ? 'Gold: slosh under half' : `Par ${parClock(c.par)} · ${miles(c.course.length)} mi`),
  task: () => 'Don’t spill the jar!',
  /** `extra.course`: the course to run (the challenge's own when left out); `extra.slosh`: the jar (SLOSH). */
  createRun(ch, extra = {}) {
    const c = extra.course ?? ch.course, par = ch.par, P = extra.slosh ?? SLOSH;
    return makeRun({ progress: createProgress(c.start), jar: createSlosh(), told: 0, hint: null, hintUntil: 0 }, (s, st, events, hud) => {
      const car = s.car, jar = stepSlosh(st.jar, car, s.dt, P);
      if (jar.level >= 1) return { status: 'failed', reason: 'Spilled. The cab has a culture now.', hud: st.hud, events };
      // (what the run box and the toasts say: a lump, or the first time past half and past three quarters)
      let mark = null;
      for (const m of [0.5, 0.75]) if (jar.level >= m && st.told < m) { st.told = m; mark = m; }
      if (jar.lump && jar.lump.add >= RULES.lump) events.push({ type: 'lump', cause: jar.lump.cause, add: jar.lump.add, mark });
      else if (mark) events.push({ type: 'slosh', mark });
      if (jar.add > 0 && HINT[jar.cause]) { st.hint = HINT[jar.cause]; st.hintUntil = s.t + RULES.hint; }
      st.progress = advanceProgress(st.progress, c.route.nearest(car.x, car.z, st.progress.s), c.gates);
      if (crossed(st.progress, c.finish, c.gates)) return { status: 'done', result: { ...cargoScore(s.t, par, jar.peak), seconds: s.t, peak: jar.peak }, hud: st.hud, events };
      if (s.t > par * RULES.limit) return { status: 'failed', reason: 'Out of time. The starter went flat.', hud: st.hud, events };
      const ahead = c.route.at(Math.min(c.finish, st.progress.best + 45));
      const left = Math.max(0, c.finish - st.progress.best), toGo = countdownText(left) + ' to go', off = st.progress.dist > 25;
      // (one line, so the run box stays clear of the steering pad on a phone held sideways)
      hud({ clock: s.t, progress: 1 - left / c.length, target: { x: ahead.x, z: ahead.z, label: toGo, way: true },
        lines: [wrongWay(st.progress) ? 'Wrong way!' : off ? 'Back to the route' : s.t < st.hintUntil ? st.hint : 'Par ' + parClock(par)],
        meter: { label: `Slosh ${Math.floor(jar.level * 100)}%`, value: jar.level, tone: '#e9d3a6', warn: 0.75 } });
    });
  },
  notify(e) {
    if (e.type === 'lump') return { toast: `${e.cause === 'impact' ? 'Bonk' : 'Thud'}! +${Math.round(e.add * 100)}%` + (e.mark ? ' · ' + MARK[e.mark] : ''), seconds: 1.6 };
    if (e.type === 'slosh') return { toast: e.mark === 0.5 ? 'Past half: gold is gone' : 'At the rim. Gently now', seconds: 1.8 };
    return null;
  },
  challenges: CHALLENGES,
});
