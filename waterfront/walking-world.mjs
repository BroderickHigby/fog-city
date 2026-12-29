// The grid people walk on: the city's, with every walkable site opened in turn (a pier shed, an arcade, a deck).
import { runSteps } from './air-perf/steps.mjs';
import { inOneCopy } from './foot-building.mjs';
import { adoptSteps } from './load-time/start-area.mjs';

/**
 * The world after every site. Each site refines the last one's collision cells, so the order is kept. With `into`,
 * the result moves into that world's own objects (modules hold them already) and `into` is returned.
 *
 * A site returns a copy of the world with its own two cell maps (3.7 MB a pair in Node, more in Safari), and its
 * floor function keeps the world it was given. Some twenty old pairs used to stay with the game that way, on a
 * page iPhone Safari stops near 2 GB. A floor reads heights, never cells, so every step takes the last one's maps,
 * and the sites after the first change that one's copy (foot-building.mjs inOneCopy).
 */
export const walkingWorld = (world, sites, into = null) => runSteps(walkingWorldSteps(world, sites, into));

/** The same with a pause after each site, while the game runs. */
export function* walkingWorldSteps(world, sites, into = null) {
  const steps = [], copies = new WeakSet();
  let last = world;
  for (const addSite of sites) {
    const from = last, next = inOneCopy(copies, () => addSite(from));
    if (next !== last) steps.push(next);
    last = next;
    yield;
  }
  const kept = into ? yield* adoptSteps(into, last) : last;
  for (const step of steps) if (step !== kept) { step.cells = kept.cells; step.cellBoxes = kept.cellBoxes; }
  return kept;
}
