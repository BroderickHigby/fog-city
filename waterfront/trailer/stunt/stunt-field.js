// The stunt layer on the field over the California crest (california-jump/index.js, &shot=field&stunt=1; trailer only).
// Each car's run (field.mjs) gets its stunt (stunt.mjs): the nose drop and full droop in the air, front wheels first,
// the springs to the stops, the bounces; sparks off the hard car's floor and dust where the wheels hit (stunt-fx.js);
// a small camera shake for a landing near the lens.
import { crestFlight, simulateStunt, stuntAt, stuntPose, cameraShake } from './stunt.mjs';
import { createStuntFx, stuntParticles } from './stunt-fx.js';
import { fieldPose } from '../../california-jump/field.mjs';

export function createStuntField({ scene, camera, plan, ground }) {
  const sims = new Map();
  const events = [], landings = [];
  for (const run of plan) {
    const sim = simulateStunt(run, ground, run.field.stunt ?? {});
    sims.set(run.key, sim);
    // (the run's first metres settle the springs far from the shot: only the crest's events make sparks and dust)
    for (const e of sim.events) if (e.t > run.tLip - 0.6) events.push({ ...e, key: run.key, heading: fieldPose(run, e.t)?.heading ?? 0, v: run.field.v });
    for (const f of sim.flights) if (f.t1 - f.t0 > 0.4 && f.t1 > run.tLip) {
      const hit = sim.events.filter((e) => e.kind === 'touch' && e.t >= f.t1 - 0.01 && e.t < f.t1 + 0.15);
      const p = fieldPose(run, f.t1);
      // (crest: the flight off the California crest. Each car has a second, small flight at the next crossing up the hill,
      // behind the field lens, 4 to 5 s later; cablecar polish note 5: those shook the lens after the last car had landed)
      landings.push({ key: run.key, t: f.t1, speed: Math.max(0, ...hit.map((e) => e.speed)), x: p?.x ?? 0, z: p?.z ?? 0, crest: f.t0 < run.tLip + 1.5 });
    }
  }
  const fx = createStuntFx(scene, camera);
  fx.set(stuntParticles(events, { heading: (e) => e.heading, speedOf: (e) => e.v, dust: 'land' }));
  return {
    /** The drawn pose of a run at shot time t: { car, susp } for the view, or null before its start. */
    pose(run, t) {
      const base = fieldPose(run, t), st = stuntAt(sims.get(run.key), t);
      if (!base || !st) return null;
      const { car, susp } = stuntPose({ ...base, speed: run.field.v, lateral: run.field.v * Math.sin(base.slip ?? 0), steer: (base.slip ?? 0) * 0.6, yawRate: 0, vy: 0 }, st);
      return { car, susp, base, st };
    },
    update(t) { fx.update(t); },
    /** The camera shake (degrees) at t for an eye at (x, z): landings near the lens shake it more. */
    shake(t, eye) {
      const near = landings.filter((l) => l.crest).map((l) => ({ t: l.t, speed: l.speed * Math.min(1, 14 / Math.max(1, Math.hypot(l.x - eye.x, l.z - eye.z))) }));
      return cameraShake(near, t);
    },
    sim: (key) => sims.get(key),
    info: () => ({ fx: fx.info(), landings: landings.map((l) => ({ key: l.key, t: +l.t.toFixed(3), speed: +l.speed.toFixed(2), crest: l.crest })),
      flights: [...sims].map(([key, s]) => ({ key, ...(crestFlight(s.flights, plan.find((r) => r.key === key)?.tLip) ?? {}), landRoad: s.landRoad })) }),
  };
}
