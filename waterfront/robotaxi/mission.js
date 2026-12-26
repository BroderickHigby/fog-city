// Runaway robotaxi (missions/table.mjs 'robotaxi'). A self-driving cab has decided that it needs no riders any more. It tears past you,
// a frightened face on the screen on its roof, and off it goes through the city. Ram it until its battery is empty, or box it in.
// It gets away only when nobody goes after it. It loses ride tokens on the way: gold for whoever stays behind it.
//
// How it drives is flight.mjs, what it pays rules.mjs, its face face.mjs; the car itself is borrowed from the traffic (missions/chase/
// cars.js). There is one bar, and it is its battery.
import { DT } from '../journey.mjs';
import { createCars } from '../missions/chase/cars.js';
import { writeState } from '../missions/chase/hunter.mjs';
import { BUMP, SCREECH } from '../missions/chase/sounds.mjs';
import { createLoot } from '../street-events/loot.mjs';
import { PARTS, drawFace } from './face.mjs';
import { createFlight } from './flight.mjs';
import { GAME, settle, shout, stageOf } from './rules.mjs';
import { CHIRP, SIGH, SQUEAK } from './sounds.mjs';

/** The models that it may be, best first, its paint, how heavy it is for the player's car (kg: 1,400). */
const MODELS = Object.freeze(['bay-crossover', 'utility-suv', 'compact-hatch', 'surf-wagon']), PAINT = '#e8eff1', MASS_KG = 750;
/** Its own words are in its own color; bits that fly when it is hit. */
const VOICE = '#7fe9ff', BITS = Object.freeze(['#eef4f6', '#0b141a', '#38c8ff', '#eef4f6']);
/** It has to start where nobody sees it: so long it waits for that, and so long for a car at all (s). */
const UNSEEN_S = 1.5, CAR_S = 8;

