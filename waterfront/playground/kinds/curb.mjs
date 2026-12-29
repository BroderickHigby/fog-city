// Curb your wheels: park on a steep street inside the marked box, against the curb, front wheels turned
// the right way for the hill (downhill: to the curb; uphill: away from it, so the car would roll back into
// it), touching nothing. Officer Bollard, a small parking-enforcement robot, rolls up and judges.
// Pure: no DOM, no three.js, no clock.
//
// The facts it builds on (STATE.md of the curb branch): `car.steer` is the front wheel angle in radians,
// right positive, about 0.6 at a standstill, and the keyboard wheel turns back to the middle in about
// 0.13 s when the key is let go, so the wheels are judged while the player holds them. The curb is a
// 16 cm step the tyres can climb (curbs.mjs), not a wall. A gentle touch resets `car.sinceContact` without
// counting in `hits` (src/sim/car.ts).
import { DEG, clock, forward, local, makeRun, medalFor, wrap } from './shared.mjs';

const RULES = Object.freeze({
  seconds: 60,            // to park and turn the wheels (Officer Bollard's inspection is not counted)
  boxLength: 6.4,         // m along the curb (the car is 4.4 m long)
  boxDepth: 2.4,          // m out from the kerb line (the car is 1.9 m wide)
  startOut: 4,            // m from the kerb line: the start, in the travel lane
  maxAngle: 25,           // degrees off the curb's line that still count as parked in the box
  stillSpeed: 0.3,        // m/s: standing (the car holds at 0 under this when no pedal is pressed)
  settle: 0.5,            // s standing in the box: parked
  wheelsMin: 0.25,        // rad: front wheels turned this far count as turned (the lock is about 0.6)
  wheelsHold: 0.6,        // s held turned one way while standing: the wheels are set
  wheelsWait: 6,          // s parked without turning them: Officer Bollard comes anyway
  inspect: 3,             // s Officer Bollard takes
  drift: 0.35,            // m the car may move once parked
  legal: 0.457,           // m: 18 inches, the farthest a tyre may stand from the curb
  snug: 0.1,              // m: 4 inches or less is a perfect gap
  tyreHalf: 0.11,         // m: half a tyre's width (the gap is measured from the sidewall)
  axle: 1.33,             // m from the car's centre to each axle (suspension.mjs wheelOffsets)
  track: 0.82,            // m from the car's centre line to each wheel
  halfLength: 2.2,        // the car's body (src/sim/car.ts)
  halfWidth: 0.95,
  mounted: 0.03,          // m: a wheel centre this near the kerb line, or past it, is up on the curb
  straightAngle: 2,       // degrees off the curb: full points for the angle ...
  crookedAngle: 12,       // ... and none from here
  quick: 20,              // s: full points for time ...
  // Officer Bollard: where it waits (m past the front of the box, m from the kerb line: negative is the
  // sidewalk) and where it stands to check (beside the front wheel)
  robot: Object.freeze({ ahead: 4.2, out: -1.1, beside: -0.55 }),
  medals: Object.freeze([400, 650, 850]),
  points: Object.freeze({ gap: 350, angle: 200, wheels: 300, clean: 50, time: 100 }),
  ticketKeeps: 0.4,       // a ticket keeps this much of the score (at most 280: no medal)
  bumpKeeps: 0.64,        // a bump or a wheel on the curb (at most 640: bronze at best)
});

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const INCH = 0.0254;
export const inches = (m) => Math.round(m / INCH);

/** The way the front wheels must point (+1 right, -1 left): downhill to the curb, uphill away from it. */
export const wheelsWanted = (downhill, side) => (downhill ? 1 : -1) * (side === 'left' ? -1 : 1);

/** Which way the wheels are, judged for this hill: 'curbed' (the rule), 'wrong' or 'straight'. */
export function wheelsFor(ch, steer) {
  if (!(Math.abs(steer) >= RULES.wheelsMin)) return 'straight';
  return Math.sign(steer) === ch.want ? 'curbed' : 'wrong';
}

/**
 * The car against the challenge's curb: whether it stands in the box (all four corners, lined up within
 * maxAngle), the gap from the curb-side tyres to the curb (the worse of the two), whether a wheel is up on
 * the curb, the angle off the curb's line, and how far the car's centre is from the box's centre.
 */
