// The moving things of the street events: one instanced mesh a shape, all made and compiled when the module starts, none
// drawn while no event is on. An event takes what it needs (`actors.coins.take(20)`), puts it each frame, and frees it.
//
//   actors.boxes      a 1 m box in any size and color: doors, signs, digits, ramps, confetti
//   actors.coins      gold coins                        actors.robots     small delivery robots
//   actors.pins       robots dressed as bowling pins    actors.hands      foam hands for a high five
//   actors.unicorn    the balloon                       actors.balls      beach balls, 1 m in radius
//   actors.spots      the dark spot under what flies
//   actors.heap       the gold in the back of the money van       actors.chute      its golden parachute
//   actors.flames     fire from an exhaust              actors.pipes      the pipes it comes from
//   actors.drones     the judges, and actors.cards, a 1 m box like the first, for what they hold up: both hang on the camera
//                     (pool.js hang), so nothing else can use them
//   actors.puffs      smoke: soft clouds that face the camera, with one hand more, look() (smoke.js; missions/chase)
//   actors.confetti   burst(x, y, z, { n, up, out, along, colors })
//   actors.sparks     burst(x, y, z, { n, up, out, along }): metal on metal
import * as T from 'three';
import { warm } from '../../load-time/warm.js';
import { createPool } from './pool.js';
import { paint } from './shapes.js';
import { createConfetti } from './confetti.js';
import { createSparks } from './sparks.js';
import { coinGeometry } from './coins.js';
import { robotGeometry } from './robots.js';
import { pinGeometry } from './pins.js';
import { handGeometry } from './hands.js';
import { unicornGeometry } from './unicorn.js';
import { ballGeometry, spotGeometry } from './ball.js';
import { heapGeometry } from './heap.js';
import { chuteGeometry } from './chute.js';
import { flameGeometry, pipesGeometry } from './rocket.js';
import { droneGeometry } from './drones.js';
import { createSmoke } from './smoke.js';

const SIZES = Object.freeze({ boxes: 320, coins: 64, robots: 64, pins: 20, hands: 14, unicorn: 2, balls: 8, spots: 8, heap: 1, chute: 1, flames: 24, pipes: 1, drones: 6, cards: 48, puffs: 64, streaks: 56 });

export function createActors({ scene, shadows = false, rand }) {
  const material = new T.MeshLambertMaterial({ vertexColors: true });
  const pool = (name, geometry, shade = shadows) => createPool({ scene, geometry, material, size: SIZES[name], name, shadows: shade });
  const box = () => paint(new T.BoxGeometry(1, 1, 1), '#ffffff');
  const pools = {
    boxes: pool('boxes', box()),
    coins: pool('coins', coinGeometry()),
    robots: pool('robots', robotGeometry()),
    pins: pool('pins', pinGeometry()),
    hands: pool('hands', handGeometry()),
    unicorn: pool('unicorn', unicornGeometry()),
    balls: pool('balls', ballGeometry()),
    spots: pool('spots', spotGeometry()),
    heap: pool('heap', heapGeometry()),
    chute: pool('chute', chuteGeometry()),
    flames: pool('flames', flameGeometry()),
    pipes: pool('pipes', pipesGeometry()),
    drones: pool('drones', droneGeometry()),
    cards: pool('cards', box()),
    puffs: createSmoke({ scene, size: SIZES.puffs, name: 'puffs' }),
    streaks: pool('streaks', box(), false), // (the sparks: light throws no shadow)
  };
  const list = Object.values(pools);
  void warm(pools.boxes.mesh); void warm(pools.puffs.mesh);
  const confetti = createConfetti(pools.boxes, { rand }), sparks = createSparks(pools.streaks, { rand });
  return {
    ...pools, confetti, sparks, material,
    /** Once a frame: what flies through the air by itself moves on (then flush, after the events drew). */
    fly(dt) { confetti.frame(dt); sparks.frame(dt); },
    frame(dt) { this.fly(dt); this.flush(); },
    /** What still flies is gone at once. */
    still() { confetti.clear(); sparks.clear(); },
    /** What moved since goes to the graphics chip (env.js: more than one module may draw in a frame). */
    flush() { for (const p of list) p.flush(); },
    info: () => Object.fromEntries(Object.entries(pools).map(([k, p]) => [k, p.info()])),
  };
}
