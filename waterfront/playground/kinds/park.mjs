// Search & park: it is a set day and hour. Drive to a real block, read its curbs and stop legally in one of
// its painted bays: inside the bay, standing, facing the way traffic goes on that side, not in a red zone
// (a hydrant, a tow-away curb) and not on the side whose street-cleaning window is on (or starts before your
// hour is up). Brought over from the TypeScript game's Search & Park mission (draft PR #79, `advanceParking`
// and `checkParking` in src/sim/missions/): the same rule shapes as public/tiles/sf/parking.json and
// street-cleaning.json, read for the challenge's block only.
// Pure: no DOM, no three.js, no clock.
//
// The bays are the gaps the kerb cars leave (street-life/plan.mjs planKerb is deterministic: park.derive.mjs
// works them out from the same data in Node, and park.spec-node.mjs checks the committed ones still match).
import { DEG, clock, forward, makeRun, medalFor, wrap } from './shared.mjs';

const RULES = Object.freeze({
  seconds: 120,           // to find a legal bay and park in it
  stay: 60,               // min you need the car parked for (a one-hour pitch)
  bayLength: 6,           // m along the curb (the car is 4.4 m long)
  bayWidth: 2.6,          // m out from the curb line (the car is 1.9 m wide)
  bayOut: 1.25,           // m from the curb line to the bay's middle
  halfLength: 2.2,        // the car's body (src/sim/car.ts)
  halfWidth: 0.95,
  slack: 0.05,            // m a corner may stand past the bay's paint
  maxAngle: 15,           // degrees off the bay's line that still count as parked (either way round)
  stillSpeed: 0.3,        // m/s: standing
  settle: 1.5,            // s standing in a bay: parked, and judged
  near: 10,               // m: bays this near are measured every frame
  onBlock: 25,            // m past either end of the block still counts as on it
  hydrant: 4.6,           // m: 15 feet either side of a hydrant is a red zone
  quick: 25,              // s: full points for time ...
  straightAngle: 2,       // degrees: full points for the angle ...
  crookedAngle: 12,       // ... and none from here
  centered: 0.3,           // m off the bay's middle: full points ...
  offCenter: 0.8,         // ... and none from here (the car's end at the paint)
  medals: Object.freeze([500, 700, 880]),
  points: Object.freeze({ time: 450, center: 250, angle: 200, clean: 100 }),
});

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const DAYS = Object.freeze(['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']);
const ORDINAL = Object.freeze(['', '1st', '2nd', '3rd', '4th', '5th']);
/** "10 am", "12:30 pm" from minutes after midnight. */
export function hourText(minute) {
  const m = ((minute % 1440) + 1440) % 1440, h = Math.floor(m / 60), mm = m % 60, h12 = h % 12 || 12;
  return `${h12}${mm ? ':' + String(mm).padStart(2, '0') : ''} ${h < 12 ? 'am' : 'pm'}`;
}
/** The challenge's moment: "1st Monday, 10:20 am". */
export const whenText = (c) => `${ORDINAL[c.clock.week]} ${DAYS[c.clock.day]}, ${hourText(c.clock.minute)}`;

/** Does the window [from, to) minutes on `days` (ISO weekdays; empty: every day) touch the stay from `now`? */
function windowMeets(days, from, to, clock, stay) {
  const today = days.length === 0 || days.includes(clock.day);
  if (!today) return false;
  const start = from ?? 0, end = to ?? 1440, now = clock.minute;
  if (start === end) return true;
  if (start < end) return now < end && now + stay > start;
  return now >= start || now < end || now + stay > start; // (a window over midnight)
}

/**
 * Why a curb side is not legal at the challenge's moment for a stay of `stay` minutes, or null when it is.
 * `{ code, text }`: 'tow' (no parking any time, no stopping, permit only), 'sweeping' (a street-cleaning
 * window on now or starting before the stay is over), 'limit' (a time limit shorter than the stay),
 * 'unknown' (no posted rule: never called legal). The rule shapes are parking.json's and street-cleaning.json's.
 */
