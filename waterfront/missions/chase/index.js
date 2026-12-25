// Cars that hunt the player, for any mission: `const chase = m.chase({ ... })`. They are cars of the traffic, borrowed where the player
// cannot see them (traffic.mjs lend), painted black, with an amber light bar on the roof: the board's own security, not the police.
//
//   chase.step(dt, f)   in the mission's step, once a tick     chase.draw(dt)   in its draw, once a frame
//   chase.pack          what goes on (pack.mjs): cars(), left(), caught(), hidden(), longest(), time()
//   options.tell(event) what happened (pack.mjs), for the mission's words, pay and sounds
//   chase.end()         the hunt is over: those that drive go on as everyday cars, a wreck stays until nobody sees it
//
// It costs little: the cars are drawn anyway, the light bars are pieces of one shape, the smoke of another.
import * as T from 'three';
import { DT } from '../../journey.mjs';
import { pedestrianSpeedLimit } from '../../promenade/crosswalks.mjs';
import { HUNT, writeState } from './hunter.mjs';
import { createPack } from './pack.mjs';
import { createTrack, streetBehind } from './track.mjs';
import { BUMP, HONK, SCREECH } from './sounds.mjs';

/** The models they drive, best first, and the paint. */
const MODELS = Object.freeze(['utility-suv', 'bay-crossover', 'cargo-van', 'service-van', 'surf-wagon']), PAINT = '#0a0b0d';
const AMBER = Object.freeze([4.2, 2.1, 0.15]), DARK = Object.freeze([0.35, 0.2, 0.05]);
/** How heavy one is for the player's car (1,400 kg), and one that is out (kg): a ram shakes it and does not turn it round, and a wreck in
 *  its way flies off. */
const HUNTER_KG = 900, WRECK_KG = 350;
/** Puffs of smoke for all of them, and how long one lives (s). */
const PUFFS = 26, PUFF_S = 1.5;
/** A wreck is taken away once it is this far off and unseen, or this far off (m). */
const CLEAR_M = 70, FAR_M = 320;

const q = new T.Quaternion(), e = new T.Euler(), v3 = new T.Vector3(), look = new T.Vector3();
const heightOf = (v) => v.model?.dimensions?.bodyHeight ?? 1.75;

