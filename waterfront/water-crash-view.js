import { createSprayView } from './contact-effects/spray-view.js';
import { SPLASH_COUNT, splashDemo, splashParticles } from './contact-effects/spray.mjs';

// The cab going into the Bay: a splash of white water, entirely local to where it went in
// (contact-effects/spray.mjs: a crown thrown up round the body, higher in front, a plume over the middle,
// mist, flung drops and foam opening into a ring on the water), lit by the scene's sun and sky in one draw
// (contact-effects/spray-view.js). It was an orange and yellow fireball of thirteen flat spheres.
export function createWaterCrashView(scene) {
  const spray = createSprayView(scene, { capacity: SPLASH_COUNT, name: 'Water impact' });
  // (?perf&splashDemo=x,y,z,heading,age: a still splash for a review camera, while no crash is under way)
  const demo = splashDemo(globalThis.location?.search ?? '');
  const list = [];
  return function draw({event,age}) {
    const shown = event && age < 1.98 ? { hit: event.hit, age } : event ? null : demo;
    spray.write(shown ? splashParticles(shown.hit, shown.age, list) : null);
  };
}
