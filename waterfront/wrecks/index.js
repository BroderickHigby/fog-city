// Big crashes: the parts that fly off (parts.mjs), the bent metal on the player's car (dents.mjs) and the slow-motion
// moment (slow.mjs), put together for main.js. For show only: it reads the car and its contacts, and changes neither.
import { hitClosing } from '../race/car-step.mjs';
import { collisionDv } from '../contact-effects/jolt.mjs';
import { hitBetween } from '../car-finish/scuffs.mjs';
import { createParts, PARTS } from './parts.mjs';
import { createPartsView } from './parts-view.js';
import { addDent } from './dents.mjs';
import { createSlow } from './slow.mjs';

const AGAIN = .6, MOVED = 12, PLAIN = '#c8cdd0'; // s before the same car throws parts again; m: put somewhere else
const over = (c) => { const s = Math.sin(c.heading), k = Math.cos(c.heading); return { vx: s * c.speed + k * (c.lateral ?? 0), vz: -k * c.speed + s * (c.lateral ?? 0) }; };

/** `other(key)`: { x, y, z, heading, vx, vz, color } of a car that was hit, or null. */
export function createWrecks(scene, { floor, blocked, people, other = () => null }) {
  const parts = createParts({ floor, blocked, people }), view = createPartsView(scene, parts), slow = createSlow(), last = new Map();
  let now = 0, crashes = 0;
  const ready = (key) => { if (now - (last.get(key) ?? -9) < AGAIN) return false; last.set(key, now); return true; };
  return {
    /** One tick, after the player's car step. `body`: his car's drawn body (its dents and paint). `calm`: no slow motion (online). */
    step({ before, advanced, contacts, body, dt, calm = false }) {
      now += dt;
      parts.step(dt);
      const dents = body?.userData.dents;
      if (dents?.list.length && Math.hypot(advanced.x - before.x, advanced.z - before.z) > MOVED) dents.list.length = 0;
      // (the change in his speed too: the sim counts no second hit within half a second, and a wall behind a tree is one)
      const speed = Math.max(hitClosing(before, advanced, contacts), Math.hypot(...collisionDv(before, advanced, contacts)));
      if (speed > 1) {
        const hit = hitBetween(before, { ...advanced, impactSpeed: Math.max(speed, 1.01) });
        if (hit) {
          if (dents) addDent(dents, { ...hit, speed });
          if (speed >= PARTS.from && ready('player')) {
            crashes++;
            parts.crash({ ...advanced, y: advanced.y ?? 0, ...over(advanced), speed, at: hit, color: body?.userData.paintColor?.() ?? PLAIN });
            if (!calm) slow.crash(speed);
          }
        }
      }
      // (a car he hits hard loses parts too)
      for (const k of contacts) {
        if (k.person || !(k.speed >= PARTS.from) || last.get(k.key) > now - AGAIN) continue;
        const c = other(k.key);
        if (!c || !ready(k.key)) continue;
        const dx = k.x - c.x, dz = k.z - c.z, s = Math.sin(c.heading), q = Math.cos(c.heading);
        parts.crash({ ...c, speed: k.speed, at: { x: dx * q + dz * s, z: -(dx * s - dz * q) }, color: c.color ?? PLAIN });
      }
    },
    /** He was put back on the road: the car is whole again. */
    repair(body) { if (body?.userData.dents) body.userData.dents.list.length = 0; slow.stop(); },
    /** The clock's speed for this frame. */
    time: (dt) => slow.scale(dt),
    frame: () => view.update(),
    info: () => ({ crashes, parts: parts.count() }),
  };
}
