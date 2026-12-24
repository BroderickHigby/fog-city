// The hill run as a mission (waterfront/missions): stand on the board at the top of the hill, "GO!", ride to the bottom.
// It cannot be lost: a fall costs points and time, and the rider gets up. attach.mjs has the way to the board.
import { MPH } from './score.mjs';

/** Where the mission's rings stand, in the order of its row's `spots`: which hill each one rides. */
export const SPOT_HILLS = Object.freeze(['hyde', 'taylor', 'hyde']);

export function start(m, at, skate = globalThis.__fogSkate) {
  let on = false, over = false, went = false;
  const live = () => {
    const i = skate.info();
    if (i) m.live(`${(Math.round(i.score.points / 10) * 10).toLocaleString('en-US')} · ${Math.round(i.speed * MPH)} mph`);
    return i;
  };
  skate.start({
    hill: SPOT_HILLS[at.spot] ?? SPOT_HILLS[0], held: true,
    onPay: ({ text, points }) => { if (!over) m.flash(points > 0 ? `${text} +${points}` : text, 0.9); },
    onDone: (r) => { if (over) return; over = true; m.finish({ cash: r.cash, stars: r.stars, title: r.clean ? 'Clean run!' : 'You made it!', lines: r.lines }); },
  }).then((begun) => {
    if (over) { if (begun) skate.stop(); return; } // (stopped while it loaded)
    if (begun) on = true; else { over = true; m.cancel(); }
  }, (error) => { console.warn('[skateboard]', error); if (!over) { over = true; m.cancel(); } });
  return {
    step(dt, f) {
      if (!on || over) return;
      // (off the board by another way: the reset key puts the player in the car)
      if (!skate.on) { over = true; m.cancel(); return; }
      if (f.t >= 0 && !went) { went = true; skate.go(); }
    },
    draw() { if (on && !over) live(); },
    end() { over = true; if (on && skate.on) skate.drive(); on = false; },
    info: () => ({ on, over, went, ...(skate.info() ?? {}) }),
  };
}
