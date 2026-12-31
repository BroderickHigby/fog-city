// The name of a district in large letters as the player comes into it (owner, 2026-12-24: "when you go to a new
// district ... in calligraphy ... have the district name show up"). Pure: when it shows, and what it says.

export const DISTRICT = {
  settle: 1.5, // s in the district before its name shows: a drive along a border does not call it out
  shown: 4.5, // s on the screen, with the fade
  again: 600, // s before the same name may show a second time
};

// The city's own list of districts (public/tiles/sf/districts.json) in the words people here use.
const LOCAL = {
  'Bayview Hunters Point': 'The Bayview', 'Chinatown': 'Chinatown 華埠', 'Castro/Upper Market': 'The Castro', 'Excelsior': 'The Excelsior', 'Financial District/South Beach': 'Financial District',
  'Haight Ashbury': 'Haight-Ashbury', 'Lone Mountain/USF': 'Lone Mountain', 'Marina': 'The Marina', 'Mission': 'The Mission', 'Oceanview/Merced/Ingleside': 'Ingleside',
  'Presidio': 'The Presidio', 'Seacliff': 'Sea Cliff', 'South of Market': 'SoMa', 'Sunset/Parkside': 'The Sunset', 'Tenderloin': 'The Tenderloin', 'West of Twin Peaks': 'West Portal',
};
export const localName = (name) => LOCAL[name] ?? name;

// The Great Highway from the Cliff House (z 1950) to Sloat Boulevard (z 6800): x = AT + SLOPE (z - FROM).
const BEACH = { from: 1950, to: 6800, at: -10384, slope: .0953, wide: 150, in: ['Outer Richmond', 'Golden Gate Park', 'Sunset/Parkside'] };
/** The place to name at { x, z } in `district`: Ocean Beach is no district of the city's list, but everyone calls it a place. */
export function placeName(district, { x, z }) {
  const beach = BEACH.in.includes(district) && z >= BEACH.from && z <= BEACH.to && x < BEACH.at + BEACH.slope * (z - BEACH.from) + BEACH.wide;
  return beach ? 'Ocean Beach' : district;
}

/** What has the screen while it shows: a card, a note, a mission's start card or its result, a race's card and the list after it ("What next?"), what somebody says. The name waits for its end, and goes when one comes. */
export const NAME_WAITS_FOR = '.sticky-card, #sticky-finish-note, .pg-card, #mission-card:not([hidden]), #mission-result:not([hidden]), #race-card:not([hidden]), #race-end-choice, #race-caption:not([hidden], .name-only)';

export const createDistrict = () => ({ name: null, since: 0, shownAt: {}, until: 0 });

/**
 * One look. name: the district now (null outside the city's list); t: seconds; quiet: a race, a card or a menu has the
 * screen, the name waits for its end. Gives { state, show }: show is the district whose name to put up now (its words: localName()), else null.
 */
export function stepDistrict(state, { name, t, quiet = false }) {
  const s = name === state.name ? state : { ...state, name, since: t };
  if (!name || quiet || t - s.since < DISTRICT.settle || t < s.until) return { state: s, show: null };
  const last = s.shownAt[name];
  // (still in the same district as last time: its clock starts when the player leaves, not when the name faded)
  if (last !== undefined && t - last < DISTRICT.again) return { state: { ...s, shownAt: { ...s.shownAt, [name]: s.here === name ? t : last }, here: name }, show: null };
  if (s.here === name) return { state: { ...s, shownAt: { ...s.shownAt, [name]: t } }, show: null };
  return { state: { ...s, here: name, until: t + DISTRICT.shown, shownAt: { ...s.shownAt, [name]: t } }, show: name };
}
