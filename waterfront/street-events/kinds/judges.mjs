// The judges: whatever you just did, three small camera drones swoop in over the street, fly along in front of the car and flip
// up their score cards. Ding, ding, honk: 7, 8, 2. The third one is never pleased. It pays the sum in dollars, counted up card by
// card, and two and a half seconds later they are gone. For a truly great jump even the third gives a ten, and faints.
//
// Two parts, both without a picture:
//   createEye(env)     sees by itself what is worth a score: a jump, a long slide, a near miss, a crash
//   judges.start()     the show: when each card turns, what it pays, and where drones and cards are on the SCREEN
// They hang on the camera (actors/pool.js hang), because what flies along with the car in the world would lag it by a frame. So
// their places are in half-heights of the screen from its middle (y up): the same picture on every phone and on a big screen.
import { CAR } from '../../../src/sim/car.ts';
import { boxGap } from '../../flow/moves.mjs';
import { hz } from '../../loop-sounds/score.mjs';
import { about, times, turned } from '../body.mjs';
import { cue } from '../sounds.mjs';

const MPH = 0.44704, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// ---------------------------------------------------------------- what they see
export const EYE = Object.freeze({
  air: 0.45, airTop: 1.3, great: 1.6, // s off the ground: worth a look, a ten, and even the third is moved
  slide: 1.3, slideTop: 3, slideMph: 20, slip: 2.5, slipEnd: 1.2, link: 0.25, // s of sliding, m/s sideways (flow/moves.mjs has the same); a slide the other way so soon after is the same one
  near: 0.91, touch: 0.04, nearMph: 20, nearTop: 75, moving: 2, // m between the bodies (3 ft), mph of difference; m/s: a car that drives
  crash: 13, crashTop: 45, crashS: 0.15, // mph lost in so many s
  put: 4, pause: 0.5, // m further than it drives in a tick, s without a look: the car was put here, or the game stood still
  sore: 0.5, // s after a touch in which nothing is a near miss and no slide counts
});

/** Watches the player's car (and the traffic round it): step(dt, car) -> null, or { feat, q (0 so-so .. 1 perfect), great }. */
export function createEye(env) {
  const past = new Float64Array(Math.round(EYE.crashS * 60) + 1); // (the speeds of the last 0.15 s)
  const passes = new Map(); // (a car beside the player's: how close it came)
  let n = 0, x = 0, z = 0, clock = 0, air = 0, slide = 0, gone = 0, told = false, sore = 0;
  const verdict = (feat, q, great = false) => ({ feat, q: clamp(q), great });
  function fresh(car, v) { past.fill(v); passes.clear(); n = 1; air = slide = gone = sore = 0; told = false; }

  function pass(car) {
    const s = Math.sin(car.heading), c = Math.cos(car.heading), lat = car.lateral ?? 0, vx = s * car.speed + c * lat, vz = -c * car.speed + s * lat;
    let what = null;
    for (const o of env.traffic.vehicles) {
      const b = o.state, dx = b.x - car.x, dz = b.z - car.z;
      let p = passes.get(o);
      if (o.taken || o.gone || dx * dx + dz * dz > 225) { if (p) passes.delete(o); continue; }
      const hl = o.model.lengthM / 2, hw = (o.model.bodyWidthM ?? 1.9) / 2, along = dx * s - dz * c, turn = Math.abs(Math.cos(b.heading - car.heading));
      const beside = Math.abs(along) < CAR.halfLength + hl * turn + hw * (1 - turn), gap = beside ? boxGap(car.x, car.z, car.heading, CAR.halfLength, CAR.halfWidth, b.x, b.z, b.heading, hl, hw) : Infinity;
      if (!p) {
        if (gap < EYE.near) passes.set(o, { gap, front: along > 0, fast: 0, driven: b.speed > EYE.moving, spoiled: sore > 0 });
        continue;
      }
      if (gap <= EYE.touch || sore > 0) p.spoiled = true;
      if (gap < p.gap) p.gap = gap;
      if (beside) p.fast = Math.max(p.fast, Math.hypot(vx - Math.sin(b.heading) * b.speed, vz + Math.cos(b.heading) * b.speed));
      if (beside && gap < EYE.near * 2) continue;
      passes.delete(o);
      const mph = p.fast / MPH;
      // (past it, from its front to its back or the other way: who falls back again has not passed)
      if (!p.spoiled && p.driven && mph > EYE.nearMph && along > 0 !== p.front) what = verdict('miss', 0.55 * (1 - p.gap / EYE.near) + 0.45 * (mph - EYE.nearMph) / (EYE.nearTop - EYE.nearMph));
    }
    return what;
  }

  return {
    step(dt, car) {
      const lat = car.lateral ?? 0, v = Math.hypot(car.speed, lat), now = env.time?.() ?? 0, since = env.car?.()?.sinceContact ?? null;
      const put = !n || Math.hypot(car.x - x, car.z - z) > EYE.put + v * dt * 2 || now - clock > EYE.pause;
      x = car.x; z = car.z; clock = now;
      if (put) { fresh(car, v); return null; }
      let most = 0;
      for (let i = 0; i < past.length; i++) if (past[i] > most) most = past[i];
      past[n++ % past.length] = v;
      sore = since !== null && since < 6 ? EYE.sore : Math.max(0, sore - dt);
      if (most - v > EYE.crash * MPH) {
        // (it stands from one tick to the next and touched nothing: somebody put it here)
        const real = v > 0.5 || since === null || since < 30;
        fresh(car, v); sore = EYE.sore;
        return real ? verdict('crash', ((most - v) / MPH - EYE.crash) / (EYE.crashTop - EYE.crash)) : null;
      }
      if (!car.grounded) air += dt;
      else if (air > 0) {
        const s = air;
        air = 0;
        if (s >= EYE.air) return verdict('jump', (s - EYE.air) / (EYE.airTop - EYE.air), s >= EYE.great);
      }
      if (car.grounded && !sore && v > EYE.slideMph * MPH && Math.abs(lat) > (slide ? EYE.slipEnd : EYE.slip)) { slide += dt; gone = 0; } else if (slide) gone += dt;
      if (slide && (gone > EYE.link || slide >= EYE.slideTop)) {
        const s = slide, said = told;
        if (gone > EYE.link) { slide = gone = 0; told = false; } else told = true; // (one that does not end gets its score while it lasts)
        if (!said && s >= EYE.slide) return verdict('drift', (s - EYE.slide) / (EYE.slideTop - EYE.slide));
      }
      return pass(car);
    },
  };
}

