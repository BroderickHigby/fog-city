// The kinds of Playground challenge, in the order of the map's legend. One kind is one module in this
// directory; this list is the only place a new one is added (README.md has the interface and a checklist).
// Pure: no DOM, no three.js, no clock. A kind's drawing for a run, when it has one, is in views.js.
import { guard } from './shared.mjs';
import { jump } from './jump.mjs';
import { trial } from './trial.mjs';
import { delivery } from './delivery.mjs';
import { drift } from './drift.mjs';
import { trap } from './trap.mjs';
import { photo } from './photo.mjs';
import { cargo } from './cargo.mjs';
import { oranges } from './oranges.mjs';
import { curb } from './curb.mjs';
import { park } from './park.mjs';

export const KIND_LIST = Object.freeze([jump, trial, delivery, drift, trap, photo, cargo, oranges, curb, park]);

/** By id: { label, colour, glyph, icon, rules, resolve, goal, createRun, ... } (the interface: README.md). */
export const KINDS = Object.freeze(Object.fromEntries(KIND_LIST.map((k) => [k.id, k])));
export const kindOf = (id) => KINDS[id] ?? null;

/** Run rules (seconds, radii in m, speeds in m/s): the Playground's own, and each kind's under its id. */
export const RULES = Object.freeze({
  markerReach: 10, // m: drive into a marker to see its card
  markerSpeed: 9, // m/s: and be slower than this
  rearm: 25, // m: leave this far before the same card shows again
  countdown: 3, // s
  ...Object.fromEntries(KIND_LIST.map((k) => [k.id, k.rules])),
});

/** The challenges a kind brings itself (the first 43 are in challenges.mjs). */
export const KIND_CHALLENGES = Object.freeze(KIND_LIST.flatMap((k) => k.challenges ?? []));

/**
 * A challenge with its points in local metres: `start` { x, z, heading? } (the marker) and what its kind
 * adds (jump: crest, heading; trap: gate; drift: center, radius; photo: targets; trial: the course).
 * `env`: { trucks, roads, world, ground } as far as the caller has them: the stunt course's trucks by id
 * (truck jumps), the road graph (a kind that runs along the streets has no start without it).
 * Returns null when the challenge cannot be placed.
 */
export function resolveChallenge(c, env = {}) {
  return KINDS[c.kind].resolve(c, env);
}

/**
 * The run for a resolved challenge: { step(sample), state }. `extra`: what the kind's run needs beyond the
 * challenge ({ roads, world } in the game; { course } or { drops } to give a trial or a delivery its own).
 * A touch of a person fails the run of every kind before the kind's own step sees the sample.
 */
export function createRun(ch, extra = {}) {
  const run = KINDS[ch.kind].createRun(ch, extra);
  return { state: run.state, step: (s) => guard(run.state, s) ?? run.step(s) };
}
