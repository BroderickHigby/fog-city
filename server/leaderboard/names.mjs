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
// (a word here also refuses the names that hold it: "Scunthorpe" is a known cost of "cunt"; FINE below lets the common ones through)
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

/**
 * The words of a name: the pieces between - and _, at a camelCase step and at the end of a run of capitals
 * ("BigAss99" -> "Big", "Ass99"; "xXAssXx" -> "x", "X", "Ass", "Xx"; "SEXMachine" -> "SEX", "Machine"). Digits and
 * the swap signs stay in their word, so "Pi55Off" is "Pi55", "Off".
 */
const tokens = (name) => name.match(/[A-Z]+(?![a-z])\d*|[A-Z]?[a-z0-9@$!]+/g) ?? [];

// Ordinary words and names that hold a blocked word, or its short form ("nig" in "night"). They are taken out of
// the name before the check for blocked words, so "Night-Rider", "Grape-Soda" and "Spicy-Taco" are fine.
const FINE = ['night', 'nigel', 'nigeria', 'benign', 'grape', 'drape', 'scrape', 'trapez', 'therape', 'spicy', 'spice',
  'peacock', 'hancock', 'cockpit', 'cocktail', 'cockatoo', 'dickens', 'dickson', 'dickinson'];
const clear = (text) => FINE.reduce((left, word) => left.replaceAll(word, ' '), text);

/** Whether a word of a name is a WHOLE word, with letter swaps ("a55") or digits around it ("Ass99"). */
function wholeWord(token) {
  // (a word of digits alone, such as the 7175 in "Racer-7175", says nothing)
  const asIs = /[a-z]/i.test(token) ? fold(token) : '', bare = fold(token.replace(/^\d+|\d+$/g, ''));
  return WHOLE.has(asIs) || WHOLE.has(bare);
}

export function isProfane(name) {
  // (a word with doubled letters is also matched in its short form: "shiiit" is "shit")
  const whole = fold(name), plain = clear(whole), short = collapse(plain);
  return BLOCKED.some((word) => plain.includes(word) || (collapse(word).length >= 3 && short.includes(collapse(word))))
    || WHOLE.has(whole) || tokens(name).some(wholeWord);
}

/** Why a requested name is refused, or null when it is fine. */
export function nameProblem(name) {
  if (typeof name !== 'string' || !NAME_RULE.test(name)) return 'Use 3 to 20 letters, digits, - or _, starting with a letter or digit.';
  if (isProfane(name)) return 'Pick a different name.';
  return null;
}
