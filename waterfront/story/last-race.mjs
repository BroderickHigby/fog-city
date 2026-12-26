// The last race of the story, as one more row among the missions (missions/table.mjs says what a row is): the player against Dax, one on
// one, over Russian Hill. It has no file of its own: `race` says which rematch the race itself starts (race/index.js startRematch).
import { LAST } from './story.mjs';

/** `open()`: may it be played? It stands at the line of the course, on Bay St. */
export const lastRace = (open) => Object.freeze({
  id: LAST, name: 'The last race', brief: 'Last race', goal: 'Beat Dax!', color: '#ff7cbf', icon: 'getaway', pay: 1000, when: open,
  race: Object.freeze({ rival: 'dax', course: 'hills' }),
  spots: Object.freeze([Object.freeze({ x: -1931.4, z: -1098.7, heading: -1.7266, place: 'Bay Street' })]),
  load: async () => null,
});
