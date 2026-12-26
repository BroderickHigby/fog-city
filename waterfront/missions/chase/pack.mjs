// The pack that hunts the player: which car does what, when the next one comes, when one is out. Pure: the street, the borrowed cars
// and the screen come in as functions (index.js), so a chase can be played and measured without the game.
//
// WHAT THE PLAYER SEES. Two cars come round the corner behind them. One at a time they come up to the bumper, draw level where there is
// room, lean on the horn and ram; where cars are parked on both sides they ram from behind. Then they drop back and the next one has its turn. A car is out when it was hit hard (twice, or once at speed), when it came down badly behind
// a jump of the player's, or when it has not seen the player for five seconds. For one that is out the next comes, until all are.
// They never come out of nothing: a car starts behind the camera or behind a corner, far enough away.
import { HUNT, drive, loose, makeHunter, resume, slide } from './hunter.mjs';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const PACK = Object.freeze({
  /** How many hunt at once, at first and later (s from the start), and how many there are in all. */
  total: 4, together: [[0, 2], [40, 3]],
  /** A new one starts this far behind (m), this much faster than the player and at least so fast (m/s), so long after the last one
   *  was out (s). */
  startMin: 45, startMax: 230, startUp: 6, startV: 8, nextS: 5,
  /** A hunt that waits for its "GO!" (`held`): the first ones come on up the street, no nearer than this (m), until go(). */
  held: false, holdM: 24,
  /** The first of them comes alongside once the player is this fast (m/s: 25 mph), or after so long (s). */
  readyV: 11, patienceS: 5,
  /** Its turn: it waits at the player's bumper (tailM, center to center) for room beside. Then level with the player: so far to the side
   *  (m), between parked cars closer (nearM: a hand between the two), a little ahead so that it is seen. No room for so long (tailS): it
   *  rams from behind. */
  tailM: 6, sideM: 3.5, nearM: 2.5, leadM: 1.4, tailS: 1,
  /** The horn; the ram; how often a turn (from behind once); the longest turn; the rest after it. One that ended before its horn (a
   *  wall) was none: the next try comes `againS` later. */
  hornS: 0.5, ramS: 0.75, ramV: 3.6, backS: 0.9, rams: 2, turnS: 9, restS: [1.4, 2.6], firstS: 0.4, againS: 0.3,
  /** The others: so far behind the player (m), one behind the other. A player slower than `boxV` (m/s) is boxed in: one at the tail, one
   *  beside. */
  gapM: 11, rowM: 8.5, boxV: 6, boxM: 8.6,
  /** So far behind the player (m, center to center) a car is out of the picture, under the camera (chase.js HIGH). From one side to the
   *  other, and in behind the player, it goes there: nearer it drove between the camera and the player's car and filled the picture. */
  viewM: 9.4, flankM: 3.2,
  /** The player steers into one at least this fast (m/s across the street): the player's knock. How hard a knock has to be to count,
   *  a hard one, and how many of them put a car out. */
  steer: 1.5, knock: 2.4, hard: 6, hits: 2,
  /** Seen: so near (m) with nothing between. Out of sight for so long (s): that one has lost you. */
  sightM: 120, blindS: 5,
  /** Caught: one so near (m) while the player's car is slower than this (m/s), for so long (s). With `grab` that is not the end: it
   *  tells of a 'grab' each time, and the mission says what it costs. */
  catchM: 9, slow: 2.6, catchS: 4, grab: false,
  /** A jump of the player's of at least so long (s) in the air is a trap for the nearest car behind within this (m). */
  jumpS: 0.4, trapM: 75,
  /** In a street narrower than this they crawl (m/s): too wide for an alley. */
  alleyV: 8.5,
});

/**
 * hands: { ground(x, z), blocked(x, z, r), hides(ax, az, bx, bz), clear(x, z) (nobody within 1.5 m), slow(h) (the most speed that the
 *          people ahead of it allow), room(x, z) (nothing stands there), unseen(x, z) (the player cannot see that place),
 *          street(x, z, heading) (the street's heading there, or null),
 *          take(pose, hunter) -> a borrowed car or null, leave(hunter, how) }
 * tell(event): { type: 'start' | 'horn' | 'ram' | 'knock' | 'shove' | 'out' | 'lost' | 'crash' | 'jump' | 'grab' | 'free' | 'caught', hunter, ... }
 */
