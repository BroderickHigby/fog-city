// The race of the small phone game: the player and a few rivals from the Ferry Building to Marina Boulevard, and the next
// race from there back to the Ferry Building.
// It drives the full game's own cars and rivals (waterfront/race), so a car feels the same here, but nothing of the
// city runs beside them: no traffic, no people, no pickups, no money. Pure: no three.js, no DOM, no clock.
//
//   const race = createPhoneRace(readPhoneRace(files), { seed: 1 });
//   race.start(); race.step({ throttle, brake, steer, drift, boost, rocket });   // 60 times a second; rocket: its button went down
import { CAR, makeCar } from '../../src/sim/car.ts';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { restingSuspension, startTumble, TUMBLE, wheelSupports } from '../suspension.mjs';
import { drivingPose } from '../driving-pose.mjs';
import { collisionJolt } from '../contact-effects/jolt.mjs';
import { CURB_BASE_LIFT } from '../curbs.mjs';
import { courseBoostSpots, windowedRoute } from '../race/courses.mjs';
import { createHelp, createProgress, advanceProgress, crossed, rejoinProgress, respawnPose, respawnSpeed, RESPAWN, stepHelp, upright } from '../race/course.mjs';
import { carLimits, stepCarBody } from '../race/car-step.mjs';
import { createRaceCar, settleRaceCar, stepRaceCar } from '../race/race-car.mjs';
import { BOOST, firing, gainBoost, inSlipstream, pipsReady } from '../race/boost.mjs';
import { RACE_TUNES } from '../race/tune.mjs';
import { createField, carView, gridOrder, gridSlots, standings, stepRivals, FIELD_PACE } from '../race/field.mjs';
import { daxCircles, daxPoseAt, receiveHit, seeded } from '../race/rival-driver.mjs';
import { raceAutopilot } from '../race/autopilot.mjs';
import { easyLine } from './easy-line.mjs';
import { besideRows, createRails, railedWorld } from './rails.mjs';
import { backCourse, turnedRoute, turnedRows } from './way-back.mjs';
import { createForm, createTimetable } from './gaps.mjs';
import { createDrivers, quicker } from './drivers.mjs';
import { createRough } from './rough.mjs';
import { createRockets } from './rockets.mjs';