/** The three scores: they follow what the player did, a crash is judged for its artistic value, and the third one gives a 2. */
export function scoresOf({ feat, q, great }, rand = () => 0) {
  const [low, top] = feat === 'crash' ? [4, 9] : [6, 10], a = Math.round(low + (top - low) * q);
  const two = [a, Math.min(10, a + 1)];
  return [...(rand() < 0.3 ? two.reverse() : two), great ? 10 : 2];
}

// ---------------------------------------------------------------- the show
export const SHOW = Object.freeze({
  in: 0.4, after: 0.07, // s: they come down one after another
  flips: Object.freeze([0.48, 0.8, 1.22]), turn: 0.17, // (the third one lets you wait)
  leave: 1.98, up: 0.42, gone: 2.45,
  faint: 1.72, greatLeave: 2.55, greatGone: 3,
  dollar: 100, // cents a point
});
/** Where they are, in half-heights of the screen from its middle, and how wide a card is: an arc over the money (pay.js, 36% of the height). */
const PAY_Y = 0.28, PLACES = Object.freeze([[-0.6, 0.372, 0.35], [0, 0.53, 0.3], [0.6, 0.372, 0.35]]);
/** Judge i's card on a screen this wide: { x, y (its middle), k (its width) }. An upright phone gets the same picture, smaller. */
export function spotOf(i, aspect) {
  const w = Math.min(1, aspect / 0.9), [x, y, k] = PLACES[i];
  return { x: x * w, y: PAY_Y + (y - PAY_Y) * w, k: k * w };
}
/** The card, as wide as 1. */
export const CARD = Object.freeze({ h: 0.82, rim: 0.09 });
const COLORS = Object.freeze([[1.5, 0.62, 0.05], [0.05, 1.05, 0.55], [0.62, 0.42, 1.6]].map(Object.freeze)), LID = Object.freeze([0.42, 0.3, 1.15]), GOLD = Object.freeze([1.7, 1.1, 0.12]), INK = '#131a24', RED = Object.freeze([1.7, 0.03, 0.09]);
const PAPER = Object.freeze([2.7, 2.7, 2.6]); // (brighter than white: it must read against the sun and at night)
/** The drone behind its card: its size, and its place in the card's own measure. */
const DRONE = Object.freeze({ size: 0.88, y: 0.72, z: -0.42 }), HALF_TURN = Object.freeze(about('y', Math.PI));

/** A number as bars [x, y, w, h] round the middle of a card (seven segments: they are robots). */
export const digits = (() => {
  const W = 0.37, H = 0.6, T = 0.125, on = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abcdfg'];
  const half = (H + T) / 2, x = (W - T) / 2, y = (H - half) / 2, seg = { a: [0, (H - T) / 2, W, T], g: [0, 0, W, T], d: [0, -(H - T) / 2, W, T], b: [x, y, T, half], c: [x, -y, T, half], e: [-x, -y, T, half], f: [-x, y, T, half] };
  const glyph = (d, at = 0) => [...on[d]].map((s) => { const [a, b, w, h] = seg[s]; return Object.freeze([a + at, b, w, h]); });
  const table = Array.from({ length: 11 }, (_, n) => Object.freeze(n === 10 ? [Object.freeze([-0.26, 0, T, H]), ...glyph(0, 0.09)] : n === 1 ? [Object.freeze([0, 0, T, H])] : glyph(n)));
  return (n) => table[clamp(Math.round(n), 0, 10)];
})();
const BARS = 7, EACH = BARS + 4; // (boxes a judge: the rim, the paper, a lid or the two strokes of a fainted eye, the bars of its number)

