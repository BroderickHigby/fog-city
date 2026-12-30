// The robot uprising: pull a gun and the people around you turn into robots that come for you.
// Pure and stepped at the game's DT: no three.js, DOM, clock or Math.random.
//
// A person is never hit. The change comes first: a wave spreads from the player, and whoever it reaches stands
// still while the skin gives way to metal ('turn'). Only then is there a robot to fight: it runs at the player, or
// stands and shoots ('aim'). A beaten one blows up, its parts fly together again, and it is that person once more, who
// walks to where they were going ('back', 'home'). The person's own record keeps walking its line all the while, out of sight: this
// module never writes to it, so the crowd, the fares and the crossings know nothing of any of this.

export const TUNE = Object.freeze({
  wave: 13, reach: 80,          // the wave's speed (m/s) and how far from the player it goes
  turn: 2.7, back: 1.2,         // seconds to become a robot, and a person again
  shown: .2,                    // s from a shot at somebody on the street until the robot they turn out to be blows up
  jerk: .74,                    // so far into the change (0..1) the body snaps upright: from then on it is a machine
  most: 42,                     // robots at once
  hp: 2.4,                      // three rounds of the ray gun or of the pistol (owner, 2026-12-25: "they should explode faster")
  tear: .6,                     // a hit (or small ones together) of this much damage takes a part off
  limp: .62, crawl: 1.9, low: .88, mend: .7, // one leg: this share of its pace; none: m/s, and how far (m) it is down; s for the parts to fly back to one that turns into a person
  slow: 8.3, fast: 10,          // the range of their pace, m/s: a full sprint (19 to 22 mph; he runs 7 and sprints 11 on foot)
  carSlow: 8.8, carFast: 10.6,  // and at a car (20 to 24 mph)
  // A fair time to shoot (owner, 2026-12-25: "running towards us in a reasonable amount of time, so we're able to shoot them"):
  // they step back to `start` m while they stare; from the attack, or from when it is whole, one takes `fair` s at least to get to him,
  // and one more arrives each `turnOf` s (`least`, the shortest, in late waves). Until its turn a robot stands and stares.
  start: 20, backing: 4.6, fair: 2.8, turnOf: .54, least: .4, strikes: .8, // (strikes: s between two that strike)
  brake: 2.4, arrive: 2.6,      // they slow down over the last steps: (m/s) for each m that is left, and the pace they arrive with
  weight: 3.6,                  // how fast a heavy body gets up to speed (1/s): nine tenths of it in .65 s
  strike: 1.35, windup: .42, rest: .85, damage: 6, // an attack: from this near (m), after this long, so often
  apart: .76, touch: .95,       // how near (m) two robots may stand to each other, and one to the player on foot
  carGap: .75, carBreak: 5, carBreakBack: 2.2, // to a car: they strike from this far off its body; a car this fast blows them up (backing up: this fast, owner 2026-12-28: "you're not able to mow them down in reverse"; a car backs up at 8 m/s at most and gets there slowly)
  aim: .75, shots: 3, between: .16, after: .45, // a shooter stands, opens its arm and aims for so long, then fires so many
  shootFrom: 10, shootTo: 34, shooters: 4, charge: 1.1, restMin: 2.2, restMax: 5.4, // from how far, how many at once; s after an attack begins before the first shot; the pause until the next time
  lull: 1, lullCar: .6, chase: 3, quick: 1.2, late: 3, // nobody has shot for so long (s), at a car that drives or drove so many s ago: one does then (issue 462, test 10: a shot every 2 s), such a bolt burns so much and does not stop him from getting well; s after which one on its way counts as outrun
  bolt: 21, boltLife: 2.4, burn: 3, // a bolt's speed (m/s), how long it flies, and what it does to the player's health
  near: 5.5, shove: 8,          // a robot that blows up pushes those this near (m) away, at up to so many m/s; it never hurts them (owner, 2026-12-25)
  burns: 6,                     // s that a robot on fire burns on after its last hit
  down: 5, gather: 1.1,         // a beaten robot lies in parts; the last `gather` s they fly together, and it is a person again
  spare: 25,                    // and stays one for so long
  health: 100, heal: 9, healAfter: 3.5,
  room: 3.6, giveWay: 2.8,      // they step back this far (m), at this pace (m/s), while he is on the ground
  forget: 120,                  // a robot this far from the player goes back to being a person
  scrap: .5, swept: 5,          // one that was nobody (raid): s its scrap lies there before it gathers; s until a beaten one is cleared away
  lostAfter: 7, behind: 90,     // s with no way made before one is lost; and how far (m) such a one is left behind
  home: 11,                     // the longest walk home, s
});


