// Timing and drawing helpers of the cable car jump preset (trailer requests R1 and R4). Pure: no three.js.
//
// R1, the run-up: ?trailer=cablecar-jump&pre=<s>. The taxi needs start / speed seconds from its start to the
// lip. With a longer `pre` it waits at its start for the difference (`hold`) and is let go then, so it is at the
// lip `pre` s after the run begins. The cable car climbs at cable speed all the while (index.js pins it).
// R4, drawing between sim steps: lerpPose(prev, next, alpha) as main.js's drivingPose draws the taxi.

/** { pre, hold, lead, length }: seconds of the run-up, of the wait at the start, of the drive to the lip, of the shot. */
export function runUp({ pre = null, start = 80, speed = 40, length = 7.2 } = {}) {
  const lead = start / speed;
  const asked = Number.parseFloat(pre);
  const want = Number.isFinite(asked) ? Math.min(60, Math.max(lead, asked)) : lead;
  const hold = want - lead;
  return { pre: +want.toFixed(3), hold, lead, length: length + hold };
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** A car pose between two sim steps (alpha 0: prev, 1: next). A jump of more than `jump` m is not drawn between. */
export function lerpPose(prev, next, alpha, jump = 6) {
  if (!next) return next;
  if (!prev || !(alpha < 1)) return next;
  const a = Math.max(0, Math.min(1, alpha));
  if (Math.hypot(next.x - prev.x, next.z - prev.z) > jump) return next;
  const mix = (k) => (Number.isFinite(prev[k]) && Number.isFinite(next[k]) ? prev[k] + (next[k] - prev[k]) * a : next[k]);
  const out = { ...next, x: mix('x'), y: mix('y'), z: mix('z'), pitch: mix('pitch'), roll: mix('roll'), speed: mix('speed') };
  if (Number.isFinite(prev.heading) && Number.isFinite(next.heading)) out.heading = prev.heading + wrap(next.heading - prev.heading) * a;
  return out;
}

/** A route metre between two sim steps (the pinned cable car); a jump of more than `jump` m is not drawn between. */
export function lerpMetre(prev, next, alpha, jump = 5) {
  if (!Number.isFinite(prev) || !(alpha < 1) || Math.abs(next - prev) > jump) return next;
  return prev + (next - prev) * Math.max(0, Math.min(1, alpha));
}
