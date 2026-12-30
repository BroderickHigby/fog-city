// Live multiplayer: another driver's car between the messages that say where it is. Their browser
// sends its car's place about 15 times a second; this one draws 60 or more frames a second, so each
// car is drawn a moment in the past (SMOOTH.delayMs), between the two places either side of that
// moment. Pure: no three.js, no DOM, no clock of its own.

export const SMOOTH = Object.freeze({
  /** How far in the past a car is drawn (ms): two messages' worth, so one lost or late message does not show. */
  delayMs: 140,
  /** With no newer message the car runs on for this long (ms), then stands… */
  runOnMs: 300,
  /** …its speed fading with this time constant (ms), so a page that stopped is not drawn far past where it stopped (at most speed × this). */
  runOnFadeMs: 100,
  /** Two places further apart than this (m) are a reset or a new start: the car is put there, not slid there. */
  jumpM: 40,
  /** Places kept. */
  keep: 20,
  /** A car not heard from for this long (ms) is standing: nothing meets it at speed. */
  staleMs: 1500,
  /** A track that may draw nearer the present (minDelayMs) waits this much past two of its recent message gaps (ms). */
  marginMs: 40,
  /** …and moves its delay toward that by at most this much a second (ms), so the car slows or hurries a little, never jumps. */
  slewMs: 150,
  /** The nearest the present a track with a floor is drawn (ms): two of the near rate's gaps and the margin. */
  nearDelayMs: 90,
  /** The clock difference is read over this long (ms): a sender whose page stalled and lost sim time is followed once this has passed… */
  windowMs: 2000,
  /** …moving toward the new reading by at most this much a second (ms), so the car slows a moment rather than jumps. */
  offsetSlewMs: 100,
});

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const mix = (a, b, t) => a + (b - a) * t;

/**
 * delayMs: how far in the past this car is drawn (a slower sender needs more). minDelayMs, when lower:
 * the delay follows the sender's own pace between the two, so a lobby car that starts sending faster
 * (another driver near it) is drawn nearer the present. Owner, 2026-12-29: "I literally just passed her...
 * there we are. But it's delayed."
 */
