// A race out of nowhere: an old surf wagon with two fat rocket pipes on its tail stands in the road ahead and rocks on its springs;
// far down the street a checkered arch with a gold coin on top. You come near, it toots twice, spits fire and shoots off, and
// everybody knows what to do. It keeps a length ahead of you for the first half, whatever you drive; then its pipes cough, and whoever
// keeps their foot down goes by and wins by a nose. First under the arch: it bursts, and gold rains on the road ahead of you.
// Second: the wagon hops for joy, and a few coins rain for you all the same. Nobody fails, nobody counts down.
//
// The wagon is a real car of the traffic (traffic.lend): drawn, heard and struck like every other. In the race its speed and its line
// are set here (paceOf, keep): a traffic car's own pull is half of the player's, and its steering swings over 80 mph. A car in its
// way it jumps over: it has rockets.
import { LIFT, about, times, turnOf, turned } from '../body.mjs';
import { createArch } from '../actors/arch.mjs';
import { createLoot } from '../loot.mjs';
import { createMeeting } from '../meeting.mjs';
import { cue } from '../sounds.mjs';

export const RIVAL = Object.freeze({
  width: 10.9, slope: 0.08, // the narrowest street (m, curb to curb: a lane for each of the two), the steepest
  far: 390, near: 270, beyond: 95, // the arch stands so far down the road from the wagon, with so much road after it (m)
  bend: 0.3, kink: 0.1, steep: 0.12, // the course turns at most so much in all, and in any 20 m (rad), and no 20 m of it are steeper
  level: 0.7, // the feet of the arch stand at most so much higher or lower than the road between them (m)
  // THE START: the player is this near (m) or this many seconds away, and moves (m/s)
  startM: 26, startS: 1.9, moving: 4,
  jamM: 90, jamS: 2.5, // (or they stand this near for so long: behind the cars that wait behind it)
  // THE PACE (m/s, m/s2): for the first half it stays just ahead of anybody, down to `least`. Whoever drives `keen` (22 mph) or more
  // races it, and it waits for them by up to `wait`; from a dawdler it runs away in the second half, `away` faster than they are.
  // Faster than `sure` (67 mph) nobody loses.
  own: 17.6, away: 3.5, most: 53, pull: 12.5, brake: 9, keen: 9.8, sure: 30, wait: 9, least: 8, graceS: 5, // (held up for a moment: still a racer)
  lead: 7, nose: -3.8, goodNose: 2.4, turn: 0.46, late: 0.9, // it leads by so much (m); from half way on it falls back to this
  goodDay: 0.07, // on a good day of its own (this often, never in a first race) it wins by a nose against a player who does not floor it
  // THE PAY (cents) and the rain
  win: 1500, coins: 25, place: 200, second: 6, rainS: 1.15, rainM: 9, apart: 4.2,
  sooner: 0.27, // the arch bursts so long before one is under it (s): the camera is behind the car, and it should be seen
  waitS: 22, // so long after the wagon's finish the player may still come through (s)
  offS: 3.5, patient: 0.4, // away from the race for so long: it goes on alone (s)
  tail: 4.5,
});
/** The mouths of the two pipes on the wagon (m: right, up, back of its middle), and how far they lean back (rad). */
export const MOUTHS = Object.freeze([Object.freeze([-0.62, 1.95, 2.75]), Object.freeze([0.62, 1.95, 2.75])]), LEAN = 0.72;
/** The checkered flag on its roof, for whoever sees it from far off: a pole, then five strips of three cells of half a meter (up from the road; w, h: m). */
const FLAG = Object.freeze([{ y: 3.6, w: 0.15, h: 3.5, color: '#ff5a2c' }, ...Array.from({ length: 15 }, (_, i) => ({ y: 3.75 + (i % 3) * 0.5, w: 0.52, h: 0.5, color: (Math.floor(i / 3) + (i % 3)) % 2 ? '#ffffff' : '#14171b' }))]);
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
 * `speed`: the player's of the last second; `keen`: they race it; `good`: it has one of its good days.
 */
