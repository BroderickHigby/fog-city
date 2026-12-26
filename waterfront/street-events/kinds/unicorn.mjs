// The loose unicorn: a parade balloon, ten feet across, has come off its string and bounces on the spot in the middle of the street,
// looking at you. You run into it, BOING, it flies ahead, tumbles, gets up, looks at you again: again! So on down the street, each hit
// a dollar and a note higher, and each one pumps it up a little more, bigger and pinker, until it does what every unicorn that is
// pumped up does sooner or later: it bursts, and gold rains on the road.
//
// The rules of the ball are rolling.mjs; here is what makes it a game for thumbs on glass: ahead of the car it slows down and slides
// onto the car's line, so that the next hit always comes; missed, it hops over the roof and lands ahead; the player who turns
// a corner has it come after them over the houses. Who drives round it twice is left in peace: it floats off into the sky.
import { createMeeting } from '../meeting.mjs';
import { createLoot } from '../loot.mjs';
import { coin, cue, noteAt } from '../sounds.mjs';
import { POP, THUD, boing, downBy, face, follow, hurdle, keepOff, leap, makeBall, moveBall, punt, rails, turnBall, walls } from '../rolling.mjs';

export const UNI = Object.freeze({
  r: 1.5, full: 2.15, // its radius when it is found, and just before it bursts (m)
  cents: 100, // a hit
  hits: 12, seconds: 32, most: 44, // it bursts at this hit, or at the first one so long after the first (s), or so long after it by itself
  gold: [10, 22], // coins in it: 8 and one for each hit, in these bounds
  // AHEAD OF THE CAR: its own little motor (m/s2, along and across the street)
  motor: 12, side: 8, airy: 0.55, // (in the air it has this share of it)
  let: 0.5, idle: 0.3, zone: 28, // it goes at this share of the car's speed when nearer than `zone` (m), and at `idle` further off
  pull: 0.8, helpM: 26, firstM: 45, swing: 1.8, wait: 0.5, // onto the car's line from so near on (the first time from further off); before that it swings so far (m); s of free flight after a hit
  // MISSED: so far behind (m) for so long (s), it hops: in the air (s), lands this far ahead (m, and s of the car's speed), and goes on at this share of it
  missM: 1, missS: 0.3, hopS: 1.25, landM: 10, landS: 0.45, landV: 0.8,
  // round the corner after the player, over the houses: so high (m), in so long (s), from so far (m; higher and longer from further off, at
  // most from farM), and it lands ahead of a car that does so many m/s at least (out of a corner everyone speeds up)
  over: 15, overS: 2.1, overM: 95, farM: 190, outV: 9,
  patience: [2, 3], // hops in a row without a hit, before the first hit and after it: then it lets the player go
  // how fast it goes up: on the spot while nobody is near (13 ft high: it is seen from 300 ft), when the car will be there in so
  // long (s), and while it lets itself be caught (m/s)
  showHop: 9, idleHop: 3.6, nearS: 2, eager: 3.1,
  shyM: 130, aloneS: 14, // the player is so far off, or stands or stays away (over 45 m) for so long: over
  untouchedS: 100, // nobody came near in so long (s): over
  tail: 6,
});
const WHINNY = cue('whinny', 0.15, [1320, 1480, 1240, 1400, 1150, 1290, 1040, 1160, 880, 700].map((f, i) => ({
  wave: 'triangle', hz: f, glide: [f * 0.93, 0.05], at: i * 0.055, gain: 1 - i * 0.06, hold: 0.025, release: 0.05,
})));
const GOLD = cue('gold', 0.2, [0, 2, 3, 5, 7, 8].map((n, i) => ({ wave: 'triangle', hz: noteAt(n), at: 0.05 + i * 0.065, hold: 0.05, release: i === 5 ? 0.7 : 0.16 })));
/** From white to pink: it is about to burst. */
const BLUSH = Object.freeze(['#ffffff', '#ffeef3', '#ffdbe5', '#ffc6d5', '#ffb0c4', '#ff98b1']);
const RAINBOW = Object.freeze(['#ff4f8b', '#ff9a3d', '#ffd93d', '#3ddc84', '#35b6ff', '#9b6bff', '#fff6fb']);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export const unicorn = Object.freeze({
  id: 'unicorn', size: 'big', family: 'push', weight: 1.2, along: false,
  needs: Object.freeze({ width: 8, slopeMost: 0.14, clear: Object.freeze([20, 25]), room: 160, tall: 5 }),
  start(env, at) {
    const block = env.actors.unicorn.take(1), spot = block && env.actors.spots.take(1), loot = spot && createLoot(env, { most: UNI.gold[1] });
    if (!loot) { spot?.free(); block?.free(); return null; }
    let route = at.route, on = follow(route), mine = follow(route), half = route.street(at.s).width / 2, lane = route.lane(at.s);
    const home = route.at(at.s, clamp(lane * 0.9, -half + 1.6, half - 1.6));
    const b = makeBall({ x: home.x, z: home.z, y: env.ground(home.x, home.z) + UNI.r, r: UNI.r, spring: UNI.showHop });
    const point = { x: b.x, z: b.z }, me = { x: 0, z: 0, heading: 0 }, turn = b.q, size = [0, 0, 0];
    face(b, home.heading + Math.PI, 1);
    let t = 0, first = 0, late = 0, hops = 0, loose = false, look = 0, watch = 0, people = [], said = false, lead = 0;
    let popped = 0, left = 0, over = false, jelly = 0, jellyAt = 0, ended = false, pumped = 0, wide = UNI.r, alone = 0;
    // (after a hop it is ahead again, and they meet anew)
    const meet = () => createMeeting({ sees: () => env.places.sees(env.car(), b, 4), reach: 14 });
    let meeting = meet(), seen = 0;

    /** Which way the car goes on this piece of road: 1 on, -1 back. */
    const facing = (car) => (Math.sin(car.heading) * mine.fx - Math.cos(car.heading) * mine.fz < 0 ? -1 : 1);
    /** The street goes on: a new piece of road when this one ends soon, or when the player has turned off it or turned round. */
    function road(way) {
      const gone = mine.off > half + 5, ends = route.length - Math.max(on.s, mine.s);
      if (!gone && way > 0 && ends > 170) return;
      const next = env.places.ahead();
      if (!next || (!gone && way > 0 && next.route.length - next.s0 < ends + 30)) return;
      const its = follow(next.route).look(b.x, b.z);
      if (!gone && way > 0 && its.off > half + 3) return; // (the player is about to turn where the street bends: later)
      route = next.route; on = its; mine = follow(route);
    }
    function wobble(strength) { jelly = Math.min(0.34, strength); jellyAt = t; }
    function hop(car, way) {
      const d = Math.hypot(b.x - car.x, b.z - car.z), far = on.off > half + 4 || d > 30, k = far ? Math.sqrt(Math.max(1, d / UNI.overM)) : 1;
      const T = far ? UNI.overS * k : UNI.hopS, v = Math.max(far ? UNI.outV : 4, car.speed), room = half - 1.2;
      const s = clamp(mine.s + way * (v * T + UNI.landM + v * UNI.landS), 3, route.length - 6), line = far ? way * route.lane(s) : UNI.pull * mine.u + UNI.swing * 0.5 * Math.sin(t * 7); // (in a turn the car has no line yet: the lane)
      const to = route.at(s, clamp(line, -room, room));
      leap(b, to.x, env.ground(to.x, to.z) + b.r, to.z, T, far ? UNI.over * k : 0);
      b.wx = -4 * Math.cos(car.heading); b.wz = -4 * Math.sin(car.heading); // (a somersault)
      late = 0; hops++; loose = false; seen += meeting.seen;
      if (far) said = false; // (it says hello when it comes down)
      if (!first) meeting = meet();
      env.sound.play(WHINNY, b);
    }
    /** It bursts: gold in high bows onto the road ahead, in one long bend that the car can follow. */
    function burst(car, way) {
      popped = t; block.hide(0); spot.hide(0);
      const n = clamp(8 + b.hits, UNI.gold[0], UNI.gold[1]), v = Math.max(0, car.speed), room = half - 1;
      for (let i = 0; i < n; i++) {
        const T = 0.75 + i * 0.045, to = route.at(clamp(mine.s + way * (v * T + 8 + i * 3), 2, route.length - 3), clamp(mine.u + 2 * Math.sin(i * 0.5), -room, room));
        loot.drop(b.x, b.y, b.z, { vx: (to.x - b.x) / T * 0.86, vz: (to.z - b.z) / T * 0.86, vy: (env.ground(to.x, to.z) + 1 - b.y + 7.5 * T * T) / T });
      }
      const along = [Math.sin(car.heading) * v * 0.9, -Math.cos(car.heading) * v * 0.9];
      env.actors.confetti.burst(b.x, b.y, b.z, { n: 110, up: 8, out: 7, along, colors: RAINBOW, size: 0.12 });
      env.sound.play(POP, b); env.sound.play(GOLD);
      env.crowd.loud(b.x, b.z);
    }
    /** Ahead of the car it lets itself be caught: slower than the car, and onto its line. */
    function motor(dt, car, way) {
      const v = Math.max(0, car.speed), from = b.hits ? UNI.helpM : UNI.firstM, near = clamp((from - lead) / (from * 0.5), 0, 1) * UNI.pull, room = half - 1.2;
      const vs = (b.vx * on.fx + b.vz * on.fz) * way, vu = b.vz * on.fx - b.vx * on.fz;
      // (before the first hit it stays where it is; before a car that stands it waits a few steps off)
      const want = !b.hits ? 0 : v < 3 ? (lead < 6 ? 3 : 0) : Math.max(3, v) * (lead < UNI.zone ? UNI.let : UNI.idle);
      const own = b.hits ? UNI.swing * Math.sin(t * 1.3) : way * lane * 0.9, to = clamp(mine.u * near + own * (1 - near), -room, room), most = b.air ? UNI.airy : 1;
      const as = clamp((want - vs) * 3, -UNI.motor, UNI.motor) * most * way, au = clamp((to - on.u) * 5 - vu * 3.2, -UNI.side, UNI.side) * most;
      b.vx += (on.fx * as - on.fz * au) * dt; b.vz += (on.fz * as + on.fx * au) * dt;
    }

    return {
      tail: UNI.tail,
      step(dt, car) {
        t += dt;
        me.x = car.x; me.z = car.z; me.heading = car.heading;
        if (popped) {
          loot.step(dt, car);
          if (over || (t - popped < 1.2) || (loot.left && t - popped < 9 && (t - popped < 3 || loot.nearest(car)))) return null;
          over = true;
          return 'joined';
        }
        if (left) { b.y += (1.5 + (t - left) * 2.4) * dt; b.x += Math.sin(t * 1.7) * 0.8 * dt; return null; }
        on.look(b.x, b.z); mine.look(car.x, car.z);
        let way = facing(car);
        if ((look -= dt) <= 0) { look = 0.25; road(way); on.look(b.x, b.z); mine.look(car.x, car.z); way = facing(car); half = route.street(on.s).width / 2; lane = route.lane(on.s); }
        if ((watch -= dt) <= 0) { watch = 0.1; people = env.people(b); }
        lead = (on.s - mine.s) * way;
        const far = Math.hypot(b.x - car.x, b.z - car.z), fresh = loose && t - b.hitAt < 1.6, leaping = b.free > 0;
        if (!said && lead > 0 && far < Math.max(30, car.speed * 2.6)) { said = true; env.sound.play(WHINNY, b); }

        if (!leaping) {
          rails(b, on, half); walls(b, on, env.blocked);
          // (where the street ends, it turns back)
          const vs = b.vx * on.fx + b.vz * on.fz;
          if ((on.s > route.length - 5 && vs > 0) || (on.s < 4 && vs < 0)) { b.vx -= on.fx * vs * 1.5; b.vz -= on.fz * vs * 1.5; }
          late = !fresh && (lead < UNI.missM || on.off > half + 4) && far < UNI.farM ? late + dt : 0;
          if (late > UNI.missS && hops < UNI.patience[b.hits ? 1 : 0]) hop(car, way);
          else if (!fresh && t - b.hitAt > UNI.wait && lead >= UNI.missM) motor(dt, car, way);
        }
        if (hurdle(b, env.traffic.vehicles)) { wobble(0.2); env.sound.play(THUD, b, { gain: 1.6 }); }
        b.r += (wide - b.r) * Math.min(1, dt * 9);
        b.spring = !b.hits ? (lead > car.speed * UNI.nearS + 12 ? UNI.showHop : UNI.idleHop) : fresh || leaping ? 0 : lead < 14 ? 1.6 : UNI.eager;
        downBy(b, lead > 2 && t - b.hitAt > 0.6 ? (lead - 3.6) / Math.max(1, car.speed - (b.vx * on.fx + b.vz * on.fz) * way) : 0);
        moveBall(b, dt, env.ground);
        if (b.landed) { loose = false; wobble(b.landed * 0.03); if (b.landed > 2.5) env.sound.play(THUD, b); }
        // (down from a hop it goes on down the street, not across it, and does not run far ahead)
        if (leaping && !b.free) { const v = Math.max(8, car.speed) * UNI.landV * way; b.vx = on.fx * v; b.vz = on.fz * v; }
        if (people.length) keepOff(b, people);

        const v = punt(b, car, t);
        if (v) {
          first ||= t; hops = 0; alone = 0; loose = true; wobble(0.12 + v * 0.012);
          pumped = clamp(Math.max(b.hits / UNI.hits, (t - first) / UNI.seconds), 0, 1); wide = UNI.r + (UNI.full - UNI.r) * pumped;
          block.tint(0, BLUSH[Math.floor(clamp(pumped * 2 - 1, 0, 0.99) * BLUSH.length)]);
          b.wx = b.vz * 0.42; b.wz = -b.vx * 0.42; b.wy = (env.rand() - 0.5) * 5; // (head over heels)
          env.sound.play(boing(b.hits - 1)); env.sound.play(coin(b.hits - 1), null, { gain: 0.5, after: 0.08 });
          env.pay.add(UNI.cents);
          env.actors.confetti.burst(b.x, b.y, b.z, { n: 8, up: 4, out: 3, along: [b.vx * 0.5, b.vz * 0.5], colors: RAINBOW, size: 0.13 });
          if (b.hits === 1) env.crowd.loud(b.x, b.z); else if (b.hits % 5 === 0) env.sound.play(WHINNY, b, { after: 0.25 });
          if (b.hits >= UNI.hits || t - first > UNI.seconds) { burst(car, way); return null; }
        } else if (first && t - first > UNI.most && lead > 3 && far < 60) { burst(car, way); return null; }

        // it tumbles after a hit and in a leap; else it gets up and looks at whoever comes
        if (fresh || leaping || t - b.hitAt < 0.7) turnBall(b, dt);
        else face(b, Math.atan2(car.x - b.x, b.z - car.z) + 0.16 * Math.sin(t * 5), Math.min(1, dt * 6));

        point.x = b.x; point.z = b.z;
        const how = b.free > 0 ? null : meeting.step(dt, point, car); // (in the air it goes away from the player by itself)
        if (!first) {
          if (!how && t < UNI.untouchedS) return null;
          left = t;
          return hops ? 'passed' : how ?? (seen + meeting.seen > 2 ? 'left' : 'lost');
        }
        if (far > 45 || Math.abs(car.speed) < 1) alone += dt;
        if (far < UNI.shyM && alone < UNI.aloneS && !(hops >= UNI.patience[1] && late > 2)) return null;
        // (whoever took part gets the gold, if they are there to see it)
        if (lead > 3 && far < 70) { burst(car, way); return null; }
        left = t;
        return 'joined';
      },
      draw() {
        loot.draw();
        if (popped) return;
        // (the skin shakes after a hit; and without one when it is nearly full)
        const s = jelly * Math.exp(-(t - jellyAt) * 5.5) * Math.cos((t - jellyAt) * 25) + (pumped > 0.75 ? 0.025 * Math.sin(t * 47) : 0), k = Math.min(1, t / 0.45);
        const grow = b.r / UNI.r * (k < 1 ? Math.sin(k * Math.PI / 2) * (1 + 0.25 * Math.sin(k * Math.PI)) : 1);
        size[0] = size[2] = grow * (1 + s * 0.55); size[1] = grow * (1 - s);
        block.put(0, b.x, b.y, b.z, turn, size);
        const high = b.y - b.r - b.floor;
        if (left || high > 14) spot.hide(0); else spot.put(0, b.x, b.floor + 0.2, b.z, 0, grow * UNI.r * (0.95 - Math.min(0.55, high * 0.06)));
      },
      end() { if (ended) return; ended = true; loot.end(); spot.free(); block.free(); },
      info: () => ({
        hits: b.hits, hops, r: +b.r.toFixed(2), lead: +lead.toFixed(1), up: +(b.y - b.r - b.floor).toFixed(1), v: +Math.hypot(b.vx, b.vz).toFixed(1), x: b.x, z: b.z,
        popped: Boolean(popped), left: Boolean(left), gold: loot.left, picked: loot.picked, aim: popped ? loot.nearest(me) : lead > 0 ? { x: b.x, z: b.z } : null,
      }),
    };
  },
});