export const HZ = 60, DT = 1 / HZ;
export const RULES = Object.freeze({
  cars: 6,          // the player and five rivals
  most: 20,         // and never more: a test on a device asks for them (?cars=12, ?cars=20), and more do not fit behind the line
  count: 3,         // seconds of 3, 2, 1
  pace: .955,       // the rivals' pace against the full game's opening race: a new player can win
  // The rubber band (paceOf): the seconds each rival wants to be in front of the player, first to last, and how hard he
  // keeps to it. All of them fall back by `slide` seconds from the start to the line, so a steady driver moves up. Who waits
  // drives at least at the share `wait` of the player's own usual speed: nobody comes up to him at twice his speed.
  // `swing`: s, each of them comes forward and falls back again in `every` s, so places change all the time, and not at the end. `fate`: how
  // the rivals' day is, up to so many seconds more or less in front of the player at the line; `edge` of the race is added to that (results.mjs).
  band: Object.freeze({ want: Object.freeze([2.2, 1.1, .2, -.8, -1.8]), slide: 1.6, per: .4, least: .35, wait: .8, most: 1.03, end: 120, endLeast: .8, swing: .45, every: 38, fate: 1.2 }),
  // A rival behind the player drives harder and earns boosts (chaseOf): nothing more at `from` seconds behind, all he has at
  // `full` (`pace`: his share more in the bends). So a driver who takes every boost is not alone on the street. In the last
  // metres nobody gets help.
  chase: Object.freeze({ from: .2, full: 1.2, last: 700, pace: .05 }),
  // And a rival who wants to be in front of the player, but is not far enough: he drives harder too, up to `push` of all he
  // has. At more than this usual share (after wins, results.mjs) they want to be that many seconds farther in front, over 1 all
  // of them can more than usual, and at `last / push` nobody stops fighting before the line.
  push: .4,
  // A big field (from `from` cars): three columns on the three lanes, the player in the last row. He comes forward through it,
  // past one car after the other: the last of them at part `last` of the race, the first at `first` (leadAt); whom he has
  // passed falls back, up to `behind` seconds. Measured with five test drivers, three races each, 12 cars: a very good
  // one ends 1st or 2nd, a good one 1st to 3rd, an average one 4th to 7th, a weak one and a learner 6th to 12th.
  field: Object.freeze({
    // (`apart`: metres from row to row, less when the rows would reach back over metre `straight`, where the street turns;
    // `side`: from the middle of the outer car to the edge of the road)
    from: 9, lanes: Object.freeze([-5.13, -1.7, 1.73]), apart: 7.5, front: 4, straight: 18.5, side: 1.2,
    last: .02, first: .9, scale: 6, behind: 5,
    // How hard each keeps to his place: from `least` (the last of them) or `floor` (the first) of his pace, so that nobody
    // waits long at the front for a slow driver, up to `most`; at `full` seconds short of his place he has all he can.
    per: .5, floor: .86, least: .5, most: 1.06, full: 2.6, pips: 2,
  }),
  open: 1.3,        // metres that the two cars of the first row stand farther out than the others (openGrid)
  launch: 2,        // seconds after Go in which the car right before the player gets out of his way, for a boost at once
  pips: 2,          // boosts in hand at Go
  theirs: 1,        // and the rivals'
  refill: 25 / 9,   // boost units a second: one boost every nine seconds, on top of what drifts and slipstreams earn
  edge: 13,         // metres past the carriageway's edge a car may leave it (only what stands along the street is drawn)
  edgeSeconds: 1.1, // so long, then it is put back
  far: 34,          // and at once this far past it
  scrape: .3,       // leaning on the rail costs this share of the speed a second
  // A car that stands with its nose in a barrier turns along the street by itself, `turn` radians a second, below `speed` m/s:
  // with only a thumb to steer and the gas always on, it stood there for six seconds, or was put back again and again.
  // and for `hold` ticks after a touch the steering cannot turn it further into the rail (a thumb that stays on that side).
  // A rival after a spin too, below `theirs` m/s: the rail held his nose, and he crept along it for ten seconds, against the race.
  // Below `still` m/s and more than `across` radians off the street he stands across it.
  nose: Object.freeze({ speed: 8, theirs: 20, still: 4, across: .6, turn: 2.6, from: .25, ticks: 12, hold: 60 }),
  roll: 2.1,        // seconds a car rolls after a very hard hit; then it comes back on its wheels, still moving, and drives on
  // A hit from `from` m/s on takes most of a car's speed: it keeps this share. With all of it left a car that never braked slid along
  // the barrier round every corner, as quick as one that drove well. The hit throws the car off the road, with `up` m/s and `more` for
  // each m/s over `from`, at most `most`; there it goes on rolling as the hit began it (suspension.mjs TUMBLE), bangs down, which
  // takes a part of the roll (`slap`), and slides; below `still` m/s it stands up. Straight into something it does not roll: its tail
  // comes up with `tail` rad/s, and it leaves the road by half as much. Back on its wheels the engine has `power` of its strength for
  // `weak` s: he who brakes for a square corner is quicker than he who lets the barrier stop him.
  crash: Object.freeze({ from: 16, keep: .45, up: 1.7, more: .15, most: 4, off: .09, slap: .6, tail: 1.5, still: 1.5, weak: 2.4, power: .4 }),
  // Where the sim's car finds no way out (the inside of a corner in its side, or a rail on one side and a car on the other) it stands
  // still at once. Here it goes on: it loses `drop` of its speed in each tick, moves over to the middle by `over` metres, and its nose
  // follows the street, `turn` radians a tick. `bend`: radians, a corner that is near; `lost`: m/s, more than any touch takes; `heard`:
  // m/s, the stop counts as a hit of this speed at most, or as the touch of the other car.
  free: Object.freeze({ drop: .03, over: .14, turn: .05, bend: .5, lost: 3, nose: .7, heard: 6 }),
  // A rival holds his line against a player who comes up less than `firm` m/s quicker behind him. Who goes for the player (rough.mjs)
  // knocks his car, more than the two cars alone would do: `aside`, m/s away from him; `turn`, rad/s, his nose with it; `grip`, what the
  // tires hold for a moment. It is felt and takes a hand to catch. It never turns the car round, and for `hold` s it leaves him `keep` of
  // his speed, also when it sends him along the rail. The other car bounces off, `back` m/s, and in this fight nobody spins or is wrecked,
  // as long as the two meet at less than `most` m/s.
  firm: 9, hard: .2,
  knock: Object.freeze({ aside: 3, turn: .15, grip: .5, keep: .92, hold: .7, back: 2, most: 24, tail: Object.freeze({ on: 1.5, turn: .22, grip: .7 }) }),
  // A rocket (rockets.mjs) throws the car that it hits off the road: `up` m/s, `aside` m/s out of the player's way, with a roll of `spin`
  // rad/s; `keep`: the share of its speed that is left, and up to `near.keep` for who is less than `near.to` m in front of the player: that
  // car stays in his view longer, and when it bangs down it keeps only `near.land` of what a car farther off has then. It flies over the
  // player's car, and the two touch each other again only when it stands on its wheels, `clear` m are free between them, and he does not
  // come at it within `roof.soon` s on the street (one hit in four threw the player over as well, one in a hundred when it came down right
  // in front of him and still rolled, and who drove at it, one in six when it had just stood up: he sees it standing there, and brakes
  // for a corner, and drives on again, so `soon` is long). Until then he drives on under it: whom
  // he reaches within `roof.before` s he finds `high` m up. A car on the road bounces up once more, one in the air falls slower (`pull`,
  // m/s2), never higher than `top` m. He who comes at less than `slow` m/s needs none of it: over a player who stood still a car hung in
  // the air for good. `apart`: a rival so many m under a car in the air is not touched by it. From there on it is a crash like any other.
  blast: Object.freeze({ up: 7.4, aside: 3.4, spin: 5.6, keep: .25, near: Object.freeze({ keep: .55, from: 6, to: 30, land: .5 }), clear: .3, apart: 1.2,
    roof: Object.freeze({ high: 1.5, top: 3.3, before: .45, soon: 3.5, slow: 8, long: 4.4, wide: 2.6, pull: 25 }) }),
  // A hit wakes the others up, until the line: who is not where he wants to be (fightOf) has an engine that is stronger by up to this
  // share, and drives quicker by the part `quicker` of it, in the corners as well (there a strong engine alone is no help). So the next
  // one comes past the player, who has something to do again. More of it at every level (results.mjs).
  answer: .04, quicker: .5,
});
const PAVED = Object.freeze({ grip: 1, drag: 0, soft: 0, wheelDrag: null, wheels: Object.freeze(['pavement', 'pavement', 'pavement', 'pavement']) });
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** Does one of the two cars fly over the other one? (field.mjs: then they do not touch) */
const aloft = (a, b) => (a.grounded === false || b.grounded === false) && Math.abs(a.y - b.y) > RULES.blast.apart;
const HANDS_OFF = Object.freeze({ throttle: 0, brake: 1, steer: 0, drift: false, boost: false });

/**
 * A rival's pace. `lead`: his seconds in front of the player (behind: less than 0); `want`: what he aims at; `form`: how the
 * player drives (gaps.mjs). A slow driver still has cars around him; in the last metres nobody waits any more.
 */
export function paceOf(base, lead, want, left, form = 0, B = RULES.band) {
  const pace = Math.max(B.least, B.wait * Math.min(1, form), Math.min(B.most, 1 - B.per * (lead - want)));
  return base * (left < B.end ? Math.max(B.endLeast, pace) : pace);
}

/** The seconds that rival `k` of `n` wants to be in front of the player: more rivals than RULES.band names stand closer, from the same first to the same last. */
export const wantOf = (k, n, W = RULES.band.want) => (n > W.length ? W[0] + (W.at(-1) - W[0]) * k / (n - 1) : W[k % W.length]);

/** The seconds that rival `rank` (0: the first) of `n` wants to be in front of the player when `done` (0 to 1) of the race is over: a big field. */
export const leadAt = (rank, n, done, F = RULES.field) => Math.max(-F.behind, F.scale * (F.first + (F.last - F.first) * rank / Math.max(1, n - 1) - done));

