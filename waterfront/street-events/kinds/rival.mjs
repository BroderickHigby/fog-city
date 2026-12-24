// A race out of nowhere: an old surf wagon with two fat rocket pipes on its tail stands in the road ahead and rocks on its springs;
// far down the street a checkered arch with a gold coin on top. You come near, it toots twice, spits fire and shoots off, and
// everybody knows what to do. It keeps a length ahead of you for the first half, whatever you drive; then its pipes cough, and whoever
// keeps their foot down goes by and wins by a nose. First under the arch: it bursts, and gold rains on the road ahead of you.
// Second: the wagon hops for joy, and a few coins rain for you all the same. Nobody fails, nobody counts down.
//
// The wagon is a real car of the traffic (traffic.lend). The traffic steers it, along the lane that is not the player's; its speed is
// set here (paceOf), because a traffic car's own pull is half of the player's. A car in its way it jumps over: it has rockets.
import { about, mount } from '../body.mjs';
import { createArch } from '../actors/arch.mjs';
import { createLoot } from '../loot.mjs';
import { createMeeting } from '../meeting.mjs';
import { cue } from '../sounds.mjs';

export const RIVAL = Object.freeze({
  width: 10.9, slope: 0.07, // the narrowest street (m, curb to curb: a lane for each of the two), the steepest
  far: 390, near: 290, beyond: 105, // the arch stands so far down the road from the wagon, with so much road after it (m)
  bend: 0.3, kink: 0.1, // the course turns at most so much in all, and in any 20 m (rad)
  // THE START: the player is this near (m) or this many seconds away, and moves (m/s)
  startM: 38, startS: 2.4, moving: 4,
  // THE PACE (m/s, m/s2): it never runs slower than its own; the player races from `keen` on; faster than `sure` nobody loses
  own: 20.5, most: 53, pull: 12.5, brake: 9, keen: 20.6, sure: 30, less: 2.6,
  lead: 7, nose: -3.8, goodNose: 2.4, turn: 0.5, late: 0.92, // it leads by so much (m); from half way on it falls back to this
  goodDay: 0.17, // on a good day of its own (this often, never in a first race) it wins by a nose against a player who does not floor it
  // THE PAY (cents) and the rain
  win: 1500, coins: 25, second: 8, rainS: 1.5, rainM: 22, apart: 4.2,
  waitS: 12, // so long after the wagon's finish the player may still come through (s)
  offS: 3.5, // away from the race for so long: it goes on alone (s)
  tail: 4.5,
});
/** The mouths of the two pipes on the wagon (m: right, up, back of its middle), and how far they lean back (rad). */
export const MOUTHS = Object.freeze([Object.freeze([-0.62, 1.95, 2.75]), Object.freeze([0.62, 1.95, 2.75])]), LEAN = 0.72;
const TRAIL = 14, GLOW = Object.freeze({ isColor: true, r: 1.9, g: 1.8, b: 1.6 });

const TOOT = cue('toot-toot', 0.2, [0, 0.19].flatMap((at) => [
  { at, wave: 'sawtooth', hz: 369.99, attack: 0.008, hold: 0.09, release: 0.05, filter: { type: 'lowpass', hz: 2100 } }, { at, wave: 'sawtooth', hz: 466.16, gain: 0.8, attack: 0.008, hold: 0.09, release: 0.05, filter: { type: 'lowpass', hz: 2100 } }]));
const SHRUG = cue('shrug', 0.15, [{ wave: 'sawtooth', hz: 392, glide: [277, 0.34], attack: 0.01, hold: 0.22, release: 0.14, filter: { type: 'lowpass', hz: 1500 } }]);
const FIRE = cue('fire', 0.26, [{ wave: 'noise', hz: 260, attack: 0.03, hold: 0.35, release: 0.7, filter: { type: 'bandpass', hz: 260, to: 1500, q: 0.8 } }, { wave: 'sawtooth', hz: 62, glide: [150, 0.7], gain: 0.7, attack: 0.02, hold: 0.45, release: 0.4, filter: { type: 'lowpass', hz: 700 } }]);
const POP = cue('pop', 0.12, [{ wave: 'noise', hz: 700, attack: 0.002, release: 0.07, filter: { type: 'lowpass', hz: 900 } }, { wave: 'sine', hz: 120, glide: [55, 0.08], attack: 0.002, release: 0.09 }]);
const WIN = cue('win', 0.2, [587.33, 739.99, 880, 1174.66, 1479.98].map((hz, i) => ({ wave: 'triangle', hz, at: i * 0.075, hold: 0.07, release: i === 4 ? 0.8 : 0.16 })));