export function measure(ch, car) {
  const R = RULES, { fx, fz } = forward(car.heading), rx = -fz, rz = fx;
  const K = ch.kerb, n = ch.toCurb, u = ch.along;
  const at = (a, b) => ({ x: car.x + fx * a + rx * b, z: car.z + fz * a + rz * b });
  const out = (p) => -((p.x - K.x) * n.x + (p.z - K.z) * n.z);
  const along = (p) => (p.x - K.x) * u.x + (p.z - K.z) * u.z;
  const angle = Math.abs(wrap(car.heading - ch.heading)) * DEG;
  let inside = angle <= R.maxAngle;
  for (const [a, b] of [[R.halfLength, R.halfWidth], [R.halfLength, -R.halfWidth], [-R.halfLength, R.halfWidth], [-R.halfLength, -R.halfWidth]]) {
    const p = at(a, b), o = out(p);
    if (Math.abs(along(p)) > R.boxLength / 2 + 0.05 || o < -0.2 || o > R.boxDepth + 0.05) inside = false;
  }
  const front = out(at(R.axle, ch.sign * R.track)), rear = out(at(-R.axle, ch.sign * R.track));
  return {
    inside, angle, front, rear,
    gap: Math.max(0, Math.max(front, rear) - R.tyreHalf),
    mounted: Math.min(front, rear) < R.mounted,
    dist: Math.hypot(car.x - ch.box.x, car.z - ch.box.z),
  };
}

const WHEELS_TEXT = Object.freeze({ wrong: 'wheels the wrong way', straight: 'wheels straight' });
const SAYS = Object.freeze({
  wrong: 'Ticket: turned that way, the car rolls into the street.',
  straight: 'Ticket: straight wheels on a hill.',
  far: 'Ticket: more than 18 inches from the curb.',
  bumped: 'Officer Bollard: "I saw the bump. I see everything."',
  mounted: 'Officer Bollard: "A wheel on the curb. Photographed."',
  gold: 'Officer Bollard: "Flawless. Uploading it to my pitch deck."',
  silver: 'Officer Bollard: "Compliant. I have notes."',
  bronze: 'Officer Bollard: "Legal. My investors wanted a ticket."',
  none: 'Officer Bollard: "Legal, technically."',
});

/**
 * The verdict for a parked car: `m` from measure, `wheels` from wheelsFor, `touched` anything on the way,
 * `time` s from "GO!" to the wheels set. A ticket (wheels wrong or straight, a tyre over 18 inches out)
 * keeps 40 % of the points (no medal); a bump or a wheel on the curb 64 % (bronze at best). Score 0..1000,
 * higher is better, and the medal follows it.
 */
export function curbScore(ch, m, { wheels, touched = false, time }) {
  const R = RULES, P = R.points;
  const ticket = wheels === 'wrong' ? 'wrong' : wheels === 'straight' ? 'straight' : m.gap > R.legal ? 'far' : null;
  const parts = {
    gap: m.mounted ? 0 : P.gap * clamp01((R.legal - m.gap) / (R.legal - R.snug)),
    angle: P.angle * clamp01((R.crookedAngle - m.angle) / (R.crookedAngle - R.straightAngle)),
    wheels: wheels === 'curbed' ? P.wheels : 0,
    clean: touched ? 0 : P.clean,
    time: P.time * clamp01((R.seconds - time) / (R.seconds - R.quick)),
  };
  const raw = parts.gap + parts.angle + parts.wheels + parts.clean + parts.time;
  const score = Math.round(raw * (ticket ? R.ticketKeeps : touched || m.mounted ? R.bumpKeeps : 1));
  const medal = medalFor(score, R.medals);
  const says = SAYS[ticket ?? (m.mounted ? 'mounted' : touched ? 'bumped' : medal ?? 'none')];
  const wheelsText = WHEELS_TEXT[wheels] ?? (ch.downhill ? 'wheels to the curb' : 'wheels away from the curb');
  const detail = [m.mounted ? 'A wheel on the curb' : `Gap ${inches(m.gap)} in`, `${Math.round(m.angle)}° off`, wheelsText, touched ? 'bumped' : null, clock(time)]
    .filter(Boolean).join(' · ') + '. ' + says;
  return { score, medal, detail, ticket, says, gapIn: inches(m.gap), angle: Math.round(m.angle), wheels, touched, mounted: m.mounted, time: Math.round(time * 10) / 10 };
}