/** The grid of a big field: rows of three on the lanes, the first row in front, behind the start line. */
const lanesGrid = ({ route, start }, n, F = RULES.field) => {
  const rows = Math.ceil(n / F.lanes.length), apart = Math.min(F.apart, (start - F.front - F.straight) / Math.max(1, rows - 1));
  return Array.from({ length: n }, (_, i) => {
    const row = Math.floor(i / F.lanes.length), col = i % F.lanes.length, s = start - F.front - row * apart;
    // (on a narrow street all lanes move over, so that the outer one stays on the road)
    const offset = F.lanes[col] + Math.max(0, F.side - F.lanes[0] - route.street(s).width / 2), p = route.at(s, offset);
    return { i, row, col, s, offset, x: p.x, z: p.z, heading: p.heading };
  });
};

/** The grid of a small field: two columns, and the first row stands farther apart. So the player behind it sees a free street, and a boost at Go does not end in the car ahead. */
const openGrid = (course, n, more = RULES.open) => gridSlots(course, n).map((it) => {
  if (it.row) return it;
  const offset = it.offset + (it.col ? more : -more), p = course.route.at(it.s, offset);
  return { ...it, offset, x: p.x, z: p.z, heading: p.heading };
});

/** The car numbers `tune` with an engine that is stronger by the share `more`, in steps of one percent. (One object for each step: rival-driver.mjs keeps what it makes of them.) */
const STRONGER = new Map();
export function stronger(tune, more) {
  const step = Math.round(Math.max(0, Math.min(.3, more)) * 100); if (!step) return tune;
  const steps = STRONGER.get(tune) ?? STRONGER.set(tune, []).get(tune), by = 1 + step / 100;
  return steps[step] ??= Object.freeze({ ...tune, power: tune.power * by, drive: tune.drive * by, top: tune.top * by });
}

/** How hard a rival chases, 0 to 1. `lead` as in paceOf. */
export const chaseOf = (lead, left, C = RULES.chase) => (left < C.last ? 0 : Math.max(0, Math.min(1, (-lead - C.from) / (C.full - C.from))));

/**
 * How hard a rival of a small field drives over his pace: 0, up to 1, and up to `push` where that is more. `lead` and `want`
 * as in paceOf: behind the player he comes back, and before he has his place in front of the player he fights for it.
 */
export function fightOf(lead, want, left, push = RULES.push) {
  const to = left + Math.max(0, push - RULES.push) * RULES.chase.last; // (after wins they fight on to the line)
  return Math.max(chaseOf(lead, to), want > 0 ? Math.min(1, push) * chaseOf(lead - want, to) : 0) * Math.max(1, push);
}

/** The course the race modules drive, from route.json. `back`: the way back (way-back.mjs); `line`: the line the cars drive (easy-line.mjs). */
export function courseOf({ route, race }, { back = false, line = easyLine(route, race.straight) } = {}) {
  const way = windowedRoute(back ? turnedRoute(line) : line), { start, finish, gates } = back ? backCourse(race, route.length) : { start: race.start.s, finish: race.finish.s, gates: race.gates };
  return Object.freeze({ id: back ? 'phone-back' : 'phone', opening: true, name: race.name, route: way, start, finish, gates: Object.freeze([...gates]), length: finish - start,
    lapLength: finish - start, closed: false, pace: 1, startPose: way.at(start), boostSpots: courseBoostSpots(way, start, finish) });
}

