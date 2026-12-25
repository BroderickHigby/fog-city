// The courses of the small phone race. The scripts of this folder work on the one that the environment names in FC_COURSE,
// and without it on the first. A course has a folder with its files: `data/` (phone-route.mjs), `looks/` (places of people,
// cars and things) and `street/` (the baked street). What a course does not have is the first one's.
import fs from 'node:fs';
import { FILES, FINE, readPhoneRace } from '../../waterfront/phone-race/data/read.mjs';
import { OPENING_COURSE, OPENING_PACE, OPENING_SIGHTS } from '../../waterfront/sticky/opening-course.mjs';

export const COURSES = Object.freeze({
  piers: Object.freeze({
    folder: 'waterfront/phone-race/', def: OPENING_COURSE, sights: OPENING_SIGHTS, to: 5250,
    back: 340, // the metre where the way back ends: before the clock tower, between two rows of parked cars
    backStart: 4365, // and where it starts: on Bay Street, far enough behind the three corners before the arch for a grid of twenty cars (without this number: under the arch)
    straight: Object.freeze([Object.freeze([1800, 1874])]), // a crossing where the street moves aside (easy-line.mjs)
    tracks: 2000, houses: 2150, // metres: the tracks of the streetcars lie on the left of the road up to there, and from there houses stand beside it
    bay: true, // Bay Street, which the baked street has too narrow and on a slope (phone-level.mjs, phone-bay-street.mjs)
    without: Object.freeze([]), // steps of the bake that this course does not need (phone-street/finish.mjs)
    pictures: Object.freeze({ air: Object.freeze([1, 2, 3, 223]), brand: 140 }), // pictures that stay out, by their numbers in the packed street (phone-strip-street.mjs)
    bridges: true, // both bridges are part of the far shores (phone-far-land.mjs)
    // People (phone-people-places.mjs). `start`, `arch`: the sides of the road, -1 left and 1 right, where they stand at the start and at
    // the finish. ways: [from, to, walkers, runners, lookers, share on the right]; full: [from, to, couples, friends, walkers], on the right.
    // The left side of The Embarcadero has the tracks of the streetcars, so all are on the right there; left of Marina Boulevard is the
    // other half of the road. The walks between the Ferry Building and Pier 39 are up to 30 ft wide, and in the photos they are full.
    crowd: Object.freeze({
      start: Object.freeze([1]), arch: Object.freeze([1]),
      ways: (start, finish, end) => ({ ferry: [start + 56, 700, 30, 3, 12, 1], piers: [700, 1700, 26, 6, 9, 1], pier39: [1700, 2180, 34, 3, 13, 1], wharf: [2230, 2630, 18, 2, 8, .6], bay: [2660, 4440, 40, 3, 16, .5], marina: [4480, finish - 46, 11, 5, 6, .6], past: [finish + 16, end - 50, 6, 2, 2, .6] }),
      full: (start) => ({ ferryWide: [start + 40, 700, 12, 6, 14], piersWide: [700, 1700, 20, 9, 24], pier39Wide: [1700, 2180, 8, 5, 8] }),
    }),
  }),
  // From the finish of the first one along the Marina Green, Crissy Field and the sea wall to the Golden Gate Bridge.
  gate: Object.freeze({
    folder: 'waterfront/phone-race/gate/', sights: Object.freeze([]), to: Infinity, back: 380, straight: Object.freeze([]),
    divided: Object.freeze(['Marina Blvd', Object.freeze([-1, 0])]), // the race has both halves of it (phone-boulevard.mjs): the street, and where the race goes on it
    straightened: Object.freeze(['c8709201', 'c12975000', 'c19524000']), // (where the boulevard ends and Mason Street begins)
    tracks: 0, houses: 0, bay: false,
    whole: true, // nothing stands between the curbs: the median of the big game goes (phone-street/off-the-road.mjs)
    // Names of the big game's shapes that stay out: pictures from the air laid over the grass (from a car they are a tan blur, and the
    // ground draws its own grass), and real names over shops.
    out: /^Coastal ground |storefront lettering|Safeway lettering|shop sign$/,
    without: Object.freeze(['level', 'blank-walls', 'parked', 'plaza-places', 'lot-places']), // (the houses here have windows of their own)
    pictures: Object.freeze({ air: Object.freeze([]), brand: null }),
    bridges: false, // (one stands in the street's own files, close by, and the other is behind the hills)
    crowd: Object.freeze({
      start: Object.freeze([-1, 1]), arch: Object.freeze([-1, 1]),
      ways: (start, finish, end) => ({ green: [start + 56, 940, 34, 14, 16, .4], palace: [960, 1440, 16, 5, 8, .5], crissy: [1460, 3000, 44, 18, 16, .3], shore: [3000, finish - 46, 26, 12, 12, .4], past: [finish + 16, end - 50, 6, 2, 2, .5] }),
      full: () => ({}),
    }),
    def: Object.freeze({
      id: 'gate', name: 'Marina Boulevard to the Golden Gate Bridge', short: 'Marina Green · Crissy Field · Fort Point', laps: 1, start: 192, runOut: 210, pace: OPENING_PACE, opening: true,
      bounds: Object.freeze([-8200, -3000, -2500, -300]),
      stops: Object.freeze([['n26759000', 'Marina Boulevard'], ['n27027000', 'Marina Gate'], ['n51523000', 'Crissy Field'], ['n51484000', 'Marine Drive'], ['n51483000', 'Fort Point']]),
    }),
  }),
});

export const COURSE_ID = process.env.FC_COURSE ?? 'piers';
if (!COURSES[COURSE_ID]) throw Error(`FC_COURSE=${COURSE_ID}: there is no such course (${Object.keys(COURSES).join(', ')})`);
/** The course that the scripts work on now. */
export const NOW = COURSES[COURSE_ID];
const top = new URL('../../', import.meta.url);
/** The address of a file of a course: courseFile('looks/people.json'). */
export const courseFile = (name, course = NOW) => new URL(course.folder + name, top);
/** The files of a course, read from the disk: { race: route.json, street: street.json, data: what readPhoneRace() makes of them }. */
export function readCourse(course = NOW) {
  const read = (name) => fs.readFileSync(courseFile(`data/${name}`, course)), [pack, boundary, street, race] = FILES.map((name, i) => (i ? JSON.parse(read(name)) : new Uint8Array(read(name))));
  const fine = fs.existsSync(courseFile(`data/${FINE}`, course)) ? new Uint8Array(read(FINE)) : null;
  return { race, street, data: readPhoneRace({ pack, fine, boundary, street, race }) };
}
