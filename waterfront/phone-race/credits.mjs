// The credits of the small phone game: of the full game's list only what this game holds, and its four songs.
import { appStoreCredits } from '../credits/credits-data.mjs';

const CC_BY_3 = 'https://creativecommons.org/licenses/by/3.0/', CC_BY_4 = 'https://creativecommons.org/licenses/by/4.0/';
/** Things of other parts of the city, and sounds that the small game does not play. */
const ELSEWHERE = /Dragon Gate|Sing Chong|Osaka Way|Castro Theatre|City Lights|Longshore|^(?:Inline-four|Kerb|Crash|Underbody)/;

export const SONG_CREDITS = Object.freeze([
  { file: 'foolish-game', what: 'Foolish Game (Levihica Remix), without 28 seconds of its intro', who: 'Attic Ella featuring snowflake', licence: 'CC BY 3.0', licenceUrl: CC_BY_3, url: 'https://ccmixter.org/files/Levihica/47591' },
  { file: 'funkorama', what: 'Funkorama', who: 'Kevin MacLeod (incompetech.com)', licence: 'CC BY 4.0', licenceUrl: CC_BY_4, url: 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100474' },
  { file: 'this-beat', what: 'This Beat', who: 'Alex (AlexBeroza) featuring Donnie Ozone', licence: 'CC BY 3.0', licenceUrl: CC_BY_3, url: 'https://ccmixter.org/files/AlexBeroza/41314' },
  { file: 'origami', what: 'Origami', who: 'Scott Buckley (www.scottbuckley.com.au)', licence: 'CC BY 4.0', licenceUrl: CC_BY_4, url: 'https://www.scottbuckley.com.au/library/origami/' },
]);

/** The groups of credits, in the form that credits/render.mjs shows. `photos`: the address of the page with the photographs. */
export function phoneCredits(photos) {
  const groups = appStoreCredits().map((group) => ({
    ...group,
    entries: group.entries.filter((it) => !ELSEWHERE.test(it.what)).map((it) => ({ ...it, what: it.what.replace('Riptide Spider body', 'The open two-seater’s body').replace('Walkers, runners and drivers', 'The driver') })),
    more: group.title === 'Photograph textures' ? group.more.map((it) => ({ ...it, href: photos })) : [],
  }));
  return [{ title: 'Music', note: 'Matched in loudness and encoded again for the game.', entries: [...SONG_CREDITS] }, ...groups];
}
