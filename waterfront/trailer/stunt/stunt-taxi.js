// The taxi under the stunt layer (california-jump/index.js, &stunt=1; trailer only): stunt-taxi.mjs works out the body,
// this draws it over the game's own drawing of the cab (main.js draws the cab first, the trailer's frame hook after),
// with the landing dust and sparks (stunt-fx.js, the `land` dust) and a small camera shake for a landing near the lens.
import { createTaxiStunt } from './stunt-taxi.mjs';
import { stuntPose, cameraShake } from './stunt.mjs';
import { createStuntFx, stuntParticles } from './stunt-fx.js';

export function createTaxiStuntView({ scene, camera, ground, view }) {
  const sim = createTaxiStunt({ ground });
  const fx = createStuntFx(scene, camera);
  fx.set({ sparks: [], puffs: [] });
  let batch = 0, drawn = null;
  return {
    /** Shot time t, the game's drawn car (rendered): the cab drawn with the stunt's body (after main.js drew it). */
    frame(t, car) {
      const st = car ? sim.update(t, car) : null;
      const fresh = sim.fresh();
      if (fresh.length) fx.add(stuntParticles(fresh.filter((e) => e.kind !== 'off'), { seed: 911 + 37 * batch++, heading: (e) => e.heading ?? car.heading, speedOf: () => car.speed ?? 30, dust: 'land' }));
      fx.update(t);
      drawn = null;
      if (!st) return null;
      const { car: c, susp } = stuntPose({ ...car }, st);
      view?.()?.update(c, susp, 0, false, 0);
      drawn = c;
      return c;
    },
    /** The drawn taxi (or null: the game's own). */
    drawn: () => drawn,
    /** The camera shake (degrees) at t for an eye at (x, z): more for a landing near the lens. */
    shake(t, eye) {
      const l = sim.landing();
      if (!l) return { x: 0, y: 0 };
      const e = sim.events().find((q) => q.kind === 'touch');
      const d = e ? Math.hypot(e.x - eye.x, e.z - eye.z) : 50;
      return cameraShake([{ t: l.t, speed: l.speed * Math.min(1, 14 / Math.max(1, d)) }], t);
    },
    info: () => ({ ...sim.info(), fx: fx.info() }),
  };
}
