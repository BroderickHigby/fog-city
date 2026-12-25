// Getaway driver (missions/table.mjs 'getaway'). Somebody in a hoodie runs out of an office, jumps into your cab with a bag of the
// company's money and shouts "Drive!". Four black cars of the board's own security come after you. No timer, no drop-off, no way to
// follow: drive as you like and get rid of them. Ram one twice, let it land badly behind your jump, or be out of its sight for five
// seconds. Each time one of them rams you, money flies out of the window, and more of it goes while you stand still (rules.mjs).
//
// The hunt itself is missions/chase/; here is what goes with it: the stranger, the look back at the start, the bag, the words.
//
// `at.rolling`: it begins while the car drives (right after a race): nothing stops, the stranger has been on the back seat all along.
import { GAME, settle, shout } from './rules.mjs';

/** The scene begins here (s of the start card's clock): the car stands by then (missions/table.mjs card). */
const FROM_S = -2.4;
/** Where the stranger comes from: ahead of the car and to its right (m right, m back), the first place that is free; to the passenger's
 *  door, at a run (m/s), and in through it in so long (s). */
const FROM = Object.freeze([[4.2, -2.6], [4.8, -0.8], [5, 1.4], [3.2, 4.2]]), DOOR = Object.freeze([1.4, 0.75]), RUN_V = 6, IN_S = 1.5;
/** The look back at the start: the camera ahead of the car on the stranger's side, low, looking back down the street (m). */
const SHOT = Object.freeze({ ahead: 6.6, side: 3.3, up: 1.7, back: 16, lookUp: 2.6 });
const BILLS = Object.freeze(['#8fd694', '#6fbf78', '#c8efc4', '#eaf7e4']);

export function start(m, at) {
  const { env } = m, who = 980000 + Math.floor(env.rand() * 1000);
  const chase = m.chase({ tell, rules: { total: GAME.cars, held: true, startMin: at.rolling ? 34 : 58, startV: at.rolling ? 0 : 21, grab: true, catchS: GAME.grabS } });
  // (who: `in` 0 to 1, from the door to the seat; their body is fetched while the start card is up)
  const seat = { id: who, in: at.rolling ? 1 : 0 };
  let runner = null, over = false, shot = false, bag = GAME.bag, by = 'ram', hits = 0, rams = 0, grabs = 0, stood = false, car = null;
  m.signs(chase.pack.cars());
  env.cast.rider(seat);

  const out = () => chase.pack.list.filter((h) => !h.on).length;
  function tell(event) {
    if (over) return;
    if (event.type === 'knock') hits++;
    else if (event.type === 'ram') { rams++; pay(GAME.ram, 'ram', 14); }
    else if (event.type === 'grab') { grabs++; pay(GAME.grab, 'grab', 40); }
    const text = shout(event, { out: out(), hits });
    if (text) m.flash(text, event.type === 'ram' ? 0.7 : 1.1);
  }
  function pay(dollars, how, n) { bag = Math.max(0, bag - dollars); by = how; if (car) bills(car, n); }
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
    seat.in = 0.001; // (no room to run up: they are at the door)
  }
  const door = {};
  function run(dt, c) {
    if (seat.in > 0) seat.in = Math.min(1, seat.in + dt / IN_S);
    if (!runner) return;
    Object.assign(door, env.cast.door?.() ?? beside(c, DOOR[0], DOOR[1], door));
    const dx = door.x - runner.x, dz = door.z - runner.z, d = Math.hypot(dx, dz);
    if (d < 0.25) {
      // (their body for the seat is still on its way: they wait at the door)
      if (env.cast.ready?.() === false) { runner.v = 0; runner.heading = c.heading - Math.PI / 2; return; }
      runner = null; env.cast.people([]); seat.in = 0.001; return;
    }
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
      // (GO: whoever is still in the street is in with one jump; one at the door shuts it as the car leaves)
      if (chase.pack.held()) { if (runner) { runner = null; env.cast.people([]); seat.in = 1; } if (shot) env.shot(null); shot = false; chase.pack.go(); }
      if (seat.in < 1) run(dt, car);
      const how = chase.step(dt, f);
      if (over) return;
      const end = how === 'free' ? how : bag <= 0 ? 'empty' : f.t >= GAME.mostS ? 'range' : null;
      if (end) {
        over = true;
        const result = settle({ how: end, by, bag, seconds: f.t, out: out() });
        if (result.won) m.finish(result); else m.fail(result);
        return;
      }
      // (one bar, and it is the bag. Who stands with one of them near hears it before it costs)
      const caught = chase.pack.caught();
      if (caught > 0.25 && !stood) { stood = true; m.flash('Go, go, go!', 1.4); } else if (caught <= 0) stood = false;
      m.signs(chase.pack.cars());
      m.bar(bag / GAME.bag, { hot: bag <= GAME.bag * 0.3 || caught > 0.25 }); m.live('$' + bag);
    },
    draw(dt) { chase.draw(dt); },
    end() { env.shot(null); env.cast.people([]); env.cast.rider(null); },
    info: () => ({ bag, rams, grabs, hits, in: +seat.in.toFixed(2), shot, held: chase.pack.held(), cars: chase.pack.cars(), caught: +chase.pack.caught().toFixed(2), turn: chase.pack.turn()?.phase ?? null,
      hunters: chase.pack.list.map((h) => ({ on: h.on, how: h.how ?? null, mode: h.mode, gap: +(chase.track.car() - h.s).toFixed(1), d: +h.d.toFixed(1), v: +h.v.toFixed(1), hits: h.hits })) }),
  };
}
