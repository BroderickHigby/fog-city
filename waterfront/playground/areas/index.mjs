// More things to do, by part of the city. Each area module lists the city districts it fills (the city's own
// ids and names, public/tiles/sf/districts.json) and their challenges, of any registered kind (../kinds/).
// challenges.mjs adds them to ALL_DISTRICTS and ALL_CHALLENGES, and the new sights of their photo hunts to the
// map's landmarks. README.md says how to add to an area.
// Data only: an area module imports src/geo/project.ts and nothing of the Playground (no import cycle).
import { east } from './east.mjs';
import { west } from './west.mjs';

/** The areas, each { id, districts, challenges }. */
export const AREA_LIST = Object.freeze([west, east]);
export const AREA_DISTRICTS = Object.freeze(AREA_LIST.flatMap((a) => a.districts));
export const AREA_CHALLENGES = Object.freeze(AREA_LIST.flatMap((a) => a.challenges));
/** The sights of the areas' photo hunts that are not in kinds/photo.mjs SIGHT (inline targets), once each. */
export const AREA_SIGHTS = Object.freeze([...new Map(AREA_CHALLENGES
  .flatMap((c) => (c.kind === 'photo' ? c.targets.filter((t) => typeof t === 'object') : []))
  .map((t) => [t.id, t])).values()]);
