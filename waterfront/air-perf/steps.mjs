// Long builds in small steps (2026-12-24).
//
// A district (the Marina's houses, Fort Mason, the ballpark) was built in one go: 0.1 to 0.6 s without a frame, and on
// a drive that came as the player turned toward it. Such a build is now a generator that yields between its parts.
// start-queue.js runs a few milliseconds of it after each frame. Everything else (a district near the start, the
// tests, the tools) calls runSteps and gets the finished result at once, in the same order, with the same numbers.
//   export function* thingSteps(...) { ...; yield; ...; return thing; }
//   export const createThing = (...args) => runSteps(thingSteps(...args));
//   const part = yield* stepsOf(build());   // build() may return steps or a finished value

/** True for the iterator a build in steps returns. */
export const isSteps = (value) => typeof value?.next === 'function' && typeof value?.[Symbol.iterator] === 'function';

/** All the steps now; returns the build's result (a finished value comes back as it is). */
export function runSteps(steps) {
  if (!isSteps(steps)) return steps;
  for (;;) { const r = steps.next(); if (r.done) return r.value; }
}

/** Inside another build: the steps of a part, or its finished value. */
export function* stepsOf(value) {
  return isSteps(value) ? yield* value : value;
}
