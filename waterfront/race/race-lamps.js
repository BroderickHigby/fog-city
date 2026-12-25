// The lamps of the rivals: red at the back, brighter as they brake, white in front, and the light they throw on the
// road. Without them a rival at night was a dark shape with two black lenses. One draw for the whole field (the street
// fleet's soft flares, taxi-lighting/glow.js); by day only the brake lamps show. Not on Low (phones).
import * as T from 'three';
import { createGlow, GLOW_COLORS } from '../taxi-lighting/glow.js';
import { filament, fleetTargets, lampWeather } from '../taxi-lighting/conditions.mjs';
import { pageQuality } from '../load-time/quality.js';
import { raceBeams } from '../night-lights/race-beams.mjs';

/** Lamps of a model whose file has not told where they are (m, in the car's frame). */
const USUAL = Object.freeze({
  tail: [[-.72, .85, 2.12], [.72, .85, 2.12]].map((centre) => ({ centre, normal: [0, 0, 1] })),
  head: [[-.7, .68, -2.1], [.7, .68, -2.1]].map((centre) => ({ centre, normal: [0, 0, -1] })),
});
/** What each rival adds to the light on the road, as a share of the player's own: five cars side by side at the street cars' half made the road white. */
export const BEAM_SHARE = .14;
export const LAMP_SIZE = Object.freeze({ tail: .34, head: .42 });
/** How bright the flares are for these levels: { tail, head }. */
export const flareLevels = (level, weather = lampWeather) => ({ tail: .3 * level.tail * (1 - level.brake) + level.brake, head: .55 * weather.head });

/** `lampsOf(model)`: a family's lamps ({ tail, head }: [{ centre, normal }]), or null. */
export function createRaceLamps({ scene, cars = 24, lampsOf = () => null, on = pageQuality.level !== 'low' }) {
  if (!on) return { frame() {}, hide() {}, dispose() {}, info: () => ({ glows: 0 }) };
  const glow = createGlow(cars * 4), levels = new Map(), p = new T.Vector3(), n = new T.Vector3(), nm = new T.Matrix3();
  glow.points.name = 'race-lamps';
  glow.points.visible = false;
  let added = false;
  const hide = () => { glow.points.visible = false; raceBeams.length = 0; glow.clear(); levels.clear(); };
  return {
    /** Each frame, after the cars are placed: [{ key, model, body, braking, speed, own }]. `own`: a car with lamps of its own, which needs only its light on the road. */
    frame(dt, list) {
      if (!list.length) { if (glow.points.visible) hide(); return; }
      if (!added) { scene.add(glow.points); added = true; }
      glow.setWeather(lampWeather);
      glow.clear();
      raceBeams.length = 0;
      for (const { key, model, body, braking, speed, own } of list) {
        const target = fleetTargets({ speed, braking }), level = levels.get(key) ?? { tail: target.tail, brake: target.brake };
        level.tail = filament(level.tail, target.tail, dt); level.brake = filament(level.brake, target.brake, dt);
        levels.set(key, level);
        const found = lampsOf(model), flare = flareLevels(level);
        body.updateWorldMatrix(true, false);
        nm.getNormalMatrix(body.matrixWorld);
        for (const role of ['tail', 'head']) {
          if (own || flare[role] < .01) continue;
          for (const lamp of found?.[role]?.length ? found[role] : USUAL[role]) {
            n.fromArray(lamp.normal);
            p.fromArray(lamp.centre).addScaledVector(n, .03).applyMatrix4(body.matrixWorld);
            glow.push(p, n.applyMatrix3(nm).normalize(), role === 'tail' ? GLOW_COLORS.red : GLOW_COLORS.white, LAMP_SIZE[role], flare[role]);
          }
        }
        const front = found?.head?.length ? found.head : USUAL.head, beam = { share: BEAM_SHARE, p: new T.Vector3(), d: new T.Vector3(0, 0, -1).transformDirection(body.matrixWorld) };
        for (const lamp of front) beam.p.add(p.fromArray(lamp.centre));
        beam.p.divideScalar(front.length).applyMatrix4(body.matrixWorld);
        raceBeams.push(beam);
      }
      glow.points.visible = glow.count > 0;
      glow.commit();
    },
    hide,
    dispose() { hide(); glow.points.removeFromParent(); glow.dispose(); added = false; },
    info: () => ({ glows: glow.count, beams: raceBeams.length }),
  };
}
