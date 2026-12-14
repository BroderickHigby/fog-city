// Drive with a moving skyline. Cinematic and aerial captures can still opt
// into the full horizon. The separate full-resolution street ring is unchanged.
import { flightAvailable } from '../flight-access.mjs';
import { softwareFarBudget } from '../../src/render/far-selection.ts';

/** Far cells on a software renderer: nearest first, at most this many, dropped past the retain radius. */
export const SOFTWARE_FAR_BUDGET = Object.freeze({ radius: 9000, retainRadius: 11000, maxCells: 16 });

export const STREET_SKYLINE = Object.freeze({ radius: 3800, retainRadius: 4900, maxCells: 18 });

export function streetView(params) {
  return !flightAvailable(params) && params.get('quality') !== 'cinema'
    && params.get('readyAll') !== '1' && !['trailer','sight','reviewCamera','photo','buildingId','postcard'].some(k => params.has(k));
}

/** Full horizon for non-street views unless the renderer is software or unidentified. */
export function farBudgetFor(rendererName) {
  if (typeof rendererName !== 'string' || !rendererName) return SOFTWARE_FAR_BUDGET;
  return softwareFarBudget(rendererName) ? SOFTWARE_FAR_BUDGET : undefined;
}
