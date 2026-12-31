// Crashes, put together for main.js: the parts that fly off (parts.mjs), the bent metal (dents.mjs, bend.js), the
// slow-motion moment (slow.mjs), and a real wreck, from which the car comes back whole and blinks (back.mjs). It never
// changes the car: it says when the wreck does not answer the controls, what can touch it, and when to put it back.
import * as T from 'three';
import { hitClosing } from '../race/car-step.mjs';
import { TIRE_DV } from '../contact-effects/impacts.mjs';
import { hitBetween } from '../car-finish/scuffs.mjs';
import { createParts, KINDS, PARTS } from './parts.mjs';
import { createPartsView } from './parts-view.js';
import { addDent, createDents } from './dents.mjs';
import { createBend } from './bend.js';
import { createBack } from './back.mjs';
import { createSlow } from './slow.mjs';

const AGAIN = .6, MOVED = 12, PLAIN = '#c8cdd0'; // s before the same car throws parts again; m: put somewhere else
const SLAP = .16; // s between two marks from the road
const over = (c) => { const s = Math.sin(c.heading), k = Math.cos(c.heading); return { vx: s * c.speed + k * (c.lateral ?? 0), vz: -k * c.speed + s * (c.lateral ?? 0) }; };
const changeOf = (a, b) => { const p = over(a), q = over(b); return [q.vx - p.vx, q.vz - p.vz]; };

/** A piece of the car as an object of its own, centered: { object, at: [right, up, back] of its middle }. */
function pieceOf(node, body) {
  body.updateWorldMatrix(true, true);
  const inner = node.clone(true), lights = [], toBody = new T.Matrix4().copy(body.matrixWorld).invert().multiply(node.matrixWorld);
  inner.traverse((o) => { if (o.isLight) lights.push(o); });
  for (const l of lights) l.removeFromParent(); // (one more light in the scene is a new program for everything in view)
  inner.matrixAutoUpdate = false; inner.matrix.copy(toBody); inner.visible = true;
  const object = new T.Group();
  object.add(inner);
  object.updateMatrixWorld(true);
  const middle = new T.Box3().setFromObject(object).getCenter(new T.Vector3());
  inner.matrix.premultiply(new T.Matrix4().makeTranslation(-middle.x, -middle.y, -middle.z));
  object.matrixAutoUpdate = false;
  return { object, at: middle.toArray() };
}

