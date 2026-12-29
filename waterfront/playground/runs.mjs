// One playground run: a small state machine per kind, stepped once per drawn frame with a sample of the
// game. Pure: no DOM, no three.js, no clock (the sample carries the time).
//
// sample = { t (s since "Go"), dt, car: { x, z, y, heading, speed, lateral, grounded, airTicks,
//            landingSpeed, roll, pitch, personBumps, hits }, onFoot: { x, z } | null,
//            view: { x, z, fx, fz } (the camera), snap (a photo was asked for this frame) }
// step(sample) returns { status: 'running' | 'done' | 'failed', result?, reason?, hud, events }.
// hud = { clock (s left, or s gone for a trial), lines: [text], target: { x, z, label } | null, progress (0..1) }.
//
// People are never hurt, and a run never pays for a touch: when personBumps goes up the run fails
// ("People first"). The car's contact with a person is a gentle push in the sim; this is the game rule.
// Each kind's run is in its own module (kinds/<kind>.mjs); kinds/index.mjs puts the people-first rule in front.
export { createRun } from './kinds/index.mjs';
export { judgePhoto } from './kinds/photo.mjs';
export { slipDeg } from './kinds/drift.mjs';
export { frame } from './kinds/shared.mjs';
