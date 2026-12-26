// Bomb on board (missions/table.mjs 'bomb'). Somebody runs up with a round black bomb, throws it onto the back of your car, jumps in and
// says: don't slow down! Stay above 50 and nothing happens. Slower than that and its fuse burns, the slower the faster (rules.mjs). Yellow
// gates stand over the road ahead: each one gives the car a push and the fuse its full length back (gates.mjs). After forty seconds it wants
// 60, then 70. Two minutes, and it opens by itself: it was a cake for a launch party all along. Too slow, and it is frosting everywhere.
//
// No way to follow, no drop-off, nobody after you: a car, a street, and your right foot. How it looks is view.js.
import { createHopIn } from '../missions/hop-in.mjs';
import { GATES, createGates } from './gates.mjs';
import { GAME, clock, createFuse, lasts, mphOf, settle } from './rules.mjs';
import { BOOM, CLUNK, COUNT, PARTY, TICK, TOCK, WHOOSH } from './sounds.mjs';
import { createView } from './view.js';

const MPH = 0.44704, GOOD = '#8df0b0', BAD = '#ff4a38';
/** The scene of the start card (s of its clock): the car stands by then (missions/table.mjs card); the bomb leaves their hands so long after
 *  that, flies for so long, and then they run to the door. */
const FROM_S = -2.4, THROW_S = 0.14, FLY_S = 0.42;
/** They come from beside the trunk (m right, m back). The camera stands behind the car on the other side and looks at the rear deck (m). */
const FROM = Object.freeze([[2, 3.3], [2.3, 2.4], [2.4, 4.4], [2.6, 0.9]]), SHOT = Object.freeze({ ahead: -6.4, side: -2.9, up: 2.15, to: { ahead: -1.1, up: 0.95 } });
/** Its clock: a beat a second; while it burns every so many seconds, from the first to the last of the fuse. */
const BEAT = Object.freeze({ calm: 1, slow: 0.45, fast: 0.13 });

export function start(m, at) {
  const { env } = m, { sound } = env;
  let stage = Math.min(GAME.lines.length - 1, Math.max(0, at.stage ?? 0));
  const founder = createHopIn(env, { rolling: at.rolling, from: FROM }), fuse = createFuse(), gates = createGates(env);
  const view = globalThis.HTMLCanvasElement ? createView(env, gates, { carried: at.rolling }) : null; // (the street lab plays it without pictures)
  const s = { left: 1, burning: false, armed: false, seconds: GAME.nearS, line: GAME.lines[stage] };
  let part = GAME.partS, over = false, on = false, warned = false, scene = at.rolling ? null : 0, flying = false, push = 0, beat = 0;
  /** What to do now, and the number on the bomb. */
  const say = () => { s.line = GAME.lines[stage]; m.goal(`Stay above ${s.line}!`); };
  say(); m.stage(stage);

  /** What it is that they throw: said once, also when they have been on the seat all along. */
  function warn() { if (!warned) { warned = true; m.say('in'); } }
  /** They stand by the trunk, throw it, and run. */
  function board(dt, car) {
    if (scene === null) return;
    if (scene === 0) { founder.appear(car, { stay: THROW_S + FLY_S }); founder.film(car, SHOT); }
    const was = scene; scene += dt;
    if (was < THROW_S && scene >= THROW_S) { flying = true; const [right, back] = beside(car); view?.toss({ right, back, up: 1.35 }, FLY_S); }
    if (was < THROW_S + FLY_S && scene >= THROW_S + FLY_S) { flying = false; sound.play(CLUNK); }
    founder.step(dt, car);
  }
  /** Where they stand, in the car's own frame. */
  function beside(car) {
    const r = founder.runner;
    if (!r) return [1.4, 1.2];
    const dx = r.x - car.x, dz = r.z - car.z, sin = Math.sin(car.heading), cos = Math.cos(car.heading);
    return [dx * cos + dz * sin, -dx * sin + dz * cos];
  }
  /** The clock on it, heard and seen. */
  function tick(dt) {
    if ((beat -= dt) > 0) return;
    beat = s.burning ? BEAT.fast + (BEAT.slow - BEAT.fast) * s.left : BEAT.calm;
    sound.play(s.burning ? TOCK : TICK); view?.beat();
  }
  function end(won, car) {
    over = true; gates.clear(); m.target(null); m.bar(won ? 1 : 0, { hot: !won });
    const result = settle({ won, gates: gates.passed() });
    if (won) { m.finish(result); view?.cake(car); sound.play(PARTY); env.shot({ near: 1 }); } // (a close look at what it was)
    else { m.fail(result); view?.boom(car); sound.play(BOOM); }
    m.say(won ? 'won' : 'lost');
  }

  return {
    step(dt, f) {
      if (!f.car) return;
      const { car } = f;
      if (f.t < 0) { if (f.t >= FROM_S) { warn(); board(dt, car); gates.step(dt, car); } return; }
      warn();
      if (!on) { on = true; founder.now(); if (flying || !view?.info().fly) view?.toss({ right: 0.4, back: 1.2, up: 1.3 }, 0.01); scene = null; }
      if (founder.in < 1) founder.step(dt, car); // (one at the door shuts it as the car leaves)
      const gate = gates.step(dt, car);
      if (over) return;
      if (gate) { fuse.fill(); push = GATES.pushS; m.flash('+$' + GAME.gate, 0.8, GOOD); sound.play(WHOOSH); }
      if (push > 0) { push -= dt; env.push(GATES.push * dt, GATES.toMph * MPH); }

      const mph = mphOf(car), said = fuse.step(dt, mph, s.line);
      s.left = fuse.left; s.burning = fuse.burning; s.armed = fuse.armed(); s.seconds = fuse.left * lasts(mph, s.line);
      if (said === 'boom') return end(false, car);
      if (said === 'armed') m.flash('Don’t slow down!', 1.3);
      else if (said === 'slow') { m.flash('Faster!', 0.9, BAD); m.say('slow'); }
      else if (said) { m.flash(String(said), 0.7, BAD); sound.play(COUNT[said - 1]); }
      if ((part -= dt) <= 0) {
        if (stage === GAME.lines.length - 1) return end(true, car);
        part = GAME.partS; stage++; m.stage(stage); fuse.fill(); fuse.grace(GAME.graceS); say(); m.say(stage === 1 ? 'sixty' : 'seventy');
      } else if (gate) m.say('gate');
      tick(dt);
      m.live(clock(part + (GAME.lines.length - 1 - stage) * GAME.partS));
      m.bar(s.left, { hot: s.burning }); m.target(gates.next());
    },
    draw(dt, f) { if (f.car) view?.frame(dt, f.car, s); },
    end(why) {
      founder.end(); gates.clear();
      if (why === 'retry' || why === 'next' || why === 'race' || !env.later) view?.away(); else if (view) env.later((dt) => view.leave(dt));
    },
    info: () => ({ line: s.line, fuse: +fuse.left.toFixed(3), armed: s.armed, burning: s.burning, left: +part.toFixed(1), gates: gates.passed(), list: gates.list.map(({ n, x, z, up, gone }) => ({ n, x, z, up, gone })), in: +founder.in.toFixed(2), view: view?.info() ?? null }),
  };
}