/** `parked`: the rows of parked cars (looks/parked.json); without them the parking lanes are free. */
export function createPhoneRace(data, { seed = 1, cars = RULES.cars, pace = RULES.pace, push = RULES.push, tune = quicker(RACE_TUNES.riptide), parked = [], field: F = RULES.field, hard = RULES.hard, edge = 0, answer = RULES.answer } = {}) {
  const { curbs } = data, { length } = data.route, line = easyLine(data.route, data.race.straight), ground = (x, z) => meshGroundHeight(data.world, x, z), curb = (x, z) => curbs.contact(x, z), there = courseOf(data, { line });
  // (the race drives between its rails; the world of `data`, which the camera looks at, stays without them)
  const rails = createRails(data, there.route, { parked }), world = railedWorld(data.world, rails.buildings);
  const drivers = createDrivers(cars, seed), big = cars >= F.from; let entries = drivers.now;
  // `clear`: on the one-way street the rivals keep so far from the side with the bicycles and the parked cars
  const ways = [there, courseOf(data, { back: true, line })].map((course, i) => ({ course, back: i === 1, clear: i ? 1.8 : -1.8, route: besideRows(course.route, i ? turnedRows(parked, length) : parked), slots: big ? lanesGrid(course, cars, F) : openGrid(course, cars), time: createTimetable(course.route) }));
  let way = ways[0], { course, route } = way, { finish, gates } = course;
  const aim = (s) => route.lane(s) + (route.street(s).oneway ? way.clear : -2.4);
  const rockets = createRockets();
  let phase, tick, car, was, springs, wasSprings, touch = null, rc, you, help, off, rough, held, day, rivals, wants, ranks, awake, at, speeds, grace, events, place, form, round = seed, rolled = -1e6;

  /** Everyone on the grid. `back`: at the other end of the street, for the way back. */
  function grid(next = round, back = false) {
    round = next;
    way = ways[back ? 1 : 0]; ({ course, route } = way); ({ finish, gates } = course);
    const { slots } = way, order = gridOrder(round, entries.length, big ? cars - 1 : Math.min(data.race.playerSlot, cars - 1)), slot = slots[order.player];
    rivals = createField(course, { seed: round, order, ground, entries, tireHeight: curb, slots });
    for (const it of rivals) it.d.rc = { ...it.d.rc, boost: gainBoost(it.d.rc.boost, (big ? F.pips : RULES.theirs) * BOOST.pip, 'cell') };
    ranks = new Map(rivals.map((it) => [it.key, it.slot])); awake = false;
    // Who stands in front wants to stay in front, and most of all the one right before the player: a player who boosts at once
    // ran into the back of one who meant to wait. (gridOrder: another rival stands there in every race.)
    const before = slot.i - 2, turn = (it) => (it.slot === before ? -1 : it.slot);
    wants = new Map([...rivals].sort((a, b) => turn(a) - turn(b)).map((it, i) => [it.key, wantOf(i, rivals.length)]));
    car = was = makeCar(slot.x, slot.z, slot.heading, ground(slot.x, slot.z));
    springs = wasSprings = restingSuspension(wheelSupports(car, curb));
    rc = createRaceCar(RULES.pips * BOOST.pip);
    you = createProgress(slot.s); help = createHelp(); form = createForm(); off = 0; at = new Map(); speeds = new Float64Array(HZ); grace = -1; events = []; rough = createRough({ seed: round, hard }); held = { until: 0 }; rolled = -1e6; rockets.reset();
    const random = seeded((round ^ 0xda1) >>> 0); day = { fate: (random() * 2 - 1) * RULES.band.fate, turns: new Map(rivals.map((it) => [it.key, random()])) };
    phase = 'grid'; tick = 0; place = order.player + 1;
  }
  const speedOf = (c) => Math.hypot(c.speed, c.lateral ?? 0);
  const seconds = () => Math.max(0, tick - RULES.count * HZ) * DT;
  const order = () => standings([{ key: 'player', best: you.best, at: at.get('player') ?? null }, ...rivals.map((it) => ({ key: it.key, best: it.d.progress.best, at: at.get(it.key) ?? null }))]);

  /** The car back on the street, rolling. */
  function putBack(why) {
    const p = respawnPose(route, you), speed = respawnSpeed(speeds[(tick + 1) % HZ]);
    you = rejoinProgress(you, p);
    car = was = { ...makeCar(p.x, p.z, p.heading, ground(p.x, p.z)), speed };
    springs = wasSprings = restingSuspension(wheelSupports(car, curb));
    rc = settleRaceCar(rc); help = createHelp(); off = 0; grace = tick + RESPAWN.graceTicks;
    events.push({ type: 'back', why });
  }

  function stepField(near, racing) {
    const done = (you.best - course.start) / course.length, mine = way.time(you.best), left = (it) => finish - it.d.progress.best, lead = (it) => (way.time(it.d.progress.best) - mine) / form.value; // (seconds)
    // (a big field: how many seconds he is short of his place, and what he does about it)
    const short = (it) => leadAt(ranks.get(it.key), rivals.length, done, F) - lead(it);
    const keeps = (it) => {
      const least = F.floor + (F.least - F.floor) * ranks.get(it.key) / (rivals.length - 1), pull = Math.max(least, Math.min(F.most, 1 + F.per * short(it)));
      return left(it) < RULES.band.end && lead(it) > 0 ? Math.max(RULES.band.endLeast, pull) : pull; // (in the last metres nobody in front waits)
    };
    // (the seconds he wants to be in front now)
    const B = RULES.band, swing = (it) => B.swing * Math.min(1, (1 - done) * 5) * Math.sin(2 * Math.PI * (seconds() / B.every + day.turns.get(it.key)));
    const goal = (it) => (wants.get(it.key) ?? 0) - (B.slide - edge - day.fate) * done + swing(it);
    const chase = (it) => {
      if (at.has('player')) return 0;
      if (big) return left(it) < RULES.chase.last ? 0 : Math.max(0, Math.min(1, short(it) / F.full));
      return fightOf(lead(it), goal(it), left(it), push);
    };
    if (phase === 'race') rough.step({ you: { s: near.s, d: near.d, speed: car.speed }, straight, room: route.street(near.s).width / 2 - 1.3,
      rivals: rivals.map(({ key, d }) => { const n = route.nearest(d.car.x, d.car.z, d.progress.s); return { key, s: n.s, d: n.d, speed: d.car.speed, fit: !at.has(key) && !d.susp.tumble && !d.loose && !d.back && !(d.reverse > 0) && d.car.speed > 10 }; }) }, DT);
    const field = awake ? rivals.map((it) => { const tune = stronger(it.entry.tune, answer * chase(it)); return tune === it.d.tune ? it : { ...it, d: { ...it.d, tune } }; }) : rivals;
    const out = stepRivals(field, { pack: true, lanes: true, firm: RULES.firm, attack: (it) => (phase === 'race' ? rough.of(it.key) : null), route, world, dt: DT, racing, hold: !racing, finish, gates, targetOffset: aim, done: (it) => at.has(it.key), viewer: { x: car.x, z: car.z },
      boostSpots: course.boostSpots, feel: () => PAVED, tireHeight: curb, ground, apart: aloft, player: at.has('player') ? null : { ...carView('player', car, near), boosts: firing(rc.boost) || seconds() < RULES.launch }, people: [], obstacles: () => [],
      pace: (it) => (big ? pace * FIELD_PACE * keeps(it) : paceOf(pace * FIELD_PACE, lead(it), goal(it), left(it), form.value)) * (1 + (RULES.chase.pace + (awake ? answer * RULES.quicker : 0)) * chase(it)), chase, leadS: lead, cells: () => [] });
    const after = (it, i) => {
      const { d } = rivals[i], roll = it.d.susp.tumble;
      if (roll) return helpUp({ ...it, d: { ...it.d, ...(d.susp.tumble ? flown(d.car, d.susp, it.d.car, it.d.susp) : thrown(it.d.car, it.d.susp, Math.abs(roll.rate) / TUMBLE.rollGain, 0)) } });
      const car = it.d.loose || it.d.back || d.progress.s > it.d.progress.s + 5 ? it.d.car : freed(d.car, it.d.car, it.d.progress.s);
      return helpUp(car === it.d.car ? it : { ...it, d: { ...it.d, car } });
    };
    // (whom a rocket hit, `over`: the share of his speed that is left when he bangs down, then true until he stands and the player can touch him again)
    const down = (it) => {
      if (!it.over) return it;
      let { over, d: { car: c, susp: { tumble } } } = it; const lands = c.grounded !== false;
      if (lands && over !== true) { c = { ...c, speed: c.speed * over, lateral: (c.lateral ?? 0) * over }; over = true; }
      const comes = coming(c, near, route.nearest(c.x, c.z, it.d.progress.s)), up = comes?.under ? above(c, tumble, comes) : c;
      if (lands && !comes && !tumble && clearOf(c)) over = false;
      return up === it.d.car && over === it.over ? it : { ...it, over, d: { ...it.d, car: up } };
    };
    rivals = racing ? out.list.map(after).map(down) : out.list;
  }
  /** The way to the middle of another car, metres in front of the player's nose and to his right. */
  function wayTo(c) {
    const sin = Math.sin(car.heading), cos = Math.cos(car.heading), dx = c.x - car.x, dz = c.z - car.z;
    return { along: dx * sin - dz * cos, aside: dx * cos + dz * sin };
  }
  /** Is there room between the player's car and this one, whatever way it stands? */
  function clearOf(c) {
    const { along, aside } = wayTo(c), sin = Math.abs(Math.sin(c.heading - car.heading)), cos = Math.abs(Math.cos(c.heading - car.heading)), { halfLength: long, halfWidth: half } = CAR;
    return Math.abs(along) > long * (1 + cos) + half * sin + RULES.blast.clear || Math.abs(aside) > half * (1 + cos) + long * sin + RULES.blast.clear;
  }
  /**
   * Does the player, at `me` of the street, come at this car, at `his` (RULES.blast.roof)? { from, to }: the seconds until he is at it, and
   * until he is past it; `under`: it is in his way as he drives now. Null: no, or slowly, or he has as good as passed it. (Along the
   * street: in a bend a car in his own lane is far beside the line of his nose, and he may still steer at one in another lane.)
   */
  function coming(c, me, his) {
    const R = RULES.blast.roof, turn = c.heading - car.heading, far = (his.s - me.s) * (Math.cos(car.heading - route.at(me.s).heading) < 0 ? -1 : 1);
    const by = car.speed - c.speed * Math.cos(turn) + (c.lateral ?? 0) * Math.sin(turn), from = (far - R.long) / by, to = (far + R.long) / by;
    return by < R.slow || from > R.soon || to < .1 ? null : { from, to, under: Math.min(Math.abs(wayTo(c).aside), Math.abs(his.d - me.d)) <= R.wide };
  }
  /** A car that a rocket hit and that he reaches in a moment, on its way up, so that he drives on under it; any other as it is. */
  function above(c, tumble, { from, to }) {
    const R = RULES.blast.roof, y = c.y - ground(c.x, c.z); if (from > R.before) return c;
    const need = [Math.max(from, .1), Math.min(R.before, to)].map((t) => (R.high - y) / t + 4.905 * t), vy = Math.min(Math.max(...need), Math.sqrt(19.62 * Math.max(0, R.top - y)));
    if (c.grounded !== false) return from + to > 0 ? { ...c, y: c.y + RULES.crash.off, vy, grounded: false } : c; // (as good as behind him it stays down)
    return c.vy < vy && !(tumble?.t < RULES.blast.up / 9.81) ? { ...c, vy: Math.min(vy, c.vy + R.pull * DT) } : c; // (on its way up from the hit it needs no help)
  }
  /** Is the street straight for so many metres? */
  const straight = (s, metres) => Math.abs(wrap(route.at(s + metres).heading - route.at(s).heading)) < .16 && Math.abs(wrap(route.at(s + metres / 2).heading - route.at(s).heading)) < .16;
  /** The player's car after a rival went for it: from the side of the rival who stood at (x, z), or from behind. */
  function knocked(c, kind, { x, z }) {
    const K = RULES.knock, side = Math.sign((x - c.x) * Math.cos(c.heading) + (z - c.z) * Math.sin(c.heading)) || 1; // (1: he is on the right)
    if (kind === 'tail') return { ...c, speed: c.speed + K.tail.on, yawRate: (c.yawRate ?? 0) + side * K.tail.turn, grip: Math.min(c.grip ?? 1, K.tail.grip) };
    return { ...c, lateral: (c.lateral ?? 0) - side * K.aside, yawRate: (c.yawRate ?? 0) - side * K.turn, grip: Math.min(c.grip ?? 1, K.grip) };
  }
  /** A later touch in the same fight is no new slam. (Between him and the rail the player's car was thrown across the street at 17 mph.) */
  function eased(now, old) {
    const K = RULES.knock, near = (value, was, most) => was + Math.max(-most, Math.min(most, value - was));
    return { ...now, lateral: near(now.lateral ?? 0, old.lateral ?? 0, K.aside), yawRate: near(now.yawRate ?? 0, old.yawRate ?? 0, K.turn) };
  }
  /** The rival after his slam: his car springs back from the player's. */
  function bounced(it) {
    const c = it.d.car, side = Math.sign((c.x - car.x) * Math.cos(car.heading) + (c.z - car.z) * Math.sin(car.heading)) || 1;
    return { ...it, d: { ...it.d, car: { ...c, lateral: side * Math.max(RULES.knock.back, side * (c.lateral ?? 0)) } } };
  }
  /** The rockets, one tick on. `near`: where the player is on the street; `spots`: where the rivals are. */
  function fly(near, spots, fire) {
    const cars = rivals.map(({ key, d }, i) => ({ key, s: spots[i].s, d: spots[i].d, speed: d.car.speed, fit: !at.has(key) && !d.susp.tumble && !(d.grace > 0) }));
    for (const e of rockets.step({ you: { s: near.s, d: near.d, speed: car.speed }, cars, room: (s) => route.street(s).width / 2, end: route.length }, fire, DT)) {
      const { x, z } = route.at(e.s, e.d), i = e.type === 'blast' ? rivals.findIndex((it) => it.key === e.key) : -1;
      if (i >= 0) { rivals[i] = blown(rivals[i], spots[i], near); steps(e.key); }
      events.push({ type: e.type, key: e.key, x, y: ground(x, z), z });
    }
  }
  /** Who was hit is out of the fight for a while: he wants the last place now, and everybody behind him one place more. So there is always somebody who wants to win. */
  function steps(key) {
    awake = true;
    const last = (map, first) => { const order = [...map].sort((a, b) => first * (a[1] - b[1])), keys = order.map(([it]) => it); keys.push(...keys.splice(keys.indexOf(key), 1)); return new Map(keys.map((it, i) => [it, order[i][1]])); };
    wants = last(wants, -1); ranks = last(ranks, 1);
  }
  /** A rival whom a rocket hit (RULES.blast). `his`, `mine`: where he and the player are on the street, { s, d }. */
  function blown(it, his, mine) {
    const B = RULES.blast, { car: c, susp } = it.d, side = (Math.abs(his.d - mine.d) > .8 ? Math.sign(his.d - mine.d) : -Math.sign(his.d)) || 1;
    const near = Math.max(0, Math.min(1, (B.near.to - (his.s - mine.s)) / (B.near.to - B.near.from))), keep = B.keep + (B.near.keep - B.keep) * near;
    // (`up` counts from the road, up to the top of the flight: down the hill at Fort Mason the same throw was twice as high)
    const rise = B.up / 9.81, there = route.at(his.s + c.speed * keep * rise, his.d), climb = (ground(there.x, there.z) - ground(c.x, c.z)) / rise;
    return { ...it, over: 1 + (B.near.land * B.keep / keep - 1) * near, d: { ...it.d, rc: settleRaceCar(it.d.rc), loose: null, back: null, reverse: 0, flips: (it.d.flips ?? 0) + 1,
      car: { ...c, speed: c.speed * keep, lateral: (c.lateral ?? 0) * keep + side * B.aside, y: c.y + RULES.crash.off, vy: B.up + climb, grounded: false },
      susp: startTumble({ ...susp, tumble: null }, { axis: 'roll', angle: susp.roll, rate: -side * B.spin }) } };
  }
  /** A car that stood still at once though nothing stands in its way, going on (RULES.free). `hit`: m/s, the hardest touch of another car in this tick. */
  function freed(before, c, s, hit = 0) {
    const F = RULES.free, lost = before.speed - c.speed; if (before.speed < 4 || lost < hit + Math.max(F.lost, before.speed * .15)) return c;
    const { d } = route.nearest(c.x, c.z, s), [h0, h, h1] = [s - 9, s, s + 9].map((m) => route.at(m).heading), turn = wrap(h1 - h0), bend = Math.abs(turn) > F.bend;
    // (a wall that he really drove into: the outside of a corner, or his nose points at it)
    const off = wrap(before.heading - h0), between = bend && off * turn > 0 && Math.abs(off) < Math.abs(turn);
    if ((bend && d * turn < 0) || !(between || Math.min(...[h0, h, h1].map((a) => Math.abs(wrap(before.heading - a)))) < (bend ? F.nose : F.nose / 2))) return c;
    const over = -Math.sign(d) * Math.min(F.over, Math.abs(d)), to = wrap((bend ? h1 : h) - before.heading), along = wrap(c.heading - before.heading);
    // (where the wall itself turned the car, it is on its way already: turned back to the street it dug into the same corner for four seconds)
    const turned = Math.abs(along) > .01 ? along : Math.max(-F.turn, Math.min(F.turn, to));
    // (and it was only a touch: the stop counted as a hit at up to 57 mph, which threw the car over when a rival touched it at 9 mph)
    return { ...c, x: c.x + Math.cos(h) * over, z: c.z + Math.sin(h) * over, heading: before.heading + turned, speed: before.speed * (1 - F.drop), lateral: 0, yawRate: 0, impactSpeed: Math.min(c.impactSpeed ?? 0, Math.max(hit, F.heard)) };
  }
  /** A car after a hit of `v` m/s (RULES.crash) and its body, { car, susp }. `lost`: how the hit changed its speed, m/s; `keep`: the share of it that is left. */
  function thrown(c, susp, v, lost, keep = RULES.crash.keep) {
    const C = RULES.crash, rolls = susp.tumble?.axis === 'roll', up = Math.min(C.most, C.up + C.more * (v - C.from)) * (rolls ? 1 : .5);
    return { car: { ...c, speed: c.speed * keep, lateral: (c.lateral ?? 0) * keep, y: c.y + C.off, vy: up, grounded: false },
      susp: rolls ? susp : startTumble({ ...susp, tumble: null }, { axis: 'pitch', rate: (Math.sign(susp.tumble?.rate ?? lost) || -1) * C.tail }) };
  }
  /** One tick of a rolling car in the air: only the road slows its turn and its flight. (The tumble of suspension.mjs loses half its turn with each side that comes under, also up there.) */
  function flown(old, oldSusp, c, susp) {
    const a = oldSusp.tumble, b = susp.tumble;
    if (!a || !b || b.righting || old.grounded !== false) return { car: c, susp };
    if (c.grounded) return { car: c, susp: { ...susp, tumble: { ...b, rate: b.rate * RULES.crash.slap } } };
    const turned = startTumble({ ...susp, tumble: null }, { axis: a.axis, angle: a.angle + a.rate * DT, rate: a.rate }), { angle, rate, corner } = turned.tumble;
    return { car: c.sinceContact ? { ...c, speed: old.speed, lateral: old.lateral } : c, susp: { ...turned, impact: susp.impact, tumble: { ...b, angle, rate, corner, settled: false, slow: 0 } } };
  }
  /**
   * A car that rolled over is back on its wheels after RULES.roll seconds (from 120 mph it slid for six seconds before it stood up), and
   * as soon as it lies still (it turned over its roof in slow motion for another second).
   */
  function standUp(s, c) {
    const t = s.tumble, lies = t && t.t > .5 && c.grounded !== false && speedOf(c) < RULES.crash.still && (t.axis === 'roll' || Math.cos(t.angle) < Math.SQRT1_2); // (a tail that is up falls back by itself)
    return t && !t.righting && (t.t > RULES.roll || lies) ? { ...s, tumble: { ...t, settled: true, slow: 0, hop: 0, righting: { from: t.angle, to: 2 * Math.PI * Math.round(t.angle / (2 * Math.PI)) } } } : s;
  }
  /**
   * A rival after a roll or a spin faces the race again soon: he turns on the spot, with his nose away from the barrier beside
   * him. One who stands across the street does too. (He drove back and forth there for three seconds, and others ran into him.)
   */
  function helpUp(it) {
    const { car: c, back, reverse, loose, susp, progress } = it.d, v = speedOf(c);
    if (susp.tumble) {
      const { settled, flipped, righting } = susp.tumble, stood = settled && !flipped && !righting ? restingSuspension(susp.supports) : standUp(susp, c); // (on its wheels it drives on: it need not stop first)
      return stood === susp ? it : { ...it, d: { ...it.d, susp: stood } };
    }
    const off = wrap(c.heading - route.at(progress.s + 8).heading), turned = Math.abs(off) > Math.PI / 2, stands = v < RULES.nose.still && Math.abs(off) > RULES.nose.across;
    if (loose || v >= RULES.nose.theirs || (!stands && (back || reverse > 0 || c.speed < 0))) return it;
    if (!turned && !stands) return { ...it, d: { ...it.d, car: alongRail(c, progress.s, RULES.nose.theirs) } };
    const { d } = route.nearest(c.x, c.z, progress.s), turn = turned && off * d > 0 && Math.abs(d) > route.street(progress.s).width / 2 - 4 ? Math.sign(d) : -Math.sign(off);
    return { ...it, d: { ...it.d, turn, back: null, reverse: 0, stuck: 0, car: { ...c, heading: c.heading + turn * RULES.nose.turn * DT } } };
  }
  /** A slow car whose nose is in a barrier, a little more along the street; any other car as it is. */
  function alongRail(c, s, below) {
    if (!(c.sinceContact < RULES.nose.ticks) || speedOf(c) >= below) return c;
    const away = wrap(route.at(s + 8).heading - c.heading);
    return Math.abs(away) > RULES.nose.from ? { ...c, heading: c.heading + Math.max(-1, Math.min(1, away)) * RULES.nose.turn * DT } : c;
  }

  /** One tick. `controls`: { throttle 0..1 (-1 back), brake 0..1, steer -1..1, drift, boost, rocket }. */
  function step(controls) {
    events = [];
    was = car; wasSprings = springs;
    if (phase === 'grid') return;
    tick++;
    if (phase === 'count' && tick >= RULES.count * HZ) { phase = 'race'; events.push({ type: 'go' }); }
    const racing = phase !== 'count', mine = phase === 'race';
    speeds[tick % HZ] = speedOf(car);
    let near = route.nearest(car.x, car.z, you.s);
    if (racing) {
      const from = way.time(you.best);
      you = advanceProgress(you, near, gates); if (mine) form.step(way.time(you.best) - from, DT);
      // (who gives no gas wants to stand there; nobody puts that car back)
      help = controls.throttle || !upright(car) || springs.tumble ? stepHelp(help, { speed: speedOf(car), dist: near.dist, upright: upright(car) }, DT) : createHelp();
      const past = Math.abs(near.d) - route.street(near.s).width / 2;
      off = past > RULES.edge ? off + DT : 0;
      if (mine && (help.auto || off > RULES.edgeSeconds || past > RULES.far)) { putBack(help.auto ? help.offer : 'off'); near = route.nearest(car.x, car.z, you.s); }
    }
    stepField(near, racing);
    // The controls: held on the grid, the player's in the race, a rolling stop past the line.
    const spots = rivals.map((it) => route.nearest(it.d.car.x, it.d.car.z, it.d.progress.s));
    let input = phase === 'count' ? HANDS_OFF : mine ? controls : { ...HANDS_OFF, brake: .55, steer: raceAutopilot(route, car, near, { lateral: 12, cruise: 16 }).steer };
    if (mine) {
      let units = RULES.refill * DT;
      if (spots.some((n) => inSlipstream(near, n))) units += BOOST.gains.slipPerS * DT;
      rc = { ...rc, boost: gainBoost(rc.boost, units, 'slip') };
    }
    if (springs.tumble) rolled = tick;
    if (tick - rolled < RULES.crash.weak * HZ && input.throttle > 0) input = { ...input, throttle: input.throttle * RULES.crash.power };
    // (a thumb that stays on the rail's side: the nose does not dig into it, the car goes along it)
    if (mine && car.sinceContact < RULES.nose.hold) {
      const into = wrap(car.heading - route.at(near.s + 8).heading);
      if (into * input.steer > 0 && Math.abs(into) > RULES.nose.from) input = { ...input, steer: 0 };
    }
    const stepped = stepRaceCar(rc, tune, input, car, DT);
    rc = stepped.raceCar;
    for (const e of stepped.events) if (e.type === 'fire') events.push({ type: 'boost' });
    const contacts = [], obstacles = [];
    if (tick >= grace) for (const it of rivals) if (!it.over && Math.abs(it.d.car.x - car.x) < 14 && Math.abs(it.d.car.z - car.z) < 14 && !(it.d.grace > 0)) obstacles.push(...daxCircles(it.d, it.key));
    const before = car, next = stepCarBody({ world, car, input: { throttle: input.throttle, brake: input.brake, steer: input.steer, actions: 0 }, obstacles, contacts, suspension: springs,
      limits: carLimits(car, springs, PAVED.wheels, 0, { manual: true, tune: stepped.tune }), roadFeel: PAVED, tireHeight: curb, dt: DT, player: true, wild: false });
    car = next.car;
    touch = { before, car, contacts, obstacles, prevSusp: springs, susp: springs };
    const hardest = Math.max(0, ...contacts.map((k) => k.speed)), ahead = Math.abs(wrap(before.heading - route.at(near.s).heading)) < .6;
    car = touch.car = freed(before, car, near.s, hardest); // (as it is heard, too)
    if (tick < held.until && ahead && !(input.brake > .2)) { if (hardest > RULES.firm && !contacts.some((k) => k.key === held.key)) held.until = 0; else car = { ...car, speed: Math.max(car.speed, held.least) }; }
    // (the rail leads a car round every corner: a thumb held to one side, and nothing else, came in 1st or 2nd in 133 to 144 s.
    // A touch in a corner takes a good driver under a second)
    if (mine && car.sinceContact === 0 && !contacts.length) car = { ...car, speed: car.speed * (1 - RULES.scrape * DT) };
    if (mine && input.throttle > 0) car = alongRail(car, near.s, RULES.nose.speed);
    springs = standUp(collisionJolt(next.suspension, before, next.advanced, contacts, DT), car);
    ({ car, susp: springs } = flown(before, wasSprings, car, springs));
    touch.susp = springs;
    // (the car counts a hit from 2 m/s on, half a second apart at least; `impactSpeed` keeps the last one's until then)
    if (car.hits > before.hits) events.push({ type: 'hit', speed: car.impactSpeed });
    // (who goes for him does not end his race: only a hit from others, or from the wall, can)
    const foe = (k) => k.speed < RULES.knock.most && (rough.now?.key === k.key || (held.key === k.key && tick < held.until));
    const crash = Math.max(car.hits > before.hits ? car.impactSpeed : 0, ...contacts.map((k) => (foe(k) ? 0 : k.speed)));
    if (crash >= RULES.crash.from) { ({ car, susp: springs } = thrown(car, springs, crash, car.speed - before.speed)); touch.susp = springs; }
    for (const k of contacts) {
      const i = rivals.findIndex((it) => it.key === k.key);
      if (i < 0) continue;
      const theirs = foe(k), kind = mine && k.speed > .8 && k.speed < RULES.knock.most ? rough.hit(k.key) : null;
      if (kind) { held = { key: k.key, until: tick + RULES.knock.hold * HZ, least: before.speed * RULES.knock.keep }; car = knocked({ ...car, speed: Math.max(car.speed, held.least) }, kind, rivals[i].d.car); events.push({ type: 'knock', kind, key: k.key, speed: k.speed }); }
      const later = theirs && !kind; let { dax } = receiveHit(rivals[i].d, k, { spin: !theirs });
      if (dax.susp.tumble && !rivals[i].d.susp.tumble) dax = { ...dax, ...thrown(dax.car, dax.susp, k.speed, 0, 1) }; // (the player rolled him over)
      if (later) car = eased(car, before);
      rivals[i] = { ...rivals[i], d: later ? { ...dax, car: eased(dax.car, rivals[i].d.car) } : dax };
      if (kind === 'slam') rivals[i] = bounced(rivals[i]);
      if (k.speed > 2) events.push({ type: 'hit', speed: k.speed, car: true, key: k.key });
    }
    if (!racing) return;
    fly(near, spots, mine && Boolean(controls.rocket));
    for (const it of rivals) if (!at.has(it.key) && crossed(it.d.progress, finish, gates)) at.set(it.key, tick);
    if (mine && crossed(you, finish, gates)) { at.set('player', tick); phase = 'done'; events.push({ type: 'finish' }); }
    if (mine || events.length) place = order().indexOf('player') + 1;
  }

  grid();
  return {
    ground, curb, lift: CURB_BASE_LIFT,
    /** Who races against the player now. */
    get entries() { return entries; },
    /** The course that is driven now: the way there or the way back. */
    get course() { return course; },
    get back() { return way.back; },
    /** Where the race barriers stand (rails.mjs). */
    barriers: rails.places,
    grid, step,
    /** 3, 2, 1: the race starts when the count is over. */
    start() { if (phase === 'grid') { phase = 'count'; tick = 0; } },
    /** How fast the rivals drive from now on (RULES.pace is the usual pace; results.mjs changes it after a race). */
    set pace(value) { pace = value; },
    /** How hard they fight for the places in front of the player (RULES.push is the usual share). */
    set push(value) { push = value; },
    /** How often they go for the player, 0 to 1. */
    set hard(value) { hard = value; rough.hard = value; },
    /** Seconds that all of them want to be farther in front of the player at the line. */
    set edge(value) { edge = value; },
    /** How much stronger the others' engines get after a hit (RULES.answer). */
    set answer(value) { answer = value; },
    /** The next race, with other rivals (drivers.mjs): the same way again, or the other one. */
    again(back = way.back) { entries = drivers.next(); grid(round + 1, back); phase = 'count'; },
    /** The test driver's controls for this tick (it knows the route and drives well). */
    autopilot(o = {}) {
      const near = route.nearest(car.x, car.z, you.s);
      return raceAutopilot(route, car, near, { lateral: 15, cruise: 56, drift: false, boost: true, pips: pipsReady(rc.boost), firing: firing(rc.boost), drifting: rc.drift.phase === 'drift', ...o });
    },
    get phase() { return phase; },
    get tick() { return tick; },
    get events() { return events; },
    /** What is left of the count: 3, 2, 1, or 0. */
    get count() { return phase === 'count' ? Math.ceil(RULES.count - tick * DT) : 0; },
    get place() { return place; },
    /** How many cars race, the player's with them. */
    get size() { return cars; },
    get seconds() { return at.has('player') ? (at.get('player') - RULES.count * HZ) * DT : seconds(); },
    /** Who is in, the quickest first: [{ id, name, seconds }], the player as 'me'. (The rivals drive on after the player's finish, so more come.) */
    get times() {
      const all = [...at].map(([key, t]) => { const entry = rivals.find((it) => it.key === key)?.entry; return { id: entry?.id ?? 'me', name: entry?.name ?? null, seconds: (t - RULES.count * HZ) * DT }; });
      return all.sort((a, b) => a.seconds - b.seconds);
    },
    get progress() { return you; },
    /** The street's metre where the player is, counted from the Ferry Building on both ways. */
    get metre() { return way.back ? length - you.best : you.best; },
    get left() { return Math.max(0, finish - you.best); },
    get boost() { return { units: rc.boost.units, firing: firing(rc.boost), pips: pipsReady(rc.boost) }; },
    get drifting() { return rc.drift.phase === 'drift'; },
    get rivals() { return rivals; },
    /** Who goes for the player (rough.mjs). */
    get rough() { return rough; },
    /** The launcher and what flies (rockets.mjs): { loaded, load, aim, list }. */
    rocket: rockets,
    /** What the car touched in the last tick, for its sounds and marks (crash.mjs): { before, car, contacts, obstacles, prevSusp, susp }, with the car as the hit left it. */
    get touch() { return touch; },
    get car() { return car; },
    get springs() { return springs; },
    order,
    /** The player's car and its springs between the last two ticks (alpha 0 to 1), for drawing. */
    pose(alpha = 1) { const shown = drivingPose(was, car, wasSprings, springs, alpha); return { pose: shown.car, springs: shown.suspension }; },
    rivalPose: (it, alpha = 1) => ({ pose: daxPoseAt(it.d, alpha), springs: it.d.susp }),
  };
}