export function paceOf({ way, gap, speed, keen = speed >= RIVAL.keen, good = false }, R = RIVAL) {
  const end = good && speed < R.sure ? R.goodNose : R.nose, k = clamp((way - R.turn) / (R.late - R.turn), 0, 1);
  const lead = keen ? R.lead + (end - R.lead) * k * k * (3 - 2 * k) : R.lead;
  return clamp(speed + 1.3 * (lead - gap), keen || way < R.turn ? Math.max(R.least, speed - R.wait) : Math.max(R.own, speed + R.away), R.most);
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
export function archOf({ route, s, width }, { joints = [], blocked = () => false, ground = () => 0 } = {}, R = RIVAL) {
  const head = (m) => route.at(m).heading, from = head(s + 6), high = (m, u = 0) => { const p = route.at(m, u); return ground(p.x, p.z); };
  // (in sight from behind the wagon, over every crest between: nobody races for what they cannot see)
  const eye = Math.max(0, s - 30), seen = (m) => { const a = high(eye) + 3, b = high(m) + 3.5; for (let k = eye + 15; k < m; k += 15) if (high(k) > a + (b - a) * (k - eye) / (m - eye)) return false; return true; };
  let clear = s;
  while (clear < s + R.far && Math.abs(angle(head(clear + 20) - head(clear))) < R.kink && Math.abs(angle(head(clear + 20) - from)) < R.bend && route.street(clear + 20).width >= Math.min(width, R.width) && Math.abs(high(clear + 20) - high(clear)) < 20 * R.steep) clear += 10;
  for (let m = Math.min(clear, s + R.far); m >= s + R.near; m -= 10) {
    if (m + R.beyond > route.length || joints.some((j) => j.ways > 2 && Math.abs(j.s - m) < 13)) continue;
    const wide = route.street(m).width, foot = wide / 2 + 1.05;
    if ([-foot, foot].some((u) => { const p = route.at(m, u); return blocked(p.x, p.z, 0.7) || Math.abs(high(m, u) - high(m)) > R.level; }) || !seen(m)) continue;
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
  needs: Object.freeze({ width: RIVAL.width, slopeMost: RIVAL.slope, clear: Object.freeze([9, 9]), room: RIVAL.near + RIVAL.beyond, tall: 4.5 }),
  /** At home on a wide street, and nowhere on a lane that two cars do not fit in. */
  fit(places) { const on = places.ahead(), wide = on?.route.street(on.s0).width ?? 0; return wide >= 14 ? 1.5 : wide >= RIVAL.width ? 1 : 0.2; },
  start(env, at) {
    const { route, s } = at, on = env.places.ahead(), goal = archOf(at, { joints: on?.route === route ? on.joints : [], blocked: env.blocked, ground: env.ground });
    if (!goal) return null;
    const lines = linesOf(at.width, at.oneway);
    let line = lines[0], u = line; // (where it races, and the way there)
    const wagon = env.traffic.lend(env.car(), { path: route, s, cruise: 0, lane: () => u, wants: (v) => v.model.id === 'surf-wagon' });
    if (!wagon) return null;
    const arch = createArch(env, { route, s: goal.s, width: goal.width }), loot = createLoot(env, { most: RIVAL.coins }), flames = env.actors.flames.take(2 + TRAIL), pipes = env.actors.pipes.take(1), flag = env.actors.boxes.take(FLAG.length);
    const free = () => { arch?.end(); loot?.end(); flames?.free(); pipes?.free(); flag?.free(); env.traffic.scene([]); if (env.traffic.vehicles.includes(wagon)) { wagon.rock = null; env.traffic.giveBack(wagon); } };
    if (!arch || !loot || !flames || !pipes || !flag) { free(); return null; }
    FLAG.forEach((b, i) => flag.tint(i, b.color));
    { const p = route.at(s, u); wagon.state.x = p.x; wagon.state.z = p.z; wagon.state.y = env.ground(p.x, p.z); }
    const meeting = createMeeting({ sees: () => env.places.sees(env.car(), wagon.state, 4.5), reach: 14 });
    const rock = { roll: 0, pitch: 0, rollRate: 0, pitchRate: 0 }, pose = { heading: 0, pitch: 0, roll: 0 };
    const trail = Array.from({ length: TRAIL }, () => ({ x: 0, y: 0, z: 0, t: -9 }));
    const good = raced > 0 && env.rand() < RIVAL.goodDay;
    let phase = 'wait', t = 0, since = 0, pace = 0, want = 0, fire = 0, puff = 1, shown = 1, ended = null, there = true, over = false;
    let ps = at.s0, pd = 0, ws = s, gap = s - at.s0, speed = 0, off = 0, first = null, theirs = null, look = 0, stopAt = Infinity, laid = 0, rain = null, passedAt = null, jam = 0, keen = 0, taken = 0, asked = false;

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
        const closing = pace - o.state.speed * Math.cos(o.state.heading - c.heading), jump = hopOver((o.model.heightM ?? 1.6) + Math.max(0, o.state.y - c.y), closing, 4.6);
        if (closing > 5 && along / closing < jump.when + 0.04) { c.vy = jump.vy; fire = 1; env.sound.play(FIRE, c); return; }
      }
    }
    function drive(dt, car) {
      const c = wagon.state, here = route.nearest(c.x, c.z);
      ws = here.s; gap = ws - ps;
      if ((look -= dt) <= 0) { look = 0.08; choose(); watch(c); }
      const side = clamp((line - u) * 2.6, -4.4, 4.4);
      u += side * dt;
      const way = (Math.max(ws, ps) - s) / (goal.s - s);
      if (!asked && way > 0.3 && keen <= 0 && first === null && c.grounded !== false) { asked = true; c.vy = 2.6; fire = 1; env.sound.play(TOOT, c); } // ("come on!", once)
      if (first === null) want = paceOf({ way, gap, speed, keen: keen > 0, good });
      else want = first === 'wagon' ? 15 : Math.max(9, 17 - since * 2); // (it is over: it rolls out)
      if (stopAt < Infinity) want = Math.min(want, Math.sqrt(2 * 7 * Math.max(0, stopAt - 6)));
      // (the player right in front of it, in its own lane: it does not push)
      if (gap < 0 && gap > -9 - pace * 0.4 && Math.abs(pd - here.d) < 2) want = Math.min(want, Math.max(0, car.speed - 1));
      if (wagon.hitTime > 0.35) wagon.hitTime = 0.35;
      if (wagon.hitTime) pace = c.speed; else { pace += clamp(want - pace, -RIVAL.brake * dt, RIVAL.pull * dt); c.speed = pace; keep(c, here, side, dt); }
      wagon.cruise = Math.max(want, pace) + 1;
      // (two tracks of fire where it left)
      if (laid < TRAIL && (ws - s) > (laid >> 1) * 2.4 + 1) for (const side of [-0.8, 0.8]) {
        const p = trail[laid++], cs = Math.cos(c.heading), sn = Math.sin(c.heading);
        p.x = c.x + cs * side - sn * 1.6; p.z = c.z + sn * side + cs * 1.6; p.y = env.ground(p.x, p.z); p.t = t;
      }
    }
    /** It keeps its line like a tram: whatever the traffic's own steering did in this tick, it is eased back to where it should be. */
    function keep(c, here, side, dt) {
      const road = route.at(here.s).heading, k = Math.min(1, dt * 7), e = clamp(u - here.d, -3, 3) * k;
      c.x += Math.cos(road) * e; c.z += Math.sin(road) * e;
      c.heading += angle(route.at(here.s + 4).heading + Math.atan2(side, Math.max(6, pace)) - c.heading) * Math.min(1, dt * 12);
      c.lateral = 0; c.yawRate = 0;
    }
    /** Its springs: it dances while it waits, sits back when it goes, wags its tail after a race it won. */
    function springs(dt) {
      const c = wagon.state, glad = first === 'wagon' && since < 3;
      if (phase === 'wait' || glad) {
        const beat = t * (glad ? 2.6 : 2.05) * Math.PI * 2;
        rock.pitch = 0.055 * Math.sin(beat); rock.roll = 0.075 * Math.sin(beat / 2);
        if (c.grounded !== false && (puff -= dt) <= 0) { puff = glad ? 0.7 : 0.98; c.vy = glad ? 3.2 : 1.5; fire = glad ? 1 : 0.95; if (!glad) env.sound.play(POP, c); }
      } else { const k = Math.min(1, dt * 5), sit = first === null ? clamp((want - pace) * 0.012, -0.05, 0.075) : 0; rock.pitch += (sit - rock.pitch) * k; rock.roll += ((line - u) * -0.035 - rock.roll) * k; }
      wagon.rock = rock;
    }
    function burn(dt) {
      let to = 0;
      if (phase === 'race' && first === null) {
        const way = (Math.max(ws, ps) - s) / (goal.s - s), tired = way > RIVAL.turn && !good && keen > 0;
        to = since < 1.6 ? 1 : tired ? (Math.sin(t * 17) + Math.sin(t * 7.3) > 0.7 ? 0.55 : 0.12) : 0.62; // (it coughs)
      }
      fire += (to - fire) * Math.min(1, dt * (to > fire ? 20 : phase === 'wait' ? 3.2 : 3.4));
    }
    /** Gold for whoever came through: it comes down on their line, a little ahead of them, as fast as they drive. */
    function shower(car, dt) {
      rain.s ??= Math.max(goal.s + 6, ps + RIVAL.rainM + car.speed * RIVAL.rainS);
      rain.apart ??= Math.min(RIVAL.apart, (route.length - 8 - rain.s) / rain.n);
      if (rain.left > 0 && ps + RIVAL.rainM + car.speed * (RIVAL.rainS + 0.4) > rain.s) {
        const half = Math.max(1.6, at.width / 2 - 3.2), k = rain.n - rain.left, d = clamp(pd + 1.7 * Math.sin(k * 0.8), -half, half), p = route.at(rain.s, d);
        loot.drop(p.x, env.ground(p.x, p.z) + 7 + 2 * env.rand(), p.z, { vy: -3, size: 1.1 });
        rain.s += rain.apart; rain.left--;
      }
      loot.step(dt, car);
    }
    function finish(who, car) {
      if (first === null) {
        first = who; since = 0;
        const v = who === 'player' ? Math.abs(car.speed) : pace, h = route.at(goal.s).heading, p = route.at(goal.s + 5);
        arch.burst(v);
        env.actors.confetti.burst(p.x, arch.high - 4, p.z, { n: 110, up: 7, out: 9, size: 0.36, along: [Math.sin(h) * v * 1.5, -Math.cos(h) * v * 1.5] });
        env.crowd.loud(arch.x, arch.z);
        env.traffic.scene([]);
        env.sound.play(who === 'player' ? WIN : TOOT, who === 'player' ? null : wagon.state);
        if (who === 'wagon') puff = 0;
      }
      if (who === 'player') { theirs = first === 'player' ? 1 : 2; passedAt = t; env.pay.add(theirs === 1 ? RIVAL.win : RIVAL.place); }
    }
    const end = (how) => { over = true; ended = t; return how; };

    return {
      tail: RIVAL.tail,
      step(dt, car) {
        t += dt; since += dt;
        const v = Math.abs(car.speed), with_ = place(car);
        speed += (v - speed) * Math.min(1, dt * 1.6);
        keen = speed >= RIVAL.keen ? RIVAL.graceS : keen - dt;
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
          jam = with_ && v < 5 && gap > 0 && gap < RIVAL.jamM ? jam + dt : 0;
          if (there && with_ && gap > -12 && ((gap < Math.max(RIVAL.startM, v * RIVAL.startS) && (v > RIVAL.moving || gap < -2)) || jam > RIVAL.jamS)) { speed = v; go(); return null; }
          if (how) { arch.fold(); return end(how); }
          return null;
        }
        // (who is under the arch first, by the metre of the road)
        const mine = with_ && ps + Math.min(11, v * RIVAL.sooner) >= goal.s && ps < goal.s + 60;
        if (first === null && there && !mine && ws + Math.min(11, pace * RIVAL.sooner) >= goal.s) finish('wagon', car);
        if (theirs === null && mine) { finish('player', car); const n = theirs === 1 ? RIVAL.coins : RIVAL.second; rain = { s: null, apart: null, left: n, n }; }
        if (theirs !== null) return (taken = rain.left || loot.left ? 0 : taken + dt) > 0.4 || t - passedAt > 14 || (t - passedAt > 4 && !with_) ? end('joined') : null;
        // (turned off, turned round, or stands: the wagon shrugs and goes on alone)
        off = with_ && v > 2 ? 0 : off + (with_ ? RIVAL.patient : 1) * dt; // (at a red light, against a wall: it creeps on and waits a while)
        if (off > RIVAL.offS || (first === 'wagon' && since > RIVAL.waitS)) {
          if (there) env.sound.play(SHRUG, wagon.state);
          arch.fold(); env.traffic.scene([]);
          return end(ps - s > 60 ? 'joined' : meeting.met || meeting.seen > 2 ? 'left' : 'lost');
        }
        return null;
      },
      draw() {
        if (shown < 0) return;
        arch.draw(); loot.draw();
        const c = wagon.state, small = over ? clamp((RIVAL.tail - 0.2 - (t - ended)) / 0.5, 0, 1) : 1;
        if (!there || !small) { if (shown) { shown = 0; pipes.hide(0); for (let i = 0; i < 2 + TRAIL; i++) flames.hide(i); for (let i = 0; i < FLAG.length; i++) flag.hide(i); } return; }
        pose.heading = c.heading; pose.pitch = (c.pitch ?? 0) + rock.pitch; pose.roll = (c.roll ?? 0) - rock.roll;
        const q = turnOf(pose), y0 = c.y + LIFT, hot = times(q, about('x', LEAN + Math.min(0.6, pace * 0.014)));
        pipes.put(0, c.x, y0, c.z, q, small);
        for (let i = 0; i < 2; i++) {
          const long = fire * (2.9 + 0.5 * Math.sin(t * 41 + i * 2) + 0.3 * Math.sin(t * 67 + i)) * small;
          if (long < 0.12) { flames.hide(i); continue; }
          const [x, y, z] = turned(q, MOUTHS[i][0], MOUTHS[i][1], MOUTHS[i][2]), w = 1.1 + 0.9 * fire + 0.15 * Math.sin(t * 53 + i);
          flames.put(i, c.x + x, y0 + y, c.z + z, hot, [w, long, w]); flames.tint(i, GLOW);
        }
        let across = -0.1, back = 0.7, x0 = across, z0 = back, turn = q;
        for (let i = 0; i < FLAG.length; i++) {
          const b = FLAG[i], strip = (i - 1) / 3;
          if (i % 3 === 1) { // (each strip of the cloth hangs on the one before it: it waves, it never comes apart)
            const a = Math.min(0.4, pace * 0.012) + (0.2 + 0.07 * strip) * Math.sin(t * 9 - strip * 0.95), dx = b.w * Math.cos(a), dz = b.w * Math.sin(a);
            x0 = across + dx / 2; z0 = back + dz / 2; across += dx; back += dz; turn = times(q, about('y', -a));
          }
          const [x, y, z] = turned(q, x0 * small, 2 + (b.y - 2) * small, z0);
          flag.put(i, c.x + x, y0 + y, c.z + z, turn, [b.w * small, b.h * small, 0.07]);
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
      info: () => ({ phase, first, place: theirs, gap: +gap.toFixed(1), way: +((Math.max(ws, ps) - s) / (goal.s - s)).toFixed(2), wagon: +(pace * 2.237).toFixed(0), length: goal.s - s, picked: loot.picked, arch: [Math.round(arch.x), Math.round(arch.z)], x: wagon.state.x, z: wagon.state.z, aim: aimOf() }),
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
