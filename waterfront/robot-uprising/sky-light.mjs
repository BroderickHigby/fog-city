// How much of its light the smoke of a fire gets from above: 1 by day, .3 at full night, from the street lamps alone.
// (the game's own night: src/render/materials.ts, night-lights/plan.mjs)
import { fcUniforms } from '../../src/render/materials.ts';
import { nightLevel } from '../night-lights/plan.mjs';

export const skyOnSmoke = (night = fcUniforms.fcNight.value) => 1 - .7 * nightLevel(night);