/** The run's line about the hill: "31% downhill · curb on the right". */
const slope = (ch) => `${Math.abs(Math.round(ch.grade))}% ${ch.downhill ? 'downhill' : 'uphill'}`;
export const hillLine = (ch) => `${slope(ch)} · curb on the ${ch.side}`;

export const curb = Object.freeze({
  id: 'curb', label: 'Curb your wheels', colour: '#4fd36b', glyph: 'W',
  rules: RULES,
  placed: true,
  plural: 'curb challenges',
  icon(g) { // a wheel against a curb
    g.beginPath(); g.moveTo(-0.9, 0.72); g.lineTo(0.42, 0.72); g.lineTo(0.42, 0.3); g.lineTo(0.9, 0.3); g.stroke();
    g.beginPath(); g.arc(-0.12, 0.2, 0.5, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(-0.12, 0.2, 0.14, 0, Math.PI * 2); g.fill();
  },
  /**
   * `kerb`: the point on the kerb line at the middle of the box; `heading`: the way the traffic goes (the
   * car parks facing it); `side`: the curb's side, 'right' or 'left' of that way; `grade`: percent along it
   * (negative downhill); `runUp`: m from the start back to the box.
   */
  resolve(c) {
    const kerb = local(c.kerb), sign = c.side === 'left' ? -1 : 1, { fx, fz } = forward(c.heading);
    const toCurb = { x: sign * Math.cos(c.heading), z: sign * Math.sin(c.heading) }, R = RULES;
    const box = { x: kerb.x - toCurb.x * R.boxDepth / 2, z: kerb.z - toCurb.z * R.boxDepth / 2 };
    const start = { x: kerb.x - toCurb.x * R.startOut - fx * c.runUp, z: kerb.z - toCurb.z * R.startOut - fz * c.runUp, heading: c.heading };
    const downhill = c.grade < 0;
    return { ...c, kerb, sign, toCurb, along: { x: fx, z: fz }, box, start, downhill, want: wheelsWanted(downhill, c.side) };
  },
  goal: (c, where) => `${where === 'card' ? slope(c) : hillLine(c)} · gold ${RULES.medals[2]}`,
  task: () => 'Park inside the box!',
  createRun(ch) {
    const R = RULES;
    const init = { phase: 'approach', still: 0, held: 0, heldSign: 0, waited: 0, inspectT: 0, parkedAt: null, since: null, hits: null, touched: false, result: null, m: null };
    return makeRun(init, (s, st, events, hud) => {
      const car = s.car, m = measure(ch, car), standing = Math.abs(car.speed) < R.stillSpeed;
      // Anything touched on the way: a touch resets sinceContact, a hard one also counts in hits.
      if (st.since !== null && st.phase !== 'inspect' && (car.sinceContact < st.since || car.hits > st.hits)) st.touched = true;
      st.since = car.sinceContact; st.hits = car.hits;
      const moved = st.parkedAt ? Math.hypot(car.x - st.parkedAt.x, car.z - st.parkedAt.z) : 0;

      if (st.phase === 'inspect') {
        st.inspectT += s.dt;
        if (moved > R.drift) { st.phase = 'approach'; st.still = 0; st.result = null; events.push({ type: 'off' }); }
        else if (st.inspectT >= R.inspect) return { status: 'done', result: st.result, hud: st.hud, events };
      }
      if (st.phase === 'wheels' && (!standing || moved > R.drift)) { st.phase = 'approach'; st.still = 0; }
      const left = R.seconds - s.t;
      if (st.phase === 'approach') {
        if (left <= 0) return { status: 'failed', reason: 'Out of time. A delivery robot took the space.', hud: st.hud, events };
        st.still = m.inside && standing ? st.still + s.dt : 0;
        if (st.still >= R.settle) {
          Object.assign(st, { phase: 'wheels', parkedAt: { x: car.x, z: car.z }, held: 0, heldSign: 0, waited: 0, m });
          events.push({ type: 'parked' });
        }
      } else if (st.phase === 'wheels') {
        st.waited += s.dt;
        const sign = Math.abs(car.steer) >= R.wheelsMin ? Math.sign(car.steer) : 0;
        st.held = sign && sign === st.heldSign ? st.held + s.dt : 0;
        st.heldSign = sign;
        const set = st.held >= R.wheelsHold;
        if (set || st.waited >= R.wheelsWait || left <= 0) {
          st.result = curbScore(ch, st.m, { wheels: set ? wheelsFor(ch, car.steer) : 'straight', touched: st.touched, time: Math.min(s.t, R.seconds) });
          Object.assign(st, { phase: 'inspect', inspectT: 0 });
          events.push({ type: 'inspect', ticket: st.result.ticket });
        }
      }

      const hill = hillLine(ch);
      if (st.phase === 'approach') {
        const near = m.dist < 14;
        const say = !near ? null : m.inside ? (standing ? 'Hold it there' : 'Stop inside the box')
          : m.angle > R.maxAngle ? 'Line up with the curb' : 'Fit the car inside the box';
        hud({ clock: Math.max(0, left), lines: say ? [say] : [hill], progress: clamp01(1 - m.dist / Math.max(1, ch.runUp)),
          target: near ? null : { x: ch.box.x, z: ch.box.z, label: 'Parking spot' },
          meter: near && m.angle < 60 ? { label: m.mounted ? 'On the curb' : `Gap ${inches(m.gap)} in`, value: m.mounted ? 1 : Math.min(1, m.gap / 0.6), warn: R.legal / 0.6 } : undefined });
      } else if (st.phase === 'wheels') {
        const way = st.heldSign > 0 ? 'right' : st.heldSign < 0 ? 'left' : 'straight';
        hud({ clock: Math.max(0, left), lines: [ch.downhill ? 'Parked. Wheels to the curb, hold.' : 'Parked. Wheels away from curb, hold.'], progress: 1, target: null,
          meter: { label: `Wheels ${way}`, value: clamp01(st.held / R.wheelsHold), warn: 1.01 } });
      } else {
        hud({ clock: Math.max(0, R.seconds - st.result.time), lines: ['Officer Bollard is checking. Keep still.'], progress: 1, target: null,
          meter: { label: 'Inspection', value: clamp01(st.inspectT / R.inspect), warn: 1.01, tone: '#4fd36b' } });
      }
    });
  },
  notify(e) {
    if (e.type === 'inspect') return { toast: 'Officer Bollard rolls up to check.', seconds: 2 };
    if (e.type === 'off') return { toast: 'You moved. Officer Bollard rolls back.', seconds: 2 };
    return null;
  },
  challenges: [
    { id: 'curb-ripley', kind: 'curb', district: 'bernal-heights', name: 'Ripley Street curb', street: 'Ripley St',
      line: 'The steepest space in town. Nose down, into the box, wheels to the curb, touch nothing.',
      kerb: { x: -1371.62, z: 5667.06 }, heading: -1.6468, side: 'right', grade: -31, runUp: 39 },
    { id: 'curb-elizabeth', kind: 'curb', district: 'noe-valley', name: 'Elizabeth Street curb', street: 'Elizabeth St',
      line: 'Uphill, the wheels go away from the curb: if the brake lets go, it rolls back into it.',
      kerb: { x: -4203.34, z: 4861.12 }, heading: -1.6472, side: 'right', grade: 27.3, runUp: 52 },
    { id: 'curb-vermont', kind: 'curb', district: 'potrero-hill', name: 'Vermont Street curb', street: 'Vermont St',
      line: 'One-way down Vermont St, the curb on your left. Downhill: wheels to the curb.',
      kerb: { x: -954.1, z: 3455.63 }, heading: -0.0773, side: 'left', grade: -13.9, runUp: 55 },
    { id: 'curb-hillway', kind: 'curb', district: 'inner-sunset', name: 'Hillway Avenue curb', street: 'Hillway Ave',
      line: 'Up Hillway Ave toward the park. Into the box, wheels away from the curb.',
      kerb: { x: -5554.89, z: 3465.25 }, heading: 3.0784, side: 'right', grade: 24.8, runUp: 55 },
    { id: 'curb-pine', kind: 'curb', district: 'presidio-heights', name: 'Pine Street curb', street: 'Pine St',
      line: 'One-way up Pine St, the curb on your left. Uphill: wheels away from it, so to the right.',
      kerb: { x: -4594.02, z: 1016.04 }, heading: -1.73, side: 'left', grade: 12.2, runUp: 47 },
  ].map((c) => Object.freeze(c)),
});