const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/**
 * The speed the wagon wants (m/s). `way`: how much of the course whoever leads has done (0..1); `gap`: the wagon is so far ahead (m);
 * `speed`: the player's of the last second; `good`: it has one of its good days.
 */
export function paceOf({ way, gap, speed, good = false }, R = RIVAL) {
  const keen = speed >= R.keen, end = good && speed < R.sure ? R.goodNose : R.nose, k = clamp((way - R.turn) / (R.late - R.turn), 0, 1);
  const lead = keen ? R.lead + (end - R.lead) * k * k * (3 - 2 * k) : R.lead;
  return clamp(speed + 1.3 * (lead - gap), keen && k > 0 ? Math.min(R.own, speed - R.less) : R.own, R.most);
}
/** The lines a car can race on, m to the right of the middle: beside the parked cars at most. The first is where the wagon waits. */
export function linesOf(width, oneway) {
  if (width < 13.5) return oneway ? [-1.75, 1.75] : [1.75, -1.75];
  if (oneway) return [3.5, -3.5, 0];
  return width < 17 ? [3.4, -1.75, 1.75] : [5.25, 1.75, -1.75];
}
/** How it leaves the road to clear a car `high` m tall that it closes on at `closing` m/s: { vy (m/s up), when (s before they meet) }. */
export function hopOver(high, closing, long = 4.6) {
  const half = long / Math.max(6, closing), vy = Math.min(9.5, Math.sqrt(2 * 9.81 * (high + 0.35 + 4.9 * half * half)));
  return { vy, when: vy / 9.81 };
}
/** Where the arch can stand for a race that begins at metre `s` of the route (the farthest good place), or null. */
export function archOf({ route, s, width }, { joints = [], blocked = () => false } = {}, R = RIVAL) {
  const head = (m) => route.at(m).heading, from = head(s + 6);
  let clear = s;
  while (clear < s + R.far && Math.abs(angle(head(clear + 20) - head(clear))) < R.kink && Math.abs(angle(head(clear + 20) - from)) < R.bend && route.street(clear + 20).width >= Math.min(width, R.width)) clear += 10;
  for (let m = Math.min(clear, s + R.far); m >= s + R.near; m -= 10) {
    if (m + R.beyond > route.length || joints.some((j) => j.ways > 2 && Math.abs(j.s - m) < 13)) continue;
    const wide = route.street(m).width, foot = wide / 2 + 1.05;
    if ([-foot, foot].some((u) => { const p = route.at(m, u); return blocked(p.x, p.z, 0.7); })) continue;
    return { s: m, width: wide };
  }
  return null;
}
/** Where the side streets of the course come out: a point in the lane of whoever would drive in (the traffic stops short of it). */
export function mouthsOf(on, from, to, into) {
  const out = [];
  for (const j of on.joints) {
    if (j.ways < 3 || j.s < from || j.s > to) continue;
    for (const way of into.get(j.node) ?? []) {
      if (on.used.has(way.edge.id)) continue;
      const [ax, az] = way.points.at(-2), [bx, bz] = way.points.at(-1), l = Math.hypot(bx - ax, bz - az) || 1, dx = (bx - ax) / l, dz = (bz - az) / l;
      const back = Math.min(l * 0.9, on.route.street(j.s).width / 2 + 2), right = way.edge.oneway ? 0 : 1.75;
      out.push({ x: bx - dx * back - dz * right, z: bz - dz * back + dx * right });
    }
  }
  return out;
}