export function createChase(env, { tell = () => {}, models = MODELS, paint = PAINT, rules = {}, unseen = null } = {}) {
  const { traffic, actors, sound } = env, track = createTrack(), rand = env.rand ?? Math.random;
  let car = null, last = -1, fresh = false, ended = false, clock = 0;
  const mine = new Map(); // (hunter -> { v, was: its own paint })

  // ---------------------------------------------------------------- what the player can see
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

  // ---------------------------------------------------------------- the hands of the pack
  const ahead = { x: 0, z: 0 }, me = { x: 0, z: 0, heading: 0, speed: 0 };
  const hands = {
    ground: env.ground, blocked: env.blocked, hides: env.hides,
    clear: (x, z) => !env.people({ x, z }).some((p) => Math.hypot(p.x - x, p.z - z) < 1.6 + (p.r ?? 0.3)),
    slow(h) {
      me.x = h.x; me.z = h.z; me.heading = h.heading; me.speed = h.v;
      let most = HUNT.most;
      for (const far of [7, 22]) {
        if (far > 7 && h.v < 9) break;
        ahead.x = h.x + Math.sin(h.heading) * far; ahead.z = h.z - Math.cos(h.heading) * far;
        const people = env.people(ahead);
        if (people.length) most = Math.min(most, pedestrianSpeedLimit(me, people, most, 2.3));
      }
      return most;
    },
    // (what stands at the curb: a parked car, a tree, a post)
    room: (x, z) => !(env.ctx?.standing?.({ x, z }) ?? []).some((o) => !o.person && !moving(o) && Math.hypot(o.x - x, o.z - z) < 1.15 + (o.r ?? 0.3)),
    street(x, z, heading) {
      const way = traffic.wayAt(x, z, heading, 14);
      if (!way) return null;
      let best = null, least = Infinity;
      for (let i = 1; i < way.points.length; i++) {
        const [ax, az] = way.points[i - 1], [bx, bz] = way.points[i], dx = bx - ax, dz = bz - az, k = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        const d = Math.hypot(ax + dx * k - x, az + dz * k - z);
        if (d < least) { least = d; best = Math.atan2(dx, -dz); }
      }
      return best;
    },
    unseen: (x, z) => hiddenFrom(x, z) && !traffic.vehicles.some((o) => !o.gone && !o.taken && Math.hypot(o.state.x - x, o.state.z - z) < 7),
    take(pose, h) {
      for (const id of [...models, null]) {
        const v = traffic.lend(car, { pose: { x: pose.x, z: pose.z, heading: pose.heading, y: pose.y }, speed: pose.v, mass: HUNTER_KG, drive: (rec, hit, player, tick) => ride(h, rec, hit, player, tick), wants: (o) => id === null || o.model.id === id });
        if (!v) continue;
        mine.set(h, { v, was: v.paint });
        v.paint = paint;
        return v;
      }
      return null;
    },
  };
  const moving = (o) => typeof o.body?.key === 'string' && o.body.key.startsWith('traffic-');

  // ---------------------------------------------------------------- the sim's tick (traffic.update calls it for each of them)
  function ride(h, v, hit, player, tick) {
    if (tick !== last) { last = tick; fresh = true; car = player; track.push(player, DT); }
    if (ended) { goHome(h, v, player, tick); return; }
    pack.tick(h, hit, DT);
    if (h.mode === 'drive') brush(h, v); else if (h.gone && v.lent) v.lent.mass = WRECK_KG;
    v.braking = h.mode === 'drive' && h.v < h.was - 0.02; h.was = h.v;
    writeState(h, v.state);
    if (h.mode === 'wreck' || !h.on) maybeGone(h, v, player, tick);
  }
  /** Everyday cars in its way are pushed aside. */
  function brush(h, v) {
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
      sparks(h.x + dx * 0.5, h.y + 0.6, h.z + dz * 0.5, 5);
    }
  }
  /** A wreck, or one that has given up: gone once nobody can see it go. */
  function maybeGone(h, v, player, tick) {
    if ((tick + v.index * 7) % 20) return;
    const d = Math.hypot(h.x - player.x, h.z - player.z);
    if (d > FAR_M || (d > CLEAR_M && hiddenFrom(h.x, h.z))) give(h, v, true);
  }
  function give(h, v, gone) {
    const m = mine.get(h);
    if (!m) return;
    mine.delete(h);
    v.paint = m.was;
    traffic.giveBack(v, gone);
  }
  /** The hunt is over: one that is on a street is an everyday car again; the others stand until they are out of sight. */
  function goHome(h, v, player, tick) {
    if (h.mode === 'drive' && h.on !== false) {
      if (!h.home) { h.home = true; h.vd = 0; }
      const at = traffic.wayAt(h.x, h.z, h.heading, 9);
      if (at && !h.air) { writeState(h, v.state); v.state.speed = Math.min(v.state.speed, 14); v.state.lateral = 0; giveOn(h, v); return; }
    }
    pack.tick(h, null, DT);
    writeState(h, v.state);
    maybeGone(h, v, player, tick);
  }
  /** (everyday again, but black for as long as it can be seen: a car does not change its paint before the player's eyes) */
  function giveOn(h, v) { mine.delete(h); traffic.giveBack(v); }

  // ---------------------------------------------------------------- sparks and smoke
  const smoke = [], puffs = actors.puffs?.take(PUFFS) ?? null, bars = actors.boxes.take((rules.total ?? 4) * 3);
  let next = 0;
  function puff(x, y, z, { size = 0.5, grey = 0.28, up = 1.1 } = {}) {
    if (!puffs) return;
    const i = next++ % PUFFS;
    smoke[i] = { x, y, z, vx: (rand() - 0.5) * 0.8, vz: (rand() - 0.5) * 0.8, up: up * (0.7 + 0.6 * rand()), age: 0, life: PUFF_S * (0.7 + 0.6 * rand()), size };
    puffs.tint(i, [grey, grey, grey * 1.05]);
  }
  function sparks(x, y, z, n = 12) { actors.confetti.burst(x, y, z, { n, up: 3.4, out: 3.6, size: 0.1, colors: ['#ffd98a', '#ffb347', '#fff3c4'] }); }

  const pack = createPack({
    track, hands, rand, rules,
    tell(event) {
      const h = event.hunter;
      if (event.type === 'start') sound.play(SCREECH, h, { gain: 1.2 });
      else if (event.type === 'horn') sound.play(HONK, h);
      else if (event.type === 'knock') { sparks(event.x, h.y + 0.7, event.z, event.hard || event.gone ? 26 : 14); sound.play(BUMP, h, { gain: 1.4 }); sound.play(SCREECH, h, { after: 0.05 }); }
      else if (event.type === 'ram') sparks(event.x ?? h.x, h.y + 0.7, event.z ?? h.z, 8);
      else if (event.type === 'shove') { sparks(event.x, h.y + 0.6, event.z, 14); sound.play(BUMP, h, { gain: 1.3 }); }
      else if (event.type === 'crash') { sparks(h.x, h.y + 0.5, h.z, 26); sound.play(BUMP, h, { gain: 1.6 }); }
      tell(event);
    },
  });

  /** Where they come from: the player's street behind them. Called with the first car position of the hunt. */
  function begin(from) {
    car = from;
    track.start(streetBehind(traffic.streets, traffic.wayAt(from.x, from.z, from.heading, 16), from, 320));
    track.push(from, DT);
  }
  function put(b, i, h, v, x, w, color) {
    e.set(h.pitch + (v.rock?.pitch ?? 0), -h.heading, -h.roll + (v.rock?.roll ?? 0), 'YXZ'); q.setFromEuler(e);
    v3.set(x, heightOf(v) + 0.1, 0.12).applyQuaternion(q);
    b.put(i, h.x + v3.x, h.y + 0.155 + v3.y, h.z + v3.z, [q.x, q.y, q.z, q.w], w);
    if (color) b.tint(i, color);
  }
  return {
    pack, track,
    step(dt, f) {
      if (ended || !f.car) return null;
      if (!car) begin(f.car);
      // (nobody has moved the way on in this frame: no car hunts just now)
      if (!fresh) track.push(f.car, dt);
      const how = pack.step(f.car, dt);
      return how;
    },
    draw(dt) {
      fresh = false; clock += dt;
      if (bars) pack.list.forEach((h, n) => {
        const m = mine.get(h), i = n * 3;
        if (!m || !m.v.active) { bars.hide(i); bars.hide(i + 1); bars.hide(i + 2); return; }
        const live = h.on && !ended, fast = pack.turn()?.h === h ? 9 : 4.2, on = Math.sin(clock * Math.PI * 2 * fast * 0.5 + n) > 0;
        put(bars, i, h, m.v, 0, [1.16, 0.07, 0.26], '#15171a');
        put(bars, i + 1, h, m.v, -0.36, [0.4, 0.13, 0.22], live && on ? AMBER : DARK);
        put(bars, i + 2, h, m.v, 0.36, [0.4, 0.13, 0.22], live && !on ? AMBER : DARK);
        if (h.gone && (h.puffIn = (h.puffIn ?? 0) - dt) <= 0) { h.puffIn = 0.16 + rand() * 0.12; puff(h.x + Math.sin(h.heading) * 1.7, h.y + 1.1, h.z - Math.cos(h.heading) * 1.7, { size: 0.55 }); }
        if (h.mode === 'loose' && !h.air && Math.hypot(h.vx, h.vz) > 4 && (h.tire = (h.tire ?? 0) - dt) <= 0) { h.tire = 0.07; puff(h.x, h.y + 0.25, h.z, { size: 0.65, grey: 0.72, up: 0.5 }); }
      });
      for (let i = 0; i < smoke.length; i++) {
        const p = smoke[i];
        if (!p) continue;
        if ((p.age += dt) > p.life) { smoke[i] = null; puffs.hide(i); continue; }
        p.x += p.vx * dt; p.z += p.vz * dt; p.y += p.up * dt;
        const k = p.age / p.life, size = p.size * (0.5 + 1.6 * k) * (k > 0.75 ? (1 - k) / 0.25 : 1);
        puffs.put(i, p.x, p.y, p.z, 0, size);
      }
    },
    end() {
      if (ended) return;
      ended = true; pack.stop();
      bars?.free(); puffs?.free(); smoke.length = 0;
      // (a race has put them off the map, or nobody steps the traffic: nothing more to do for those that are gone)
      for (const [h, m] of [...mine]) if (!traffic.vehicles.includes(m.v) || m.v.taken) mine.delete(h);
    },
    borrowed: () => [...mine.values()].map((m) => m.v),
  };
}
