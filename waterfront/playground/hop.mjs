// A change of place from the city map ("Jump there", "Start now"): a picture covers the game while the car is put there
// and the city near it is built, then the picture goes (./hop.js draws it). Pure: no DOM.
//
//   'rest'  the rest of the city is still on its way (load-time/start-area.mjs): the car can't be put there yet
//   'move'  the caller puts the car there now
//   'load'  the car stands there, the streets near it are being built
//   'fade'  the game shows again through the picture
//   'done' | 'failed'

/** Seconds: the picture stays `least`, waits `most` for the streets and `rest` for the rest of the city, and fades in `fade`. */
export const HOP = Object.freeze({ least: 0.7, most: 12, rest: 40, fade: 0.35 });

export const startHop = (whole = true) => ({ phase: whole ? 'move' : 'rest', t: 0 });

/** One step of `dt` seconds. `whole`: the whole city is in. `built`: the streets near the car are. */
export function stepHop(hop, dt, { whole = true, built = true } = {}) {
  const t = hop.t + dt, next = (phase) => ({ phase, t: 0 });
  if (hop.phase === 'rest') return whole ? next('move') : t >= HOP.rest ? next('failed') : { ...hop, t };
  if (hop.phase === 'move') return next('load');
  if (hop.phase === 'load') return (built && t >= HOP.least) || t >= HOP.most ? next('fade') : { ...hop, t };
  if (hop.phase === 'fade') return t >= HOP.fade ? next('done') : { ...hop, t };
  return hop;
}
