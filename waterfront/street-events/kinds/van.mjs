// The money van: a startup that spends its money as fast as it can. A cargo van bursts out of a side street ahead of you and
// flees down your street, a huge gold coin turning on its roof, its back doors flapping, gold pouring out behind it in a line
// that weaves from side to side. Follow the line: each coin a dollar and a note higher. Bump the van and ten coins jump out at
// once. After some twenty seconds it has spent it all: two sad toots, the doors fall shut, the big coin leaves on a golden
// parachute (it comes down on the road before you, it is yours too), and what drives on is an everyday van.
//
// It is a real car of the traffic (traffic.mjs lend): it is struck, gives way and stops for people like every other one. What
// is here is how fast it goes (always catchable), where in the road (round what stands there, away from who comes toward it),
// and what it throws. No bank, no bags, no masks: nobody is robbed, the money was given to them.
import { createMeeting } from '../meeting.mjs';
import { createLoot } from '../loot.mjs';
import { about, inFront, gap as gapTo, mount, times } from '../body.mjs';
import { cue } from '../sounds.mjs';

export const VAN = Object.freeze({
  model: 'cargo-van',
  runUp: 6.2, before: 40, window: 150, // its corner is so many s of the player's road and so many m on, or up to `window` m more
  startS: 4, mouthS: 38, // where it waits in its side street, and how far it is from there to the corner (m)
  slow: 11, fast: 27, crawl: 2, // m/s (25 mph, 60 mph; and when the player is far behind)
  apart: 1.75, apartLeast: 17, apartMost: 48, // the room it likes to keep: s of the player's road, within these m
  far: 60, lost: 150, // further ahead than `far` it waits for the player; further away than `lost` for `lostS`: it is over (m)
  lostS: 3.5, frontS: 5, // s: out of reach; so long with the player in front of it
  off: 32, offS: 5, // the player so far from its street for so long has turned off (m, s)
  swing: 7.4, // the weave: s from one side to the other and back
  rate: 2.6, // it moves across the road no faster than this (m/s)
  purse: 34, every: 0.6, slowly: 1.5, // coins in it; s between two, and while the player is far
  near: 75, starts: 95, // the player so near: it pours; and an everyday van begins its show (m)
  burst: 10, bursts: 4, rest: 1.1, // a bump: coins, how many times, s between two
  reach: 1.7, // a coin so near the player's body is theirs (m): a line to steer for, never a hard one
  most: 40, // coins on the road at once
  last: 500, lastSize: 2.3, roofM: 2.06, // the big coin: cents, and its size on the roof
  chaseS: 30, allS: 60, // it is over at the latest so long after the player has come near, and after it began (s)
  up: 11, sink: 1.7, showM: 28, outS: 0.9, meetS: 2.6, // the parachute: thrown up and sinking so fast (m/s); it opens so far ahead of the player (m, s), who is there so many s later
  dryS: 1.0, wait: 5, // the doors are shut; the big coin stands on the road (s)
  tail: 9,
});

