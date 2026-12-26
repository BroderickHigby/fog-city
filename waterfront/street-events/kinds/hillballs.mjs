// Giant beach balls on a San Francisco hill: six of them, twice as tall as the car, come bouncing down the street, toward a player who
// drives up, along with one who drives down. Hit one: BOING, up it goes, it bursts in the air ahead of you, and its gold drops onto the road
// where you are about to be. Four of them come down your own line, for two you have to steer. What you miss bounces on and is gone.
// (The ball itself: rolling.mjs. They stay between the curbs, jump over the traffic, and stop short of people.)
import { createMeeting } from '../meeting.mjs';
import { createLoot } from '../loot.mjs';
import { coin, cue, noteAt } from '../sounds.mjs';
import { POP, PUNT, THUD, boing, downBy, follow, hurdle, keepOff, makeBall, moveBall, punt, rails, turnBall, walls } from '../rolling.mjs';

export const HILL = Object.freeze({
  r: Object.freeze([1.55, 1.35, 1.7, 1.45, 1.6, 1.4]), // (m; 9 to 11 ft across: smaller ones are dots at 300 ft on a phone)
  // where each goes across the street, from the car's line (m to its right): four come to whoever just drives on; the two that go
  // wide keep to their own side of the street, and wait to be steered for
  off: Object.freeze([0.4, -1, 0.9, -5.4, -4.6, -0.4]),
  wide: 2,
  apart: 9, // (m along the street, one behind the other)
  cents: 100, gold: 2, all: 500, // a hit; coins that drop out of it, $1 each; all six
  speed: 8.5, share: 0.42, slowest: 3.5, fastest: 17, // down the hill toward the player (m/s); ahead of one who drives down: this share of the car's speed
  soonS: 5, downM: 28, downS: 1.8, // they set off when the player will be there in so long (s); on the way down, when so near (m, or s)
  motor: 7, side: 7, helpM: 45, // m/s2; onto the car's line from so near on (m)
  high: Object.freeze([7, 8.8]), low: 3, lowS: 1.3, // how fast they bounce up (m/s); this low when they meet the car within so long (s)
  flyS: 0.55, // so long after the hit it bursts
  punt: Object.freeze({ ...PUNT, share: 1.05, plus: 8, most: 50, up: 7.2, upShare: 0.05, aim: 0.35, least: 1.5, again: 9 }),
  behindM: 30, life: 60, tail: 3,
});
const ALL = cue('all-six', 0.18, [0, 2, 3, 5].map((n, i) => ({ wave: 'triangle', hz: noteAt(n), at: i * 0.07, hold: 0.05, release: i === 3 ? 0.6 : 0.16 })));
const CONFETTI = Object.freeze(['#ff3b3b', '#ffffff', '#ffc400', '#1f8bff']);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export const hillballs = Object.freeze({
  id: 'hillballs', size: 'small', family: 'smash', weight: 1.4, along: false,
  needs: Object.freeze({ width: 8, slopeLeast: 0.05, clear: null, room: 75, tall: 3 }),
  start(env, at) {
    const n = HILL.r.length, block = env.actors.balls.take(n), spots = block && env.actors.spots.take(n), loot = spots && createLoot(env, { most: n * HILL.gold });
    if (!loot) { spots?.free(); block?.free(); return null; }
    const route = at.route, down = at.slope > 0 ? -1 : 1, mine = follow(route), half = at.width / 2, lane = route.lane(at.s);
    const balls = HILL.r.map((r, i) => {
      const p = route.at(at.s + i * HILL.apart, clamp(lane + HILL.off[i], -half + r, half - r)), y = env.ground(p.x, p.z) + r + 0.2 + (i % 3) * 0.5;
      const b = makeBall({ x: p.x, z: p.z, y, r, on: follow(route), people: [], fly: 0, gone: false, lead: 0 });
      b.spring = HILL.high[0] + (HILL.high[1] - HILL.high[0]) * env.rand();
      b.wx = env.rand() * 2 - 1; b.wz = env.rand() * 2 - 1;
      return b;
    });
    const point = { x: at.x, z: at.z }, me = { x: 0, z: 0, heading: 0 }, meeting = createMeeting({ sees: () => env.places.sees(env.car(), point, 3), reach: 10 });
    let t = 0, off = false, hits = 0, turn = 0, how = null, over = false, last = 0, ended = false, near = null;

    function burst(b, car, way) {
      b.gone = true;
      env.actors.confetti.burst(b.x, b.y, b.z, { n: 18, up: 5, out: 5, along: [b.vx * 0.6, b.vz * 0.6], colors: CONFETTI, size: 0.12 });
      env.sound.play(POP, b, { gain: 0.7 });
      const v = Math.max(0, car.speed);
      for (let k = 0; k < HILL.gold; k++) {
        const T = 0.7 + k * 0.12, to = route.at(clamp(mine.s + way * (v * T + 7 + k * 3.5), 1, route.length - 1), clamp(mine.u + (env.rand() - 0.5) * 3, -half + 1, half - 1));
        loot.drop(b.x, b.y, b.z, { vx: (to.x - b.x) / T * 0.86, vz: (to.z - b.z) / T * 0.86, vy: (env.ground(to.x, to.z) + 1 - b.y + 7.5 * T * T) / T });
      }
    }
    return {
      tail: HILL.tail,
      step(dt, car) {
        t += dt;
        me.x = car.x; me.z = car.z; me.heading = car.heading;
        loot.step(dt, car);
        mine.look(car.x, car.z);
        const way = Math.sin(car.heading) * mine.fx - Math.cos(car.heading) * mine.fz < 0 ? -1 : 1, v = Math.max(0, car.speed);
        turn = (turn + 1) % n; // (one ball a tick looks round for people)
        let least = Infinity, ahead = 0, flying = 0;
        near = null;
        for (let i = 0; i < n; i++) {
          const b = balls[i];
          if (b.gone) continue;
          const on = b.on.look(b.x, b.z), lead = (on.s - mine.s) * way, far = Math.hypot(b.x - car.x, b.z - car.z);
          if (i === turn) b.people = env.people(b);
          if (b.fly) { // (struck: up, and it bursts)
            flying++;
            rails(b, on, half); moveBall(b, dt, env.ground); turnBall(b, dt); // (over the street, not over the sidewalk)
            if (b.people.length) keepOff(b, b.people);
            if ((b.fly -= dt) <= 0) burst(b, car, way);
            continue;
          }
          if (far < least) { least = far; point.x = b.x; point.z = b.z; }
          if (lead < -HILL.behindM || t > HILL.life) { b.gone = true; block.hide(i); spots.hide(i); continue; }
          if (lead > -2) { ahead++; if (!near || lead < near.lead) { near = b; b.lead = lead; } }
          off ||= down * way < 0 ? lead < (v + HILL.speed) * HILL.soonS : lead < Math.max(HILL.downM, v * HILL.downS);

          rails(b, on, half); walls(b, on, env.blocked);
          const vs = (b.vx * on.fx + b.vz * on.fz) * down, vu = b.vz * on.fx - b.vx * on.fz;
          const want = !off ? 0 : down * way < 0 ? HILL.speed : clamp(v * HILL.share, HILL.slowest, HILL.fastest), close = Math.max(1, way * down < 0 ? v + HILL.speed : v - want);
          const help = lead > 0 && off && HILL.off[i] > -HILL.wide ? clamp((HILL.helpM * 1.6 - lead) / HILL.helpM, 0, 1) : 0;
          const wide = half - b.r, to = clamp((lane + HILL.off[i]) * (1 - help) + (mine.u + HILL.off[i]) * help, -wide, wide), most = b.air ? 0.6 : 1;
          const as = clamp((want - vs) * 3, -HILL.motor, HILL.motor) * most * down, au = clamp((to - on.u) * 4 - vu * 3, -HILL.side, HILL.side) * most;
          b.vx += (on.fx * as - on.fz * au) * dt; b.vz += (on.fz * as + on.fx * au) * dt;
          if ((on.s > route.length - 3 && vs * down > 0) || (on.s < 2 && vs * down < 0)) { b.gone = true; block.hide(i); spots.hide(i); continue; } // (the street ends)
          if (hurdle(b, env.traffic.vehicles)) env.sound.play(THUD, b);
          const high = b.spring;
          if (lead > 0 && lead < close * HILL.lowS) b.spring = HILL.low;
          downBy(b, lead > 0 && off ? (lead - 3) / close : 0, 0.6);
          moveBall(b, dt, env.ground); turnBall(b, dt);
          b.spring = high;
          if (b.landed > 2 && far < 40) env.sound.play(THUD, b, { gain: 0.8 });
          if (b.people.length) keepOff(b, b.people);

          const hit = punt(b, car, t, HILL.punt);
          if (!hit) continue;
          b.fly = HILL.flyS; b.spring = 0; last = t;
          b.wx = b.vz * 0.5; b.wz = -b.vx * 0.5; b.wy = (env.rand() - 0.5) * 6;
          env.sound.play(boing(hits)); env.sound.play(coin(hits), null, { gain: 0.5, after: 0.08 });
          env.pay.add(HILL.cents);
          if (++hits === n) { env.pay.add(HILL.all); env.sound.play(ALL, null, { after: 0.3 }); env.crowd.loud(b.x, b.z); }
        }
        if (over) return null;
        how ??= meeting.step(dt, point, car);
        // (all of them hit or gone by, and their gold picked up or left behind)
        if (hits ? !flying && !ahead && (!loot.left || t - last > 5 || !loot.nearest(car)) : how || !ahead) { over = true; return hits ? 'joined' : how ?? (meeting.met ? 'passed' : 'lost'); }
        if (hits && t - last > 9) { over = true; return 'joined'; }
        return null;
      },
      draw() {
        loot.draw();
        const grow = Math.min(1, t / 0.4);
        for (let i = 0; i < n; i++) {
          const b = balls[i];
          if (b.gone) { block.hide(i); spots.hide(i); continue; }
          block.put(i, b.x, b.y, b.z, b.q, b.r * grow);
          const high = b.y - b.r - b.floor;
          spots.put(i, b.x, b.floor + 0.2, b.z, 0, grow * b.r * (0.95 - Math.min(0.55, high * 0.07)));
        }
      },
      end() { if (ended) return; ended = true; loot.end(); spots.free(); block.free(); },
      info: () => ({
        hits, off, down, there: balls.filter((b) => !b.gone).length, gold: loot.left, picked: loot.picked,
        near: near && { lead: +near.lead.toFixed(1), up: +(near.y - near.r - near.floor).toFixed(1) }, aim: near ? { x: near.x, z: near.z } : loot.nearest(me),
      }),
    };
  },
});
