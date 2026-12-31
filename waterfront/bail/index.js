// Getting out while the car moves, joined to the game (main.js jumpOut): a step out that jogs on, or a dive that the
// walker is moved by until the driver stands again (on-foot.js mount). README.md has the whole of it.
//
//   const bail = createBail({ walking, ground(x, z), tires(x, z), level(x, z, y, ground), audio })
//   bail.leave(car, { halfWidth, roof, open (no roof), sill, shut (doors that cannot swing) }) -> { kind: 'step' | 'dive', foot, rider } or null: no room, or the car stands still
import { DT } from '../../src/sim/contract.ts';
import { makeFoot } from '../../src/sim/foot.ts';
import { createRiderBody } from './body.js';
import { createThuds } from './thuds.js';
import { floorUnder, gapTo, thingsFrom } from './things.mjs';
import { BAIL, beside, createDive, exitKind, throwWay, velocityOf, wayOut } from './bail.mjs';

export function createBail({ walking, ground, tires, level, audio }) {
  const body = createRiderBody(), height = floorUnder({ walk: (x, z, y) => walking.space.height(x, z, y), ground, tires, level });
  let dives = 0;
  function dive(car, { halfWidth, roof, open, sill, shut }, how = 'dive') {
    let own = car;
    const space = {
      height, wall: walking.space.wall,
      things: (p) => thingsFrom(walking.space.circles(p), p.y, Math.hypot(own.x - p.x, own.z - p.z) < 12 ? own : null),
    };
    const around = space.things(car).filter((t) => t.key !== 'taxi');
    const free = (p) => !space.wall(p.x, p.z, car.y) && around.every((t) => Math.hypot(t.x - p.x, t.z - p.z) > (t.r ?? Math.max(t.box.hl, t.box.hw)) + 0.4);
    const { side } = how === 'throw' ? { side: 0 } : wayOut(car, halfWidth, free);
    // (thrown: over the hoods of cars, but past walls, trees and people)
    const tall = around.filter((t) => t.person || t.top - car.y > 1.75);
    const fly = how === 'throw' ? throwWay(car, velocityOf(car), (x, z) => !space.wall(x, z, car.y + 0.8) && tall.every((t) => gapTo(t, x, z) > 0.6)) : null;
    const run = createDive(car, space, { side, roof, open, sill, shut, how, fly, spin: [0.6, -0.8, 0.2, -0.3][dives++ % 4] });
    let sound = null, before = run.joints().map((q) => [...q]), last = before, was = run.at(), now = was;
    const between = (a, b, k) => a + (b - a) * k;
    const eye = { ...now };
    return {
      step(taxi) {
        own = taxi;
        before = last; was = now;
        for (const e of run.step(DT, taxi)) if (e.type === 'thud') { sound ??= createThuds(audio); sound.hit(Math.min(1, e.speed / 9)); }
        last = run.joints().map((q) => [...q]); now = run.at();
        if (run.phase === 'done') walking.dismount();
      },
      walker: (w) => ({ ...w, ...run.at(), vy: 0, grounded: true, dodge: null }),
      eye: () => eye,
      before: () => body.restore(),
      draw(root, dt, alpha, contact) {
        for (const k of ['x', 'y', 'z', 'heading', 'speed']) eye[k] = between(was[k], now[k], alpha);
        if (root) body.pose(root, last.map((q, i) => q.map((v, a) => between(before[i][a], v, alpha))), run.look(), run.feet(), run.curl());
        const floor = space.height(eye.x, eye.z, eye.y + 0.5);
        if (eye.y - floor < 1.5) contact.add(eye.x, floor, eye.z, eye.heading, 0.6, 0.8);
      },
      off() { body.restore(); const s = sound; if (s) setTimeout(() => s.dispose(), 600); },
      get phase() { return run.phase; },
      /** The door thrown open on the way out: { side ('L' | 'R'), open (0 to 1) }. */
      get door() { const d = run.door(); return { side: d.side < 0 ? 'L' : 'R', open: d.open }; },
    };
  }
  return {
    /** Thrown out by a crash. `car`: as it was just before the hit. */
    thrown(car, size) {
      const rider = dive(car, size, 'throw'), at = rider.walker({});
      return { kind: 'throw', foot: makeFoot(at.x, at.y, at.z, at.heading), rider };
    },
    /** `flown`: how long the car has been in the air (s). */
    leave(car, size, flown = 0) {
      const v = velocityOf(car), speed = Math.hypot(v.x, v.z), kind = exitKind(speed, flown < BAIL.air);
      if (kind === 'door') return null;
      if (kind === 'step') {
        // Down beside the car, on the side with room, at the car's own pace.
        const way = speed > 0.5 ? Math.atan2(v.x, -v.z) : car.heading;
        for (const side of [-1, 1]) {
          const p = beside(car, side * (size.halfWidth + 0.75)), foot = walking.standAt(car, p.x, p.z, way);
          if (foot) return { kind, foot: { ...foot, speed }, rider: null };
        }
      }
      const rider = dive(car, size, flown < BAIL.air ? 'dive' : 'leap'), at = rider.walker({});
      return { kind: 'dive', foot: makeFoot(at.x, at.y, at.z, at.heading), rider };
    },
    BAIL,
  };
}