const HORN = { type: 'lowpass', hz: 1800 };
const horn = (hz, at, hold, gain = 1) => [{ wave: 'square', hz, at, attack: 0.012, hold, release: 0.07, gain: 0.5 * gain, filter: HORN }, { wave: 'square', hz: hz * 1.26, at, attack: 0.012, hold, release: 0.07, gain: 0.4 * gain, filter: HORN }];
/** Here I come: two toots and a run of small bells. */
export const TOOT = cue('van-toot', 0.2, [...horn(440, 0, 0.09), ...horn(440, 0.2, 0.2), ...[1174.66, 1479.98, 1760].map((hz, i) => ({ wave: 'sine', hz, at: 0.06 + i * 0.08, release: 0.2, gain: 0.5 }))]);
/** A bump: the money jumps. */
export const JACKPOT = cue('van-jackpot', 0.22, [587.33, 739.99, 880, 1174.66, 1479.98, 1760].map((hz, i) => ({ wave: 'triangle', hz, at: i * 0.045, attack: 0.002, hold: 0.02, release: i === 5 ? 0.5 : 0.14 })));
/** It is all gone. */
export const DRY = cue('van-dry', 0.2, [...horn(330, 0, 0.16), ...horn(262, 0.3, 0.42)]);
/** Where are you? */
const HEY = cue('van-hey', 0.13, horn(440, 0, 0.08));
/** A coin hops out. */
const PLINK = cue('van-plink', 0.05, [{ wave: 'sine', hz: 2349, attack: 0.001, release: 0.07 }, { wave: 'sine', hz: 3520, at: 0.02, gain: 0.5, attack: 0.001, release: 0.05 }]);
/** The golden parachute opens. */
const FLOAT = cue('van-float', 0.16, [1174.66, 1108.73, 987.77, 880, 987.77, 1174.66].map((hz, i) => ({ wave: 'sine', hz, at: 0.45 + i * 0.13, hold: 0.05, release: 0.22 })));
const CLACK = cue('van-clack', 0.16, [{ wave: 'triangle', hz: 180, glide: [90, 0.05], hold: 0.01, release: 0.05 }, { wave: 'triangle', hz: 150, glide: [80, 0.05], at: 0.11, hold: 0.01, release: 0.06 }]);

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** How far to each side of the middle of the road it may go (m): the parked cars and half a van off the road's half. */
export const roomIn = (width) => clamp(width / 2 - 3.4, 0.4, 3);
/** How fast it flees (m/s) from a player `gap` m behind it who goes at `speed`: three quarters of that, all of it with them on its bumper, and it waits for who is far behind. */
export function fleeSpeed(gap, speed) {
  const keep = clamp(speed * VAN.apart, VAN.apartLeast, VAN.apartMost), r = gap / keep;
  const share = r < 0.6 ? 1.02 : r < 1 ? 1.02 - 0.12 * (r - 0.6) / 0.4 : r < 2 ? 0.9 - 0.3 * (r - 1) : 0.6;
  const flee = clamp(speed * share, VAN.slow, VAN.fast);
  return gap < VAN.far ? flee : Math.max(VAN.crawl, flee * Math.max(0, 1 - (gap - VAN.far) / 28));
}
/** How far ahead of a player at `speed` it comes out (m): as far as they catch up on it before it is as fast as they are. */
export const headStart = (speed) => 26 + Math.max(0, speed - 5) ** 2 / 9;
/** The place across the road nearest to `want` that is free of `bands` ([[from, to]]), within `room` of the middle; null: none is. */
export function free(want, bands, room) {
  const ok = (d) => Math.abs(d) <= room + 1e-6 && !bands.some(([a, b]) => d > a + 1e-6 && d < b - 1e-6);
  const w = clamp(want, -room, room);
  if (ok(w)) return w;
  let best = null;
  for (const band of bands) for (const d of band) if (ok(d) && (best === null || Math.abs(d - w) < Math.abs(best - w))) best = d;
  return best;
}

const BACK = 2.31, HINGE = 0.93, DOOR = [0.92, 1.5, 0.06], FOOT = 0.42; // the back of the van: its corner, a door, the sill (m)

