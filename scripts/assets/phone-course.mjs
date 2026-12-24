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
    straight: Object.freeze([Object.freeze([1800, 1874])]), // a crossing where the street moves aside (easy-line.mjs)
    tracks: 2000, houses: 2150, // metres: the tracks of the streetcars lie on the left of the road up to there, and from there houses stand beside it
    bay: true, // Bay Street, which the baked street has too narrow and on a slope (phone-level.mjs, phone-bay-street.mjs)
  }),
  // From the finish of the first one along the Marina Green, Crissy Field and the sea wall to the Golden Gate Bridge.
  gate: Object.freeze({
    folder: 'waterfront/phone-race/gate/', sights: Object.freeze([]), to: Infinity, back: 380, straight: Object.freeze([]),
    divided: Object.freeze(['Marina Blvd', Object.freeze([-1, 0])]), // the race has both halves of it (phone-boulevard.mjs): the street, and where the race goes on it
    straightened: Object.freeze(['c8709201', 'c12975000', 'c19524000']), // (where the boulevard ends and Mason Street begins)
    tracks: 0, houses: 0, bay: false,
    whole: true, // nothing stands between the curbs: the median of the big game goes (phone-street/off-the-road.mjs)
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