let raced = 0; // (races of this session: the first one is the player's)
export const rival = Object.freeze({
  id: 'rival', size: 'big', family: 'race', weight: 1.1, along: false,
  needs: Object.freeze({ width: RIVAL.width, slopeMost: RIVAL.slope, clear: Object.freeze([10, 10]), room: RIVAL.near + RIVAL.beyond, tall: 2 }),
  start(env, at) {
    const { route, s } = at, on = env.places.ahead(), goal = archOf(at, { joints: on?.route === route ? on.joints : [], blocked: env.blocked });
    if (!goal) return null;
    const lines = linesOf(at.width, at.oneway);
    let line = lines[0], u = line; // (where it races, and the way there)
    const wagon = env.traffic.lend(env.car(), { path: route, s, cruise: 0, lane: () => u, wants: (v) => v.model.id === 'surf-wagon' });
    if (!wagon) return null;
    const arch = createArch(env, { route, s: goal.s, width: goal.width }), loot = createLoot(env, { most: RIVAL.coins }), flames = env.actors.flames.take(2 + TRAIL), pipes = env.actors.pipes.take(1);
    const free = () => { arch?.end(); loot?.end(); flames?.free(); pipes?.free(); env.traffic.scene([]); if (env.traffic.vehicles.includes(wagon)) { wagon.rock = null; env.traffic.giveBack(wagon); } };
    if (!arch || !loot || !flames || !pipes) { free(); return null; }
    { const p = route.at(s, u); wagon.state.x = p.x; wagon.state.z = p.z; wagon.state.y = env.ground(p.x, p.z); }
    const meeting = createMeeting({ sees: () => env.places.sees(env.car(), wagon.state, 2), reach: 14 });
    const rock = { roll: 0, pitch: 0, rollRate: 0, pitchRate: 0 }, pose = { x: 0, y: 0, z: 0, heading: 0, pitch: 0, roll: 0 };
    const trail = Array.from({ length: TRAIL }, () => ({ x: 0, y: 0, z: 0, t: -9 }));
    const good = raced > 0 && env.rand() < RIVAL.goodDay;
    let phase = 'wait', t = 0, since = 0, pace = 0, want = 0, fire = 0, puff = 1, shown = 1, ended = null, there = true, over = false;
    let ps = at.s0, pd = 0, ws = s, gap = s - at.s0, speed = 0, off = 0, first = null, theirs = null, look = 0, stopAt = Infinity, laid = 0, rain = null, passedAt = null;

    const has = () => there && (there = !wagon.taken && !wagon.gone && Math.abs(wagon.state.x) < 5e4 && env.traffic.vehicles.includes(wagon));
    /** Where along the road, and how far off it, the player is; and whether they come this way. */
    function place(car) {
      const p = route.nearest(car.x, car.z);
      ps = p.s; pd = p.d;
      return p.dist < at.width / 2 + 7 && Math.cos(car.heading - route.at(p.s).heading) > 0.3;
    }
    function go() {
      phase = 'race'; since = 0; fire = 1; pace = Math.max(3, wagon.state.speed); laid = 0; raced++;
      env.sound.play(TOOT, wagon.state); env.sound.play(FIRE, wagon.state, { after: 0.3 });
      env.crowd.loud(wagon.state.x, wagon.state.z);
      if (on) env.traffic.scene(mouthsOf(on, s - 20, goal.s + 30, env.traffic.streets.into));
      choose(true);
    }
    /** Its line: one that the player is not on. It keeps the one it has while that is free. */
    function choose(now = false) {
      const near = now || (gap < 24 && gap > -16), taken = (l) => near && Math.abs(l - pd) < 2.7;
      if (!taken(line)) return;
      const other = lines.filter((l) => !taken(l)).sort((a, b) => Math.abs(a - u) - Math.abs(b - u))[0];
      if (other !== undefined) line = other;
    }
    /** People in the road ahead of it: it stops short of them, rockets or not. Cars: it jumps. Looked at a dozen times a second. */
    function watch(c) {
      const sn = Math.sin(c.heading), cs = Math.cos(c.heading);
      stopAt = Infinity;
      for (let d = 6; d < 14 + pace * 1.7; d += 6) for (const p of env.people({ x: c.x + sn * d, z: c.z - cs * d })) {
        const dx = p.x - c.x, dz = p.z - c.z, along = dx * sn - dz * cs;
        if (along > 0 && Math.abs(dx * cs + dz * sn) < 2.4) stopAt = Math.min(stopAt, along);
      }
      if (c.grounded === false) return;
      for (const o of env.traffic.vehicles) {
        if (o === wagon || o.taken || o.gone || !o.active) continue;
        const dx = o.state.x - c.x, dz = o.state.z - c.z, along = dx * sn - dz * cs;
        if (along < 3 || along > 80 || Math.abs(dx * cs + dz * sn) > 1.95) continue;
        const closing = pace - o.state.speed * Math.cos(o.state.heading - c.heading), jump = hopOver(o.model.heightM ?? 1.6, closing, 4.6);
        if (closing > 5 && along / closing < jump.when + 0.04) { c.vy = jump.vy; fire = 1; env.sound.play(FIRE, c); return; }
      }
    }
    function drive(dt, car) {
      const c = wagon.state, here = route.nearest(c.x, c.z);
      ws = here.s; gap = ws - ps;
      if ((look -= dt) <= 0) { look = 0.08; choose(); watch(c); }
      u += clamp(line - u, -4.6 * dt, 4.6 * dt);
      const way = (Math.max(ws, ps) - s) / (goal.s - s);
      if (first === null) want = paceOf({ way, gap, speed, good });
      else want = first === 'wagon' ? 15 : Math.max(9, 17 - since * 2); // (it is over: it rolls out)
      if (stopAt < Infinity) want = Math.min(want, Math.sqrt(2 * 7 * Math.max(0, stopAt - 6)));
      // (the player right in front of it, in its own lane: it does not push)
      if (gap < 0 && gap > -9 - pace * 0.4 && Math.abs(pd - here.d) < 2) want = Math.min(want, Math.max(0, car.speed - 1));
      if (wagon.hitTime > 0.35) wagon.hitTime = 0.35;
      if (wagon.hitTime) pace = c.speed; else { pace += clamp(want - pace, -RIVAL.brake * dt, RIVAL.pull * dt); c.speed = pace; }
      wagon.cruise = Math.max(want, pace) + 1;
      // (two tracks of fire where it left)
      if (laid < TRAIL && (ws - s) > (laid >> 1) * 2.4 + 1) for (const side of [-0.8, 0.8]) {
        const p = trail[laid++], cs = Math.cos(c.heading), sn = Math.sin(c.heading);
        p.x = c.x + cs * side - sn * 1.6; p.z = c.z + sn * side + cs * 1.6; p.y = env.ground(p.x, p.z); p.t = t;
      }
    }
    /** Its springs: it dances while it waits, sits back when it goes, wags its tail after a race it won. */
    function springs(dt) {
      const c = wagon.state, glad = first === 'wagon' && since < 3;
      if (phase === 'wait' || glad) {
        const beat = t * (glad ? 2.6 : 2.05) * Math.PI * 2;
        rock.pitch = 0.055 * Math.sin(beat); rock.roll = 0.075 * Math.sin(beat / 2);
        if (c.grounded !== false && (puff -= dt) <= 0) { puff = glad ? 0.7 : 0.98; c.vy = glad ? 3.2 : 1.5; fire = glad ? 1 : 0.75; if (!glad) env.sound.play(POP, c); }
      } else { const k = Math.min(1, dt * 5), sit = first === null ? clamp((want - pace) * 0.012, -0.05, 0.075) : 0; rock.pitch += (sit - rock.pitch) * k; rock.roll += ((line - u) * -0.035 - rock.roll) * k; }
      wagon.rock = rock;
    }
    function burn(dt) {
      let to = 0;
      if (phase === 'race' && first === null) {
        const way = (Math.max(ws, ps) - s) / (goal.s - s), tired = way > RIVAL.turn && !good && speed >= RIVAL.keen;
        to = since < 1.6 ? 1 : tired ? (Math.sin(t * 17) + Math.sin(t * 7.3) > 0.7 ? 0.55 : 0.12) : 0.62; // (it coughs)
      }
      fire += (to - fire) * Math.min(1, dt * (to > fire ? 20 : phase === 'wait' ? 6 : 3.4));
    }
    /** Gold for whoever came through: it comes down on their line, a little ahead of them, as fast as they drive. */
    function shower(car, dt) {
      if (rain.left > 0 && ps + Math.max(RIVAL.rainM, car.speed * RIVAL.rainS) > rain.s) {
        const half = Math.max(1.6, at.width / 2 - 3.2), k = rain.n - rain.left, d = clamp(pd + 1.7 * Math.sin(k * 0.8), -half, half), p = route.at(rain.s, d);
        loot.drop(p.x, env.ground(p.x, p.z) + 7 + 2 * env.rand(), p.z, { vy: -3, size: 1.1 });
        rain.s += RIVAL.apart; rain.left--;
      }
      loot.step(dt, car);
    }
    function finish(who, car) {
      if (first === null) {
        first = who; since = 0;
        arch.burst(who === 'player' ? car.speed : pace);
        env.actors.confetti.burst(arch.x, arch.high - 2, arch.z, { n: 90, up: 9, out: 9, size: 0.34, along: [Math.sin(at.heading) * 9, -Math.cos(at.heading) * 9] });
        env.crowd.loud(arch.x, arch.z);
        env.traffic.scene([]);
        env.sound.play(who === 'player' ? WIN : TOOT, who === 'player' ? null : wagon.state);
        if (who === 'player') env.pay.add(RIVAL.win); else puff = 0;
      }
      if (who === 'player') { theirs = first === 'player' ? 1 : 2; passedAt = t; }
    }
    const end = (how) => { over = true; ended = t; return how; };

    return {
      tail: RIVAL.tail,
      step(dt, car) {
        t += dt; since += dt;
        const v = Math.abs(car.speed), with_ = place(car);
        speed += (v - speed) * Math.min(1, dt * 1.6);
        arch.step(dt);
        if (has()) {
          if (phase === 'wait') { ws = s; gap = s - ps; } else drive(dt, car);
          springs(dt);
        }
        burn(dt);
        if (rain) shower(car, dt);
        if (over) return null;
        if (phase === 'wait') {
          const how = there ? meeting.step(dt, wagon.state, car) : 'passed';
          if (there && with_ && gap < Math.max(RIVAL.startM, v * RIVAL.startS) && gap > -12 && (v > RIVAL.moving || gap < -2)) { speed = v; go(); return null; }
          if (how) { arch.fold(); return end(how); }
          return null;
        }
        // (who is under the arch first, by the metre of the road)
        if (first === null && there && ws >= goal.s && !(with_ && ps >= goal.s)) finish('wagon', car);
        if (theirs === null && with_ && ps >= goal.s && ps < goal.s + 60) { finish('player', car); rain = { s: goal.s + 9, left: theirs === 1 ? RIVAL.coins : RIVAL.second, n: RIVAL.coins }; rain.n = rain.left; }
        if (theirs !== null) return (!rain.left && !loot.left) || t - passedAt > 9 || (t - passedAt > 4 && !with_) ? end('joined') : null;
        // (turned off, turned round, or stands: the wagon shrugs and goes on alone)
        off = with_ && v > 2 ? 0 : off + dt;
        if (off > RIVAL.offS || (first === 'wagon' && since > RIVAL.waitS)) {
          if (there) env.sound.play(SHRUG, wagon.state);
          arch.fold(); env.traffic.scene([]);
          return end(ps - s > 60 ? 'joined' : meeting.met || meeting.seen > 2 ? 'left' : 'lost');
        }
        return null;
      },
      draw() {
        arch.draw(); loot.draw();
        const c = wagon.state, small = over ? clamp((RIVAL.tail - 0.2 - (t - ended)) / 0.5, 0, 1) : 1;
        if (!there || !small) { if (shown) { shown = 0; pipes.hide(0); for (let i = 0; i < 2 + TRAIL; i++) flames.hide(i); } return; }
        pose.x = c.x; pose.y = c.y; pose.z = c.z; pose.heading = c.heading; pose.pitch = (c.pitch ?? 0) + rock.pitch; pose.roll = (c.roll ?? 0) - rock.roll;
        const body = mount(pose, [0, 0, 0]);
        pipes.put(0, body.x, body.y, body.z, body.q, small);
        for (let i = 0; i < 2; i++) {
          const long = fire * (2.9 + 0.5 * Math.sin(t * 41 + i * 2) + 0.3 * Math.sin(t * 67 + i)) * small;
          if (long < 0.12) { flames.hide(i); continue; }
          const m = mount(pose, MOUTHS[i], about('x', LEAN + Math.min(0.6, pace * 0.014))), w = 1.1 + 0.9 * fire + 0.15 * Math.sin(t * 53 + i);
          flames.put(i, m.x, m.y, m.z, m.q, [w, long, w]); flames.tint(i, GLOW);
        }
        for (let i = 0; i < TRAIL; i++) {
          const p = trail[i], k = (t - p.t) / 1.5;
          if (k > 1 || k < 0) { flames.hide(2 + i); continue; }
          const h = 1.25 * (1 - k) * Math.min(1, k * 9) * (0.85 + 0.2 * Math.sin(t * 37 + i * 2));
          flames.put(2 + i, p.x, p.y, p.z, i, [1.3 * (1 - k * 0.5), h, 1.3 * (1 - k * 0.5)]);
        }
      },
      end() { if (shown < 0) return; shown = -1; there = false; free(); },
      /** (`aim`: where a player who wants to win drives, for the lab) */
      info: () => ({ phase, first, place: theirs, gap: +gap.toFixed(1), way: +((Math.max(ws, ps) - s) / (goal.s - s)).toFixed(2), wagon: +(pace * 2.237).toFixed(0), length: goal.s - s, picked: loot.picked, x: wagon.state.x, z: wagon.state.z, aim: aimOf() }),
    };
    function aimOf() {
      const to = rain ? loot.nearest(env.car()) : null;
      if (to) return { ...to, mph: 45 };
      const clearOf = (l) => { let m = 70; for (const o of env.traffic.vehicles) { if (o.taken || o.gone) continue; const p = route.nearest(o.state.x, o.state.z); if (p.dist < 9 && Math.abs(p.d - l) < 2.1 && p.s > ps - 4) m = Math.min(m, p.s - ps); } return m; };
      const best = lines.map((l) => ({ l, m: clearOf(l) - 4 * Math.abs(l - pd) })).sort((a, b) => b.m - a.m)[0].l, p = route.at(ps + 24, phase === 'wait' ? pd : best);
      return { x: p.x, z: p.z, mph: phase === 'wait' ? undefined : 58 };
    }
  },
});
