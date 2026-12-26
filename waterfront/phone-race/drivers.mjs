// Who drives in a race, and what their cars can do. The first race has the drivers that stand on the loading picture. Every race
// after it has Dax and others, and nobody but Dax was in the race before it. Pure: no DOM, no clock.
//
//   const drivers = createDrivers(6, seed);  drivers.now;  drivers.next();   // entries of the full game's field, in quicker cars
import { fieldOf } from '../race/field.mjs';
import { RACE_TUNES } from '../race/tune.mjs';
import { seeded } from '../race/rival-driver.mjs';

/**
 * Everything is quicker here than in the full game was (the owner, December 25: "make them go faster"): 125 mph on the gas alone, 0
 * to 60 in under a second and a half, and 139 mph with a boost (`most`, m/s). `brake`, m/s²: the player's brakes meet a corner that he
 * sees late; `theirs`: the rivals'. `plan`: how late a rival brakes at least; `meter`: the boost units a car can hold. The numbers
 * are this race's own, so a new tune of the full game's cars changes nothing here.
 */
export const QUICKER = Object.freeze({ power: 6.75, drive: 18.92, top: 56, most: 62, brake: 26, theirs: 22, plan: 14, straight: 57, meter: 100 });
const SPIDER = RACE_TUNES.riptide; // (the player's car; a slower car of the full game is slower here too)
export const quicker = (tune, brake = QUICKER.brake, Q = QUICKER) => Object.freeze({ ...tune, power: Q.power * (tune.power / SPIDER.power), drive: Q.drive * (tune.drive / SPIDER.drive), top: Q.top * (tune.top / SPIDER.top),
  maxSpeed: Q.most, boostCeiling: Q.most - (SPIDER.boostCeiling - tune.boostCeiling), boostCap: Q.meter, brake, burst: 1 }); // (burst: a bottle here keeps its one second)

/**
 * On this street every rival drives one of the two sports cars, each in the driver's own color: two models instead of five are less
 * to load and to hold, and leave room for their full shapes up close. Orange is the player's, and no two drivers look alike.
 */
const DRAWN = Object.freeze({ 'taxi-sedan': 'longshore-roadster', 'utility-suv': 'longshore-roadster', 'short-pickup': 'longshore-roadster', 'compact-hatch': 'riptide-spider', sedan: 'riptide-spider', 'bay-fastback': 'riptide-spider' });
const PAINT = Object.freeze({ lark: '#e6e3da', boone: '#8a4fbf', hana: '#f6c9dc', kit: '#1d3fbb', edie: '#4f8a2f', pike: '#0c5f5c' });
export const drawn = (entry) => ({ ...entry, model: DRAWN[entry.model] ?? entry.model, paint: PAINT[entry.id] ?? entry.paint });

/** Priya and Lark got a little faster in the full game (2026-12-25); this race keeps the paces it was tuned with. */
const PACES = Object.freeze({ priya: 1.02, lark: 1.09 });
const EVERYONE = fieldOf(24).map((it) => Object.freeze({ ...it, tune: quicker(it.tune, QUICKER.theirs), drive: Object.freeze({ ...it.drive, ...(PACES[it.id] ? { pace: PACES[it.id] } : null), top: QUICKER.straight, brake: Math.max(QUICKER.plan, it.drive.brake ?? 0) }) }));

/** `cars`: in a race, the player's with them. A field too big for others is always the same one. */
export function createDrivers(cars, seed = 1) {
  const [dax, ...others] = EVERYONE, n = cars - 2, random = seeded((seed ^ 0x5eed) >>> 0); // (n: the drivers beside Dax)
  let now = EVERYONE.slice(0, cars - 1), deck = [];
  const shuffled = (list) => { const out = [...list]; for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; } return out; };
  return {
    get now() { return now; },
    /** The drivers of the next race: all of them have their turn before one comes again. */
    next() {
      if (n * 2 > others.length) return now;
      const free = () => deck.filter((it) => !now.includes(it));
      if (free().length < n) deck.push(...shuffled(others.filter((it) => !deck.includes(it))));
      const picked = free().slice(0, n);
      deck = deck.filter((it) => !picked.includes(it));
      return now = [dax, ...picked];
    },
  };
}
