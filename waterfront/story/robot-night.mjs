// Robot night in the story: Dax pushes his button. One more row among the missions (missions/table.mjs says what a row is), without a
// file of its own: `night` says that the guns' own Robot night plays it (robot-uprising/nightfall.mjs), three minutes, where the player is.
/** It is won when the light comes back; not when the robots win, or when something else ends it. */
export const survived = (how) => how === 'time';

/** `open()`: can this device play it? (There are no guns on a touch screen, or in the apps.) */
export const robotNight = (open) => Object.freeze({
  id: 'robot-night', name: 'Robot night', goal: 'Last until morning!', color: '#ff6a4a', icon: 'robot', pay: 500, when: open, night: true,
  spots: Object.freeze([Object.freeze({ x: -1769.4, z: -1334.2, heading: -1.729, place: 'Fisherman’s Wharf' })]),
  load: async () => null,
});