export function sideVerdict(rules = [], cleaning = [], clock, stay = RULES.stay) {
  if (rules.length === 0) return { code: 'unknown', text: 'no posted rule here' };
  for (const r of rules) {
    if (['no-parking-any-time', 'no-stopping', 'government-permit', 'limited-no-parking'].includes(r.kind))
      return { code: 'tow', text: r.kind === 'government-permit' ? 'government permits only' : 'tow-away, no parking any time' };
  }
  for (const c of cleaning) {
    if (c.day === 0 || !c.weeks.includes(clock.week)) continue;
    if (windowMeets([c.day], c.fromHour * 60, c.toHour * 60, clock, stay))
      return { code: 'sweeping', text: `street cleaning ${DAYS[c.day]} ${hourText(c.fromHour * 60)}–${hourText(c.toHour * 60)}` };
  }
  for (const r of rules) {
    if (r.kind === 'time-limited' && windowMeets(r.days, r.from, r.to, clock, 0) && !(r.hourLimit * 60 >= stay))
      return { code: 'limit', text: `${r.hourLimit}-hour limit` };
  }
  return null;
}

/** Why a bay is not legal (its side's verdict, or a hydrant beside it), or null. */
export function bayVerdict(ch, bay) {
  if (bay.why === 'hydrant') return { code: 'hydrant', text: 'within 15 feet of a hydrant' };
  return sideVerdict(ch.rules[bay.side], ch.cleaning[bay.side], ch.clock, ch.stay ?? RULES.stay);
}

/** The compass name of a curb side: the way from the street's middle to it. */
function sideName(n) {
  return Math.abs(n.x) > Math.abs(n.z) ? (n.x > 0 ? 'east' : 'west') : (n.z > 0 ? 'south' : 'north');
}

/** The car against one bay: along and across its middle (m), the angle off its line (deg), inside, reversed. */
export function measureBay(bay, car) {
  const R = RULES, { fx, fz } = forward(car.heading), rx = -fz, rz = fx;
  const u = bay.along, dx = car.x - bay.x, dz = car.z - bay.z;
  const off = wrap(car.heading - bay.heading), reversed = Math.abs(off) > Math.PI / 2;
  const angle = (reversed ? Math.PI - Math.abs(off) : Math.abs(off)) * DEG;
  let inside = angle <= R.maxAngle;
  for (const [a, b] of [[R.halfLength, R.halfWidth], [R.halfLength, -R.halfWidth], [-R.halfLength, R.halfWidth], [-R.halfLength, -R.halfWidth]]) {
    const px = dx + fx * a + rx * b, pz = dz + fz * a + rz * b;
    const along = px * u.x + pz * u.z, across = -px * u.z + pz * u.x;
    if (Math.abs(along) > R.bayLength / 2 + R.slack || Math.abs(across) > R.bayWidth / 2 + R.slack) inside = false;
  }
  return { along: dx * u.x + dz * u.z, angle, inside, reversed };
}

/** The score for a legal park: time from "GO!", the bay measure, anything touched. 0..1000, higher better. */
export function parkScore(m, { time, touched = false }) {
  const R = RULES, P = R.points;
  const parts = {
    time: P.time * clamp01((R.seconds - time) / (R.seconds - R.quick)),
    center: P.center * clamp01((R.offCenter - Math.abs(m.along)) / (R.offCenter - R.centered)),
    angle: P.angle * clamp01((R.crookedAngle - m.angle) / (R.crookedAngle - R.straightAngle)),
    clean: touched ? 0 : P.clean,
  };
  const score = Math.round(parts.time + parts.center + parts.angle + parts.clean);
  const medal = medalFor(score, R.medals);
  const says = { gold: 'The sweeper robot nods. A robotaxi circling the block files a complaint.', silver: 'Legal. A robotaxi has been circling for that bay since breakfast.',
    bronze: 'Legal, if not pretty.', none: 'Legal, technically.' }[medal ?? 'none'];
  const detail = `${clock(time)} · ${Math.abs(m.along).toFixed(1)} m off center · ${Math.round(m.angle)}° off${touched ? ' · bumped' : ''}. ${says}`;
  return { score, medal, detail, time: Math.round(time * 10) / 10, along: Math.round(m.along * 100) / 100, angle: Math.round(m.angle), touched };
}