export function createTrack({ delayMs = SMOOTH.delayMs, minDelayMs = delayMs } = {}) {
  const snaps = []; // { t (the sender's clock, ms), x, y, z, heading, speed, lateral, pitch, roll, steer, f }
  const recent = []; // { at (this browser's clock), d (this clock less the sender's) } over SMOOTH.windowMs
  let offset = null, offsetGoal = null, heardAt = -Infinity;
  const floor = Math.min(minDelayMs, delayMs);
  let delay = delayMs, followedAt = null;
  // (the place last drawn, and how far it is held back from the place the messages say, so it never steps backward)
  let shown = null, errX = 0, errZ = 0;
  /**
   * Two of the widest of the last few gaps between messages, and a margin, inside floor..delayMs. (Not how late
   * messages come: a page's ordinary jitter would hold every car twice as far back. A stall is met by the slowing
   * run-on and noStepBack instead. iMac stall test, 2026-12-30: that drew clean cars 13 m behind at 150 mph, not 7.)
   */
  const wanted = () => {
    let gap = 0;
    for (let i = Math.max(1, snaps.length - 4); i < snaps.length; i++) gap = Math.max(gap, snaps[i].t - snaps[i - 1].t);
    return gap > 0 ? Math.min(delayMs, Math.max(floor, 2 * gap + SMOOTH.marginMs)) : delayMs;
  };
  function follow(localMs) {
    if (followedAt !== null) {
      const s = Math.max(0, localMs - followedAt) / 1000;
      // (the clock difference moves slowly, so a sender that lost time is drawn slowing a moment, not jumping back)
      if (offsetGoal !== null) offset = offsetGoal > offset ? Math.min(offsetGoal, offset + SMOOTH.offsetSlewMs * s) : Math.max(offsetGoal, offset - SMOOTH.offsetSlewMs * s);
      if (floor < delayMs) {
        const step = SMOOTH.slewMs * s, want = wanted();
        // (a slower pace is met twice as fast: until then the car runs on past its newest place)
        delay = want > delay ? Math.min(want, delay + 2 * step) : Math.max(want, delay - step);
      }
    }
    followedAt = localMs;
  }
  /** Holds the drawn car back rather than step it backward along its heading; the hold eases off as it drives on. */
  function noStepBack(out, localMs) {
    if (shown && Math.hypot(out.x - shown.x, out.z - shown.z) < SMOOTH.jumpM) {
      const len = Math.hypot(errX, errZ), ease = Math.max(1, 0.8 * Math.abs(out.speed)) * Math.max(0, localMs - shown.at) / 1000;
      const k = len > ease ? (len - ease) / len : 0;
      errX *= k; errZ *= k;
      const hx = Math.sin(out.heading), hz = -Math.cos(out.heading), on = (out.x + errX - shown.x) * hx + (out.z + errZ - shown.z) * hz;
      if (out.speed > 1 && on < 0) { errX -= on * hx; errZ -= on * hz; }
      out.x += errX; out.z += errZ;
    } else { errX = 0; errZ = 0; }
    shown = { x: out.x, z: out.z, at: localMs };
    return out;
  }
  return {
    get count() { return snaps.length; },
    /** How far in the past the car is drawn now (ms). */
    get delayMs() { return delay; },
    /** A place: `c` the sender's clock (ms; 0: not stamped), `p` the unpacked pose, `f` its flags, `localMs` this browser's clock. */
    push(c, p, f, localMs) {
      heardAt = localMs;
      if (!(c > 0)) {
        // (the room's "this is where everyone is" on arrival: the car stands there until its own messages come)
        snaps.length = 0; offset = null; offsetGoal = null; recent.length = 0; shown = null;
        snaps.push({ ...p, f, t: 0, held: true });
        return;
      }
      if (snaps.length && snaps[0].held) snaps.length = 0;
      // (the smallest difference lately is the message that travelled fastest: the nearest we know to the two clocks'
      // real difference. A sender whose page stalled lost that much sim time, and its clock is behind for good: the
      // window lets the difference follow, where the smallest ever would leave the car running on past its places.)
      const d = localMs - c;
      recent.push({ at: localMs, d });
      while (recent[0].at < localMs - SMOOTH.windowMs) recent.shift();
      let lo = Infinity;
      for (const r of recent) lo = Math.min(lo, r.d);
      offsetGoal = lo;
      if (offset === null) offset = d;
      const last = snaps.at(-1);
      if (last && c <= last.t) return; // (out of order: the newer place is already here)
      snaps.push({ ...p, f, t: c });
      if (snaps.length > SMOOTH.keep) snaps.shift();
    },
    /**
     * The car at this browser's `localMs`: fills `out` ({ x, y, z, heading, speed, lateral, pitch, roll,
     * steer, f, stale }) and returns it, or null before the first place.
     */
    sample(localMs, out = {}) {
      const n = snaps.length;
      if (!n) return null;
      out.stale = localMs - heardAt > SMOOTH.staleMs;
      if (snaps[0].held || offset === null) { shown = null; return Object.assign(out, snaps[n - 1], { speed: 0, lateral: 0, stale: true }); }
      follow(localMs);
      const at = localMs - offset - delay;
      const last = snaps[n - 1];
      if (at >= last.t) {
        // (past the newest place: run on along its heading a short while, slowing, then stand)
        const fade = SMOOTH.runOnFadeMs, dt = fade * (1 - Math.exp(-Math.min(at - last.t, SMOOTH.runOnMs) / fade)) / 1000;
        const s = Math.sin(last.heading), c = Math.cos(last.heading), over = at - last.t > SMOOTH.runOnMs;
        Object.assign(out, last);
        out.x = last.x + (s * last.speed + c * last.lateral) * dt;
        out.z = last.z + (-c * last.speed + s * last.lateral) * dt;
        if (over) { out.speed = 0; out.lateral = 0; }
        return noStepBack(out, localMs);
      }
      // (one place so far, and the moment drawn is before it: the car stands there. 2026-12-05: this read
      // snaps[-1] and threw, which stopped the whole game when a second driver joined the lobby.)
      if (n === 1) return noStepBack(Object.assign(out, last), localMs);
      let i = n - 2;
      while (i > 0 && snaps[i].t > at) i--;
      const a = snaps[i], b = snaps[i + 1];
      if (at <= a.t) return noStepBack(Object.assign(out, a), localMs);
      if (Math.hypot(b.x - a.x, b.z - a.z) > SMOOTH.jumpM) return noStepBack(Object.assign(out, b), localMs);
      const k = (at - a.t) / (b.t - a.t);
      out.x = mix(a.x, b.x, k); out.y = mix(a.y, b.y, k); out.z = mix(a.z, b.z, k);
      out.heading = a.heading + wrap(b.heading - a.heading) * k;
      out.speed = mix(a.speed, b.speed, k); out.lateral = mix(a.lateral, b.lateral, k);
      out.pitch = mix(a.pitch, b.pitch, k); out.roll = mix(a.roll, b.roll, k); out.steer = mix(a.steer, b.steer, k);
      out.f = b.f;
      return noStepBack(out, localMs);
    },
    /** This browser's clock when the car was last heard from. */
    get heardAt() { return heardAt; },
  };
}
