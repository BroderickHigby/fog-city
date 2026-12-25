// Getaway driver (missions/table.mjs 'getaway'). Somebody in a hoodie runs out of an office, jumps into your cab with a bag of the
// company's money and shouts "Drive!". Four black cars of the board's own security come after you. No timer, no drop-off, no way to
// follow: drive as you like and get rid of them. Ram one twice, let it land badly behind your jump, or be out of its sight for five
// seconds. Each time one of them rams you, money flies out of the window, and more of it goes while you stand still (rules.mjs).
//
// The hunt itself is missions/chase/; here is what goes with it: the stranger, the look back at the start, the bag, the words.
//
// `at.rolling`: it begins while the car drives (right after a race): nothing stops, the stranger has been on the back seat all along.
import { beside, createHopIn } from '../missions/hop-in.mjs';
import { GAME, settle, shout } from './rules.mjs';

/** The scene begins here (s of the start card's clock): the car stands by then (missions/table.mjs card). */
const FROM_S = -2.4;
/** The look back at the start: the camera ahead of the car on the stranger's side, low, looking back down the street (m). */
const SHOT = Object.freeze({ ahead: 6.6, side: 3.3, up: 1.7, to: { ahead: -16, up: 2.6 } });
/** And from "GO!" on: from higher up and further back, over the cars on the bumper (chase.js follow.high). */
const OVER = Object.freeze({ high: 1 });
/** So far in (0 at the door, 1 in the seat) they shout. */
const YELL = 0.35;
const BILLS = Object.freeze(['#8fd694', '#6fbf78', '#c8efc4', '#eaf7e4']);

export function start(m, at) {
  const { env } = m, stranger = createHopIn(env, { rolling: at.rolling });
  const chase = m.chase({ tell, rules: { total: GAME.cars, held: true, startMin: at.rolling ? 34 : 58, startV: at.rolling ? 0 : 21, grab: true, catchS: GAME.grabS } });
  let over = false, bag = GAME.bag, by = 'ram', hits = 0, rams = 0, grabs = 0, stood = false, car = null, yelled = false;
  m.signs(chase.pack.cars());

  const out = () => chase.pack.list.filter((h) => !h.on).length;
  function tell(event) {
    if (over) return;
    if (event.type === 'knock') hits++;
    else if (event.type === 'ram') { rams++; pay(GAME.ram, 'ram', 14); }
    else if (event.type === 'grab') { grabs++; pay(GAME.grab, 'grab', 40); }
    const text = shout(event, { out: out(), hits });
    if (text) m.flash(text, event.type === 'ram' ? 0.7 : 1.1);
    // (the last car, and the last of the money, are the end's: one line for one thing)
    if (event.type === 'horn') m.say('beside'); else if (event.type === 'grab') { if (bag > 0) m.say('grab'); } else if (event.type === 'out' && out() < GAME.cars) m.say('out');
  }
  /** "Drive! Drive! Drive!", from the seat they fall into. */
  function yell() { if (!yelled) { yelled = true; m.say('in'); } }
  function pay(dollars, how, n) { bag = Math.max(0, bag - dollars); by = how; if (car) bills(car, n); }
  /** Money out of the right rear window. */
  function bills(c, n) {
    const p = beside(c, 0.9, 0.6);
    env.actors.confetti.burst(p.x, c.y + 1.25, p.z, { n, up: 2.6, out: 2.4, size: 0.17, colors: BILLS });
  }

  return {
    step(dt, f) {
      if (!f.car) return;
      car = f.car;
      if (f.t < 0) {
        if (f.t < FROM_S) return;
        const first = !chase.pack.list.length;
        chase.step(dt, f);
        if (at.rolling) { if (first) env.shot(OVER); yell(); return; }
        // (who is after you, seen once before it begins)
        if (first) { stranger.appear(car); stranger.film(car, SHOT); }
        stranger.step(dt, car);
        if (stranger.in > YELL) yell();
        return;
      }
      yell();
      if (chase.pack.held()) { stranger.now(); env.shot(OVER); chase.pack.go(); }
      if (stranger.in < 1) stranger.step(dt, car); // (one at the door shuts it as the car leaves)
      const how = chase.step(dt, f);
      if (over) return;
      const end = how === 'free' ? how : bag <= 0 ? 'empty' : f.t >= GAME.mostS ? 'range' : null;
      // (at the end too: the sign of the last one stayed red under "You lost them!")
      m.signs(chase.pack.cars());
      if (end) {
        over = true;
        const result = settle({ how: end, by, bag, seconds: f.t, out: out() });
        if (result.won) m.finish(result); else m.fail(result);
        m.say(result.won ? 'won' : 'lost');
        return;
      }
      // (one bar, and it is the bag. Who stands with one of them near hears it before it costs)
      const caught = chase.pack.caught();
      if (caught > 0.25 && !stood) { stood = true; m.flash('Go, go, go!', 1.4); m.say('stood'); } else if (caught <= 0) stood = false;
      m.bar(bag / GAME.bag, { hot: bag <= GAME.bag * 0.3 || caught > 0.25 }); m.live('$' + bag);
    },
    draw(dt) { chase.draw(dt); },
    end() { stranger.end(); },
    info: () => ({ bag, rams, grabs, hits, in: +stranger.in.toFixed(2), shot: stranger.filming, held: chase.pack.held(), cars: chase.pack.cars(), caught: +chase.pack.caught().toFixed(2), turn: chase.pack.turn()?.phase ?? null,
      hunters: chase.pack.list.map((h) => ({ on: h.on, how: h.how ?? null, mode: h.mode, gap: +(chase.track.car() - h.s).toFixed(1), d: +h.d.toFixed(1), v: +h.v.toFixed(1), hits: h.hits })) }),
  };
}
