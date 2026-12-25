// The kinds' own drawing during a run: three.js objects that are there from the countdown to the result card.
// Kept apart from the kind modules so the rules stay pure (the Node specs import those; this file needs a
// browser). A kind without an entry here draws nothing of its own: the marker, the target column and the run
// box are the Playground's.
import { createDriftView } from './drift.view.js';
import { createOrangesView } from './oranges.view.js';
import { createCurbView } from './curb.view.js';
import { createParkView } from './park.view.js';

/** By kind id: create(ctx) -> { update(runState, dt), dispose() }; ctx = { challenge, scene, ground, camera, view, get }. */
const VIEWS = { drift: createDriftView, oranges: createOrangesView, curb: createCurbView, park: createParkView };

export function createKindView(challenge, ctx) {
  return VIEWS[challenge.kind]?.({ ...ctx, challenge }) ?? null;
}
