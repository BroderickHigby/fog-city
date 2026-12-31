// The hands of the street: what a street event (index.js) and a mission (waterfront/missions) may use to make something happen in it.
// Made once for the loops' ctx, whoever asks first, and shared: one set of drawing pools, one sound, one flying sum of money.
//
//   const hands = streetHands(ctx);
//   hands.frame(f)      each frame, before anything of it is used (the second call for the same frame does nothing)
//   hands.flush(f)      each frame, after the things were put where they are now: confetti, sparks and money move on, the pools go to the chip
//   hands.of(owner)     the env for one event or mission: its own stop in the traffic (traffic.scene), taken back with hands.drop(owner)
//   hands.along(a, b, k)  the car `k` of the way from its last place to this one (one object, filled again)
//
// ENV: rand, ground(x, z), blocked(x, z, r), hides(ax, az, bx, bz), people(point), places, actors, sound, pay, knocks (things the car
// throws about), traffic (lend, giveBack, scene, vehicles), crowd (the people who watch), scene, camera, time(), car(), ctx (the loops').
import { circleBlocked, segmentBlocked } from '../../src/sim/world.ts';
import { DT } from '../journey.mjs';
import { createPlaces } from './places.mjs';
import { createActors } from './actors/index.js';
import { createSound } from './sound.js';
import { createPay } from './pay.js';

const lerpAngle = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
const made = new WeakMap();
export function streetHands(ctx) {
  let hands = made.get(ctx);
  if (!hands) made.set(ctx, hands = makeHands(ctx));
  return hands;
}

function makeHands(ctx) {
  const { world, traffic, knocks } = ctx, ground = ctx.floor ?? ctx.ground, rand = Math.random;
  const pg = () => globalThis.__fogPlayground ?? null;
  // (what an event keeps away from: where a challenge or a mission starts, the player's waypoint)
  let starts = null;
  function markers() {
    try { starts ??= pg()?.list?.().map((c) => c.start).filter(Boolean) ?? null; } catch { starts = []; }
    let way = null, missions = null;
    try { way = pg()?.waypoint?.() ?? null; missions = globalThis.__fogMissions?.spots?.() ?? null; } catch { /* no map */ }
    return [...(starts ?? []), ...(missions ?? []), ...(Number.isFinite(way?.x) ? [way] : [])];
  }
  // (where a cable car runs, nothing stands: its line has a point each metre)
  const line = ctx.cablecars?.route?.()?.path ?? null;
  const rails = (x, z) => { if (line) for (let i = 0; i < line.xs.length; i += 3) if (Math.abs(line.xs[i] - x) < 4.5 && Math.abs(line.zs[i] - z) < 4.5) return true; return false; };
  const hides = (ax, az, bx, bz) => segmentBlocked(world, ax, az, bx, bz);
  const places = createPlaces({ streets: traffic.streets, wayAt: traffic.wayAt, ground, hides, markers, standing: (p) => ctx.standing?.(p) ?? [], rails, cars: () => traffic.vehicles });
  let car = null, clock = 0, seen = null, moved = null, blind = true, online = false;
  const actors = createActors({ scene: ctx.scene, shadows: ctx.renderer?.shadowMap?.enabled === true, rand });
  const sound = createSound(ctx, { car: () => car });
  const pay = createPay(ctx, { sound });
  ctx.meter?.watch?.((line) => { if (!blind) pay.saw(line); });
  ctx.on?.(pay.rideEnds, 'fare');
  // The people near a point. (The game goes through everything in the street for each such question, and ten robots that roll off ask it
  // all at once: who asks about the same 6 m square within 0.4 s gets the same answer. It reaches 11 m from the middle of the square.)
  const asked = new Map(); let askedAt = 0;
  function people({ x, z }) {
    if (clock - askedAt > 0.4) { asked.clear(); askedAt = clock; }
    const i = Math.round(x / 6), j = Math.round(z / 6), key = (i + 2e4) * 4e4 + j + 2e4;
    let list = asked.get(key);
    if (!list) asked.set(key, list = ctx.people?.({ x: i * 6, z: j * 6 }) ?? []);
    return list;
  }
  const env = {
    rand, ground, places, actors, sound, pay, knocks, traffic, scene: ctx.scene, camera: ctx.camera, ctx,
    blocked: (x, z, r) => circleBlocked(world, x, z, r), hides,
    people,
    time: () => clock, car: () => car,
    // The people who watch and cheer (street-life/): `gather` a small audience on the sidewalk, `cheer` it, `loud`: all heads turn.
    crowd: {
      gather: (group) => { const p = globalThis.__parkLife; if (!p?.cheer) return null; try { return p.addGroup({ activity: 'audience', ...group }) ?? null; } catch { return null; } },
      cheer: (id) => { if (id != null) globalThis.__parkLife?.cheer?.(id); },
      leave: (id) => { if (id != null) globalThis.__parkLife?.removeGroup?.(id); },
      loud: (x, z, radius = 45) => { globalThis.__parkLife?.loud?.(x, z, { radius }); },
    },
  };
  // (everyone has their own stop in the traffic: one that ends while the next is on must not lift the other's)
  const scenes = new Map(), stops = () => traffic.scene([...scenes.values()].flat());
  const at = { x: 0, y: 0, z: 0, heading: 0, speed: 0, lateral: 0, grounded: true };
  return {
    env, places, actors, sound, pay,
    of: (owner) => ({ ...env, traffic: { ...traffic, scene(points) { if (points.length) scenes.set(owner, points.map(({ x, z }) => ({ x, z }))); else if (!scenes.delete(owner)) return; stops(); } } }),
    drop(owner) { if (scenes.delete(owner)) stops(); },
    along(from, to, k) {
      at.x = from.x + (to.x - from.x) * k; at.z = from.z + (to.z - from.z) * k; at.y = from.y + (to.y - from.y) * k;
      at.heading = lerpAngle(from.heading, to.heading, k); at.speed = to.speed; at.lateral = to.lateral ?? 0; at.grounded = to.grounded !== false;
      return at;
    },
    online: () => online,
    /** An event asked for before the first frame (tests). */
    look(now) { car = now; places.look(now); },
    frame(f) {
      if (seen === f) return;
      seen = f;
      clock += f.ticks * DT;
      // (an online race keeps the car for itself and the loops' state does not say so)
      online = false;
      try { online = Boolean(globalThis.__fogMultiplayer?.racing?.()); } catch { /* none */ }
      // (the ten-minute loop, a race and the menu show no flying money; a fare paid in free roam does, and the end of a mission)
      blind = online || f.state.quiet || f.state.racing || (f.state.hold && !f.state.paid);
      if (!f.g.car) return;
      car = f.g.car;
      places.look(car);
    },
    flush(f) {
      if (moved !== f) { moved = f; actors.fly(f.dt); pay.frame(f.dt); }
      actors.flush();
    },
  };
}