const over = (k) => 1 + 2.4 * (k - 1) ** 3 + 1.4 * (k - 1) ** 2; // (0 to 1, a little too far and back)
/** Judge i at t seconds: { off (up from its place, half-heights), side, roll, face (0 the back of its card .. 1 the number), pop }. */
export function poseOf(i, t, great = false) {
  const came = clamp((t - i * SHOW.after) / SHOW.in), turn = clamp((t - SHOW.flips[i]) / SHOW.turn), since = t - SHOW.flips[i] - SHOW.turn;
  const left = clamp((t - (great ? SHOW.greatLeave : SHOW.leave) - i * 0.03) / SHOW.up), out = i - 1;
  const pop = turn > 0 ? 1 + 0.32 * Math.exp(-Math.max(0, since) * 11) * turn : 1;
  return {
    off: (1 - over(came)) * 1.5 + left * left * 1.7 + 0.014 * Math.sin(t * 7 + i * 2.1),
    side: (1 - came) ** 2 * out * 0.5 + left * left * out * 0.5,
    roll: 0.05 * Math.sin(t * 5 + i * 1.9) - out * 0.3 * (1 - came) + out * 0.35 * left,
    face: turn < 1 ? over(turn) : 1, pop,
  };
}

const HONK = cue('honk', 0.2, [ // (a rubber horn that means it)
  { wave: 'sawtooth', hz: hz('A3'), glide: [hz('F#3'), 0.09], attack: 0.012, hold: 0.2, release: 0.09, filter: { type: 'lowpass', hz: 1500, q: 3 } },
  { wave: 'square', hz: hz('A3') * 0.996, glide: [hz('F#3') * 0.996, 0.09], gain: 0.45, attack: 0.012, hold: 0.2, release: 0.09, filter: { type: 'bandpass', hz: 700 } },
]);
const SWOOP = cue('swoop', 0.18, [{ wave: 'noise', hz: 1, attack: 0.16, hold: 0.06, release: 0.2, filter: { type: 'bandpass', hz: 700, q: 1.4, to: 2600 } }]);
const TADA = cue('tada', 0.14, ['D5', 'F#5', 'A5', 'D6', 'F#6'].map((n, i) => ({ wave: 'triangle', hz: hz(n), at: i < 3 ? 0 : 0.13, hold: i < 3 ? 0.07 : 0.2, release: i < 3 ? 0.08 : 0.55, gain: i > 3 ? 0.6 : 1 })));
const FAINT = cue('faint', 0.16, [{ wave: 'sine', hz: hz('A6'), glide: [hz('A4'), 0.75], attack: 0.02, hold: 0.66, release: 0.14 }]);
const dings = new Map();
/** A bell, higher for a better score. */
function ding(score) {
  if (!dings.has(score)) {
    const f = hz(['A5', 'B5', 'D6', 'E6', 'F#6'][clamp(score - 6, 0, 4)]);
    dings.set(score, cue('ding' + score, 0.2, [{ wave: 'sine', hz: f, attack: 0.002, release: 0.5 }, { wave: 'sine', hz: f * 2.76, gain: 0.28, attack: 0.001, release: 0.22 }, { wave: 'triangle', hz: f * 2, gain: 0.2, attack: 0.001, release: 0.12 }]));
  }
  return dings.get(score);
}

