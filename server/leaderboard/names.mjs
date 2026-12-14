// Player names: the automatic friendly name, the rename rules and the profanity filter.
import { randomInt } from 'node:crypto';

const PREFIXES = ['FogRunner', 'BayDrifter', 'HillClimber', 'PierRacer', 'MarinaDash', 'CableSprinter',
  'WharfRocket', 'GoldenGlider', 'MissionMover', 'EmbarcaderoAce', 'PresidioPilot', 'SunsetSlider'];

/** A friendly name such as "FogRunner-4821". */
export function friendlyName(pick = randomInt) {
  for (;;) {
    const name = PREFIXES[pick(PREFIXES.length)] + '-' + String(pick(10_000)).padStart(4, '0');
    if (!isProfane(name)) return name;
  }
}

export const NAME_RULE = /^[A-Za-z0-9][A-Za-z0-9_-]{2,19}$/;

/** The key names are unique by: case and separators do not count. */
export const nameKey = (name) => name.toLowerCase().replace(/[_-]/g, '');

// A short base list. The check folds case, separators and common letter swaps first, so
// "B-a_D_w0rd" matches "badword". Extend the list here; tests cover the folding.
// (only words that do not sit inside ordinary words or names: "Scunthorpe" is a known cost of "cunt")
const BLOCKED = ['fuck', 'shit', 'cunt', 'bitch', 'dick', 'cock', 'pussy', 'whore', 'slut', 'nazi',
  'fag', 'nigg', 'retard', 'rape', 'twat', 'wank', 'bastard', 'asshole', 'kike', 'spic', 'chink',
  'tranny', 'porn', 'hitler', 'kkk', 'penis', 'vagina', 'dildo', 'blowjob', 'handjob', 'cumshot', 'jizz',
  'phuck', 'fck', 'shyt', 'cvnt', 'biatch'];
// Short words that are only bad as a whole word: "Big-Ass" is refused, "Bass-Player" and "Sussex-Sam" are not.
const WHOLE = new Set(['ass', 'asses', 'arse', 'sex', 'sexy', 'cum', 'cums', 'tit', 'tits', 'titty', 'titties', 'boob', 'boobs',
  'anal', 'anus', 'piss', 'pissed', 'dyke', 'paki', 'kys', 'fuk', 'fuq', 'kunt', 'gook']);
const SWAPS = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', 9: 'g', '@': 'a', $: 's', '!': 'i' };

export const fold = (text) => text.toLowerCase().split('').map((c) => SWAPS[c] ?? c).join('').replace(/[^a-z]/g, '');
const collapse = (text) => text.replace(/(.)\1+/g, '$1');

/** The words of a name: the pieces between - and _, and at camelCase ("BigAss99" -> "Big", "Ass99"). */
const tokens = (name) => name.replace(/([a-z])(?=[A-Z])/g, '$1 ').split(/[\s_-]+/).filter(Boolean);

/** Whether a word of a name is a WHOLE word, with letter swaps ("a55") or digits around it ("Ass99"). */
function wholeWord(token) {
  // (a word of digits alone, such as the 7175 in "Racer-7175", says nothing)
  const asIs = /[a-z]/i.test(token) ? fold(token) : '', bare = fold(token.replace(/^\d+|\d+$/g, ''));
  return WHOLE.has(asIs) || WHOLE.has(bare);
}

export function isProfane(name) {
  // (a word with doubled letters is matched in its short form, and the short form "nig" also sits in "night":
  // that one word is taken out first, so "Night-Rider" and "Midnight-Cab" are fine)
  const plain = fold(name), short = collapse(plain).replaceAll('night', ' ');
  return BLOCKED.some((word) => plain.includes(word) || (collapse(word).length >= 3 && short.includes(collapse(word))))
    || WHOLE.has(plain) || tokens(name).some(wholeWord);
}

/** Why a requested name is refused, or null when it is fine. */
export function nameProblem(name) {
  if (typeof name !== 'string' || !NAME_RULE.test(name)) return 'Use 3 to 20 letters, digits, - or _, starting with a letter or digit.';
  if (isProfane(name)) return 'Pick a different name.';
  return null;
}
