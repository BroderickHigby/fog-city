// The east and south of the city: the Mission, SoMa, Chinatown, Bayview and the south-east.
// Data only (README.md): the districts it fills and their challenges. No DOM, no three.js, no clock.
import { toLocal } from '../../../src/geo/project.ts';

const district = (d) => Object.freeze({ ...d, ...toLocal(d.lat, d.lon) });

export const east = Object.freeze({
  id: 'east',
  /** City districts, in id order, as ../kinds/README.md "Districts" prints them: { id, name, lat, lon }. */
  districts: Object.freeze([
  ].map(district)),
  /** Challenges, as ../kinds/README.md "A challenge" says; `district` is one of the districts above. */
  challenges: Object.freeze([
  ].map((c) => Object.freeze(c))),
});
