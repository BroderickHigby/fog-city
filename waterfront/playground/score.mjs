// Playground scores and medals. Pure: no DOM, no clock. Every score is points, higher is better, so one
// personal-best rule fits every kind. A trial also keeps its time for the card.
// Each kind's score and medals are in its own module (kinds/<kind>.mjs); this file keeps the old names.
export { MEDALS, MPH, medalFor, clock } from './kinds/shared.mjs';
export { landing, jumpPoints, jumpScore } from './kinds/jump.mjs';
export { trialPar, trialScore } from './kinds/trial.mjs';
export { driftRate, driftScore } from './kinds/drift.mjs';
export { trapScore } from './kinds/trap.mjs';
export { photoScore } from './kinds/photo.mjs';
export { deliveryScore } from './kinds/delivery.mjs';