export function start(m, at) {
  const { env } = m, { traffic, sound, actors } = env, rand = env.rand ?? Math.random, stage = Math.min(2, at.stage ?? 0);
  const first = traffic.wayAt(at.x, at.z, at.heading, 18);
  if (!first) return null;
  const cars = createCars(env), loot = createLoot(env, { most: 34 }), parts = actors.boxes.take(PARTS);
  const flight = createFlight({ streets: traffic.streets, first, from: at, hands: cars.hands, tell, rand, battery: GAME.stages[stage] }), { h } = flight;
  let v = null, was = 0, waited = 0, clock = 0, hurt = null, lost = 0, over = false, ended = false, called = false, tokenIn = 0.4, tokens = 0;
  const to = { x: h.x, z: h.z }, shown = { x: 0, y: 0, z: 0, heading: 0, pitch: 0, roll: 0 }, face = { t: 0, near: 0, side: 0, hurt: null, battery: 1, off: false, lost: 0 };

  /** A tick of the sim (traffic.update calls it). */
  function ride(_, rec, hit, player, tick) {
    cars.see(player); flight.see(player);
    flight.tick(hit, DT);
    if (flight.over() !== 'empty') cars.brush(h, rec);
    rec.braking = h.v < was - 0.02; was = h.v;
    writeState(h, rec.state); rec.state.heading = flight.heading();
    if (ended) cars.maybeGone(h, rec, player, tick);
  }
  function tell(event) {
    if (over) return;
    if (event.type === 'hit' || event.type === 'boxed') {
      hurt = 0; if (lost < 3) lost++;
      const x = event.x ?? h.x, z = event.z ?? h.z;
      cars.sparks(x, h.y + 0.7, z, event.hard ? 26 : 14);
      actors.confetti.burst(h.x, h.y + 2, h.z, { n: event.hard ? 26 : 16, up: 4.5, out: 3.4, size: 0.2, colors: BITS });
      sound.play(BUMP, h, { gain: 1.4 }); sound.play(SQUEAK, h, { after: 0.08 }); sound.play(SCREECH, h, { after: 0.05 });
      for (let i = 0; i < GAME.burst; i++) spill(0.7, 4.5);
    } else if (event.type === 'empty') {
      hurt = null; sound.play(SIGH, h); sound.play(SCREECH, h); h.gone = true;
      actors.confetti.burst(h.x, h.y + 1.6, h.z, { n: 60, up: 7, out: 4.5, size: 0.24 });
      for (let i = 0; i < GAME.burst * 2; i++) spill(0.2, 6);
    }
    const words = shout(event);
    if (words) m.flash(words[0], 1.1, words[1] === 'taxi' ? VOICE : undefined);
    if (event.type !== 'empty' && event.battery !== 0) m.say(event.type); // (what it says of the last hit is its good night)
  }
  /** A ride token falls out of it: with `along` of its speed, so high (m/s). */
  function spill(along, up) {
    const s = Math.sin(h.heading), c = Math.cos(h.heading), side = (rand() - 0.5) * 5;
    loot?.drop(h.x - s * 2.4, h.y + 1.1, h.z + c * 2.4, { vx: h.vx * along + c * side, vz: h.vz * along + s * side, vy: up * (0.7 + 0.5 * rand()), cents: GAME.cents });
  }

  const put = (i, x, y, z, size, color, spin, tilt) => { if (x === undefined) parts.hide(i); else cars.on(parts, i, shown, v, x, y, z, size, color, spin, tilt); };
  function show() {
    if (!parts || !v) return;
    if (!v.active) { for (let i = 0; i < PARTS; i++) parts.hide(i); return; }
    Object.assign(shown, { x: h.x, y: h.y, z: h.z, heading: flight.heading(), pitch: h.pitch, roll: h.roll });
    const car = cars.car(), s = Math.sin(h.heading), c = Math.cos(h.heading), far = flight.far();
    face.t = clock; face.hurt = hurt; face.battery = flight.battery(); face.off = flight.over() === 'empty'; face.lost = lost;
    face.near = 1 - Math.min(1, Math.max(0, (far - 8) / 40)); face.side = car ? Math.max(-1, Math.min(1, ((car.x - h.x) * c + (car.z - h.z) * s) / 5)) : 0;
    drawFace(put, face);
  }

  return {
    step(dt, f) {
      if (!f.car) return;
      if (!v) {
        cars.see(f.car); flight.see(f.car); waited += dt;
        if (cars.hiddenFrom(h.x, h.z) || waited > UNSEEN_S) v = cars.take(h, { models: MODELS, paint: PAINT, mass: MASS_KG, drive: ride });
        if (v) { sound.play(CHIRP, h, { after: 0.5, gain: 1.3 }); sound.play(SCREECH, h, { after: 0.9 }); } else if (waited > CAR_S) m.cancel();
        return;
      }
      loot?.step(dt, f.car);
      if (f.t < 0 || over) return;
      if (!flight.live()) flight.go();
      const end = flight.over(), battery = flight.battery();
      if (end) {
        over = true; m.target(null); m.bar(end === 'empty' ? 0 : battery); if (end === 'empty') m.live('Battery 0%');
        const result = settle({ how: end, seconds: f.t, stage });
        if (result.won) m.finish(result); else m.fail(result);
        m.say(result.won ? 'won' : 'lost');
        return;
      }
      m.stage(stageOf(battery));
      m.bar(battery, { hot: flight.losing() > 0 }); m.live('Battery ' + Math.ceil(battery * 100) + '%');
      to.x = h.x; to.z = h.z; m.target(to);
      const behind = (flight.ahead() ?? -Infinity) < 0, far = flight.far();
      if (!called && behind && far < 24 && !flight.hits()) { called = true; m.flash('Ram it!', 1.2); m.say('near'); }
      if (behind && far < GAME.tokenM && f.car.speed > 8 && (tokenIn -= dt) <= 0) { tokenIn = GAME.tokenS; tokens++; spill(0.35, 3); }
    },
    draw(dt) {
      clock += dt; if (hurt !== null) hurt += dt;
      if (v) {
        show();
        // (its head smokes: the emptier the battery, the more)
        const b = flight.battery();
        if (b < 0.67 && !flight.over() && rand() < dt * (b < 0.34 ? 9 : 3)) cars.puff(h.x, h.y + 2.3, h.z, { size: b < 0.34 ? 0.42 : 0.3, grey: b < 0.34 ? 0.12 : 0.42, thick: 0.55, floor: h.y });
        cars.smokes(h, dt);
      }
      cars.draw(dt); loot?.draw();
    },
    end() {
      if (ended) return;
      ended = true; loot?.end(); cars.end();
      // (it drives on, or stands there, with its face on, until nobody sees it)
      const still = () => { if (v && cars.mine.has(h) && traffic.vehicles.includes(v) && !v.taken) { show(); return false; } parts?.free(); return true; };
      if (env.later) env.later(still); else parts?.free();
    },
    info: () => ({ battery: +flight.battery().toFixed(3), hits: flight.hits(), boxes: flight.boxes(), far: +flight.far().toFixed(1), v: +h.v.toFixed(1), at: [+h.x.toFixed(1), +h.z.toFixed(1)], losing: +flight.losing().toFixed(2), over: flight.over(), here: Boolean(v),
      ahead: flight.ahead() === null ? null : +flight.ahead().toFixed(1), dash: flight.dashing(), tokens, picked: loot?.picked ?? 0, street: flight.way().streetAt(h.s).edge.name }),
  };
}
