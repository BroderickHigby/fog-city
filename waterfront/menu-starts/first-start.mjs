// Which start this visit gets, known before the first paint: the loading photo shows the place where the race begins.
//
// The page draws its start as it opens (../sticky/opening-starts.mjs). The menu script is too late for that: the photo is asked
// for before it runs. So waterfront/build.mjs writes this text into the page's head, in front of index.html's own first script,
// and ./index.js takes the answer (window.__fcStart); it draws only on a page without it (the dev server's).
// The rules have one home: the text is made of their own functions, with the names that they use.
import { DRAWN_STARTS, FERRY_START, OPENING_STARTS, STARTS_KEY, drawStart, namedStart, openingStartFor } from '../sticky/opening-starts.mjs';
import { openingWanted } from '../sticky/opening-course.mjs';
import { OWN_START, firstRace } from './pick.mjs';

/** The script: sets window.__fcStart to the id of the opening race, or to null on a page that starts somewhere else. */
export function firstStartText() {
  const names = { FERRY_START, STARTS_KEY, DRAWN_STARTS, OWN_START, OPENING_STARTS: Object.fromEntries(Object.keys(OPENING_STARTS).map((id) => [id, 1])) };
  return `window.__fcStart = (() => {
const ${Object.entries(names).map(([name, value]) => `${name} = ${JSON.stringify(value)}`).join(', ')};
${[drawStart, namedStart, openingStartFor, openingWanted, firstRace].map(String).join('\n')}
let storage = null;
try { storage = localStorage; } catch { /* none: drawn afresh each visit */ }
return firstRace(new URLSearchParams(location.search), { storage, automated: Boolean(navigator.webdriver) });
})();`;
}