export const van = Object.freeze({
  id: 'van', size: 'big', family: 'chase', weight: 1.1, along: false,
  needs: Object.freeze({ width: 8, slopeMost: 0.17, room: 130, tall: 4 }),
  fit: (places) => (places.sideStreet() ? 1.4 : 0.7), // (best where it can come out of a side street)
  start(env, at) {
    const player = env.car(), pace = Math.max(7, Math.abs(player.speed)), first = pace * VAN.runUp + VAN.before;
    const { traffic } = env, out = env.places.sideStreet(first, first + VAN.window);
    let across = 0; // where in the road it wants to be now (m to the right of its middle)
    const lane = () => across;
    const path = out?.route ?? at.route, s0 = out ? VAN.startS : at.s;
    across = path.lane(s0);
    const lend = (light) => traffic.lend(player, { path, s: s0, speed: 6, cruise: 6, lane, wants: (o) => o.model.id === VAN.model && (!light || /^#[d-f]/i.test(o.paint ?? '')) });
    const v = lend(true) ?? lend(false); // (a white one if there is: the gold shows on it)
    if (!v) return null;
    const loot = createLoot(env, { most: VAN.most, reach: VAN.reach }), roof = env.actors.coins.take(1), boxes = env.actors.boxes.take(8), heap = env.actors.heap.take(1);
    let chute = null; // (taken when it is needed: no draw before)
    let plain = path, mine = v.path, done = false, gone = false;
    const meeting = createMeeting({ sees: () => env.places.sees(env.car(), v.state, 4), reach: 16 });
    function end() {
      if (gone) return;
      gone = true;
      loot?.end(); roof?.free(); boxes?.free(); heap?.free(); chute?.free();
      back();
    }
    /** The van goes back to the traffic (at the end, or when its show is over and it drives on). */
    let lent = true;
    function back() {
      if (!lent) return;
      lent = false;
      if (!traffic.vehicles.includes(v)) return; // (a restart made new ones)
      if (v.path === mine) v.path = plain;
      traffic.giveBack(v);
    }
    if (!loot || !roof || !boxes || !heap) { end(); return null; }
    boxes.tint(0, '#2a1604'); boxes.tint(1, '#7a4a08'); boxes.tint(2, '#b9760c');
    const color = v.paint ?? '#e7e9eb';
    for (const i of [3, 4]) boxes.tint(i, color);
    for (const i of [5, 6]) boxes.tint(i, '#26313a');

    let t = 0, phase = out ? 'side' : 'calm', out0 = 0, nearAt = null, dryAt = null, thrown = 0, bursts = 0, picked = 0;
    let next = 0, think = 0, dist = Infinity, lead = 0, aside = 0, wish = 0, seen = pace, phi = 0, awayS = 0, frontS = 0, offS = 0, quiet = 0, hurry = 0, hey = 0, hitWas = 0, open = 0, hold = Infinity, grown = 0, last = null, flight = null, taken = null, how = null, room = 1, bump = 0;
    const bands = [], spot = { x: 0, z: 0 };

    /** Is somebody within `m` of this place? Nothing is thrown at people. */
    const someone = (x, z, m) => { spot.x = x; spot.z = z; return env.people(spot).some((o) => Math.hypot(o.x - x, o.z - z) < o.r + m); };
    /** One coin out of the back: it lands a little behind the van, in the line the van drew. */
    function pour() {
      const c = v.state, s = Math.sin(c.heading), k = Math.cos(c.heading), ahead = lead < -3 ? 1 : -1; // (the player got in front: over the roof to them)
      const x = c.x + s * ahead * 2.6, z = c.z - k * ahead * 2.6, sp = ahead > 0 ? c.speed + 9 : c.speed * 0.5, drift = (env.rand() - 0.5) * 0.7;
      if (someone(x, z, 3)) return;
      loot.drop(x, c.y + 1.25, z, { vx: s * sp + k * drift, vz: -k * sp + s * drift, vy: ahead > 0 ? 7 : 3.2 + env.rand() });
      thrown++;
      env.sound.play(PLINK, c);
      env.actors.confetti.burst(x, c.y + 1.3, z, { n: 7, up: 3.6, out: 1.6, along: [s * c.speed * 0.55, -k * c.speed * 0.55], colors: SPRAY, size: 0.32 });
    }
    /** A bump: a fountain of coins over the roof, coming down on the road ahead of the player. */
    function jump() {
      const c = v.state, s = Math.sin(c.heading), k = Math.cos(c.heading);
      bursts++; quiet = VAN.rest; bump = 1; hurry = 1.6;
      c.speed = Math.min(VAN.fast + 4, Math.max(c.speed, seen + 4));
      thrown = Math.min(VAN.purse, thrown + 3);
      for (let i = 0; i < VAN.burst; i++) {
        const a = (i + 0.5) / VAN.burst * 2 - 1, w = a * 2.6;
        let sp = Math.max(6, c.speed) + 1 + 6 * env.rand();
        if (someone(c.x + s * sp * 1.4 + k * w, c.z - k * sp * 1.4 + s * w, 3)) sp *= 0.3;
        loot.drop(c.x + s * 0.6 + k * a * 0.7, c.y + 2.5, c.z - k * 0.6 + s * a * 0.7, { vx: s * sp + k * w, vz: -k * sp + s * w, vy: 6 + 2.5 * env.rand() });
      }
      env.sound.play(JACKPOT, c);
      env.actors.confetti.burst(c.x, c.y + 2.4, c.z, { n: 34, up: 7, out: 3.5, along: [s * c.speed * 0.8, -k * c.speed * 0.8], colors: NOTES, size: 0.3 });
      env.crowd.loud(c.x, c.z);
    }
    /** How far across the road the van goes now: along its weave, round what stands or comes there. */
    function steer(car) {
      const c = v.state, pos = v.path.nearest(c.x, c.z), me = v.path.nearest(car.x, car.z), street = v.path.street(pos.s + 8), own = plain.lane(pos.s);
      lead = pos.s - me.s; aside = me.dist; // (along its road: how far ahead of the player it is, and how far off it they are)
      room = roomIn(street.width);
      bands.length = 0; hold = Infinity;
      let coming = false, first = Infinity;
      const look = (o, wide) => {
        const f = inFront(c, o.x, o.z);
        if (f.along < 2 || f.along > 75 || Math.abs(f.across) > 9) return;
        const same = Math.cos(o.heading - c.heading), closing = c.speed - o.speed * same;
        if (closing < 0.5 || f.along > 12 + closing * 3.4) return;
        if (same < -0.4) coming = true;
        const d = pos.d + f.across;
        bands.push([d - wide, d + wide]);
        if (same > -0.4) hold = Math.min(hold, f.along);
        if (Math.abs(f.across) < wide) first = Math.min(first, f.along);
      };
      for (const o of traffic.vehicles) if (o !== v && o.active && !o.taken && !o.gone) look(o.state, 2.5);
      if (lead < 0) look(car, 2.7);
      const mid = street.oneway ? 0 : 0.35, weave = clamp(mid + Math.sin(phi) * Math.min(room, 2.3), -room, room);
      const to = phase === 'side' || phase === 'calm' || (out && t - out0 < 0.7) ? own : free(coming ? Math.max(own * 0.7, weave) : weave, bands, room);
      if (to !== null) {
        hold = Infinity;
        // (there is a way past, and road enough to get into it: it takes it, and does not stop behind them as the traffic would)
        if (v.blocker && first > 5.5 + c.speed * Math.abs(to - pos.d) / VAN.rate) v.push = 0.2;
      }
      return to ?? own;
    }
    function begin(c) {
      phase = 'flee'; out0 = t; next = out ? 0.9 : 0.3;
      env.sound.play(TOOT, c);
      env.crowd.loud(c.x, c.z);
    }
    function dry(car) {
      phase = 'dry'; dryAt = t;
      const c = v.state;
      env.sound.play(DRY, c);
      env.sound.play(CLACK, c, { after: 0.55 });
      if (lead < -3 || dist > VAN.far * 1.6) return;
      heap.free();
      chute = env.actors.chute.take(1);
      // (the big one: thrown up and out over the road ahead, where the player sees all of it, and down where they will be)
      const pos = v.path.nearest(c.x, c.z), me = v.path.nearest(car.x, car.z), first = Math.max(pos.s + 4, me.s + seen * VAN.outS + VAN.showM);
      flight = { path: v.path, s: pos.s, d: pos.d, to: clamp(me.d, -room, room), v1: (first - pos.s) / VAN.outS, v2: Math.max(0, seen - VAN.showM / VAN.meetS), vs: 0, x: c.x, y: 0, z: c.z, high: VAN.roofM + 0.55 * VAN.lastSize, vy: VAN.up, t: 0, open: 0 };
      env.sound.play(FLOAT, c);
    }
    /** The big coin in the air: up, the parachute opens, and down; near the car or on the road it is a coin like the others. */
    function float(dt, car) {
      const f = flight;
      f.t += dt;
      f.vy = Math.max(-VAN.sink, f.vy - 20 * dt);
      if (f.vy < 3) f.open = Math.min(1, f.open + dt / 0.25);
      f.vs = f.t < VAN.outS ? f.v1 : f.vs + (f.v2 - f.vs) * Math.min(1, dt * 6);
      f.s = Math.min(f.s + f.vs * dt, f.path.length - 1); f.d += (f.to - f.d) * Math.min(1, dt * 2.5);
      const p = f.path.at(f.s, f.d); // (over the road, round its bends too)
      f.x = p.x; f.z = p.z;
      const under = f.vy < 0 && f.high < 5 && someone(f.x, f.z, 2.4); // (it hangs in the air while somebody is under it)
      if (!under) f.high += f.vy * dt;
      f.y = env.ground(f.x, f.z) + f.high;
      const caught = f.open === 1 && f.y - car.y < 5 && gapTo(car, f.x, f.z) < VAN.reach + 1;
      if (!caught && f.high > 0.95 * VAN.lastSize) return;
      loot.drop(f.x, caught ? car.y + 2 : f.y, f.z, { cents: VAN.last, size: VAN.lastSize });
      env.actors.confetti.burst(f.x, f.y + 1.5, f.z, { n: 26, up: 4, out: 3, along: [car.speed * Math.sin(car.heading) * 0.7, -car.speed * Math.cos(car.heading) * 0.7], colors: NOTES, size: 0.32 });
      if (caught) env.sound.play(JACKPOT);
      last = t; taken = caught ? t : null; spot.x = f.x; spot.z = f.z; flight = null; chute?.free();
    }

    return {
      tail: VAN.tail,
      step(dt, car) {
        if (gone) return null;
        t += dt;
        const took = loot.step(dt, car);
        if (took) picked += took;
        if (done) return null;
        const over = (word) => { done = true; how = picked || bursts ? 'joined' : word; back(); if (phase !== 'dry') { phase = 'dry'; dryAt = t; } return how; };
        const c = v.state;
        if (lent && (!traffic.vehicles.includes(v) || v.taken || v.gone || Math.abs(c.x) > 5e4)) { // (a restart, a race, the player at its wheel: it is not ours any more)
          lent = false;
          if (phase !== 'dry') { phase = 'none'; return over(meeting.seen > 2 ? 'passed' : 'lost'); }
          dryAt = -9; // (only the big coin is left to wait for)
        }
        if (lent && v.path !== mine) { plain = v.path; mine = v.path = { ...plain, lane }; } // (it came to the end of its road and has a new one)
        meeting.step(dt, c, car);
        dist = meeting.distance;
        seen += (Math.abs(car.speed) - seen) * Math.min(1, dt / 1.2);
        phi += dt * 2 * Math.PI / VAN.swing;
        quiet -= dt; hurry -= dt; bump = Math.max(0, bump - dt * 1.6);
        if (lent && (think -= dt) <= 0) { think = 1 / 15; wish = steer(car); }
        across += clamp(wish - across, -VAN.rate * dt, VAN.rate * dt);
        if (nearAt === null && dist < 70 && phase === 'flee') nearAt = t;

        // how fast
        if (phase === 'side') { // (it comes out of its street a little before the player is there)
          const left = VAN.mouthS + VAN.startS - v.s, road = Math.max(0, dist - headStart(seen));
          v.cruise = clamp(left / Math.max(0.8, road / Math.max(5, seen)), 3.5, 12);
          if (left < 3) begin(c);
        } else if (phase === 'calm') { // (an everyday van, until the player is near)
          v.cruise = 6;
          if (dist < Math.max(VAN.starts, seen * 4.5)) begin(c);
        } else if (phase === 'flee') {
          const flee = lead > 0 ? fleeSpeed(dist, seen) : clamp(seen + 4, 8, VAN.fast);
          v.cruise = hurry > 0 ? Math.min(VAN.fast + 3, Math.max(flee, seen * 1.25 + 2)) : t - out0 < 2.5 && out ? Math.max(12, flee) : flee;
        }
        // (no way past those who stand ahead: it stops with room to pull out)
        if (lent && hold < Infinity && phase !== 'side') v.cruise = Math.min(v.cruise, Math.sqrt(Math.max(0, 6.4 * (hold - 11))));
        // a bump: the money jumps, and the van leaps ahead, straight on (nobody shoves it off the road), and does not coast for long
        if (v.hitTime > hitWas + 0.05 && gapTo(car, c.x, c.z) < 4 && phase === 'flee' && quiet <= 0 && bursts < VAN.bursts) jump();
        if (lent && v.hitTime > 0) {
          if (v.hitTime > 0.3) v.hitTime = 0.3;
          c.yawRate *= 0.6; c.lateral *= 0.7;
        }
        hitWas = v.hitTime;

        if (phase === 'flee') {
          if ((next -= dt) <= 0 && thrown < VAN.purse) { next = dist < VAN.near ? VAN.every : VAN.slowly; pour(); }
          if (dist > VAN.far * 1.4 && (hey -= dt) <= 0) { hey = 3.2; env.sound.play(HEY, c); }
          if (thrown >= VAN.purse || (nearAt !== null && t - nearAt > VAN.chaseS) || t > VAN.allS) dry(car);
          awayS = dist > VAN.lost ? awayS + dt : 0;
          offS = aside > VAN.off ? offS + dt : 0;
          frontS = lead < -12 && !offS ? frontS + dt : 0;
          if (awayS > VAN.lostS || offS > VAN.offS) return over(meeting.seen > 2 ? 'left' : 'lost');
          if (frontS > VAN.frontS && dist > 25) return over('passed');
          return null;
        }
        if (phase === 'dry') {
          if (lent) v.cruise = Math.max(9, Math.min(13, c.speed));
          if (t - dryAt > VAN.dryS) back();
          if (flight) { float(dt, car); return null; }
          if (last !== null && taken === null && took && Math.hypot(car.x - spot.x, car.z - spot.z) < 7) { taken = t; env.sound.play(JACKPOT); }
          if (last === null ? t - dryAt > VAN.dryS : taken !== null ? t - taken > 0.7 : t - last > VAN.wait) return over(nearAt === null ? 'left' : 'passed');
          return null;
        }
        return t > VAN.allS ? over('lost') : null;
      },
      draw(dt) {
        if (gone) return;
        loot.draw();
        if (phase === 'none') { hideAll(); return; }
        if (flight) {
          const f = flight, sway = 0.16 * Math.sin(f.t * 3.2) * f.open;
          roof.put(0, f.x, f.y, f.z, f.t * 3, VAN.lastSize);
          if (f.open) chute?.put(0, f.x, f.y + 0.5 * VAN.lastSize, f.z, about('z', sway), [0.35 + 0.95 * f.open, 0.5 + 0.8 * f.open, 0.35 + 0.95 * f.open]);
        } else if (dryAt !== null && (last !== null || t - dryAt > 0.6)) roof.hide(0);
        const c = v.state, shut = dryAt === null ? 0 : clamp((t - dryAt) / 0.6, 0, 1);
        const show = phase === 'calm' ? 0 : 1;
        grown = Math.min(show, grown + dt / 0.45);
        open += ((dryAt === null ? show : 0) - open) * Math.min(1, dt * 7);
        if (!show) { hideAll(); return; }
        if (shut === 1 && t - dryAt > 0.75) { hideAll(); return; }
        const pose = { x: c.x, y: c.y, z: c.z, heading: c.heading, pitch: (c.pitch ?? 0) + (v.rock?.pitch ?? 0), roll: (c.roll ?? 0) - (v.rock?.roll ?? 0) };
        const put = (block, i, place, size) => block.put(i, place.x, place.y, place.z, place.q, size);
        // the doors on their hinges: flung open, and flapping
        for (const k of [0, 1]) {
          const hinge = k ? HINGE : -HINGE, sign = k ? 1 : -1;
          const angle = open * (1.95 + 0.42 * Math.sin(t * 9 + k * 1.7) + 0.35 * bump * Math.sin(t * 30));
          const dx = -sign * Math.cos(angle), dz = Math.sin(angle), q = about('y', sign * angle);
          put(boxes, 3 + k, mount(pose, [hinge + dx * DOOR[0] / 2, FOOT + DOOR[1] / 2, BACK + 0.04 + dz * DOOR[0] / 2], q), DOOR);
          put(boxes, 5 + k, mount(pose, [hinge + dx * DOOR[0] * 0.52, FOOT + DOOR[1] * 0.74, BACK + 0.04 + dz * DOOR[0] * 0.52], q), [0.56, 0.44, 0.085]);
        }
        put(boxes, 0, mount(pose, [0, FOOT + 0.76, BACK + 0.03]), [1.78, 1.52, 0.06]); // the dark inside, its gold floor, the post on the roof
        put(boxes, 1, mount(pose, [0, FOOT + 0.03, BACK + 0.14]), [1.8, 0.07, 0.3]);
        const full = clamp(1 - thrown / VAN.purse, 0, 1);
        if (full > 0.02) put(heap, 0, mount(pose, [0, FOOT + 0.05, BACK - 0.05], null), [1.16, 0.3 + 1.05 * full, 1 + 0.25 * full]); else heap.hide(0);
        if (last === null && !flight) {
          const size = VAN.lastSize * grown * (1 - shut);
          put(boxes, 2, mount(pose, [0, VAN.roofM + 0.1, 0.3]), [0.5, 0.3, 0.3]);
          put(roof, 0, mount(pose, [0, VAN.roofM + 0.12 + 0.55 * VAN.lastSize + 0.06 * Math.sin(t * 5), 0.3], times(about('z', 0.06 * Math.sin(t * 6)), about('y', t * 2.6))), size);
        } else { boxes.hide(2); }
      },
      end,
      info: () => {
        const c = loot.nearest(env.car()), ride = Math.max(9, v.state.speed);
        return { phase, side: Boolean(out), gap: Math.round(dist), lead: Math.round(lead), van: Math.round(v.state.speed * 2.237), across: +across.toFixed(1), room: +room.toFixed(1), thrown, picked, bursts, left: loot.left, how, aim: c ? { x: c.x, z: c.z, mph: (dist > 34 ? ride + 4 : ride) * 2.237 } : null };
      },
    };
    function hideAll() { for (let i = 0; i < 8; i++) boxes.hide(i); heap.hide(0); if (!flight) roof.hide(0); }
  },
});
/** What flutters after it: bank notes, in no country's colors. */
const NOTES = Object.freeze(['#8fe39a', '#c9f2b8', '#5fc77a', '#ffd23e', '#ffb300']);
const SPRAY = Object.freeze(['#ffd23e', '#ffc21f', '#ffe48a', '#ffb300', '#7fdc8f']);
