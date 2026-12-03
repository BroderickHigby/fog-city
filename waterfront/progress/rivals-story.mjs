// Progress S5: the rival stories (data and pure rules). Each of the seven rivals of the field
// (waterfront/race/field.mjs) has a short story in three steps:
//   1. the first beat (a race the player finishes ahead of the rival): one line on the result card;
//   2. the third beat: the rival asks for a rematch on a home course (the offer stays until played);
//   3. the rematch, one against one at full pace: a win puts the rival's car in the garage with one
//      last line; a loss gives one line and the rematch can be tried again at once. A lost rematch
//      costs nothing: a rematch carries no stake and no purse (race/index.js).
// A forfeit never counts. One beat for each rival per race at most. Pure: no DOM, no clock.

/** The rivals in field order (field.mjs FIELD ids). */
export const RIVAL_IDS = Object.freeze(['dax', 'priya', 'moss', 'juno', 'tobias', 'lark', 'wes']);
/** Beats before the rematch offer. */
export const BEATS_FOR_OFFER = 3;

/**
 * Each rival's home course (only courses in waterfront/race/courses.mjs: north, wharf, ggp, alamo,
 * hills; Dax, the loud favourite, gets the hills course, Russian Hill, as the brief asks), the car won, and
 * three lines (12 words or fewer, in the rival's field.mjs style): `first` after the first beat,
 * `won` when the player wins the rematch, `lost` when the rival does.
 */
export const STORIES = Object.freeze({
  dax: Object.freeze({ name: 'Dax', style: 'the loud favourite', home: 'hills', car: 'dax-spider',
    first: 'Lucky line. I was A/B testing my braking.',
    won: 'Fine. Take the Spider. I\'m pivoting to scooters.',
    lost: 'Ha! The Spider stays mine. Try again, cabbie.' }),
  priya: Object.freeze({ name: 'Priya Okonjo', style: 'clean and fast', home: 'wharf', car: 'priya-roadster',
    first: 'Clean pass. I respect that. It won\'t happen twice.',
    won: 'Well driven. The keys are yours. Keep her clean.',
    lost: 'Smooth is fast. You\'ll get there.' }),
  moss: Object.freeze({ name: 'Moss Calder', style: 'brakes late', home: 'alamo', car: 'moss-sedan',
    first: 'I braked late. You braked later. Rude.',
    won: 'Take the sedan. Its brakes are mostly decorative.',
    lost: 'Late brakes, early finish. Again?' }),
  juno: Object.freeze({ name: 'Juno Reyes', style: 'drifts everything', home: 'ggp', car: 'juno-hatch',
    first: 'You went straight through my drift. Bold.',
    won: 'Take the hatch. It only knows sideways.',
    lost: 'Sideways wins again! Come back anytime.' }),
  tobias: Object.freeze({ name: 'Tobias Wren', style: 'the blocker', home: 'north', car: 'tobias-suv',
    first: 'You got past me? I\'m filing a complaint.',
    won: 'Fine. The SUV is yours. Mind the width.',
    lost: 'Blocked you all the way. Classic Tobias.' }),
  lark: Object.freeze({ name: 'Lark Ainsley', style: 'hoards boost', home: 'north', car: 'lark-sedan',
    first: 'I was saving my nitro. For later. Much later.',
    won: 'Saved my nitro for this moment. Wrong moment. Keys.',
    lost: 'Saved it, spent it, won it. Thanks.' }),
  wes: Object.freeze({ name: 'Wes Pemberton', style: 'nervous, makes mistakes', home: 'wharf', car: 'wes-pickup',
    first: 'Oh no. Oh no. Was that a race?',
    won: 'You can have the pickup. The dents are free.',
    lost: 'I won? I won! Nobody tell my hands.' }),
});

/** The text of the offer on the result card and in the garage. */
export const offerText = (id, courseName) => STORIES[id].name.split(' ')[0] + ' wants a rematch on ' + courseName + '.';

/**
 * One finished race into the rivals' stories. `rivals`: the store's rivals ({ id: { beats, step,
 * rematch, tries } }); `race`: { id (unique per race), order (the field's keys at the line: 'player',
 * 'race:<rival id>'), how ('line' | 'time' | 'forfeit'), rematch (the rival id of a rematch, or null) }.
 * `seen`: race ids already counted. Returns { rivals (new), events: [{ type: 'line' | 'offer' | 'won' | 'lost', rival, text }], counted }.
 */
export function recordRace(rivals0, race, seen = []) {
  const rivals = Object.fromEntries(Object.entries(rivals0).map(([k, v]) => [k, { ...v }]));
  const events = [];
  if (!race?.id || seen.includes(race.id) || !Array.isArray(race.order)) return { rivals, events, counted: false };
  const me = race.order.indexOf('player');
  if (me < 0 || race.how === 'forfeit') return { rivals, events, counted: true };
  const ahead = new Set(race.order.slice(me + 1).filter((k) => typeof k === 'string' && k.startsWith('race:')).map((k) => k.slice(5)));
  for (const id of RIVAL_IDS) {
    if (!race.order.includes('race:' + id)) continue;
    const r = rivals[id] ?? { beats: 0, step: 0, rematch: null, tries: 0 };
    rivals[id] = r;
    const story = STORIES[id];
    if (race.rematch === id) {
      if (r.step < 2 || r.rematch === 'won') continue; // (a rematch the story has not offered, or already won)
      if (ahead.has(id)) {
        r.rematch = 'won'; r.step = 3; r.beats += 1;
        events.push({ type: 'won', rival: id, text: story.won, car: story.car });
      } else {
        r.tries += 1;
        events.push({ type: 'lost', rival: id, text: story.lost });
      }
      continue;
    }
    if (!ahead.has(id)) continue;
    r.beats += 1;
    if (r.step < 1) { r.step = 1; events.push({ type: 'line', rival: id, text: story.first }); }
    if (r.beats >= BEATS_FOR_OFFER && r.step < 2) { r.step = 2; events.push({ type: 'offer', rival: id, text: story.name.split(' ')[0] + ' wants a rematch.', home: story.home }); }
  }
  return { rivals, events, counted: true };
}

/** What a rival card shows: { beatenText, offer (the rematch is open), won, step, home }. */
export function rivalCard(id, r = { beats: 0, step: 0, rematch: null, tries: 0 }) {
  const shown = Math.min(BEATS_FOR_OFFER, r.beats);
  return { id, name: STORIES[id].name, style: STORIES[id].style, beatenText: 'Beaten ' + shown + ' of ' + BEATS_FOR_OFFER,
    offer: r.step === 2 && r.rematch !== 'won', won: r.rematch === 'won', step: r.step, tries: r.tries, home: STORIES[id].home, car: STORIES[id].car };
}
