// Getaway driver (missions/table.mjs 'getaway'). Somebody in a hoodie runs out of an office, jumps into your cab with a bag of the
// company's money and shouts "Drive!". Four black cars of the board's own security come after you. No timer, no drop-off, no way to
// follow: drive as you like and get rid of them. Ram one twice, let it land badly behind your jump, or be out of its sight for five
// seconds. Each time one of them rams you, money flies out of the window (rules.mjs).
//
// The hunt itself is missions/chase/; here is what goes with it: the stranger, the look back at the start, the bag, the words.
//
// `at.rolling`: it begins while the car drives (right after a race): nothing stops, the stranger has been on the back seat all along.
import { GAME, settle, shout } from './rules.mjs';

/** The hunt waits for "GO!" from here on (s of the start card's clock): the car stands by then (missions/run.mjs RUN.stopAt). */
const FROM_S = -1.2;
/** Where the stranger comes from: ahead of the car and to its right (m right, m back), the first place that is free; to the right rear door. */
const FROM = Object.freeze([[3.1, -3.2], [4.4, -1.6], [5, 0.6], [3.2, 3.6]]), DOOR = Object.freeze([1.4, 0.75]), RUN_V = 5.2;
/** The look back at the start: the camera ahead of the car on the stranger's side, low, looking back down the street (m). */
const SHOT = Object.freeze({ ahead: 6.6, side: 3.3, up: 1.7, back: 16, lookUp: 2.6 });
const BILLS = Object.freeze(['#8fd694', '#6fbf78', '#c8efc4', '#eaf7e4']);

export function start(m, at) {
  const { env } = m, who = 980000 + Math.floor(env.rand() * 1000);
  const chase = m.chase({ tell, rules: { total: GAME.cars, held: true, startMin: at.rolling ? 34 : 58, startV: at.rolling ? 0 : 21 } });
  let runner = null, aboard = false, over = false, shot = false, bag = GAME.bag, hits = 0, horns = 0, rams = 0, gone = 0, car = null;
  m.signs(chase.pack.cars());
  // (the body that will sit on the back seat is fetched while the start card is up)
  env.cast.rider({ id: who, seated: at.rolling === true });
  if (at.rolling) aboard = true;

  const out = () => chase.pack.list.filter((h) => !h.on).length;
  function tell(event) {
    if (over) return;
    if (event.type === 'horn') horns++;
    else if (event.type === 'knock') hits++;
    else if (event.type === 'ram') { rams++; bag = Math.max(0, bag - GAME.ram); if (car) bills(car, 16); }
    const text = shout(event, { out: out(), hits, horns });
    if (text) m.flash(text, event.type === 'ram' ? 0.7 : 1.1);
  }
  /** Money out of the right rear window. */
  function bills(c, n) {
    const p = beside(c, 0.9, 0.6);
    env.actors.confetti.burst(p.x, c.y + 1.25, p.z, { n, up: 2.6, out: 2.4, size: 0.17, colors: BILLS });
  }
  /** A point beside the car: `right` and `back` of its middle. */
  function beside(c, right, back, to = {}) { const s = Math.sin(c.heading), co = Math.cos(c.heading); to.x = c.x + co * right - s * back; to.z = c.z + s * right + co * back; return to; }

  // ---------------------------------------------------------------- the stranger, and the look back
  function appear(c) {
    for (const [right, back] of FROM) {
      const p = beside(c, right, back);
      if (env.blocked(p.x, p.z, 0.4) || env.hides(p.x, p.z, c.x, c.z)) continue;
      runner = { id: who, x: p.x, z: p.z, y: env.ground(p.x, p.z), heading: c.heading + Math.PI, v: RUN_V, base: undefined, visible: true };
      env.cast.people([runner]);
      return;
    }
    board(); // (no room to run up: they are in)
  }
  function board() {
    if (aboard) return;
    aboard = true; runner = null;
    env.cast.people([]); env.cast.rider({ id: who, seated: true });
  }
  const door = {};
  function run(dt, c) {
    if (!runner) return;
    beside(c, DOOR[0], DOOR[1], door);
    const dx = door.x - runner.x, dz = door.z - runner.z, d = Math.hypot(dx, dz);
    if (d < 0.3) { board(); return; }
    runner.heading = Math.atan2(dx, -dz);
    runner.x += (dx / d) * Math.min(d, RUN_V * dt); runner.z += (dz / d) * Math.min(d, RUN_V * dt); runner.y = env.ground(runner.x, runner.z);
  }
  /** Who is after you, seen once before it begins. */
  function lookBack(c) {
    const s = Math.sin(c.heading), co = Math.cos(c.heading);
    for (const side of [SHOT.side, -SHOT.side]) {
      const x = c.x + s * SHOT.ahead + co * side, z = c.z - co * SHOT.ahead + s * side;
      if (env.blocked(x, z, 0.5) || env.hides(x, z, c.x, c.z)) continue;
      env.shot({ x, y: Math.max(c.y, env.ground(x, z)) + SHOT.up, z, to: { x: c.x - s * SHOT.back, y: c.y + SHOT.lookUp, z: c.z + co * SHOT.back } });
      shot = true;
      return;
    }
  }

  return {
    step(dt, f) {
      if (!f.car) return;
      car = f.car;
      if (f.t < 0) {
        if (f.t < FROM_S) return;
        const first = !chase.pack.list.length;
        chase.step(dt, f);
        if (at.rolling) return;
        if (first) { appear(car); lookBack(car); }
        run(dt, car);
        return;
      }
      if (chase.pack.held()) { board(); if (shot) env.shot(null); shot = false; chase.pack.go(); }
      const how = chase.step(dt, f);
      if (over) return;
      const end = how === 'free' || how === 'caught' ? how : bag <= 0 ? 'empty' : f.t >= GAME.mostS ? 'range' : null;
      if (end) {
        over = true;
        const result = settle({ how: end, bag, seconds: f.t, out: out() });
        if (result.won) m.finish(result); else m.fail(result);
        return;
      }
      const caught = chase.pack.caught(), cars = chase.pack.cars();
      if (cars.filter((c) => c === 'out').length !== gone) { gone = cars.filter((c) => c === 'out').length; }
      m.signs(cars);
      if (caught > 0.08) { m.bar(1 - caught, { hot: true }); m.live('Go, go, go!'); } else { m.bar(bag / GAME.bag, { hot: bag <= GAME.bag * 0.3 }); m.live('$' + bag); }
    },
    draw(dt) { chase.draw(dt); },
    end() { env.shot(null); env.cast.people([]); env.cast.rider(null); },
    info: () => ({ bag, rams, hits, aboard, held: chase.pack.held(), cars: chase.pack.cars(), caught: +chase.pack.caught().toFixed(2), turn: chase.pack.turn()?.phase ?? null,
      hunters: chase.pack.list.map((h) => ({ on: h.on, how: h.how ?? null, mode: h.mode, gap: +(chase.track.car() - h.s).toFixed(1), d: +h.d.toFixed(1), v: +h.v.toFixed(1), hits: h.hits })) }),
  };
}
