// The runaway robotaxi itself: how it drives, what a hit does to it, when it has got away. Pure: the street, the player's car and what
// is told come in as functions and plain numbers, so a whole chase can be played and measured without the game.
//
// WHAT THE PLAYER SEES. It tears past from behind and is gone up the street. It is a little slower than a car that is driven well, and
// it waits for nobody who is not: near it, one can ram it; each hit takes a piece of its battery, turns it round once, and off it shoots.
// Close behind it, it swerves. Stand in its way where it cannot get past and it is boxed in: that costs it the most, and it turns round
// and goes back. With an empty battery it rolls to a stop. It never drives at anybody, and everyday cars are only pushed aside.
import { HUNT, drive, makeHunter } from '../missions/chase/hunter.mjs';
import { createWay, turned } from './way.mjs';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const FLEE = Object.freeze({
  /** A full battery lasts so long by driving alone (s). A hit takes this share of it, a hard one more, being boxed in the most. A hit
   *  that comes sooner than so long after the last one (s) takes less, down to this part of its share: whoever keeps its bumper gets
   *  a chase of a minute as well, and whoever needs longer between two hits loses nothing. */
  lastS: 280, hit: 0.08, hardHit: 0.115, boxed: 0.16, quickS: 8, quick: 0.4,
  /** The closing speed that is a hit, and a hard one (m/s); after one the next counts only so much later (s). */
  knockV: 2.4, hardV: 8, safeS: 1.7,
  /** It comes from so far behind (m) at this speed (m/s) and at least so much faster than the player, until it is so far ahead (m);
   *  then it takes it easy for a while (s, m/s): whoever is after it has to get going first. */
  backM: 62, comeV: 31, comeUp: 14, comeM: 22, easyS: 8, easyV: 14,
  /** Its speed with a full battery (m/s: 43 mph), and the share of it that is left with an empty one. With the player near it goes at
   *  this share of theirs, up to `most`; far ahead it is slower, and past `warnM` it strolls: one bad corner is not the end of the chase. */
  cruise: 19, tired: 0.8, share: 0.86, most: 34, nearM: 70, farM: 140, slow: [0.9, 0.74, 0.5],
  /** After a hit it shoots off: so much faster than the player, for so long (s). */
  dashV: 8, dashS: 3.2,
  /** Followed this closely (m) it swerves: a new line every so many seconds, so fast across (m/s). */
  swerveM: 34, swerveS: [1.1, 2.2], swerveV: 3.2,
  /** Somebody in its way, no more than so many seconds ahead: it goes by with so much between (m); where it cannot, it brakes (m/s2),
   *  stops this far off (m), and is boxed in after (s). */
  lookS: 1.6, passM: 3.1, brake: 9, stopM: 5.8, stuckS: 0.7,
  /** It has got away: so far off (m) for so long (s). The player hears of it from here on (m). */
  awayM: 300, awayS: 7, warnM: 165,
});

/** Streets it can take: nothing stands in its lane, and the ground has no step. */
export function createFits({ blocked, ground }) {
  const known = new Map();
  return (exit, lane) => {
    let ok = known.get(exit);
    if (ok !== undefined) return ok;
    ok = true;
    let left = 3, last = null;
    for (let i = 1; i < exit.points.length && ok; i++) {
      const [ax, az] = exit.points[i - 1], [bx, bz] = exit.points[i], l = Math.hypot(bx - ax, bz - az) || 1, ux = (bx - ax) / l, uz = (bz - az) / l;
      for (; left < l && ok; left += 4) {
        const x = ax + ux * left - uz * lane, z = az + uz * left + ux * lane, y = ground(x, z);
        if (blocked(x, z, 1.25) || (last !== null && Math.abs(y - last) > 1.4)) ok = false;
        last = y;
      }
      left -= l;
    }
    known.set(exit, ok);
    return ok;
  };
}

/**
 * streets: traffic.streets; first: the player's street (traffic.wayAt), from: { x, z } the player's place.
 * hands: { ground, blocked(x, z, r), room(x, z) (nothing stands there), slow(h, top) (the most speed that people ahead allow) }
 * tell(event): { type: 'hit' (hard, power, x, z) | 'boxed' | 'warn' | 'empty' | 'away' }
 */
