// Cars that a mission drives itself, for the hunters (index.js) and for one that flees (../../robotaxi/): borrowed from the traffic
// where the player cannot see them (traffic.mjs lend), painted, as heavy as the mission says; they push everyday cars out of their
// way, smoke and throw sparks, and go back to the traffic when nobody sees it. How each of them drives is hunter.mjs.
import * as T from 'three';
import { DT } from '../../journey.mjs';
import { pedestrianSpeedLimit } from '../../promenade/crosswalks.mjs';
import { HUNT, writeState } from './hunter.mjs';
import { BUMP } from './sounds.mjs';

/** Clouds of smoke for all of them, how long one lives (s), and how far from the player's car it still smokes (m). */
const PUFFS = 52, PUFF_S = 2.4, SMOKE_M = 110;
/** A wreck is taken away once it is this far off and unseen, or this far off (m). */
const CLEAR_M = 70, FAR_M = 320;
const q = new T.Quaternion(), e = new T.Euler(), v3 = new T.Vector3(), look = new T.Vector3();
/** How high its roof is (m). */
export const heightOf = (v) => v.model?.dimensions?.bodyHeight ?? 1.75;

/** `unseen(x, z)`: tests say themselves what the player cannot see. */
export function createCars(env, { unseen = null } = {}) {
  const { traffic, actors, sound } = env, rand = env.rand ?? Math.random;
  const mine = new Map(); // (whose state -> { v, was: its own paint })
  let car = null;

  /** Behind the camera, or with a building in between. */
  function hiddenFrom(x, z) {
    const cam = env.camera;
    if (unseen) return unseen(x, z);
    cam.getWorldDirection(look);
    const dx = x - cam.position.x, dz = z - cam.position.z, d = Math.hypot(dx, dz) || 1, flat = Math.hypot(look.x, look.z) || 1;
    const half = Math.atan(Math.tan(((cam.fov ?? 56) * Math.PI) / 360) * (cam.aspect ?? 1.8)) + 0.14;
    if (Math.acos(Math.max(-1, Math.min(1, (dx * look.x + dz * look.z) / (d * flat)))) > half) return true;
    return env.hides(cam.position.x, cam.position.z, x, z) && Boolean(car) && env.hides(car.x, car.z, x, z);
  }
  const moving = (o) => typeof o.body?.key === 'string' && o.body.key.startsWith('traffic-');

  // ---------------------------------------------------------------- what hunter.mjs asks of the street
  const ahead = { x: 0, z: 0 }, me = { x: 0, z: 0, heading: 0, speed: 0 };
  const hands = {
    ground: env.ground, blocked: env.blocked, hides: env.hides,
    clear: (x, z) => !env.people({ x, z }).some((p) => Math.hypot(p.x - x, p.z - z) < 1.6 + (p.r ?? 0.3)),
    /** The most speed that the people ahead of it allow (m/s): it never drives at anybody. */
    slow(h, top = HUNT.most) {
      me.x = h.x; me.z = h.z; me.heading = h.heading; me.speed = h.v;
      let most = top;
      for (const far of [7, 22]) {
        if (far > 7 && h.v < 9) break;
        ahead.x = h.x + Math.sin(h.heading) * far; ahead.z = h.z - Math.cos(h.heading) * far;
        const people = env.people(ahead);
        if (people.length) most = Math.min(most, pedestrianSpeedLimit(me, people, most, 2.3));
      }
      return most;
    },
    /** Nothing stands there: no parked car, tree or post. */
    room: (x, z) => !(env.ctx?.standing?.({ x, z }) ?? []).some((o) => !o.person && !moving(o) && Math.hypot(o.x - x, o.z - z) < 1.15 + (o.r ?? 0.3)),
    unseen: (x, z) => hiddenFrom(x, z) && !traffic.vehicles.some((o) => !o.gone && !o.taken && Math.hypot(o.state.x - x, o.state.z - z) < 7),
  };

  // ---------------------------------------------------------------- borrowed and given back
  /** A car for `h` at its place, the first of `models` that is free, else any. drive(h, v, hit, player, tick): each tick of the sim. */
  function take(h, { models, paint, mass, drive }) {
    for (const id of [...models, null]) {
      const v = traffic.lend(car, { pose: { x: h.x, z: h.z, heading: h.heading, y: h.y }, speed: h.v, mass, drive: (rec, hit, player, tick) => drive(h, rec, hit, player, tick), wants: (o) => id === null || o.model.id === id });
      if (!v) continue;
      mine.set(h, { v, was: v.paint });
      v.paint = paint;
      return v;
    }
    return null;
  }
  function give(h, v, gone) {
    const m = mine.get(h);
    if (!m) return;
    mine.delete(h);
    v.paint = m.was;
    traffic.giveBack(v, gone);
  }
  /** A wreck, or one that has given up: gone once nobody can see it go. */
  function maybeGone(h, v, player, tick) {
    if ((tick + v.index * 7) % 20) return;
    const d = Math.hypot(h.x - player.x, h.z - player.z);
    if (d > FAR_M || (d > CLEAR_M && hiddenFrom(h.x, h.z))) give(h, v, true);
  }
  /** The mission is over, or this one has lost the player: on a street it is an everyday car again (in the mission's paint for as long as
   *  it can be seen: a car does not change its color before the player's eyes); the others stand until they are out of sight. `step`: a
   *  tick of it. */
  function goHome(h, v, player, tick, step) {
    if (h.mode === 'drive') {
      if (!h.home) { h.home = true; h.vd = 0; }
      const at = traffic.wayAt(h.x, h.z, h.heading, 9);
      if (at && !h.air) { writeState(h, v.state); v.state.speed = Math.min(v.state.speed, 14); v.state.lateral = 0; mine.delete(h); traffic.giveBack(v); return; }
    }
    step(DT);
    writeState(h, v.state);
    maybeGone(h, v, player, tick);
  }

  // ---------------------------------------------------------------- in the street
  /** Everyday cars in its way are pushed aside. True when it touched one. */
  function brush(h, v) {
    let touched = false;
    for (const o of traffic.vehicles) {
      if (o === v || !o.active || o.taken || o.lent) continue;
      const dx = o.state.x - h.x, dz = o.state.z - h.z;
      if (Math.abs(dx) > 5 || Math.abs(dz) > 5) continue;
      const s = Math.sin(h.heading), c = Math.cos(h.heading), along = dx * s - dz * c, side = dx * c + dz * s;
      if (Math.abs(along) > 4.6 || Math.abs(side) > 1.95 || o.hitTime > 1.7) continue;
      const way = Math.sign(side || 1), push = 3 + h.v * 0.12, vx = c * way * push + s * h.v * 0.35, vz = s * way * push - c * h.v * 0.35;
      const os = Math.sin(o.state.heading), oc = Math.cos(o.state.heading);
      o.state = { ...o.state, speed: o.state.speed + os * vx - oc * vz, lateral: (o.state.lateral ?? 0) + oc * vx + os * vz, yawRate: (o.state.yawRate ?? 0) + way * 1.6 * Math.sign(along || 1) };
      o.hitTime = 2.2;
      h.v *= 0.82; h.d -= way * 0.12;
      sound.play(BUMP, h);
      sparks(h.x + dx * 0.5, h.y + 0.6, h.z + dz * 0.5, 8, [vx, vz]);
      touched = true;
    }
    return touched;
  }

  // ---------------------------------------------------------------- smoke, sparks, what is on its roof
  const smoke = [], puffs = actors.puffs?.take(PUFFS) ?? null;
  let next = 0;
  /** One cloud: it grows from `size` (its radius, m) by `grow` times that, rises and thins. `floor`: the ground under it. */
  function puff(x, y, z, { size = 0.5, grow = 2.2, grey = 0.07, up = 2.4, thick = 0.85, life = PUFF_S, floor = y - 1.1 } = {}) {
    if (!puffs) return;
    const i = next++ % PUFFS;
    smoke[i] = { x, y, z, vx: (rand() - 0.5) * 0.9, vz: (rand() - 0.5) * 0.9, up: up * (0.7 + 0.6 * rand()), age: 0, life: life * (0.75 + 0.5 * rand()), size: size * (0.8 + 0.4 * rand()), grow, thick, floor, seed: rand() * 40, turn: rand() * 6.28, spin: (rand() - 0.5) * 0.9 };
    puffs.tint(i, [grey, grey, grey * 1.06]);
  }
  function sparks(x, y, z, n = 12, along = [0, 0]) { actors.sparks?.burst(x, y, z, { n, along }); }
  /** Dark smoke from the hood of one that is out; white from the tires of one that slides. */
  function smokes(h, dt) {
    if (car && Math.hypot(h.x - car.x, h.z - car.z) > SMOKE_M) return;
    const s = Math.sin(h.heading), c = Math.cos(h.heading);
    if (h.gone && (h.puffIn = (h.puffIn ?? 0) - dt) <= 0) { h.puffIn = 0.11 + rand() * 0.09; puff(h.x + s * 1.6 + (rand() - 0.5) * 0.7, h.y + 1, h.z - c * 1.6 + (rand() - 0.5) * 0.7, { size: 0.42, floor: h.y }); }
    if (h.mode === 'loose' && !h.air && Math.hypot(h.vx, h.vz) > 4 && (h.tire = (h.tire ?? 0) - dt) <= 0) {
      h.tire = 0.05;
      const side = rand() < 0.5 ? -0.75 : 0.75;
      puff(h.x - s * 1.4 + c * side, h.y + 0.35, h.z + c * 1.4 + s * side, { size: 0.45, grow: 2.4, grey: 0.6, up: 0.5, thick: 0.4, life: 1.3, floor: h.y });
    }
  }
  function draw(dt) {
    for (let i = 0; i < smoke.length; i++) {
      const p = smoke[i];
      if (!p) continue;
      if ((p.age += dt) > p.life) { smoke[i] = null; puffs.hide(i); continue; }
      const k = p.age / p.life, slow = Math.max(0, 1 - 0.7 * dt);
      p.x += p.vx * dt; p.z += p.vz * dt; p.y += p.up * dt; p.up *= slow; p.vx *= slow; p.vz *= slow; p.turn += p.spin * dt;
      puffs.put(i, p.x, p.y, p.z, 0, p.size * (1 + p.grow * k * (2 - k)));
      puffs.look?.(i, { thick: p.thick * Math.min(1, k / 0.07) * (1 - k) ** 1.2, seed: p.seed + p.age * 0.09, turn: p.turn, floor: p.floor });
    }
  }
  /** Piece `i` of a pool on the car: `x` to its right, `y` over its roof, `z` back of its middle (m), `size` [w, h, d]. `spin`: turned
   *  round its own upright, `tilt`: leaning in the plane one sees from behind (rad). */
  function on(pool, i, h, v, x, y, z, size, color = null, spin = 0, tilt = 0) {
    e.set(h.pitch + (v.rock?.pitch ?? 0), -h.heading, -h.roll + (v.rock?.roll ?? 0), 'YXZ'); q.setFromEuler(e);
    v3.set(x, heightOf(v) + y, z).applyQuaternion(q);
    if (spin || tilt) { e.set(0, spin, tilt); turn.setFromEuler(e); q.multiply(turn); }
    pool.put(i, h.x + v3.x, h.y + (h.lift ?? 0) + 0.155 + v3.y, h.z + v3.z, [q.x, q.y, q.z, q.w], size);
    if (color) pool.tint(i, color);
  }
  const turn = new T.Quaternion();

  return {
    hands, hiddenFrom, take, give, maybeGone, goHome, brush, puff, sparks, smokes, draw, on, mine,
    /** The player's car, each tick. */
    see(player) { car = player; },
    car: () => car,
    /** It is over: the smoke goes, and what nobody steps any more is forgotten (a race has put them off the map). */
    end() {
      puffs?.free(); smoke.length = 0;
      for (const [h, m] of [...mine]) if (!traffic.vehicles.includes(m.v) || m.v.taken) mine.delete(h);
    },
    borrowed: () => [...mine.values()].map((m) => m.v),
  };
}