export const judges = Object.freeze({
  id: 'judges', cool: 35, sample: Object.freeze({ feat: 'drift', q: 0.3, great: false }),
  watch: createEye,
  start(env, what) {
    const drones = env.actors.drones.take(3), cards = drones && env.actors.cards.take(3 * EACH);
    if (!cards) { drones?.free(); return null; }
    env.actors.drones.hang(env.camera); env.actors.cards.hang(env.camera);
    const scores = scoresOf(what, env.rand), great = scores[2] > 2, gone = great ? SHOW.greatGone : SHOW.gone;
    let t = 0, shown = 0, fainted = false, sway = 0, heading = null, ended = false;
    scores.forEach((score, i) => {
      drones.tint(i, COLORS[i].map((c) => 0.45 + 0.75 * c)); // (paler than its card, so that its eye stays white)
      cards.tint(i * EACH, great && i === 2 ? GOLD : COLORS[i]);
      for (let b = 0; b < BARS; b++) cards.tint(i * EACH + 4 + b, i === 2 && !great ? RED : INK);
      cards.tint(i * EACH + 1, PAPER); cards.tint(i * EACH + 2, LID); cards.tint(i * EACH + 3, INK);
    });
    env.sound.play(SWOOP);
    return {
      tail: 0,
      step(dt, car) {
        t += dt;
        while (shown < 3 && t >= SHOW.flips[shown]) {
          const i = shown++;
          env.pay.add(scores[i] * SHOW.dollar);
          env.sound.play(i < 2 ? ding(scores[i]) : great ? TADA : HONK);
          if (i === 2 && great) env.actors.confetti.burst(car.x + Math.sin(car.heading) * 7, car.y + 2.6, car.z - Math.cos(car.heading) * 7, { n: 70, up: 7, out: 5, along: [Math.sin(car.heading) * car.speed, -Math.cos(car.heading) * car.speed] });
        }
        if (great && !fainted && t >= SHOW.faint) { fainted = true; env.sound.play(FAINT); env.crowd.loud(car.x, car.z); }
        if (t < gone || ended) return null;
        ended = true;
        return 'joined';
      },
      draw(dt, car) {
        const eye = env.camera, unit = Math.tan(((eye.fov ?? 56) * Math.PI) / 360), aspect = eye.aspect ?? 2;
        // (they hang a little behind in a turn)
        const rate = heading === null || !(dt > 0) ? 0 : clamp(wrap(car.heading - heading) / dt, -2, 2);
        heading = car.heading; sway += (rate - sway) * (1 - Math.exp(-6 * dt));
        for (let i = 0; i < 3; i++) {
          const at = spotOf(i, aspect), p = poseOf(i, t, great), down = fainted && i === 2 ? t - SHOW.faint : 0, k = at.k * unit;
          const x = (at.x + p.side - sway * 0.06) * unit, y = (at.y + p.off - 3.2 * down * down) * unit, roll = p.roll + sway * 0.12 - (great && i < 2 && fainted ? 0.16 : 0);
          const shiver = great && i === 2 && !down && t > SHOW.flips[2] + SHOW.turn ? 0.07 * Math.sin(t * 60) : 0;
          drone(i, x, y, k, roll + shiver - down * 4.4, down, i === 2 && !great);
          card(i, x, y - down * down * 0.5 * unit, k * p.pop, roll + down * 6, p.face, scores[i]);
        }
      },
      end() { drones.free(); cards.free(); },
      info: () => ({ feat: what.feat, scores, shown, fainted }),
    };

    // ---------------------------------------------------------------- where the pieces are now (in the camera's space, 1 m ahead)
    /** Judge i's drone over its card, its eye on the player (a shape faces -z, the player is on +z, below and to the side). */
    function drone(i, x, y, k, roll, down, bored) {
      const lean = about('z', roll), [ox, oy, oz] = turned(lean, 0, DRONE.y * k, DRONE.z * k), size = DRONE.size * k, from = i * EACH + 2;
      const cx = x + ox, cy = y + oy, cz = -1 + oz, face = times(lean, times(about('y', -Math.atan(cx)), about('x', Math.atan(cy))));
      drones.put(i, cx, cy, cz, times(face, HALF_TURN), size);
      /** Something flat before its eye, `up` over the middle. */
      const lens = (n, up, turn, w, h) => { const [a, b, c] = turned(face, 0, up * size, 0.5 * size); cards.put(from + n, cx + a, cy + b, cz + c, times(face, about('z', turn)), [w * size, h * size, 0.06 * size]); };
      if (down) { cards.tint(from, INK); lens(0, 0.05, 0.78, 0.52, 0.11); lens(1, 0.05, -0.78, 0.52, 0.11); return; }
      cards.hide(from + 1);
      if (bored) lens(0, 0.175, -0.1, 0.5, 0.21); else cards.hide(from); // (a heavy lid: it has seen better)
    }
    /** Judge i's card: its back until it turns over, then the number. */
    function card(i, x, y, k, roll, face, score) {
      const q = times(about('z', roll), about('x', (1 - face) * Math.PI)), from = i * EACH;
      const put = (n, bx, by, bz, w, h, d) => { const [a, b, c] = turned(q, bx * k, by * k, bz * k); cards.put(from + n, x + a, y + b, -1 + c, q, [w * k, h * k, d * k]); };
      put(0, 0, 0, -0.03, 1 + CARD.rim, CARD.h + CARD.rim, 0.05);
      put(1, 0, 0, 0.005, 1 - CARD.rim, CARD.h - CARD.rim, 0.04);
      const bars = digits(score);
      for (let b = 0; b < BARS; b++) if (b < bars.length) put(4 + b, bars[b][0], bars[b][1], 0.035, bars[b][2], bars[b][3], 0.03); else cards.hide(from + 4 + b);
    }
  },
});