export function createPack({ track, hands, tell = () => {}, rand = Math.random, rules = {} }) {
  const P = { ...PACK, ...rules }, list = []; // (all that have come so far)
  let t = 0, wait = 0, held = P.held, turn = null, rest = P.firstS, begun = false, last = null, caught = 0, over = null, look = 0, narrow = false, flying = 0, jump = null, longest = 0, box = 0;
  const player = { x: 0, z: 0, vx: 0, vz: 0, speed: 0, heading: 0, grounded: true };
  const active = () => list.filter((h) => h.on);
  const left = () => P.total - list.filter((h) => !h.on).length;

  // ---------------------------------------------------------------- one more car
  const startSpeed = () => clamp(Math.max(player.speed + P.startUp, P.startV), 8, HUNT.most);
  function come() {
    const car = track.car();
    for (let s = car - P.startMin; s > Math.max(track.from(), car - P.startMax); s -= 6) {
      const p = track.at(s);
      if (!hands.unseen(p.x, p.z) || hands.blocked(p.x, p.z, 1.3) || active().some((h) => Math.abs(h.s - s) < 9)) continue;
      const h = makeHunter({ s, x: p.x, z: p.z, heading: p.heading, y: hands.ground(p.x, p.z), v: startSpeed(), n: list.length, on: true, blind: 0, seen: false, sight: 0, slot: 0, lane: 0 });
      const v = hands.take(h, h);
      if (!v) return false;
      h.v0 = v; list.push(h);
      tell({ type: 'start', hunter: h });
      return true;
    }
    return false;
  }
  function out(h, how) {
    if (!h.on) return;
    h.on = false; h.how = how; wait = P.nextS;
    if (turn?.h === h) turn = null;
    tell({ type: how === 'lost' ? 'lost' : 'out', hunter: h, how, left: left() });
  }

  // ---------------------------------------------------------------- whose turn it is
  const spot = { x: 0, z: 0, heading: 0 };
  /** How far to that side of the player (-1 left, 1 right) a car has room, here and for the next 14 m: sideM, less between parked cars, or 0. */
  function room(side) {
    const car = track.car();
    let far = P.sideM;
    for (const ahead of [-3, 3, 9, 15]) {
      track.at(car + ahead, spot);
      const c = Math.cos(spot.heading) * side, s = Math.sin(spot.heading) * side;
      while (hands.blocked(spot.x + c * far, spot.z + s * far, 1.1) || !hands.room(spot.x + c * far, spot.z + s * far)) if ((far -= 0.5) < P.nearM) return 0;
    }
    return far;
  }
  const phase = (name) => { turn.phase = name; turn.t = 0; };
  function turns(dt) {
    if (!turn) {
      if ((rest -= dt) > 0 || narrow || player.speed < 5 || (!begun && player.speed < P.readyV && t < P.patienceS)) return;
      const near = active().filter((h) => h.mode === 'drive' && track.car() - h.s < 40).sort((a, b) => (a === last) - (b === last) || b.s - a.s)[0];
      if (!near) return;
      // (side: -1 left, 1 right, 0 behind; far: how far beside, 0 as long as it is at the bumper; tail: how long it has been there)
      turn = { h: near, side: near.d > 0.4 ? 1 : -1, far: 0, phase: 'close', t: 0, all: 0, rams: 0, look: 0, tail: 0 };
      last = near; begun = true;
      return;
    }
    const { h } = turn, gap = track.car() - h.s;
    turn.t += dt; turn.all += dt;
    const done = () => { rest = turn.phase === 'close' ? P.againS : P.restS[0] + (P.restS[1] - P.restS[0]) * rand(); turn = null; };
    if (!h.on || h.mode !== 'drive' || narrow || player.speed < 4) { done(); return; }
    if ((turn.look -= dt) <= 0) {
      turn.look = 0.1;
      // (at the bumper: the side with more room, once there is some. Beside: a parked car ahead sends it back there, and until it is
      // there only its own side counts; a turn that has honked is over)
      if (turn.phase === 'close' && !turn.far) {
        const here = room(turn.side), there = here === P.sideM || gap < P.tailM - 1 ? 0 : room(-turn.side);
        if (there > here) turn.side = -turn.side;
        if (gap < P.tailM + 5) turn.far = Math.max(here, there);
      } else if (turn.side && !(turn.far = room(turn.side)) && turn.phase !== 'close') { done(); return; }
    }
    if (turn.phase === 'close') {
      const honk = () => { phase('horn'); tell({ type: 'horn', hunter: h, side: turn.side }); };
      if (turn.far) { if (gap < 2.4 && Math.abs(h.d - turn.side * turn.far) < 0.5) honk(); }
      else if (gap > P.tailM - 1.5 && gap < P.tailM + 1.5 && (turn.tail += dt) > P.tailS) { turn.side = 0; honk(); }
      if (turn.phase === 'close' && turn.all > P.turnS) done();
    } else if (turn.phase === 'horn') { if (turn.t >= P.hornS) phase('ram'); }
    else if (turn.phase === 'ram') { if (turn.t >= P.ramS || turn.met) { turn.met = false; turn.rams++; phase('back'); } }
    else if (turn.t >= P.backS) { if (turn.rams >= (turn.side ? P.rams : 1)) done(); else phase('horn'); }
  }
  const want = { speed: 0, gap: 0, d: 0, vd: 2.6, catchUp: HUNT.catchUp, up: HUNT.up, most: HUNT.most };
  /** Its place in the row, from where it is now: once past the player's flank it drops back on its side, and only then in behind. (Still
   *  beside, it leans in at once: else it keeps away from the player who steers into it.) */
  const row = (h, gap, d) => (gap > P.flankM && gap < P.viewM && Math.abs(h.d) > 1.3 ? Math.sign(h.d) * Math.max(Math.abs(h.d), P.nearM + 0.4) : d);
  function wish(h) {
    const gap = track.car() - h.s;
    want.speed = player.speed; want.vd = 2.6; want.catchUp = HUNT.catchUp; want.up = HUNT.up; want.most = Math.min(HUNT.most, hands.slow(h));
    if (over || !h.on) {
      // (it hunts no more: slowly on to the next street, where it is an everyday car again, and never up to the player)
      want.gap = gap; want.speed = want.gap < 14 ? 0 : Math.min(h.v, 6); want.d = h.d;
    } else if (held) {
      want.gap = gap;
      want.speed = want.gap > P.holdM + h.slot * P.rowM ? startSpeed() : player.speed;
      want.d = h.slot % 2 ? 1.7 : -1.7;
    } else if (turn?.h === h) {
      want.catchUp = 13; want.up = HUNT.upBeside; want.vd = turn.phase === 'ram' ? P.ramV : 4;
      if (turn.side && turn.far) {
        // (first out from behind, then forward: it does not climb over the player's trunk)
        want.gap = turn.phase === 'close' && gap > 4 && h.d * turn.side < 1.95 ? clamp(gap, P.tailM - 0.4, P.viewM) : -P.leadM;
        want.d = turn.side * (turn.phase === 'ram' ? 0.6 : turn.phase === 'back' && turn.far === P.sideM ? turn.far + 0.4 : turn.far);
      } else {
        // (at the bumper, a little to the side that it looks past; the ram from there goes straight on. One that has to go back there
        // passes the player's flank first)
        want.gap = turn.phase === 'ram' ? 2.5 : turn.phase === 'back' ? P.tailM + 2 : P.tailM;
        want.d = turn.side * (gap < 4.6 ? 2.1 : 0.8);
      }
    } else if (player.speed < P.boxV && !held) {
      // (the player stands, or nearly: one right behind, the next one beside, the third behind them)
      const beside = h.slot === 1 && box;
      want.gap = !beside ? P.boxM + (h.slot > 1 || (h.slot === 1 && !box) ? P.rowM : 0) : gap > 4 && Math.abs(h.d - box) > 1.2 ? Math.min(gap, P.viewM) : 0.6;
      want.d = beside ? box : row(h, gap, 0);
    } else {
      want.gap = P.gapM + h.slot * P.rowM;
      want.d = row(h, gap, h.slot % 2 ? 0.9 : -0.9);
    }
    if (h.narrow) want.most = Math.min(want.most, P.alleyV);
    return want;
  }

  // ---------------------------------------------------------------- hits
  /** The player's car and this one touched in this tick (`hit`: traffic contact; { speed } the closing speed, { x, z } where). */
  function met(h, hit) {
    if (h.mode !== 'drive' || h.t < 0.4 && h.hits) return;
    const dx = h.x - player.x, dz = h.z - player.z, d = Math.hypot(dx, dz) || 1, ux = dx / d, uz = dz / d;
    // Whose doing is it? Across the street the one that steers into the other, along it the one that comes from behind. (By the
    // street's own direction: the way the player goes turns with the player, and a car that comes across turns too.)
    const way = hands.street?.(player.x, player.z, player.heading) ?? track.at(track.car() - Math.max(6, player.speed * 0.6), spot).heading;
    const ws = Math.sin(way), wc = Math.cos(way), across = ux * wc + uz * ws, ahead = ux * ws - uz * wc;
    const closing = ((player.vx - h.vx) * ws - (player.vz - h.vz) * wc) * ahead;
    const mine = Math.max(0, (player.vx * wc + player.vz * ws) * across) + (ahead > 0.75 ? Math.max(0, closing) : 0);
    const its = Math.max(0, -(h.vx * wc + h.vz * ws) * across) + (ahead < -0.75 ? Math.max(0, closing) : 0);
    const power = mine + its * 0.5;
    if (turn?.h === h) turn.met = true;
    if (mine < P.steer || power < P.knock) {
      // (it rammed, or they only rubbed: it bounces off)
      h.vd = -Math.sign(h.vd || -1) * 1.6;
      // (nose to tail neither drives through the other)
      if (ahead < -0.6) h.v = Math.min(h.v, player.speed * 0.9); else if (ahead > 0.6) h.v = Math.max(h.v, Math.min(HUNT.most, player.speed + 1));
      if (its > 1.2 && turn?.h === h && turn.phase === 'ram') tell({ type: 'ram', hunter: h, speed: hit.speed ?? 0, x: hit.x, z: hit.z });
      return;
    }
    const hard = power >= P.hard;
    h.hits += hard ? 2 : 1;
    const gone = h.hits >= P.hits;
    // (where it was struck decides how it turns: behind its middle the tail goes)
    const s = Math.sin(h.heading), c = Math.cos(h.heading), at = (hit.x - h.x) * s - (hit.z - h.z) * c, side = Math.sign((ux * c + uz * s) || 1), sense = (at > 0.4 ? 1 : -1) * side;
    const push = 3.2 + power * 0.55, over = gone && power > 4 ? side * 5.2 : 0;
    if (turn?.h === h) { turn = null; rest = P.restS[1]; }
    loose(h, { vx: h.vx * 0.82 + ux * push, vz: h.vz * 0.82 + uz * push, spin: sense * (1.8 + 0.22 * power), over, hop: over ? 2.9 : 0 });
    h.gone = gone;
    tell({ type: 'knock', hunter: h, power, hard, x: hit.x, z: hit.z, gone });
    if (gone) out(h, 'knock');
  }

  /** One that slides about or is out, and the player runs into it: it flies off, to the side it is on. */
  function shoved(h) {
    const dx = h.x - player.x, dz = h.z - player.z, d = Math.hypot(dx, dz) || 1, ux = dx / d, uz = dz / d;
    const closing = (player.vx - h.vx) * ux + (player.vz - h.vz) * uz;
    if (closing < 1.5) return;
    const c = Math.cos(player.heading), s = Math.sin(player.heading), side = Math.sign(dx * c + dz * s) || 1, push = Math.min(15, 1.5 + closing * 0.8), hard = closing > 10;
    loose(h, { vx: player.vx * 0.3 + ux * push + c * side * push * 0.7, vz: player.vz * 0.3 + uz * push + s * side * push * 0.7, spin: side * (1.4 + closing * 0.16), over: hard ? side * 5 : 0, hop: hard ? 2.6 : 0 });
    tell({ type: 'shove', hunter: h, power: closing, x: h.x - ux, z: h.z - uz });
  }

  // ---------------------------------------------------------------- a tick of one car
  function tick(h, hit, dt) {
    if (hit) { if (h.mode === 'drive') met(h, hit); else shoved(h); }
    if (h.mode === 'drive') {
      const w = wish(h), flew = drive(h, w, track, hands, dt);
      if (h.trap !== undefined && h.s > h.trap) {
        // (the player's jump: this one comes down badly behind it)
        if (flew > 0.12 || h.s > h.trap + 55) {
          h.trap = undefined;
          const s = Math.sin(h.heading), c = Math.cos(h.heading), k = h.n % 2 ? 1 : -1;
          loose(h, { vx: s * h.v * 0.8 + c * k * 3, vz: -c * h.v * 0.8 + s * k * 3, spin: k * 2.4, over: k * 5.4, hop: 3.2 });
          h.gone = true;
          tell({ type: 'crash', hunter: h, x: h.x, z: h.z });
          out(h, 'jump');
        }
      }
      return;
    }
    if (h.mode === 'loose' && slide(h, hands, dt)) {
      if (h.gone || !h.on) h.mode = 'wreck';
      else if (h.t > 1.2 && !resume(h, track)) out(h, 'lost');
    }
  }

  // ---------------------------------------------------------------- a tick of the whole
  /** `car`: the player's { x, z, heading, speed, lateral, grounded }. Returns null, or how it ended: 'free' | 'caught'. */
  function step(car, dt) {
    if (over) return over;
    const s = Math.sin(car.heading), c = Math.cos(car.heading), lateral = car.lateral ?? 0;
    player.x = car.x; player.z = car.z; player.heading = car.heading; player.speed = Math.max(0, car.speed);
    player.vx = s * car.speed + c * lateral; player.vz = -c * car.speed + s * lateral;
    // (in the air? where it took off is the trap for the one behind)
    if (car.grounded === false) { if (!flying) jump = track.car(); flying += dt; }
    else if (flying) {
      longest = Math.max(longest, flying);
      if (flying >= P.jumpS && jump !== null) {
        const near = active().filter((h) => h.mode === 'drive' && h.trap === undefined && h.s < jump + 4 && jump - h.s < P.trapM).sort((a, b) => b.s - a.s)[0];
        if (near) near.trap = jump;
        tell({ type: 'jump', seconds: flying, trapped: Boolean(near) });
      }
      flying = 0; jump = null;
    }
    // (four times a second: who sees whom, and is this street too narrow for them)
    if ((look -= dt) <= 0) {
      look = 0.25;
      track.at(track.car(), spot);
      const walls = (x, z, h) => { const cx = Math.cos(h), cz = Math.sin(h), side = (k) => hands.blocked(x + cx * k * 3.9, z + cz * k * 3.9, 0.9); return side(1) && side(-1); };
      narrow = walls(spot.x, spot.z, spot.heading);
      // (its place beside a player who stands: to the left if there is room, else to the right, m)
      box = player.speed < P.boxV ? -room(-1) || room(1) : 0;
      for (const h of active()) {
        h.seen = Math.hypot(h.x - car.x, h.z - car.z) < P.sightM && !hands.hides(h.x, h.z, car.x, car.z);
        h.narrow = h.mode === 'drive' && walls(h.x, h.z, h.heading);
      }
    }
    const order = active().sort((a, b) => b.s - a.s);
    let slot = 0;
    for (const h of order) {
      if (turn?.h !== h) h.slot = slot++;
      if (held) continue;
      if (h.seen) h.blind = Math.max(0, h.blind - 3 * dt); else h.blind += dt;
      if (h.blind >= P.blindS) out(h, 'lost');
    }
    if (!held) { t += dt; turns(dt); }
    const many = P.together.reduce((n, [from, k]) => (t >= from ? k : n), 1);
    if (list.length < P.total && active().length < many && (wait -= dt) <= 0 && !come()) wait = 0.5;
    if (held) return null;
    // caught?
    const near = active().find((h) => h.mode === 'drive' && Math.hypot(h.x - car.x, h.z - car.z) < P.catchM);
    caught = clamp(caught + (near && Math.abs(car.speed) < P.slow ? dt : -dt * 0.6), 0, P.catchS);
    if (caught >= P.catchS) { if (P.grab) { caught = 0; tell({ type: 'grab', hunter: near ?? active()[0] ?? null }); } else over = 'caught'; }
    else if (list.length >= P.total && !active().length) over = 'free';
    if (over) tell({ type: over });
    return over;
  }
  return {
    step, tick, come,
    /** The cars of it, as the screen shows them: 'next' (not here yet), 'on', 'blind' (it does not see you), 'out'. */
    cars: () => Array.from({ length: P.total }, (_, i) => { const h = list[i]; return !h ? 'next' : !h.on ? 'out' : h.blind > 0.6 ? 'blind' : 'on'; }),
    list, active, left,
    /** 0 to 1: how nearly caught; how nearly out of sight of all that hunt. */
    caught: () => caught / P.catchS,
    hidden: () => { const all = active(); return all.length ? Math.min(...all.map((h) => h.blind)) / P.blindS : 0; },
    /** "GO!": a hunt that was held begins, at full speed. */
    held: () => held,
    go() { if (!held) return; held = false; for (const h of active()) if (h.mode === 'drive') h.v = Math.max(h.v, startSpeed()); },
    longest: () => longest,
    turn: () => turn,
    time: () => t,
    stop() { over ??= 'stopped'; },
  };
}