function next(s) {
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  let t = Math.imul(s.rng ^ (s.rng >>> 15), s.rng | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
/** The parts of a robot that come off, as bits of `r.lost`. */
export const LOST = Object.freeze({ head: 1, chest: 2, armR: 4, armL: 8, legR: 16, legL: 32 });
const LEGS = LOST.legR | LOST.legL;
/** Where the parts stand on a robot's own ground plan: m to its right, and how wide (radius). */
const PLAN = Object.freeze({ chest: [0, .17], armR: [.25, .09], armL: [-.25, .09], legR: [.1, .1], legL: [-.1, .1] }), LEG = ['legR', 'legL'], TRUNK = ['chest', 'armR', 'armL'];
/** The part that a shot along `d` (none: from the front) takes at the point p (world, where it passes the robot's middle line): the first one still there that it meets, or else the nearest. */
export function partAt(r, p, d = null) {
  const h = p.y - r.y + (r.drop ?? 0), c = Math.cos(r.heading), k = Math.sin(r.heading), dx = p.x - r.x, dz = p.z - r.z; if (h > 1.48) return 'head';
  // (all in the robot's own plan: how far to its right and ahead of it; through the very middle it is a leg by chance)
  const l = d ? Math.hypot(d.x, d.z) : 0, dr = l ? (d.x * c + d.z * k) / l : 0, da = l ? (d.x * k - d.z * c) / l : -1, across = dx * c + dz * k, right = Math.abs(across) < .02 ? r.side * .02 : across, ahead = dx * k - dz * c;
  const parts = h < .86 ? LEG : TRUNK, there = parts.filter((x) => !(r.lost & LOST[x])); let best = null, least = Infinity;
  for (const part of there.length ? there : parts) {
    const [x, wide] = PLAN[part], off = Math.abs((x - right) * da + ahead * dr), at = off < wide ? (x - right) * dr - ahead * da - Math.sqrt(wide * wide - off * off) : 1 + off - wide;
    if (at < least) { least = at; best = part; }
  }
  return best;
}
/** What comes off for a hit on `part`: that part, or the nearest one that is still there. */
function spare(r, part) {
  const s = part.endsWith('R') || (!part.endsWith('L') && r.side > 0) ? 'R' : 'L', o = s === 'R' ? 'L' : 'R';
  const order = part.startsWith('leg') ? [part, 'leg' + o, 'chest', 'arm' + s, 'arm' + o, 'head'] : [part, 'chest', 'arm' + s, 'arm' + o, 'head', 'leg' + s, 'leg' + o];
  return order.find((x) => !(r.lost & LOST[x]));
}
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const ease = (v, to, rate, dt) => v + (to - v) * -Math.expm1(-rate * dt);

export function createUprising(seed = 7) {
  return { on: false, wave: 0, t: 0, shotAt: 0, droveAt: -99, rng: seed | 0, robots: new Map(), broken: 0, shows: 0, health: TUNE.health, hurtAt: -99, overrun: false, spread: true, bolts: [], spared: new Map(),
    // (waves.mjs: how many more people may turn; how many did, and how many robots were left behind, since it last looked; the wave's strength)
    taking: Infinity, takes: 0, strays: 0, grade: null, events: [],
    // (shows: how many of the beaten were people on the street whom a shot showed to be robots, show(): they are not of the wave)
    // (apart: s between two people who change, one after the other; 0: all whom the wave reaches)
    apart: 0, nextTake: 0,
    // beaten: {t, x, z (the way he goes over), car} from when the robots have won until comeBack(); until when they stand and stare
    beaten: null, quietTo: -99, warning: false,
    // (paced: in the waves each has its turn to run; when the last of them gets to him; from when the next one may strike)
    paced: false, lastIn: -99, nextStrike: -99 };
}
/** Whether a person is a robot now (then the crowd does not draw them, and nobody bumps into them). */
export const taken = (s, id) => s.robots.has(id);
/** The robots that can be hit. */
export const targets = (s) => [...s.robots.values()].filter((r) => r.phase === 'hunt' || r.phase === 'strike' || r.phase === 'aim' || r.phase === 'stagger' || (r.phase === 'turn' && r.morph > .6));

/** Whether a robot may stand at (x, z): no wall there, and no car nearer than it already is. */
function free(r, x, z, solid) {
  for (const c of r.near ?? []) {
    const q = (x - c.x) ** 2 + (z - c.z) ** 2, m = c.r + .28;
    if (q < m * m && q < (r.x - c.x) ** 2 + (r.z - c.z) ** 2) return false;
  }
  return !solid(x, z, r.y);
}

/** Who changes next: the nearest, but first of all one whom the player sees. */
function pickPerson(s, ctx, may) {
  let best = null, least = Infinity;
  for (const p of ctx.people()) {
    if (!may(p)) continue;
    const dx = p.x - ctx.player.x, dz = p.z - ctx.player.z, d = Math.hypot(dx, dz);
    const cost = d + (ctx.view !== undefined && Math.abs(wrap(Math.atan2(dx, -dz) - ctx.view)) > .62 ? 60 : 0) + (d < 2.5 ? 20 : 0);
    if (cost < least) { least = cost; best = p; }
  }
  return best;
}
export function rise(s) {
  if (s.on) { s.spread = true; return; }
  s.on = s.spread = true; s.spared.clear(); s.wave = 0; s.broken = s.shows = 0; s.health = TUNE.health; s.hurtAt = -99; s.overrun = false; s.taking = Infinity; s.takes = s.strays = 0; s.grade = null; s.beaten = null; s.quietTo = -99; s.warning = false;
}
/** An attack is coming: for `seconds` all of them stand and stare at the player. Then they come. */
export function warn(s, seconds) { s.warning = s.paced = true; s.quietTo = s.t + seconds; s.events.push({ type: 'warn', seconds }); }
/** The robots have won: on foot he goes over, away from where most of them are. Nobody touches him any more; comeBack() ends it. */
function lose(s, all, player, car) {
  let x = 0, z = 0; for (const r of all) { const dx = player.x - r.x, dz = player.z - r.z, d = Math.hypot(dx, dz); if (d < 4 && r.phase !== 'down') { x += dx / (d || 1); z += dz / (d || 1); } }
  const l = Math.hypot(x, z); if (l > .05) { x /= l; z /= l; } else { const a = next(s) * Math.PI * 2; x = Math.sin(a); z = Math.cos(a); }
  s.beaten = { t: 0, x, z, car: Boolean(car) }; s.overrun = true; s.bolts.length = 0;
  s.events.push({ type: 'beaten', x, z, car: Boolean(car), broken: s.broken });
}
/** He is back on his feet, whole, and it is over: whoever was a robot is that person again, on their own way. */
export function comeBack(s) { calm(s); s.beaten = null; s.health = TUNE.health; s.robots.clear(); s.spared.clear(); }
/** A robot that was nobody: scrap on the ground at (x, z) that puts itself together and comes. */
export function raid(s, { id, x, z, y, heading = 0 }) {
  if (s.robots.has(id)) return null;
  take(s, { id, x, z, y, heading }, () => y); s.events.pop();
  const r = s.robots.get(id);
  r.raid = true; r.morph = 1; r.phase = 'down'; r.whole = TUNE.scrap + TUNE.gather;
  s.events.push({ type: 'scrap', robot: r });
  return r;
}
/** The robots that still come for the player: not those that are beaten, nor those on their way back to being a person. */
export const coming = (s) => { let n = 0; for (const r of s.robots.values()) if (r.phase === 'down' ? r.raid && !r.gone : r.phase !== 'back' && r.phase !== 'home') n++; return n; };
/** The gun is away: nobody new turns. Those who are robots stay robots until they are beaten or left behind. */
export function lower(s) { s.spread = false; }
/** It is over: everyone turns back. */
export function calm(s) {
  if (!s.on) return;
  s.on = false; s.wave = 0; s.bolts.length = 0; s.warning = s.paced = false;
}

function take(s, p, ground) {
  const run = next(s);
  const r = {
    // (a walker of the crowd has no height of their own: the ground without a height says where the crowd draws them. Asked near a height, a plaza more than half a meter above it is a roof)
    id: p.id, src: p, x: p.x, z: p.z, y: Number.isFinite(p.y) ? p.y : ground(p.x, p.z), heading: p.heading ?? 0, v: 0, vx: 0, vz: 0,
    phase: 'turn', t: 0, morph: 0, hp: s.grade?.hp ?? TUNE.hp, side: next(s) < .5 ? -1 : 1, pace: Math.min(1, (run < .22 ? 1 : .15 + .6 * next(s)) + (s.grade?.pace ?? 0)), lane: (next(s) - .5) * 2, hits: 0, lost: 0, torn: 0, fire: 0, lit: -99, drop: 0, wait: 1 + 4 * next(s), fired: 0, probe: Math.floor(next(s) * 6), turnTo: null,
  };
  // What the crowd's own drawing needs of the person: their looks, and none of what they were doing.
  r.body = { ...p, chat: false, tote: false, lookOut: false, mode: 'walk', phase: undefined, activity: undefined, state: undefined, dodge: null, thrill: null, attention: null, hailSince: undefined, hailActive: false, hailTick: undefined,
    visible: true, onFare: false, robot: r };
  s.robots.set(p.id, r);
  s.events.push({ type: 'turn', robot: r });
}

/** Whether a robot looks like a person still, or again: a shot shows that one too. */
const asPerson = (r) => !r.shown && !r.raid && (r.phase === 'back' || r.phase === 'home' || (r.phase === 'turn' && r.morph <= .6));
/** Whether a shot shows somebody on the street to be a robot: every walker there is, but never a child, an animal, or anyone seated or with a walking aid. */
export const canShow = (s, p) => !(s.beaten || !(s.robots.has(p.id) ? asPerson(s.robots.get(p.id)) : true) || p.visible === false || p.onFare || p.fall || p.lying || p.child || p.animal || p.seated || p.aid || !Number.isFinite(p.x));
/** Somebody on the street is shot at (owner, 2026-12-25: "I should be able to shoot the people, they should explode"): no person is hit. They
 * turn out to be a robot, the skin flies off it at once, and that robot blows up. A little later they are that person again. */
export function show(s, p, push, ground) {
  if (!canShow(s, p)) return null;
  if (s.robots.get(p.id)?.phase !== 'turn') s.shows++; // (one who turns already is of the wave)
  if (!s.robots.has(p.id)) take(s, p, ground);
  const r = s.robots.get(p.id); r.phase = 'turn'; r.t = 0; r.v = r.vx = r.vz = 0; r.mending = false; r.lost = 0;
  r.shown = push; r.jerked = true; s.events.push({ type: 'jerk', robot: r }); return r;
}

/** The gap from a point to a car's body on the ground plan (m; 0 inside it). */
export function carGap(car, x, z) {
  const fx = Math.sin(car.heading), fz = -Math.cos(car.heading), dx = x - car.x, dz = z - car.z;
  const a = Math.max(0, Math.abs(dx * fx + dz * fz) - car.hl), c = Math.max(0, Math.abs(-dx * fz + dz * fx) - car.hw);
  return Math.hypot(a, c);
}

/** Whether a moving car runs over the one who stands at `r` before it has aimed and shot. */
const inWay = (car, r) => {
  const fx = Math.sin(car.heading), fz = -Math.cos(car.heading), dx = r.x - car.x, dz = r.z - car.z, along = (dx * fx + dz * fz) * Math.sign(car.speed);
  return along > 0 && along < car.hl + Math.abs(car.speed) * (TUNE.aim + TUNE.between) && Math.abs(-dx * fz + dz * fx) < car.hw + .6;
};
function crumble(s, r, vx, vz, how) {
  r.phase = 'down'; r.t = 0; r.v = 0; r.vx = r.vz = 0; r.shown = null;
  if (r.raid) r.gone = true;
  if (how === 'calm') { s.events.push({ type: 'broke', robot: r, vx, vz, how }); return; }
  s.broken++;
  s.events.push({ type: 'broke', robot: r, vx, vz, how });
  for (const o of s.robots.values()) {
    // (one who met a shot as well does not stagger: he blows up in the same moment)
    if (o === r || o.shown || o.phase === 'down' || o.phase === 'back' || o.phase === 'home' || o.morph < 1) continue;
    const dx = o.x - r.x, dz = o.z - r.z, d = Math.hypot(dx, dz), k = TUNE.shove * (1 - d / TUNE.near) / (d || 1);
    if (d < TUNE.near) { o.vx += dx * k; o.vz += dz * k; o.phase = 'stagger'; o.t = 0; }
  }
}
/** A bullet's hit at the point `at` (none: its chest). It takes a part off, or breaks the robot: then it returns true. burn: 0..1, how much of the robot it sets on fire. */
export function hit(s, r, damage, push = { x: 0, z: 0 }, at = null, burn = 0) {
  if (!s.robots.has(r.id) || r.phase === 'down') return false;
  r.hp -= damage; r.hits++;
  if (burn && r.morph >= .55) { r.fire = Math.min(1, r.fire + burn); r.lit = s.t; }
  if (r.hp <= 0) { crumble(s, r, push.x, push.z, 'shot'); return true; }
  r.vx += push.x; r.vz += push.z;
  // (only metal comes off: one still turning is half a person)
  if (r.morph >= 1 && r.phase !== 'back' && r.phase !== 'home' && (r.torn += damage) >= TUNE.tear) {
    const part = spare(r, at ? partAt(r, at, push) : 'chest'); r.torn = 0;
    if (part) { r.lost |= LOST[part]; s.events.push({ type: 'part', robot: r, part, vx: push.x, vz: push.z }); }
  }
  if (r.phase !== 'turn') { r.phase = 'stagger'; r.t = 0; }
  return false;
}

/** Where a robot's weapon is: the end of its right arm. */
export function barrel(r) { const fx = Math.sin(r.heading), fz = -Math.cos(r.heading); return { x: r.x + fx * .78 - fz * .2, y: r.y + 1.36 - r.drop, z: r.z + fz * .78 + fx * .2 }; }
function shoot(s, r, player, car) {
  const b = barrel(r), up = car ? .75 : 1.15, l = Math.hypot(player.x - b.x, player.z - b.z) || 1, t = l / TUNE.bolt;
  // (a little ahead of whoever moves, never far enough that a turn does not save them; a car's line is easier to read)
  // (without its head it shoots wild)
  const wild = r.lost & LOST.head ? .3 : .05, lead = t * (car ? .8 : .25), x = player.x + (s.pvx ?? 0) * lead + (next(s) - .5) * l * wild, z = player.z + (s.pvz ?? 0) * lead + (next(s) - .5) * l * wild;
  const dx = x - b.x, dy = player.y + up - b.y, dz = z - b.z, k = TUNE.bolt / (Math.hypot(dx, dy, dz) || 1);
  s.bolts.push({ ...b, vx: dx * k, vy: dy * k, vz: dz * k, t: 0, id: r.id, burn: r.salvo === 1 || r.weak ? TUNE.quick : TUNE.burn });
  s.events.push({ type: 'shoot', robot: r, ...b }); s.shotAt = s.t;
}
/** The bolts fly on; one that meets the player, a wall or the ground is gone. */
function fly(s, dt, { player, car, ground, solid }) {
  let n = 0;
  for (const b of s.bolts) {
    b.t += dt; let gone = b.t > TUNE.boltLife;
    // (two steps a tick: 17 cm each, so no wall is jumped)
    for (let i = 0; i < 2 && !gone; i++) {
      b.x += b.vx * dt / 2; b.y += b.vy * dt / 2; b.z += b.vz * dt / 2;
      const met = car ? carGap(car, b.x, b.z) < .1 && b.y - player.y < 1.6 : Math.hypot(b.x - player.x, b.z - player.z) < .42 && b.y - player.y < 1.9 && b.y > player.y;
      if (met) {
        gone = true; s.health = Math.max(0, s.health - (b.burn ?? TUNE.burn) * (car ? .5 : 1)); if (b.burn !== TUNE.quick) s.hurtAt = s.t; // (or he would never get well: these come all the time)
        s.events.push({ type: 'burned', x: b.x, y: b.y, z: b.z, vx: b.vx, vz: b.vz, car: Boolean(car) });
      } else if (solid(b.x, b.z, b.y - 1) || b.y < ground(b.x, b.z, b.y)) { gone = true; s.events.push({ type: 'fizzle', x: b.x, y: b.y, z: b.z }); }
    }
    if (!gone) s.bolts[n++] = b;
  }
  s.bolts.length = n;
}

/** Everyone's turn is given out again, the nearest first. */
function queue(s, all, player) {
  s.lastIn = -99; const far = (r) => Math.hypot(r.x - player.x, r.z - player.z);
  for (const [i, r] of all.slice().sort((a, b) => far(a) - far(b)).entries()) { r.go = undefined; r.place = i; }
}
/** Whether a robot still waits for its turn to run. Its turn is worked out once, from how long its way takes. */
function held(s, r, gap, car) {
  if (!s.paced) return false;
  if (car && Math.abs(car.speed) > 6) { r.go = Math.min(r.go ?? s.t, s.t); return false; } // (a car that drives off is run after at once; `go` stays the moment it set off)
  if (r.go === undefined) {
    const slow = car ? TUNE.carSlow : TUNE.slow, fast = car ? TUNE.carFast : TUNE.fast, way = gap / (slow + (fast - slow) * r.pace) + .35, each = Math.max(TUNE.least, TUNE.turnOf - .03 * s.robots.size / 3);
    const there = Math.max(s.t + Math.max(TUNE.fair, way), s.lastIn + each); s.lastIn = there; r.go = there - way;
  }
  return s.t < r.go;
}

/**
 * One tick. ctx: {player: {x, y, z}, car: {x, z, heading, speed, hl, hw} or null (on foot), people: () => the crowd,
 * view: the bearing the player looks along (optional), ground(x, z, y), solid(x, z, y) -> bool, sees(a, b) -> bool (optional), things(point) -> the circles {x, z, r} of the cars near it (optional)}. What happened is in s.events until the caller clears them.
 */
export function step(s, dt, ctx) {
  if (!s.on && !s.robots.size && !s.beaten) return;
  s.t += dt;
  const { player, car, ground, solid } = ctx;
  if (s.px !== undefined && Math.hypot(player.x - s.px, player.z - s.pz) < 2) { s.pvx = ease(s.pvx ?? 0, (player.x - s.px) / dt, 8, dt); s.pvz = ease(s.pvz ?? 0, (player.z - s.pz) / dt, 8, dt); }
  s.px = player.x; s.pz = player.z;
  if (s.bolts.length) fly(s, dt, ctx);
  if (s.on && !s.spread && !s.robots.size) { calm(s); return; }
  if (s.on) {
    s.wave = Math.min(TUNE.reach, s.wave + TUNE.wave * dt);
    let room = s.spread ? Math.min(TUNE.most - s.robots.size, s.taking) : 0;
    const may = (p) => !(s.robots.has(p.id) || p.visible === false || p.onFare || p.fall || !Number.isFinite(p.x) || s.spared.get(p.id) > s.t)
      && (p.x - player.x) ** 2 + (p.z - player.z) ** 2 < s.wave * s.wave && Math.abs((p.y ?? player.y) - player.y) < 6;
    if (room > 0 && s.apart) {
      if (s.t >= s.nextTake) { const p = pickPerson(s, ctx, may); if (p) { take(s, p, ground); s.takes++; s.nextTake = s.t + s.apart * (.7 + .6 * next(s)); } else s.nextTake = s.t + .1; }
    } else if (room > 0) for (const p of ctx.people()) {
      if (room <= 0) break;
      if (may(p)) { take(s, p, ground); s.takes++; room--; }
    }
    if (!s.beaten && s.t - s.hurtAt > TUNE.healAfter) s.health = Math.min(TUNE.health, s.health + TUNE.heal * dt);
  } else s.wave += TUNE.wave * 2 * dt;

  const all = [...s.robots.values()];
  // (faster as the count goes up, so a fight that goes on gets harder)
  const heat = Math.min(1, s.broken / 45);
  // (they come running, all of them: the first shots are fired a few seconds later)
  if (s.warning && s.t >= s.quietTo) { s.warning = false; if (s.on) s.events.push({ type: 'attack' }); s.shotAt = s.t + TUNE.charge; queue(s, all, player); for (const r of all) r.wait = TUNE.charge + 3.5 * next(s); }
  if (s.beaten) s.beaten.t += dt;
  const quiet = Boolean(s.beaten) || s.t < s.quietTo;
  let striking = 0, aiming = 0, sure = 0;
  // (who drives runs over one that stands in the car's way to aim at him: before a shot comes from there, that is no shot)
  if (car && Math.abs(car.speed) > 1) s.droveAt = s.t;
  const chase = s.t - s.droveAt < TUNE.chase, inLane = (r) => chase && Boolean(car) && inWay(car, r);
  for (const r of all) { if (r.phase === 'strike') striking++; if (r.phase === 'aim') { aiming++; if (r.fired || !inLane(r)) sure++; } }
  // (nobody has shot for a moment: one does, the farthest off, so the blows go on. One that waits for its turn, one that has struck him (they only struck
  // then, before) or one that he outruns, and any of those that run after a car. If there is none, then one that still runs to him, but not the last one
  // of all: that one runs; or one in the car's way, one at a time. It aims as long as ever)
  if (s.on && !quiet && !sure && aiming < TUNE.shooters && s.t - s.shotAt > (chase ? TUNE.lullCar : TUNE.lull) && (!car || Math.abs(car.speed) < 22)) {
    let gunner = null, best = aiming ? 0 : -Infinity; const alone = coming(s) < 2;
    for (const r of all) {
      if ((r.phase !== 'hunt' && !(r.phase === 'strike' && r.struck)) || r.lost & LOST.armR || (r.raid && r.gone) || r.blind > s.t) continue;
      const d = Math.hypot(player.x - r.x, player.z - r.z); if (d > TUNE.shootTo) continue;
      const free = chase ? !inLane(r) : (s.paced && s.t < r.go) || ((r.struck || s.t - r.go > TUNE.late) && d < TUNE.shootFrom); if (!free && !chase && alone) continue;
      const rank = free ? d : d - TUNE.shootTo; if (rank > best) { gunner = r; best = rank; } // (0 or less: only when there is no other)
    }
    if (gunner && ctx.sees?.({ x: gunner.x, y: gunner.y + 1.3, z: gunner.z }, { x: player.x, y: player.y + 1, z: player.z }) === false) gunner.blind = s.t + .5;
    else if (gunner) { gunner.phase = 'aim'; gunner.t = 0; gunner.fired = 0; gunner.weak = chase; gunner.salvo = Math.hypot(player.x - gunner.x, player.z - gunner.z) > TUNE.shootFrom ? TUNE.shots : 1; aiming++; s.events.push({ type: 'aim', robot: gunner }); }
  }
  for (const r of all) {
    r.t += dt;
    r.drop = ease(r.drop, (r.lost & LEGS) === LEGS ? TUNE.low : 0, 9, dt);
    // (its fire lasts, then dies down; nobody who is a person burns)
    if (r.fire && (r.phase === 'down' || r.phase === 'back' || r.phase === 'home')) r.fire = r.phase === 'down' ? 0 : Math.max(0, r.fire - dt * 3); else if (r.fire && s.t - r.lit > TUNE.burns) r.fire = Math.max(0, r.fire - dt * .6);
    const dx = player.x - r.x, dz = player.z - r.z, d = Math.hypot(dx, dz) || 1e-6;
    if (d > (r.raid ? TUNE.behind : TUNE.forget)) { if (r.raid ? !r.gone : r.phase !== 'down' && r.phase !== 'back' && r.phase !== 'home') s.strays++; s.robots.delete(r.id); if (r.raid) s.events.push({ type: 'swept', robot: r }); continue; }
    if (r.raid && r.gone) { if (r.t > TUNE.swept) { s.robots.delete(r.id); s.events.push({ type: 'swept', robot: r }); } continue; }
    if (r.raid && !s.on && d < s.wave) { crumble(s, r, 0, 0, 'calm'); continue; }
    if (quiet && (r.phase === 'strike' || r.phase === 'aim')) { r.phase = 'hunt'; r.t = 0; r.wait = TUNE.restMin; }
    if (s.on && r.phase === 'hunt' && !quiet) {
      // (no nearer for a while and not just waiting for its turn: it has found no way)
      if (r.best === undefined || d < r.best - .6) { r.best = d; r.idle = 0; } else if (d < 9) { r.best = Math.min(r.best, d); r.idle = 0; }
      else if ((r.idle += dt) > TUNE.lostAfter) { r.best = undefined; s.strays++; if (r.raid) crumble(s, r, 0, 0, 'calm'); else { r.phase = 'back'; r.t = 0; s.spared.set(r.id, s.t + TUNE.spare); } continue; }
    }
    // The gun is away: whoever the wave back reaches turns into a person again.
    if (!s.on && r.phase !== 'back' && r.phase !== 'home' && r.phase !== 'down' && !r.shown && d < s.wave) { r.phase = 'back'; r.t = 0; }
    let goX = 0, goZ = 0, speed = 0, face = null, away = false; // (away: it steps back, its face to him)
    if (r.phase === 'turn' && r.shown) {
      r.morph = Math.max(r.morph, Math.min(1, r.t / (TUNE.shown * .6))); r.fire = Math.min(1, r.t / TUNE.shown);
      if (r.t >= TUNE.shown) { const push = r.shown; r.shown = null; r.morph = 1; crumble(s, r, push.x, push.z, 'shot'); continue; }
    } else if (r.phase === 'turn') {
      // (the metal is through before the body stands straight again; it turns to him only then)
      const k = r.t / TUNE.turn; r.morph = Math.min(1, Math.max(0, (k - .1) / .74));
      if (k > TUNE.jerk) { if (!r.jerked) { r.jerked = true; s.events.push({ type: 'jerk', robot: r }); } face = Math.atan2(dx, -dz); }
      if (r.t >= TUNE.turn) { r.phase = 'hunt'; r.t = 0; }
    } else if (r.phase === 'back') {
      // What was shot off flies back first, while there is still metal to hold it.
      if (r.lost && !r.mending) { r.mending = true; r.t = 0; s.events.push({ type: 'mend', robot: r, seconds: TUNE.mend }); }
      if (r.mending) { if (r.t < TUNE.mend) { r.v = 0; continue; } r.mending = false; r.lost = 0; r.torn = 0; s.events.push({ type: 'whole', robot: r }); }
      r.morph = Math.max(0, r.morph - dt / TUNE.back);
      if (!r.morph) { r.phase = 'home'; r.t = 0; r.fire = 0; r.hp = TUNE.hp; }
    } else if (r.phase === 'home') {
      // Back to the person's own line; they are there when the two meet.
      if (s.on && s.spread && s.taking > 0 && !(s.spared.get(r.id) > s.t)) { r.phase = 'turn'; r.t = 0; r.jerked = false; s.takes++; s.taking--; continue; }
      const hx = r.src.x - r.x, hz = r.src.z - r.z, h = Math.hypot(hx, hz);
      if (h < .5 || (r.t > 3 && h < 1.4) || r.t > TUNE.home) { s.robots.delete(r.id); continue; }
      goX = hx / h; goZ = hz / h; speed = Math.min(h > 8 ? 3.2 : 1.9, h * 1.5 + .9);
    } else if (r.phase === 'down') {
      const left = (r.raid ? r.whole : s.on ? TUNE.down : Math.min(TUNE.down, r.whole ??= Math.max(r.t + TUNE.gather, 2.4))) - r.t;
      if (!r.gathering && left <= TUNE.gather) { r.gathering = true; s.events.push({ type: 'gather', robot: r, seconds: Math.max(.05, left) }); }
      if (left <= 0 && r.raid) { r.phase = 'hunt'; r.t = 0; r.gathering = false; r.lost = 0; s.events.push({ type: 'whole', robot: r }); }
      else if (left <= 0) { r.lost = 0; r.phase = 'back'; r.t = 0; r.gathering = false; r.whole = undefined; s.spared.set(r.id, s.t + TUNE.spare); s.events.push({ type: 'whole', robot: r }); }
      continue;
    } else if (r.phase === 'stagger') {
      face = Math.atan2(dx, -dz);
      if (r.t > .26) { r.phase = 'hunt'; r.t = 0; }
    } else if (r.phase === 'aim') {
      // It stands, its arm open and glowing: that is the warning. Then its shots, one after the other.
      face = Math.atan2(dx, -dz);
      if (r.fired < r.salvo && r.t >= TUNE.aim + r.fired * TUNE.between) { r.fired++; shoot(s, r, player, car); }
      if (r.t >= TUNE.aim + r.salvo * TUNE.between + TUNE.after) { r.phase = 'hunt'; r.t = 0; r.wait = TUNE.restMin + (TUNE.restMax - TUNE.restMin) * next(s); }
    } else {
      r.wait -= dt;
      const gap = car ? carGap(car, r.x, r.z) : d, near = car ? TUNE.carGap : TUNE.strike;
      face = Math.atan2(dx, -dz);
      if (quiet) {
        // (they stand and stare; from a man on the ground they step back)
        if (s.beaten ? d < TUNE.room : gap < TUNE.start) { goX = -dx / d; goZ = -dz / d; speed = s.beaten ? TUNE.giveWay : TUNE.backing; away = true; }
      } else if (r.phase === 'strike') {
        if (r.t >= TUNE.windup && !r.struck) {
          r.struck = true;
          if (gap < near + .45 && Math.abs(r.y - player.y) < 1.6) {
            s.health = Math.max(0, s.health - TUNE.damage * (car ? .6 : 1)); s.hurtAt = s.t;
            s.events.push({ type: 'struck', robot: r, x: dx / d, z: dz / d });
          }
        }
        if (r.t >= TUNE.windup + TUNE.rest) { r.phase = 'hunt'; r.t = 0; }
      // (it shoots also while it waits for its turn to run: something always comes at him)
      } else if (r.wait <= 0 && !(r.lost & LOST.armR) && aiming < TUNE.shooters && d > TUNE.shootFrom && d < TUNE.shootTo && (!car || Math.abs(car.speed) < 22) && (ctx.sees?.({ x: r.x, y: r.y + 1.3, z: r.z }, { x: player.x, y: player.y + 1, z: player.z }) ?? true)) {
        r.phase = 'aim'; r.t = 0; r.fired = 0; r.weak = false; r.salvo = TUNE.shots; aiming++;
        s.events.push({ type: 'aim', robot: r });
      } else if (held(s, r, gap, car)) {
        // (not its turn yet: it stands and stares, and one that is too near still steps back)
        r.best = undefined;
        if (gap < TUNE.start) { goX = -dx / d; goZ = -dz / d; speed = TUNE.backing; away = true; }
      } else if (gap < near && Math.abs(r.y - player.y) < 1.6) {
        // (a few at a time: the rest press in and wait)
        if (striking < 4 && s.t >= s.nextStrike) { s.nextStrike = s.t + TUNE.strikes; r.phase = 'strike'; r.t = 0; r.struck = false; striking++; }
      } else {
        if (r.wait <= 0) r.wait = .4;
        const slow = car ? TUNE.carSlow : TUNE.slow, fast = car ? TUNE.carFast : TUNE.fast;
        speed = slow + (fast - slow) * Math.min(1, r.pace * (.8 + .5 * heat) + .18 * heat);
        if (r.lost & LEGS) speed = (r.lost & LEGS) === LEGS ? TUNE.crawl : speed * TUNE.limp;
        speed = Math.min(speed, TUNE.arrive + Math.max(0, gap - near) * TUNE.brake * (car ? 3 : 1));
        // They come round you, not in one line: each has a side it bends to until it is near.
        const bend = Math.min(.7, Math.max(0, (d - 4) / 16)) * r.lane;
        const c = Math.cos(bend), e = Math.sin(bend);
        goX = (dx * c - dz * e) / d; goZ = (dx * e + dz * c) / d;
      }
    }
    if (speed > 0) {
      // Room from the others, and round what stands in the way (looked for a few times a second).
      if (r.phase !== 'home') for (const o of all) {
        if (o === r || o.phase === 'down') continue;
        const ox = r.x - o.x, oz = r.z - o.z, q = ox * ox + oz * oz;
        if (q < 1.1 && q > 1e-6) { const k = (1.1 - q) * .9 / Math.sqrt(q); goX += ox * k; goZ += oz * k; }
      }
      const l = Math.hypot(goX, goZ) || 1; goX /= l; goZ /= l;
      if (--r.probe <= 0) {
        r.probe = 6; r.turnTo = null; r.near = ctx.things?.(r) ?? null;
        const blocked = (a) => { const c = Math.cos(a), e = Math.sin(a), x = goX * c - goZ * e, z = goX * e + goZ * c; return !free(r, r.x + x * .6, r.z + z * .6, solid) || !free(r, r.x + x * 1.5, r.z + z * 1.5, solid); };
        if (blocked(0)) {
          // One side is kept until it is a dead end (or has led nowhere for 4 s): no going back and forth in front of a wall.
          r.stuck = (r.stuck ?? 0) + 6 * dt;
          if (r.stuck > 4) { r.stuck = 0; r.side = -r.side; }
          for (const side of [r.side, -r.side]) {
            const a = [.4, .8, 1.2, 1.6, 2, 2.5].find((v) => !blocked(v * side));
            if (a !== undefined) { r.side = side; r.turnTo = a * side; break; }
          }
          r.turnTo ??= Math.PI;
        }
      }
      if (r.turnTo !== null) { const c = Math.cos(r.turnTo), e = Math.sin(r.turnTo), x = goX * c - goZ * e; goZ = goX * e + goZ * c; goX = x; }
      if (!away) face = Math.atan2(goX, -goZ);
    }
    r.away = away && speed > 0;
    const grip = !speed ? 7 : r.phase === 'hunt' && speed > r.v ? TUNE.weight : 5;
    r.vx = ease(r.vx, goX * speed, grip, dt); r.vz = ease(r.vz, goZ * speed, grip, dt);
    const nx = r.x + r.vx * dt, nz = r.z + r.vz * dt;
    if (free(r, nx, nz, solid)) { r.x = nx; r.z = nz; } else if (free(r, nx, r.z, solid)) { r.x = nx; r.vz = 0; } else if (free(r, r.x, nz, solid)) { r.z = nz; r.vx = 0; } else { r.vx = r.vz = 0; }
    r.v = Math.hypot(r.vx, r.vz);
    if (face !== null) { const turn = wrap(face - r.heading), m = 7 * dt; r.heading = wrap(r.heading + Math.max(-m, Math.min(m, turn))); }
    if ((r.probe + (r.id & 3)) % 3 === 0 || r.t < dt * 1.5) r.floor = ground(r.x, r.z, r.y);
    if (Number.isFinite(r.floor)) r.y = ease(r.y, r.floor, 18, dt);
    // A car goes through robots, never through people: one still turning (or turning back) is moved out of its way.
    if (car) {
      const fx = Math.sin(car.heading), fz = -Math.cos(car.heading), ox = r.x - car.x, oz = r.z - car.z;
      const across = -ox * fz + oz * fx, out = Math.sign(across) || r.side, metal = r.morph >= 1 && r.phase !== 'back' && r.phase !== 'home';
      if (carGap(car, r.x, r.z) < .32) {
        if (metal && Math.abs(car.speed) >= (car.speed < 0 ? TUNE.carBreakBack : TUNE.carBreak)) crumble(s, r, fx * car.speed * .8 - fz * out * 2, fz * car.speed * .8 + fx * out * 2, 'car');
        else { const m = car.hw + .36 - Math.abs(across); if (metal && !r.shown && Math.abs(car.speed) > 1.2 && r.phase !== 'stagger') { r.phase = 'stagger'; r.t = 0; } if (m > 0) { r.x += -fz * out * m; r.z += fx * out * m; } }
      } else if (!metal && Math.abs(car.speed) > 1) {
        // (seen coming: they step off its line before it is there)
        const along = (ox * fx + oz * fz) * Math.sign(car.speed);
        if (along > 0 && along < car.hl + Math.abs(car.speed) * .7 && Math.abs(across) < car.hw + .7) { r.x += -fz * out * 5 * dt; r.z += fx * out * 5 * dt; }
      }
    }
    // Nobody stands in another: those who have arrived close a ring round the player, and the rest wait behind it.
    if (r.phase !== 'home' && r.phase !== 'turn') {
      let px = 0, pz = 0;
      for (const o of all) {
        if (o === r || o.phase === 'down' || o.phase === 'home' || Math.abs(o.y - r.y) > 1.5) continue;
        const ox = r.x - o.x, oz = r.z - o.z, q = Math.hypot(ox, oz);
        if (q >= TUNE.apart) continue;
        if (q > 1e-4) { const k = (TUNE.apart - q) * .5 / q; px += ox * k; pz += oz * k; } else px += (r.id < o.id ? -1 : 1) * TUNE.apart * .25;
      }
      const inside = car ? 0 : TUNE.touch - Math.hypot(player.x - r.x - px, player.z - r.z - pz);
      if (inside > 0) { px -= dx / d * inside; pz -= dz / d * inside; }
      if ((px || pz) && free(r, r.x + px, r.z + pz, solid)) { r.x += px; r.z += pz; }
    }
  }
  // No strength left: the robots have won.
  if (s.on && !s.beaten && s.health <= 0) lose(s, all, player, car);
}
