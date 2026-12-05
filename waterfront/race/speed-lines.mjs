// The speed lines (owner, 2026-12-04: "when the NOS goes, it should actually look good. And we should make the
// lines around the NOS actually look good"). Before, they were one still picture of 150 white strokes faded in over
// the screen: nothing moved, so a boost looked like a dirty windscreen. Now each streak is a thin wedge that flies
// outward from round the car to the screen's edge and is born again nearer the middle, faster with speed and on a
// boost; a boost turns them the NOS blue and brings them closer in. Pure: plain data in and out, no DOM, no clock,
// no Math.random (a seeded stream). The view (speed-lines-view.js) draws what stepSpeedLines() returns.

export const SPEED_LINES = Object.freeze({
  count: 84,
  inner: .46, innerBoost: .3, // where a streak is born: share of the way from the screen's centre to its corner
  outer: 1.08, // where it dies
  speed: [.9, 2.2], // shares of that way per second at level 1 (each streak its own)
  length: [.07, .2], // a streak's length, as a share of the way
  width: [.0012, .004], // its width at the outer end, as a share of the screen's diagonal
  white: [255, 255, 255], blue: [150, 225, 255], // the streaks' colour, and on a boost
});

/** A seeded stream (the same pictures on every run). */
export function stream(seed = 7) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

const lerp = (a, b, t) => a + (b - a) * t;

function born(rand, inner, anywhere = false) {
  const S = SPEED_LINES;
  return {
    angle: rand() * Math.PI * 2,
    r: anywhere ? lerp(inner, S.outer, rand()) : inner * (1 + rand() * .12),
    speed: lerp(S.speed[0], S.speed[1], rand()),
    length: lerp(S.length[0], S.length[1], rand()),
    width: lerp(S.width[0], S.width[1], rand() * rand()),
    alpha: .35 + rand() * .65,
  };
}

/** The streaks at rest: spread over the whole ring, so the first frame is not a ring of new ones. */
export function createSpeedLines(seed = 7, count = SPEED_LINES.count) {
  const rand = stream(seed);
  return { rand, streaks: Array.from({ length: count }, () => born(rand, SPEED_LINES.inner, true)), level: 0, boost: 0 };
}

/**
 * One drawn frame. `want`: how strong the lines should be (0..1); `boost`: a boost fires (0 or more).
 * The level eases toward `want` (in 0.12 s, out 0.3 s) and the boost share likewise. Each streak moves out at its own
 * speed times (0.55 + level) and, on a boost, half as fast again. Returns the state (the same object).
 */
export function stepSpeedLines(state, dt, want, boost = 0) {
  const S = SPEED_LINES;
  const ease = (now, to, up, down) => now + (to - now) * (1 - Math.exp(-dt * (to > now ? up : down)));
  state.level = ease(state.level, Math.max(0, Math.min(1, want)), 9, 3.5);
  state.boost = ease(state.boost, boost ? 1 : 0, 10, 3);
  if (state.level < .004) { state.level = 0; return state; }
  const inner = lerp(S.inner, S.innerBoost, state.boost), rate = (.55 + state.level) * (1 + .5 * state.boost);
  for (let i = 0; i < state.streaks.length; i++) {
    const k = state.streaks[i];
    // (a streak speeds up as it nears the edge, as things do that pass a moving camera)
    k.r += k.speed * rate * (.5 + k.r) * dt;
    if (k.r - k.length > S.outer) state.streaks[i] = born(state.rand, inner);
  }
  return state;
}

/**
 * What to draw on a `w` by `h` screen: for each streak a wedge { x0, y0 (its point, toward the centre), x1, y1 (its
 * head), half (half its width at the head, px), alpha }, and the colour [r, g, b] of all of them.
 */
export function speedLineShapes(state, w, h) {
  const S = SPEED_LINES, cx = w / 2, cy = h / 2, reach = Math.hypot(cx, cy), out = [];
  if (state.level <= 0) return { shapes: out, color: S.white };
  for (const k of state.streaks) {
    const head = k.r, tail = Math.max(lerp(S.inner, S.innerBoost, state.boost) * .9, k.r - k.length * (.6 + .8 * state.level));
    if (head <= tail) continue;
    const cos = Math.cos(k.angle), sin = Math.sin(k.angle);
    // (it fades in as it leaves the middle and holds to the edge)
    const fade = Math.min(1, (head - S.innerBoost) / .22);
    out.push({ x0: cx + cos * tail * reach, y0: cy + sin * tail * reach, x1: cx + cos * head * reach, y1: cy + sin * head * reach,
      half: Math.max(.6, k.width * reach * (1 + .6 * state.boost)), alpha: k.alpha * fade * state.level });
  }
  const color = S.white.map((c, i) => Math.round(lerp(c, S.blue[i], state.boost)));
  return { shapes: out, color };
}