export function createFlight({ streets, first, from, hands, tell = () => {}, rand = Math.random, rules = {}, battery = 1 }) {
  const F = { ...FLEE, ...rules }, options = { rand, fits: createFits(hands) };
  let way = createWay(streets, first, from, { ...options, back: F.backM });
  const start = way.at(0, {}), player = { x: from.x, z: from.z, heading: from.heading ?? 0, speed: 0, vx: 0, vz: 0 };
  const h = makeHunter({ s: 0, x: start.x, z: start.z, heading: start.heading, v: F.comeV, on: true });
  h.y = hands.ground(h.x, h.z);
  let live = false, come = true, easy = F.easyS, dash = 0, safe = 0, hits = 0, boxes = 0, far = F.backM, lost = 0, warned = false, over = null, stuck = 0, whirl = null, lane = 0, swerveIn = 0, time = 0, hitAt = -99, ahead = null;

  const spin = (turns, side, s) => { whirl = { turn: turns * Math.PI * 2 * (side || 1), t: 0, s }; };
  const take = (share) => { battery = Math.max(0, battery - share); };

  /** The player's car and this one touched in this tick: hit { x, z }. */
  function met(hit) {
    const dx = h.x - player.x, dz = h.z - player.z, d = Math.hypot(dx, dz) || 1, ux = dx / d, uz = dz / d;
    const s = Math.sin(h.heading), c = Math.cos(h.heading), along = ux * s - uz * c, side = ux * c + uz * s;
    const closing = (player.vx - h.vx) * ux + (player.vz - h.vz) * uz;
    // (nose to tail neither drives through the other; side by side it is pushed over)
    if (along > 0.5) h.v = Math.max(h.v, Math.min(HUNT.most, player.speed + 1.5)); else if (along < -0.5) h.v = Math.min(h.v, Math.max(0, player.speed - 1));
    h.vd += side * clamp(1 + closing * 0.4, 1, 5);
    if (!live || over || safe > 0 || closing < F.knockV) return;
    const hard = closing >= F.hardV;
    take((hard ? F.hardHit : F.hit) * clamp((time - hitAt) / F.quickS, F.quick, 1)); hitAt = time;
    hits++; safe = F.safeS; dash = F.dashS; easy = 0;
    spin(hard ? 2 : 1, Math.sign(side), hard ? 1.15 : 0.8);
    tell({ type: 'hit', hard, power: closing, x: hit.x ?? (h.x + player.x) / 2, z: hit.z ?? (h.z + player.z) / 2, battery, hits });
  }

  /** It cannot get past: round, and back the way it came. */
  function turnBack() {
    way = createWay(streets, turned(way.streetAt(h.s)), { x: h.x, z: h.z }, options);
    const at = way.nearest(h.x, h.z, 0, 60);
    h.s = at.s; h.d = clamp(at.d, -9, 9); h.v = 2; h.vd = 0; way.go(h.s);
    dash = F.dashS; safe = F.safeS; lane = 0; stuck = 0;
  }

  const want = { speed: 0, gap: 0, d: 0, vd: 2.6, catchUp: 0, most: HUNT.most }, spot = { x: 0, z: 0, heading: 0 };
  /** Nothing stands so far on at that place across the road. */
  function room(on, d) { way.at(h.s + on, spot); const x = spot.x + Math.cos(spot.heading) * d, z = spot.z + Math.sin(spot.heading) * d; return !hands.blocked(x, z, 1.15) && hands.room(x, z); }
  function wish(dt) {
    const tired = F.tired + (1 - F.tired) * battery, p = way.nearest(player.x, player.z, h.s - 40, h.s + 46);
    ahead = p && p.dist < 9 ? p.s - h.s : null; // (m ahead of it, minus: behind it)
    let v = F.cruise * tired;
    if (over === 'empty') v = 0;
    else if (come) { v = Math.max(F.comeV, player.speed + F.comeUp); if (ahead !== null && ahead < -F.comeM) come = false; }
    else if (dash > 0) v = Math.max(v, player.speed) + F.dashV;
    else if (easy > 0) v = Math.max(F.easyV, Math.min(v, player.speed * F.share));
    else if (far < F.nearM) v = Math.max(v, Math.min(F.most, player.speed * F.share)); else v *= F.slow[far < F.farM ? 0 : far < F.warnM ? 1 : 2];
    want.speed = v; want.gap = way.car() - h.s; want.most = Math.min(HUNT.most, hands.slow?.(h, HUNT.most) ?? HUNT.most);
    want.d = 0; want.vd = 2.6;
    // close behind it: it swerves over the width that the street has
    if (live && !over && ahead !== null && ahead < 0 && far < F.swerveM) {
      if ((swerveIn -= dt) <= 0) {
        const r = way.room(h.s + 12), to = r.left + (r.right - r.left) * rand();
        swerveIn = F.swerveS[0] + (F.swerveS[1] - F.swerveS[0]) * rand();
        lane = room(12, to) && room(22, to) ? to : 0;
      }
      want.d = lane; want.vd = F.swerveV;
    }
    // the player in its way: past them, on the side that has the room
    const mine = player.vx * Math.sin(h.heading) - player.vz * Math.cos(h.heading);
    if (ahead !== null && ahead > 1 && ahead < Math.max(11, h.v * F.lookS) && mine < h.v + 0.5 && !over) {
      const r = way.room(h.s + ahead);
      let to = null;
      for (const d of [p.d - F.passM, p.d + F.passM]) if (d >= r.left - 0.5 && d <= r.right + 0.5 && room(ahead, d) && (to === null || Math.abs(d - h.d) < Math.abs(to - h.d))) to = d;
      if (to !== null) { want.d = to; want.vd = 5; }
      if (Math.abs(p.d - h.d) < 2.2) want.most = Math.min(want.most, Math.max(to === null ? 0 : 3.5, Math.max(0, mine) + Math.sqrt(2 * F.brake * Math.max(0, ahead - F.stopM))));
    }
    return want;
  }

  return {
    h,
    /** The player's car, each tick: { x, z, heading, speed, lateral }. */
    see(c) { const s = Math.sin(c.heading), co = Math.cos(c.heading), l = c.lateral ?? 0; player.x = c.x; player.z = c.z; player.heading = c.heading; player.speed = c.speed; player.vx = s * c.speed + co * l; player.vz = -co * c.speed + s * l; },
    /** The mission runs: hits count, and it can get away. */
    go() { live = true; },
    /** A tick of it. */
    tick(hit, dt) {
      time += dt;
      dash = Math.max(0, dash - dt); safe = Math.max(0, safe - dt);
      if (live) easy = Math.max(0, easy - dt);
      if (whirl && (whirl.t += dt) >= whirl.s) whirl = null;
      if (hit) met(hit);
      drive(h, wish(dt), way, hands, dt);
      way.go(h.s);
      far = Math.hypot(h.x - player.x, h.z - player.z);
      if (!live || over) return;
      take(dt / F.lastS);
      stuck = ahead !== null && ahead > 1 && ahead < 10 && h.v < 2 ? stuck + dt : Math.max(0, stuck - dt * 2);
      if (stuck >= F.stuckS && safe <= 0) { take(F.boxed); boxes++; hits++; turnBack(); tell({ type: 'boxed', battery, hits }); }
      if (battery <= 0) { over = 'empty'; h.on = false; spin(2, 1, 1.5); tell({ type: 'empty' }); return; }
      lost = far > F.awayM ? lost + dt : Math.max(0, lost - dt * 2);
      if (far > F.warnM && !warned) { warned = true; tell({ type: 'warn' }); } else if (far < F.warnM * 0.7) warned = false;
      if (lost >= F.awayS) { over = 'away'; tell({ type: 'away' }); }
    },
    /** Which way it points on the screen: a hit turns it round once. */
    heading() { if (!whirl) return h.heading; const k = whirl.t / whirl.s; return h.heading + whirl.turn * (1 - (1 - k) ** 2); },
    whirls: () => whirl !== null,
    battery: () => battery, hits: () => hits, boxes: () => boxes, far: () => far, over: () => over,
    /** How near it is to having got away, 0 to 1. */
    losing: () => clamp(lost / F.awayS, 0, 1),
    dashing: () => dash > 0, coming: () => come, ahead: () => ahead, way: () => way, time: () => time, live: () => live,
  };
}
