// Live multiplayer: another driver's car between the messages that say where it is. Their browser
// sends its car's place about 15 times a second; this one draws 60 or more frames a second, so each
// car is drawn a moment in the past (SMOOTH.delayMs), between the two places either side of that
// moment. Pure: no three.js, no DOM, no clock of its own.

export const SMOOTH = Object.freeze({
  /** How far in the past a car is drawn (ms): two messages' worth, so one lost or late message does not show. */
  delayMs: 140,
  /** With no newer message the car runs on at its speed for this long (ms), then stands. */
  runOnMs: 300,
  /** Two places further apart than this (m) are a reset or a new start: the car is put there, not slid there. */
  jumpM: 40,
  /** Places kept. */
  keep: 20,
  /** The clock difference follows a slow drift upward by this much a second (ms). */
  driftMs: 2,
  /** A car not heard from for this long (ms) is standing: nothing meets it at speed. */
  staleMs: 1500,
  /** A track that may draw nearer the present (minDelayMs) waits this much past two of its recent message gaps (ms). */
  marginMs: 40,
  /** …and moves its delay toward that by at most this much a second (ms), so the car slows or hurries a little, never jumps. */
  slewMs: 150,
  /** The nearest the present a track with a floor is drawn (ms): two of the near rate's gaps and the margin. */
  nearDelayMs: 90,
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
  let offset = null, offsetAt = 0, heardAt = -Infinity;
  const floor = Math.min(minDelayMs, delayMs);
  let delay = delayMs, delayAt = null;
  /** Two of the widest of the last few gaps between messages, and a margin, inside floor..delayMs. */
  const wanted = () => {
    let gap = 0;
    for (let i = Math.max(1, snaps.length - 4); i < snaps.length; i++) gap = Math.max(gap, snaps[i].t - snaps[i - 1].t);
    return gap > 0 ? Math.min(delayMs, Math.max(floor, 2 * gap + SMOOTH.marginMs)) : delayMs;
  };
  function follow(localMs) {
    if (floor >= delayMs) return;
    if (delayAt !== null) {
      const step = SMOOTH.slewMs * Math.max(0, localMs - delayAt) / 1000, want = wanted();
      // (a slower pace is met twice as fast: until then the car runs on past its newest place, which runOnMs covers)
      delay = want > delay ? Math.min(want, delay + 2 * step) : Math.max(want, delay - step);
    }
    delayAt = localMs;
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
        snaps.length = 0; offset = null;
        snaps.push({ ...p, f, t: 0, held: true });
        return;
      }
      if (snaps.length && snaps[0].held) snaps.length = 0;
      // (the smallest difference seen is the message that travelled fastest: the nearest we know to the two clocks' real difference)
      const d = localMs - c;
      offset = offset === null ? d : Math.min(d, offset + SMOOTH.driftMs * (localMs - offsetAt) / 1000);
      offsetAt = localMs;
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
      if (snaps[0].held || offset === null) return Object.assign(out, snaps[n - 1], { speed: 0, lateral: 0, stale: true });
      follow(localMs);
      const at = localMs - offset - delay;
      const last = snaps[n - 1];
      if (at >= last.t) {
        // (past the newest place: run on at its speed along its heading a short while, then stand)
        const dt = Math.min(at - last.t, SMOOTH.runOnMs) / 1000, s = Math.sin(last.heading), c = Math.cos(last.heading);
        const over = at - last.t > SMOOTH.runOnMs;
        Object.assign(out, last);
        out.x = last.x + (s * last.speed + c * last.lateral) * dt;
        out.z = last.z + (-c * last.speed + s * last.lateral) * dt;
        if (over) { out.speed = 0; out.lateral = 0; }
        return out;
      }
      // (one place so far, and the moment drawn is before it: the car stands there. 2026-12-05: this read
      // snaps[-1] and threw, which stopped the whole game when a second driver joined the lobby.)
      if (n === 1) return Object.assign(out, last);
      let i = n - 2;
      while (i > 0 && snaps[i].t > at) i--;
      const a = snaps[i], b = snaps[i + 1];
      if (at <= a.t) return Object.assign(out, a);
      if (Math.hypot(b.x - a.x, b.z - a.z) > SMOOTH.jumpM) return Object.assign(out, b);
      const k = (at - a.t) / (b.t - a.t);
      out.x = mix(a.x, b.x, k); out.y = mix(a.y, b.y, k); out.z = mix(a.z, b.z, k);
      out.heading = a.heading + wrap(b.heading - a.heading) * k;
      out.speed = mix(a.speed, b.speed, k); out.lateral = mix(a.lateral, b.lateral, k);
      out.pitch = mix(a.pitch, b.pitch, k); out.roll = mix(a.roll, b.roll, k); out.steer = mix(a.steer, b.steer, k);
      out.f = b.f;
      return out;
    },
    /** This browser's clock when the car was last heard from. */
    get heardAt() { return heardAt; },
  };
}
