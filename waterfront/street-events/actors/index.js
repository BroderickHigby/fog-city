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
//   actors.puffs      smoke, a ball that grows and is gone (missions/chase)
//   actors.confetti   burst(x, y, z, { n, up, out, along, colors })
import * as T from 'three';
import { warm } from '../../load-time/warm.js';
import { createPool } from './pool.js';
import { paint } from './shapes.js';
import { createConfetti } from './confetti.js';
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

const SIZES = Object.freeze({ boxes: 320, coins: 64, robots: 64, pins: 20, hands: 14, unicorn: 2, balls: 8, spots: 8, heap: 1, chute: 1, flames: 24, pipes: 1, drones: 6, cards: 48, puffs: 40 });

export function createActors({ scene, shadows = false, rand }) {
  const material = new T.MeshLambertMaterial({ vertexColors: true });
  const pool = (name, geometry) => createPool({ scene, geometry, material, size: SIZES[name], name, shadows });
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
    puffs: pool('puffs', paint(new T.IcosahedronGeometry(1, 1), '#ffffff')),
  };
  const list = Object.values(pools);
  void warm(pools.boxes.mesh);
  const confetti = createConfetti(pools.boxes, { rand });
  return {
    ...pools, confetti, material,
    /** Once a frame, after the events drew. */
    frame(dt) { confetti.frame(dt); this.flush(); },
    /** What moved since goes to the graphics chip (env.js: more than one module may draw in a frame). */
    flush() { for (const p of list) p.flush(); },
    info: () => Object.fromEntries(Object.entries(pools).map(([k, p]) => [k, p.info()])),
  };
}
