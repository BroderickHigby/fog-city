// What a rocket leaves in the air, piece by piece: the ball of fire where it hits, its light and its burn mark on the road, the smoke of
// the car that is hit, and the flash at the launcher. Each piece is born once and then flies by itself in the shader (rocket-view.js),
// so a frame costs nothing here. Pure: no three.js, no DOM, no clock.
//
// A piece: { at: [x, y, z], go: [x, y, z], first, last, life, kind, after }. `at`: m from the place of the blast, y over the road; `go`:
// m/s at its birth (the air stops it: it comes GO.far of a second's way); `first`, `last`: its radius at birth and at its end, m; `life`,
// `after`: s, how long it lives and when it is born.

/** What a piece is drawn as. `fire` burns down to smoke, `soot` is smoke from the start, `glow` is only light; the others lie on the road. */
export const KIND = Object.freeze({ glow: 0, fire: 1, soot: 2, light: 3, mark: 4, ring: 5 });
export const GO = Object.freeze({ far: 1 / 5, rise: 1.5 }); // (rise: m/s², smoke goes up)

/** So many pieces are there at once at the most; a new one takes the place of the oldest. */
export const PIECES = 128;

/** The ball of fire of one hit. `random`: 0 to 1; `v`: [x, z], the way of the car that is hit, m/s: the fire goes on with it for a moment. */
export function blast(random, v = [0, 0]) {
  const out = [], around = (n) => (random() - .5) * 2 * n, more = (a, b) => a + random() * (b - a);
  const add = (kind, first, last, life, { at = [0, .7, 0], go = [0, 0, 0], after = 0, with: share = .5 } = {}) => out.push({ kind, first, last, life, at, go: [go[0] + v[0] * share, go[1], go[2] + v[1] * share], after });
  add(KIND.glow, 5.5, 8, .16, { at: [0, 1.2, 0] });
  add(KIND.glow, 4, 6, .5, { at: [0, 1.4, 0] });
  add(KIND.light, 7, 10, .8, { at: [0, 0, 0] });
  add(KIND.mark, 2.1, 2.3, 7, { at: [0, 0, 0], with: 0 });
  add(KIND.ring, .8, 8.5, .3, { at: [0, 0, 0], with: .3 });
  // (its smoke rolls up where the fire is: it comes first, because what is written first is drawn behind the rest)
  for (let i = 0; i < 9; i++) {
    const turn = i / 9 * 2 * Math.PI + around(.4), out_ = more(1, 5);
    add(KIND.soot, more(.7, 1.2), more(2.2, 3.6), more(1.2, 2.1), { at: [around(.6), more(.8, 1.8), around(.6)], go: [Math.cos(turn) * out_, more(5, 13), Math.sin(turn) * out_], after: more(.06, .3), with: .35 });
  }
  // (the fire: from the middle out to all sides and up, the ones that fly farthest burn down first)
  for (let i = 0; i < 13; i++) {
    const turn = i / 13 * 2 * Math.PI + around(.3), up = more(.05, 1), out_ = more(3, 9) * Math.sqrt(1 - up * up * .8);
    add(KIND.fire, more(.55, .95), more(1.5, 2.5), more(.5, .95), { at: [around(.5), more(.4, 1.1), around(.5)], go: [Math.cos(turn) * out_, up * more(4, 10), Math.sin(turn) * out_] });
  }
  add(KIND.fire, 1.3, 2.9, .8, { at: [0, 1, 0], go: [0, 5, 0] });
  return out;
}

/** The car that flies burns for a moment: one call for each `BURN.each` s, from `BURN.from` s after the hit on (before that its smoke stood dark in the middle of the ball). */
export const BURN = Object.freeze({ from: .28, each: .055, for: 1.5 });
export function burning(random, v = [0, 0]) {
  const around = (n) => (random() - .5) * 2 * n, more = (a, b) => a + random() * (b - a), go = [v[0] * .55, more(.5, 2), v[1] * .55];
  return [
    { kind: KIND.fire, first: more(.3, .5), last: more(.6, 1), life: more(.22, .4), at: [around(.7), more(.2, .7), around(.7)], go, after: 0 },
    { kind: KIND.soot, first: more(.35, .55), last: more(1.2, 1.9), life: more(.7, 1.1), at: [around(.7), more(.4, .9), around(.7)], go, after: .04 },
  ];
}

/** At the launcher: a flash, and fire out of its back end. `v`: the way of the car, `back`: [x, z], the way out of the back end, 1 long. */
export function launch(random, v = [0, 0], back = [0, 1]) {
  const more = (a, b) => a + random() * (b - a);
  return [
    { kind: KIND.glow, first: 1.1, last: 1.5, life: .12, at: [0, 0, 0], go: [v[0], 0, v[1]], after: 0 },
    ...[0, 1, 2].map((i) => ({ kind: i ? KIND.soot : KIND.fire, first: .16, last: more(.5, .85), life: more(.25, .45), at: [back[0] * .3 * i, 0, back[1] * .3 * i], go: [v[0] * .8 + back[0] * (6 + 5 * i), .6, v[1] * .8 + back[1] * (6 + 5 * i)], after: 0 })),
  ];
}

/** Where the air has gone out of a rocket that hit nobody: a small puff. */
export const fizzle = (random) => [{ kind: KIND.fire, first: .3, last: .9, life: .3, at: [0, 0, 0], go: [0, 1, 0], after: 0 }, { kind: KIND.soot, first: .4, last: 1.4 + random(), life: .9, at: [0, 0, 0], go: [0, 3, 0], after: .05 }];
