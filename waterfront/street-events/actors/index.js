// The moving things of the street events: one instanced mesh a shape, all made and compiled when the module starts, none
// drawn while no event is on. An event takes what it needs (`actors.coins.take(20)`), puts it each frame, and frees it.
//
//   actors.boxes      a 1 m box in any size and color: doors, signs, digits, ramps, confetti
//   actors.coins      gold coins                        actors.robots     small delivery robots
//   actors.unicorn    the balloon                       actors.drones     the judges (they hang on the camera, pool.js hang)
//   actors.cards      a 1 m box like the first, for what the judges hold up (on the camera too)
//   actors.hands      foam hands for a high five
//   actors.confetti   burst(x, y, z, { n, up, out, along, colors })
import * as T from 'three';
import { warm } from '../../load-time/warm.js';
import { createPool } from './pool.js';
import { paint } from './shapes.js';
import { createConfetti } from './confetti.js';
import { coinGeometry } from './coins.js';
import { robotGeometry } from './robots.js';
import { unicornGeometry } from './unicorn.js';
import { droneGeometry } from './drones.js';
import { handGeometry } from './hands.js';

const SIZES = Object.freeze({ boxes: 320, coins: 64, robots: 64, unicorn: 2, drones: 6, cards: 48, hands: 14 });

export function createActors({ scene, shadows = false, rand }) {
  const material = new T.MeshLambertMaterial({ vertexColors: true });
  const pool = (name, geometry) => createPool({ scene, geometry, material, size: SIZES[name], name, shadows });
  const pools = {
    boxes: pool('boxes', paint(new T.BoxGeometry(1, 1, 1), '#ffffff')),
    coins: pool('coins', coinGeometry()),
    robots: pool('robots', robotGeometry()),
    unicorn: pool('unicorn', unicornGeometry()),
    drones: pool('drones', droneGeometry()),
    cards: pool('cards', paint(new T.BoxGeometry(1, 1, 1), '#ffffff')),
    hands: pool('hands', handGeometry()),
  };
  void warm(pools.boxes.mesh);
  const confetti = createConfetti(pools.boxes, { rand });
  return {
    ...pools, confetti, material,
    /** Once a frame, after the events drew. */
    frame(dt) { confetti.frame(dt); for (const p of Object.values(pools)) p.flush(); },
    info: () => Object.fromEntries(Object.entries(pools).map(([k, p]) => [k, p.info()])),
  };
}
