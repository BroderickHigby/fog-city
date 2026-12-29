// Cars that hunt the player, for any mission: `const chase = m.chase({ ... })`. They are cars of the traffic, borrowed where the player
// cannot see them (cars.js), painted black, with an amber light bar on the roof: the board's own security, not the police.
//
//   chase.step(dt, f)   in the mission's step, once a tick     chase.draw(dt)   in its draw, once a frame
//   chase.pack          what goes on (pack.mjs): cars(), left(), caught(), hidden(), longest(), time()
//   options.tell(event) what happened (pack.mjs), for the mission's words, pay and sounds
//   chase.end()         the hunt is over: those that drive go on as everyday cars, a wreck stays until nobody sees it
//
// It costs little: the cars are drawn anyway, the light bars are pieces of one shape, the smoke of another.
import { DT } from '../../journey.mjs';
import { createCars } from './cars.js';
import { writeState } from './hunter.mjs';
import { createPack } from './pack.mjs';
import { createTrack, streetBehind } from './track.mjs';
import { BUMP, HONK, SCREECH } from './sounds.mjs';

/** The models they drive, best first, and the paint. */
const MODELS = Object.freeze(['utility-suv', 'bay-crossover', 'cargo-van', 'service-van', 'surf-wagon']), PAINT = '#0a0b0d';
const AMBER = Object.freeze([4.2, 2.1, 0.15]), DARK = Object.freeze([0.35, 0.2, 0.05]);
/** How heavy one is for the player's car (1,400 kg), and one that is out (kg): a ram shakes it and does not turn it round, and a wreck in
 *  its way flies off. */
const HUNTER_KG = 900, WRECK_KG = 350;

export function createChase(env, { tell = () => {}, models = MODELS, paint = PAINT, rules = {}, unseen = null, mass = HUNTER_KG } = {}) {
  const { traffic, actors, sound } = env, cars = createCars(env, { unseen }), { sparks } = cars, track = createTrack(), rand = env.rand ?? Math.random;
  let begun = false, last = -1, fresh = false, ended = false, clock = 0;

  // ---------------------------------------------------------------- the hands of the pack
  const hands = {
    ...cars.hands,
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
    take: (pose, h) => cars.take(h, { models, paint, mass, drive: ride }),
  };

  // ---------------------------------------------------------------- the sim's tick (traffic.update calls it for each of them)
  function ride(h, v, hit, player, tick) {
    if (tick !== last) { last = tick; fresh = true; cars.see(player); track.push(player, DT); }
    if (ended || (!h.on && h.mode === 'drive')) { cars.goHome(h, v, player, tick, (dt) => pack.tick(h, null, dt)); return; }
    pack.tick(h, hit, DT);
    if (h.mode === 'drive') cars.brush(h, v); else if (h.gone && v.lent) v.lent.mass = WRECK_KG;
    v.braking = h.mode === 'drive' && h.v < h.was - 0.02; h.was = h.v;
    writeState(h, v.state);
    if (h.mode === 'wreck' || !h.on) cars.maybeGone(h, v, player, tick);
  }

  const bars = actors.boxes.take((rules.total ?? 4) * 3);
  const pack = createPack({
    track, hands, rand, rules,
    tell(event) {
      const h = event.hunter;
      if (event.type === 'start') sound.play(SCREECH, h, { gain: 1.2 });
      else if (event.type === 'horn') sound.play(HONK, h);
      else if (event.type === 'knock') { sparks(event.x, h.y + 0.7, event.z, event.hard || event.gone ? 26 : 14); sound.play(BUMP, h, { gain: 1.4 }); sound.play(SCREECH, h, { after: 0.05 }); }
      else if (event.type === 'ram') sparks(event.x ?? h.x, h.y + 0.7, event.z ?? h.z, 8);
      else if (event.type === 'shove') { sparks(event.x, h.y + 0.6, event.z, 14); sound.play(BUMP, h, { gain: 1.3 }); }
      else if (event.type === 'pass') sound.play(SCREECH, h, { gain: 0.9 });
      else if (event.type === 'spikes') sound.play(HONK, h);
      else if (event.type === 'crash') { sparks(h.x, h.y + 0.5, h.z, 26); sound.play(BUMP, h, { gain: 1.6 }); }
      tell(event);
    },
  });

  /** Where they come from: the player's street behind them. Called with the first car position of the hunt. */
  function begin(from) {
    begun = true;
    cars.see(from);
    track.start(streetBehind(traffic.streets, traffic.wayAt(from.x, from.z, from.heading, 16), from, 320));
    track.push(from, DT);
  }
  return {
    pack, track,
    step(dt, f) {
      if (ended || !f.car) return null;
      if (!begun) begin(f.car);
      // (nobody has moved the way on in this frame: no car hunts just now)
      if (!fresh) track.push(f.car, dt);
      return pack.step(f.car, dt);
    },
    draw(dt) {
      fresh = false; clock += dt;
      if (bars) pack.list.forEach((h, n) => {
        const m = cars.mine.get(h), i = n * 3;
        if (!m || !m.v.active) { bars.hide(i); bars.hide(i + 1); bars.hide(i + 2); return; }
        const live = h.on && !ended, fast = pack.turn()?.h === h ? 9 : 4.2, on = Math.sin(clock * Math.PI * 2 * fast * 0.5 + n) > 0;
        cars.on(bars, i, h, m.v, 0, 0.02, 0.12, [1.16, 0.07, 0.26], '#15171a');
        cars.on(bars, i + 1, h, m.v, -0.36, 0.02, 0.12, [0.4, 0.13, 0.22], live && on ? AMBER : DARK);
        cars.on(bars, i + 2, h, m.v, 0.36, 0.02, 0.12, [0.4, 0.13, 0.22], live && !on ? AMBER : DARK);
        cars.smokes(h, dt);
      });
      cars.draw(dt);
    },
    end() {
      if (ended) return;
      ended = true; pack.stop();
      bars?.free(); cars.end();
    },
    borrowed: cars.borrowed,
  };
}