export const park = Object.freeze({
  id: 'park', label: 'Search & park', colour: '#d9d9d9', glyph: 'B',
  rules: RULES,
  placed: true,
  plural: 'search & park challenges',
  icon(g) { // a painted bay with a car in it
    g.beginPath(); g.moveTo(-0.8, -0.85); g.lineTo(-0.8, 0.85); g.lineTo(0.8, 0.85); g.lineTo(0.8, -0.85); g.stroke();
    g.beginPath(); g.rect(-0.42, -0.55, 0.84, 1.15); g.fill();
  },
  /**
   * `edge`: the block ({ id, a, b: [x, z], width, oneway }, as in roads.json); `bays`: [{ side 'L' | 'R' of
   * a -> b, s: m from a to the bay's middle, why?: 'hydrant' }]; `rules` and `cleaning` by side (the block's
   * records of parking.json and street-cleaning.json); `clock`: { day (ISO weekday), minute, week (of the
   * month) }; `start`: the pose a block before, driving toward it.
   */
  resolve(c) {
    const [ax, az] = c.edge.a, [bx, bz] = c.edge.b, len = Math.hypot(bx - ax, bz - az);
    const tx = (bx - ax) / len, tz = (bz - az) / len, R = RULES;
    const right = { x: -tz, z: tx }, ahead = Math.atan2(tx, -tz);
    const bays = c.bays.map((b, i) => {
      const sign = b.side === 'R' ? 1 : -1, o = (c.edge.width / 2 - R.bayOut) * sign;
      // (two-way: each side faces its own traffic; one-way: both sides face the way it goes)
      const heading = c.edge.oneway || sign > 0 ? ahead : wrap(ahead + Math.PI);
      const { fx, fz } = forward(heading);
      const bay = { i, side: b.side, s: b.s, why: b.why ?? null, x: ax + tx * b.s + right.x * o, z: az + tz * b.s + right.z * o, heading, along: { x: fx, z: fz },
        out: { x: right.x * sign, z: right.z * sign }, sideName: sideName({ x: right.x * sign, z: right.z * sign }) };
      return bay;
    });
    const out = { ...c, len, mid: { x: (ax + bx) / 2, z: (az + bz) / 2 }, dir: { x: tx, z: tz }, bays, start: { ...c.start } };
    for (const b of out.bays) b.verdict = bayVerdict(out, b);
    out.legal = out.bays.filter((b) => !b.verdict).length;
    return out;
  },
  goal: (c) => `${whenText(c)} · ${c.bays.length} bays · gold ${RULES.medals[2]}`,
  createRun(ch) {
    const R = RULES;
    // (what the signs on the block say, once per side: the line the run box shows on the block)
    const signs = [];
    for (const side of ['L', 'R']) {
      const bay = ch.bays.find((b) => b.side === side);
      const v = bay && sideVerdict(ch.rules[side], ch.cleaning[side], ch.clock, ch.stay ?? R.stay);
      if (bay && v) signs.push(`${bay.sideName[0].toUpperCase()}${bay.sideName.slice(1)} side: ${v.text}`);
    }
    if (ch.bays.some((b) => b.why === 'hydrant')) signs.push('Red curb by the hydrant');
    const init = { phase: 'search', bay: null, still: 0, since: null, hits: null, touched: false, onBlock: false, first: null };
    return makeRun(init, (s, st, events, hud) => {
      const car = s.car, standing = Math.abs(car.speed) < R.stillSpeed;
      if (st.since !== null && (car.sinceContact < st.since || car.hits > st.hits)) st.touched = true;
      st.since = car.sinceContact ?? 0; st.hits = car.hits ?? 0;
      const left = R.seconds - s.t;
      // the block: along it and off it
      const dx = car.x - ch.edge.a[0], dz = car.z - ch.edge.a[1], along = dx * ch.dir.x + dz * ch.dir.z, across = Math.abs(-dx * ch.dir.z + dz * ch.dir.x);
      const onBlock = along > -R.onBlock && along < ch.len + R.onBlock && across < ch.edge.width / 2 + 4;
      if (onBlock && !st.onBlock && !st.first) { st.first = s.t; events.push({ type: 'block', street: ch.street }); }
      st.onBlock = onBlock;
      // the bay the car stands in, if any
      let inBay = null, m = null;
      for (const b of ch.bays) {
        if (Math.abs(car.x - b.x) > R.near || Math.abs(car.z - b.z) > R.near) continue;
        const mb = measureBay(b, car);
        if (mb.inside) { inBay = b; m = mb; break; }
      }
      if (inBay && standing && inBay === st.bay) st.still += s.dt;
      else st.still = inBay && standing ? s.dt : 0;
      st.bay = inBay; st.m = m;
      if (inBay && st.still >= R.settle) {
        const v = m.reversed ? { code: 'wrong-way', text: 'parked facing against traffic' } : inBay.verdict;
        events.push({ type: 'parked', bay: inBay.i, ticket: v?.code ?? null });
        if (v) return { status: 'failed', reason: `Ticket: ${v.text}. The robot meter maid prints it with a flourish.`, hud: st.hud, events };
        const result = { ...parkScore(m, { time: Math.min(s.t, R.seconds), touched: st.touched }), bay: inBay.i, side: inBay.sideName };
        return { status: 'done', result, hud: st.hud, events };
      }
      if (left <= 0) return { status: 'failed', reason: 'Out of time. A robotaxi took the bay. It has nowhere to be.', hud: st.hud, events };

      const when = `${whenText(ch)} · stay 1 hr`;
      if (inBay) {
        hud({ clock: Math.max(0, left), lines: [when, standing ? 'Hold it there.' : 'Stop inside the bay.'], progress: 1, target: null,
          meter: { label: 'Parking', value: clamp01(st.still / R.settle), warn: 1.01 } });
      } else if (!onBlock) {
        const d = Math.hypot(car.x - ch.mid.x, car.z - ch.mid.z);
        hud({ clock: Math.max(0, left), lines: [when, `${ch.street}: ${Math.round(d)} m`], progress: clamp01(1 - d / 400),
          target: { x: ch.mid.x, z: ch.mid.z, label: ch.street } });
      } else {
        const say = signs.length ? signs[Math.floor(s.t / 4) % signs.length] : 'Pick a bay. Face the traffic.';
        hud({ clock: Math.max(0, left), lines: [when, say], progress: 1, target: null });
      }
    });
  },
  notify(e, ch) {
    if (e.type === 'block') return { toast: `${e.street}. Read the curbs before you park.`, seconds: 2.2 };
    void ch;
    return null;
  },
  challenges: [
    { id: 'park-pierce', kind: 'park', district: 'marina', name: 'Pierce Street, Monday', street: 'Pierce St',
      line: '1st Monday, 10:20 am. One side is being swept. A robotaxi has circled this block since breakfast.',
      clock: { day: 1, minute: 620, week: 1 }, start: { x: -3942.02, z: 32.1, heading: -0.1591 },
      edge: { id: 'c10441000', a: [-3953.85, -26.77], b: [-3970.4, -129.91], width: 11, oneway: false },
      bays: [{ side: 'L', s: 42.24 }, { side: 'L', s: 48.24 }, { side: 'L', s: 73 }, { side: 'R', s: 11.46 }, { side: 'R', s: 93.13, why: 'hydrant' }],
      rules: { L: [{ kind: 'time-limited', days: [1, 2, 3, 4, 5], from: 480, to: 1080, hourLimit: 2 }], R: [{ kind: 'time-limited', days: [1, 2, 3, 4, 5], from: 480, to: 1080, hourLimit: 2 }] },
      cleaning: { L: [{ day: 4, fromHour: 10, toHour: 12, weeks: [1, 3] }], R: [{ day: 1, fromHour: 10, toHour: 12, weeks: [1, 3] }] } },
    { id: 'park-20th', kind: 'park', district: 'mission', name: '20th Street, Tuesday', street: '20th St',
      line: 'Tuesday, 8:20 am, a one-hour pitch. The sweeper comes at 9 and does not take meetings.',
      clock: { day: 2, minute: 500, week: 3 }, start: { x: -1194.55, z: 4010.43, heading: -1.6472 },
      edge: { id: 'c1045000', a: [-1254.2, 4017.36], b: [-1339.08, 4023.85], width: 11, oneway: false },
      bays: [{ side: 'L', s: 37.38 }, { side: 'L', s: 67.79 }, { side: 'L', s: 73.79 }, { side: 'R', s: 49.03 }, { side: 'R', s: 55.03 }],
      rules: { L: [{ kind: 'time-limited', days: [1, 2, 3, 4, 5], from: 480, to: 1080, hourLimit: 1 }], R: [{ kind: 'time-limited', days: [1, 2, 3, 4, 5], from: 480, to: 1080, hourLimit: 1 }] },
      cleaning: { L: [{ day: 2, fromHour: 9, toHour: 11, weeks: [1, 2, 3, 4, 5] }], R: [{ day: 4, fromHour: 9, toHour: 11, weeks: [1, 2, 3, 4, 5] }] } },
    { id: 'park-18th', kind: 'park', district: 'potrero-hill', name: '18th Street, Wednesday', street: '18th St',
      line: 'One curb on this block is wide open. There is a reason it is wide open.',
      clock: { day: 3, minute: 855, week: 2 }, start: { x: 377.4, z: 3608.95, heading: 1.4922 },
      edge: { id: 'c849000', a: [520.11, 3595.36], b: [437.03, 3601.9], width: 11, oneway: false },
      bays: [{ side: 'L', s: 24.56 }, { side: 'R', s: 11.57 }, { side: 'R', s: 17.57 }, { side: 'R', s: 23.57 }, { side: 'R', s: 29.57 }, { side: 'R', s: 35.57 }, { side: 'R', s: 41.57 }, { side: 'R', s: 47.57 }, { side: 'R', s: 53.57 }, { side: 'R', s: 59.57 }, { side: 'R', s: 65.57 }, { side: 'R', s: 71.57 }],
      rules: { L: [{ kind: 'time-limited', days: [1, 2, 3, 4, 5, 6], from: 480, to: 1320, hourLimit: 1 }], R: [{ kind: 'no-parking-any-time', days: [], from: null, to: null, hourLimit: null }] },
      cleaning: { L: [{ day: 2, fromHour: 1, toHour: 6, weeks: [1, 2, 3, 4, 5] }], R: [{ day: 4, fromHour: 0, toHour: 6, weeks: [1, 2, 3, 4, 5] }] } },
    { id: 'park-21st', kind: 'park', district: 'noe-valley', name: '21st Street, Wednesday', street: '21st St',
      line: '2nd Wednesday, 9:40 am. A sweeper, a hydrant, a hill. Park legally, facing the traffic.',
      clock: { day: 3, minute: 580, week: 2 }, start: { x: -3850.67, z: 4395.54, heading: 1.484 },
      edge: { id: 'c1125000', a: [-3698.3, 4380.03], b: [-3791.1, 4388], width: 11, oneway: false },
      bays: [{ side: 'L', s: 80.62, why: 'hydrant' }, { side: 'R', s: 25.94 }, { side: 'R', s: 63.88 }, { side: 'R', s: 75.81 }],
      rules: { L: [{ kind: 'time-limited', days: [1, 2, 3, 4, 5], from: 480, to: 1260, hourLimit: 2 }], R: [{ kind: 'time-limited', days: [1, 2, 3, 4, 5], from: 480, to: 1260, hourLimit: 2 }] },
      cleaning: { L: [{ day: 3, fromHour: 9, toHour: 11, weeks: [2, 4] }], R: [{ day: 1, fromHour: 12, toHour: 14, weeks: [2, 4] }] } },
  ].map((c) => Object.freeze(c)),
});
