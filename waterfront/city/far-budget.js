// The far-skyline budget for the waterfront city, by the game's own rule (softwareFarBudget, as
// src/render/scene.ts uses): a GPU keeps every 2.5 km far cell, so the whole city stays drawn to
// the horizon; a software renderer, or a renderer the page could not name, keeps a small budget.
import { softwareFarBudget } from '../../src/render/far-selection.ts';

/** Far cells on a software renderer: nearest first, at most this many, dropped past the retain radius. */
export const SOFTWARE_FAR_BUDGET = Object.freeze({ radius: 9000, retainRadius: 11000, maxCells: 16 });

/** undefined (no budget: every cell) for a GPU; SOFTWARE_FAR_BUDGET for a software or unknown renderer. */
export function farBudgetFor(rendererName) {
  if (typeof rendererName !== 'string' || !rendererName) return SOFTWARE_FAR_BUDGET;
  return softwareFarBudget(rendererName) ? SOFTWARE_FAR_BUDGET : undefined;
}
