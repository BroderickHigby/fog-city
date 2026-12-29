// Only the moving postcard camera asks for this clock. No driving, fare, menu or input steps.
import { DT } from '../../src/sim/contract.ts';

export function createFilmScenery(traffic, crossings, promenade) {
  let seconds = 0, tick = 0;
  return {
    get seconds() { return seconds; },
    get tick() { return tick; },
    advance(dt, eye, view) {
      if (!Number.isFinite(dt) || dt <= 0) return;
      seconds += dt;
      const target = Math.floor(seconds / DT + 1e-9);
      const focus = { ...eye, speed: 0, heading: Math.atan2(view.fx, -view.fz) };
      while (tick < target) {
        tick++;
        // nearby marks cars active around the lens. The review camera may be well away from the taxi.
        traffic.nearby(focus);
        const crossing = crossings ? crossings.crossing.concat(promenade.state.crossing) : [];
        traffic.update([], focus, tick, crossing, [], undefined, view);
        crossings?.step(focus, traffic.vehicles, tick);
        promenade?.step(focus, null, 0, undefined, crossings?.people ?? []);
      }
    },
  };
}
