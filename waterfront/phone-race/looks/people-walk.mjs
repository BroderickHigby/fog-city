// How the people beside the race move: along a straight line at the speed of their own steps (so no foot slides), then they stand.
// Somebody who stands claps, waves or just waits. Pure numbers, no three.js, so it is tested in node.
const TURN_S = .35; // from the last step to standing

/** A row of people.json as an object. since: when the camera came near (-1: not yet). */
export function personOf(row, i = 0) {
  const [kind, body, clip, x, z, y, ...rest] = row, size = .97 + ((i * 7) % 11) / 11 * .07;
  if (kind === 'stand') return { kind, body, clip, x, y, z, heading: rest[0], own: rest[1], size, since: -1 };
  const [x1, z1, own, rise] = rest, long = Math.hypot(x1 - x, z1 - z);
  return { kind, body, x, y, z, dx: (x1 - x) / long, dz: (z1 - z) / long, long, rise, heading: Math.atan2(x1 - x, -(z1 - z)), own, size, since: -1 };
}

/**
 * walk(person, seconds, clock, out): where the person is `seconds` after the camera came near, and which two moments of the
 * motion to draw, `mix` of the way from one to the other. starts: { walk: [first column, columns], ... }; seconds: how long each
 * motion takes; speed: metres a second of this body's own walk and run.
 */
export function createWalk({ starts, seconds, speed }) {
  const moment = (clip, t, out) => { const [first, count] = starts[clip], at = (((t / seconds[clip]) % 1 + 1) % 1) * count, i = Math.min(count - 1, Math.floor(at)); out.from = first + i; out.to = first + (i + 1) % count; out.mix = at - i; };
  return (p, t, clock, out) => {
    out.heading = p.heading; out.x = p.x; out.y = p.y; out.z = p.z;
    if (p.kind === 'stand') { moment(p.clip, clock + p.own * 7, out); return out; }
    // (their start is spread over a few metres of the line, so they are not all at the beginning of it when the car comes)
    const pace = speed[p.kind] * p.size, begin = p.own * Math.min(6, p.long * .25), gone = Math.min(p.long, begin + t * pace), s = p.long - begin, over = t - s / pace;
    const at = gone / p.long * (p.rise.length - 1), i = Math.min(p.rise.length - 2, Math.floor(at));
    out.x += p.dx * gone; out.z += p.dz * gone; out.y += (p.rise[i] + (p.rise[i + 1] - p.rise[i]) * (at - i)) / 100;
    if (over <= 0) { moment(p.kind, t + p.own * seconds[p.kind], out); return out; }
    if (over >= TURN_S) { moment('idle', over - TURN_S, out); return out; }
    moment(p.kind, s / pace + p.own * seconds[p.kind], out); if (out.mix > .5) out.from = out.to; // the last step, then standing
    out.to = starts.idle[0]; out.mix = over / TURN_S;
    return out;
  };
}