/** `other(key)`: { x, y, z, heading, vx, vz, color } of a car that was hit, or null. */
export function createWrecks(scene, { floor, blocked, people, other = () => null }) {
  const parts = createParts({ floor, blocked, people }), view = createPartsView(scene, parts), slow = createSlow(), back = createBack(), last = new Map();
  const cars = new WeakMap(); // body -> what is bent and lost
  let now = 0, crashes = 0, slap = -9, hurt = null, ticks = 0;
  const ready = (key) => { if (now - (last.get(key) ?? -9) < AGAIN) return false; last.set(key, now); return true; };
  /** `body.userData.wreckage` { model, wheels, doors } comes from the car's view (vehicle.js, any-car/). */
  function carOf(body) {
    let c = body && cars.get(body);
    if (body && !c) {
      const w = body.userData.wreckage;
      cars.set(body, c = { body, dents: body.userData.dents ?? createDents(), bend: w ? createBend(body, w.model) : null, wheels: w?.wheels ?? [], doors: w?.doors ?? [], lost: [], glass: false, shed: { wheel: 0, door: 0 } });
    }
    return c;
  }
  function mend(c) {
    if (!c) return;
    c.dents.list.length = 0; c.bend?.mend();
    for (const node of c.lost) node.visible = true;
    c.lost = []; c.glass = false; c.shed = { wheel: 0, door: 0 };
    if (hurt === c) hurt = null;
  }
  /** One wheel or door leaves the car, the nearest to the hit. */
  function lose(c, kind, car, hit) {
    const nodes = c[kind + 's'].filter((n) => !c.lost.includes(n));
    c.shed[kind]++;
    const color = c.body.userData.paintColor?.() ?? PLAIN, from = { ...car, y: car.y ?? 0, ...over(car), color };
    if (!nodes.length) { const z = kind === 'door' ? 0 : 1.35 * (Math.sign(hit.z) || -1); parts.shed(kind, { ...from, at: [.95 * (Math.sign(hit.x) || 1), KINDS[kind].high, z] }); return; }
    const near = nodes.map((node) => ({ node, ...pieceOf(node, c.body) })).sort((a, b) => Math.hypot(a.at[0] - hit.x, a.at[2] - hit.z) - Math.hypot(b.at[0] - hit.x, b.at[2] - hit.z))[0];
    near.node.visible = false; c.lost.push(near.node);
    parts.shed(kind, { ...from, at: near.at, real: near.object });
  }
  function mark(c, car, hit, wreck) {
    const d = addDent(c.dents, hit);
    if (!d) return false;
    hurt = c;
    const broke = c.bend?.hit(d, { wreck }) || (wreck && !c.bend);
    if (broke && !c.glass) {
      c.glass = true;
      for (let i = 0; i < PARTS.shards; i++) parts.shed('glass', { ...car, y: car.y ?? 0, ...over(car), at: [.6 * Math.sin(i * 2.4), KINDS.glass.high, .9 * Math.cos(i * 2.4) - .2] });
    }
    return true;
  }
  /** For tests: each loose part's height over the road (its middle), whether it is in a wall, and how near a person it is. */
  function loose() {
    const out = [];
    parts.each(({ kind, body: b, age }) => out.push({ kind, age, over: b.y - b.road, inside: blocked(b.x, b.z, .02, b.y), person: Math.min(99, ...people(b).map((p) => Math.hypot(p.x - b.x, p.z - b.z) - (p.r ?? .3))) }));
    return out;
  }
  return {
    /** One tick, after the player's car step. `body`: his car's drawn body (its dents and paint). `calm`: no slow motion (online).
     * `empty`: the driver jumped out and the car rolls on alone: it bends, but nobody waits to be put back.
     * `someone`: a person on foot stands at the car and holds it. That is never a crash.
     * `bike`: the player rides the bike, and the car's body is only what moves it: no wheel, door or glass of a car comes off, and nothing bends. */
    step({ before, advanced, contacts, body, empty = false, suspension = null, dt, calm = false, someone = false, bike = false }) {
      now += dt;
      parts.step(dt);
      const c = carOf(body);
      if (++ticks % 4 === 0 && back.phase() === 'drive') c?.bend?.prepare();
      if (c?.dents.list.length && Math.hypot(advanced.x - before.x, advanced.z - before.z) > MOVED) mend(c);
      // (the change in his speed too: the sim counts no second hit within half a second, a wall behind a tree is one, and so
      // is a wall met in the same tick as a bin or a bump into someone)
      const speed = advanced.sinceContact === 0 ? Math.max(hitClosing(before, advanced, contacts), someone ? 0 : Math.hypot(...changeOf(before, advanced)) - TIRE_DV) : 0;
      const was = back.wrecked(), roll = suspension?.tumble?.body ?? null;
      if (c && !empty) back.step({ hit: speed, turned: roll?.turned ?? 0, speed: Math.hypot(advanced.speed, advanced.lateral ?? 0) + (roll && !(roll.lies > 0) ? 9 : 0), dt });
      const wreck = back.wrecked();
      let at = null;
      if (speed > 1) {
        const hit = hitBetween(before, { ...advanced, impactSpeed: Math.max(speed, 1.01) });
        if (hit) {
          at = hit;
          if (c && !bike) mark(c, advanced, { x: hit.x, z: hit.z, speed }, wreck);
          if (speed >= PARTS.from && ready('player')) {
            crashes++;
            if (!bike) parts.crash({ ...advanced, y: advanced.y ?? 0, ...over(advanced), speed, at: hit, color: body?.userData.paintColor?.() ?? PLAIN });
            if (!calm) slow.crash(speed);
          }
        }
      }
      // A rolling car: each corner that meets the road bends its own place.
      if (c && !bike && roll?.at && now - slap > SLAP) {
        const [x, y, z] = roll.at;
        if (y > .1 && mark(c, advanced, { x, y, z, speed: roll.hit, road: true }, wreck)) { slap = now; at ??= { x, z }; }
      }
      // A wreck loses a wheel at once and a door, and one more of each as it goes on hitting.
      if (c && !bike && wreck && (!was || at)) {
        const hit = at ?? { x: 1, z: -1 };
        if (!was) { lose(c, 'wheel', advanced, hit); lose(c, 'door', advanced, hit); }
        else if (c.shed.door < 2 && roll) lose(c, 'door', advanced, hit);
        else if (c.shed.wheel < 2 && roll) lose(c, 'wheel', advanced, hit);
      }
      // (a car he hits hard loses parts too)
      for (const k of contacts) {
        if (k.person || !(k.speed >= PARTS.from) || last.get(k.key) > now - AGAIN) continue;
        const hitCar = other(k.key);
        if (!hitCar || !ready(k.key)) continue;
        const dx = k.x - hitCar.x, dz = k.z - hitCar.z, s = Math.sin(hitCar.heading), q = Math.cos(hitCar.heading);
        parts.crash({ ...hitCar, speed: k.speed, at: { x: dx * q + dz * s, z: -(dx * s - dz * q) }, color: hitCar.color ?? PLAIN });
      }
    },
    /** He was put back on the road: the car is whole again, and after a wreck it blinks. */
    repair(body) { mend(hurt); mend(body && cars.get(body)); slow.stop(); back.whole(); },
    /** The car is a wreck: no controls, and it rolls until it lies still. */
    wrecked: back.wrecked,
    /** The wreck has lain still long enough: put it back on the road (main.js recover()). */
    due: back.due,
    /** From the crash until the blinking ends: no prompts. */
    busy: () => back.phase() !== 'drive',
    /** It blinks: nothing can hit it. */
    safe: () => back.phase() === 'blink',
    /** Seen in this frame? (The bike blinks by this: it is drawn on its own, not on the car's chassis as `blink` has it.) */
    seen: back.seen,
    /** What can touch the car now. */
    clear: back.clear,
    /** Each frame, after the car was drawn in its place: gone or seen, while it blinks. Its lamps stay on: hiding them would change the scene's lights. */
    blink(body, shadow = null) {
      const seen = back.seen(), chassis = body?.parent;
      if (!chassis) return;
      if (!seen) { chassis.userData.blinked = true; chassis.scale.setScalar(1e-4); if (shadow) shadow.visible = false; }
      else if (chassis.userData.blinked) { chassis.userData.blinked = false; chassis.scale.setScalar(1); }
    },
    /** The clock's speed for this frame. */
    time: (dt) => slow.scale(dt),
    frame: () => view.update(),
    info: () => ({ crashes, parts: parts.count(), wrecks: back.count(), phase: back.phase(), bent: hurt?.dents.list.map((d) => [d.x, d.y, d.z, d.depth]) ?? [], loose: loose() }),
    parts: (fn) => parts.each(fn),
  };
}
