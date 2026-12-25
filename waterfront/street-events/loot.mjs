// Gold on the road: the coins an event throws out. They fly, hop twice, then turn a yard over the road; a car that comes near
// pulls them in, each a note higher than the last. What is left fades after a while.
//
//   const loot = createLoot(env, { most: 24 });          null when so many coins are not free
//   loot.drop(x, y, z, { vx, vy, vz, cents, size })      a coin at that height, thrown that way (none: it stands there)
//   loot.step(dt, car)    every tick: how many the car took in it (paid and heard here)
//   loot.draw()           every frame
//   loot.end()            takes them away
//   loot.left, loot.picked
import { gap } from './body.mjs';
import { coin } from './sounds.mjs';

export const LOOT = Object.freeze({
  cents: 100, // a coin (cents)
  reach: 2.6, // so near the car's body, it is pulled in (m): thumbs on glass do not steer to the foot
  pullS: 0.18, // and is there after this long
  over: 0.95, // it turns so high over the road (m)
  gravity: 15, bounce: 0.45, life: 16, fade: 1.2, // m/s2; share of the speed a hop keeps; s on the road; s of going
  runS: 2.6, // the notes climb while the next coin comes within this time (s)
});

export function createLoot(env, { most = 24, reach = LOOT.reach } = {}) {
  const block = env.actors.coins.take(most);
  if (!block) return null;
  const coins = new Array(most).fill(null);
  let picked = 0, note = 0, since = Infinity, t = 0;
  const loot = {
    picked: 0, left: 0,
    drop(x, y, z, { vx = 0, vy = 0, vz = 0, cents = LOOT.cents, size = 1 } = {}) {
      let i = coins.indexOf(null);
      if (i < 0) { // (more than there are: the oldest goes, but none that is on its way into the car)
        i = 0;
        for (let k = 1; k < most; k++) if (coins[i].pull || (!coins[k].pull && coins[k].age > coins[i].age)) i = k;
        if (coins[i].pull) return;
      }
      coins[i] = { x, y, z, vx, vy, vz, cents, size, age: 0, rest: false, pull: 0, a: env.rand() * 6 };
    },
    step(dt, car) {
      let took = 0;
      t += dt; since += dt; loot.left = 0;
      for (let i = 0; i < most; i++) {
        const c = coins[i];
        if (!c) continue;
        c.age += dt;
        if (c.pull) { // (into the car)
          c.pull += dt;
          const k = Math.min(1, dt / Math.max(dt, LOOT.pullS - c.pull + dt));
          c.x += (car.x - c.x) * k; c.y += (car.y + 1 - c.y) * k; c.z += (car.z - c.z) * k;
          if (c.pull < LOOT.pullS) continue;
          note = since < LOOT.runS ? note + 1 : 0; since = 0;
          env.sound.play(coin(note));
          env.pay.add(c.cents);
          coins[i] = null; block.hide(i); picked++; took++;
          continue;
        }
        if (!c.rest) {
          c.vy -= LOOT.gravity * dt;
          c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
          const floor = env.ground(c.x, c.z) + LOOT.over * c.size;
          if (c.y < floor) {
            c.y = floor;
            c.vy = -c.vy * LOOT.bounce; c.vx *= 0.6; c.vz *= 0.6;
            if (c.vy < 1.2) { c.rest = true; c.vx = c.vy = c.vz = 0; }
          }
          if (env.blocked(c.x, c.z, 0.5)) { c.x -= c.vx * dt; c.z -= c.vz * dt; c.vx *= -0.3; c.vz *= -0.3; }
        }
        if (c.age > LOOT.life) { coins[i] = null; block.hide(i); continue; }
        loot.left++;
        if (Math.abs(c.y - car.y) < 4 && c.age > 0.12 && gap(car, c.x, c.z) < reach) c.pull = dt;
      }
      loot.picked = picked;
      return took;
    },
    /** The coin nearest in front of the car, { x, z }, or null: for a driver who wants them all (tests). */
    nearest(car) {
      let best = null, least = Infinity;
      for (const c of coins) {
        if (!c || c.pull) continue;
        const dx = c.x - car.x, dz = c.z - car.z, d = Math.hypot(dx, dz);
        if (dx * Math.sin(car.heading) - dz * Math.cos(car.heading) > 0 && d < least) { least = d; best = c; }
      }
      return best && { x: best.x, z: best.z };
    },
    draw() {
      for (let i = 0; i < most; i++) {
        const c = coins[i];
        if (!c) continue;
        const going = Math.min(1, (LOOT.life - c.age) / LOOT.fade);
        block.put(i, c.x, c.y + (c.rest ? 0.12 * Math.sin(t * 3 + c.a) : 0), c.z, t * 3.4 + c.a, c.size * going * (c.pull ? 0.7 : 1));
      }
    },
    end() { block.free(); coins.fill(null); loot.left = 0; },
  };
  return loot;
}
