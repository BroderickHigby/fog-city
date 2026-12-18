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
const BLOCKED = ['fuck', 'shit', 'cunt', 'bitch', 'dick', 'cock', 'pussy', 'whore', 'slut', 'nazi',
  'fag', 'nigg', 'retard', 'rape', 'twat', 'wank', 'bastard', 'asshole', 'kike', 'spic', 'chink',
  'tranny', 'porn', 'hitler', 'kkk'];
const SWAPS = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', 9: 'g', '@': 'a', $: 's', '!': 'i' };

export const fold = (text) => text.toLowerCase().split('').map((c) => SWAPS[c] ?? c).join('').replace(/[^a-z]/g, '');
const collapse = (text) => text.replace(/(.)\1+/g, '$1');

export function isProfane(name) {
  const plain = fold(name), short = collapse(plain);
  return BLOCKED.some((word) => plain.includes(word) || (collapse(word).length >= 3 && short.includes(collapse(word))));
}

/** Why a requested name is refused, or null when it is fine. */
export function nameProblem(name) {
  if (typeof name !== 'string' || !NAME_RULE.test(name)) return 'Use 3 to 20 letters, digits, - or _, starting with a letter or digit.';
  if (isProfane(name)) return 'Pick a different name.';
  return null;
}
