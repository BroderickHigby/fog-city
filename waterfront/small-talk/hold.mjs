// A person who stops for the player on foot. The one hold is made by index.js and handed to every crowd that can
// answer (promenade/crowd.mjs, neighborhood-walks.mjs, ferry-shoppers.mjs, sutro-baths/visitors.js, park-life/).
// Each asks `isHeld` for its own person and lets that person stand and turn. Pure.

/** How fast a person turns round to the player (rad/s): a person's pace, no snap. */
export const TURN = 4;

/** `id` null: nobody is held. (x, z): where the player stands. `speaking`: the person's hands talk. */
export const makeHold = () => ({ id: null, x: 0, z: 0, speaking: false });

export const isHeld = (hold, id) => hold != null && hold.id !== null && hold.id === id;

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** `heading` one step nearer to the bearing from (x, z) to the player. */
export function turned(hold, x, z, heading, dt) {
  const d = wrap(Math.atan2(hold.x - x, z - hold.z) - heading);
  return wrap(heading + Math.max(-TURN * dt, Math.min(TURN * dt, d)));
}

/** Stand still, turn to the player and talk with the hands: for a crowd whose record is `p` { id, x, z, heading, v, chat }. */
export function standHeld(hold, p, dt) {
  if (!isHeld(hold, p.id)) return false;
  p.v = 0;
  p.heading = turned(hold, p.x, p.z, p.heading, dt);
  p.chat = hold.speaking;
  return true;
}
