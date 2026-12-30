// The words of a player's request: what may be kept, and which requests say the same thing. Pure, no
// network. The requests end up as public GitHub issues, so what identifies a person or acts on GitHub is
// taken out here, before anything is stored: links, email addresses, phone numbers, @names, and every
// character that Markdown or GitHub reads as more than text.

export const MAX_WORDS_LENGTH = 600;
export const MIN_WORDS_LENGTH = 8;

const LINK = /\b(?:[a-z][a-z0-9+.-]*:\/\/|www\.)\S+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|dev|app|fun|gg|co|me|xyz|ru|cn|info|biz|tv|ly|ai)\b(?:\/\S*)?/gi;
const EMAIL = /[^\s@<>()]+\s?@\s?[^\s@<>()]+\.[a-z]{2,}/gi;
// (how an address sounds when it is said aloud: "sam at example dot com")
const SPOKEN_EMAIL = /\b[\w.+-]+ at [\w-]+ dot (?:com|net|org|io|co|edu|gov|me)\b/gi;
const PHONE = /(?:\+?\d[\s().-]{0,2}){9,15}\d?/g;
const AT_NAME = /@[\w-]+/g;

/** A player's words as plain text that is safe to publish, on one line. */
export function plainWords(text) {
  return String(text ?? '').normalize('NFKC')
    .replace(EMAIL, ' (removed) ').replace(SPOKEN_EMAIL, ' (removed) ').replace(LINK, ' (removed) ')
    .replace(PHONE, ' (removed) ').replace(AT_NAME, ' (removed) ')
    // (an issue number would link one issue to another: "GH-12" too)
    .replace(/\bGH-(?=\d)/gi, 'GH ')
    // (only letters, digits and plain punctuation: no Markdown, no HTML, no hidden or direction characters)
    .replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...')
    .replace(/[^\p{L}\p{M}\p{N} .,!?'"():;%$&+/-]/gu, ' ')
    .replace(/\s+/g, ' ').replace(/ ([.,!?])/g, '$1').trim()
    .slice(0, MAX_WORDS_LENGTH).trim();
}

// Whole words with their endings, after letter swaps ("sh1t"). Whole words only: a request talks about
// Coit Tower, cockpits and suspicious cars, and a player who is refused for those does not come back.
const OFFENSIVE = new RegExp('^(?:' + [
  'mother?fuck\\w*', 'fuck\\w*', 'fck\\w*', 'phuck\\w*', '(?:bull)?shit\\w*', 'cunts?', 'bitch(?:es|y)?', 'dick(?:s|head\\w*)?', 'cocks?', 'cocksuck\\w*',
  'puss(?:y|ies)', 'whores?', 'sluts?', 'slutty', 'nazis?', 'hitler', 'fag(?:s|got\\w*)?', 'nigg(?:a|as|er|ers|az)', 'retard(?:s|ed)?', 'rap(?:e|ed|es|ing|ist|ists)',
  'twats?', 'wank(?:er|ers|ing)?', 'ass(?:es)?', 'assholes?', 'arseholes?', 'kikes?', 'spics?', 'chinks?', 'trann(?:y|ies)', 'gooks?', 'pakis?',
  'porn\\w*', 'penis(?:es)?', 'vaginas?', 'dildos?', 'blowjobs?', 'handjobs?', 'cum(?:s|shot\\w*)?', 'jizz', 'tits?', 'titt(?:y|ies)', 'boobs?', 'nudes?', 'kys',
].join('|') + ')$');
const SWAPS = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i' };

export function isOffensive(text) {
  return String(text ?? '').normalize('NFKC').toLowerCase().split(/[\s,.?;:"()/-]+/).some((word) => {
    const swapped = [...word.replace(/!+$/, '')].map((c) => SWAPS[c] ?? c).join('').replace(/[^a-z]/g, '');
    return OFFENSIVE.test(swapped);
  });
}

/** Why these words cannot be sent, as a line for the player, or null when they can. */
export function wordsProblem(text) {
  const plain = plainWords(text);
  if (plain.replaceAll('(removed)', '').replace(/[^\p{L}]/gu, '').length < MIN_WORDS_LENGTH) return 'Say a little more, so we know what to change.';
  if (isOffensive(text)) return 'Say it without the swear words, please. Everyone can read these.';
  return null;
}

// ------------------------------------------------------------------------------ titles and repeats
const OPENERS = /^(?:(?:um+|uh+|ah+|er+|hey|hi|hello|ok(?:ay)?|so|well|yeah|yes|please|also|and|but|like|just|basically|honestly)[,. ]+)+/i;

/** An issue's title from a request: its first thought, short, with no "um, hey". */
export function titleOf(text) {
  const plain = plainWords(text).replace(OPENERS, '');
  const first = /^.{12,}?[.!?](?= |$)/.exec(plain)?.[0] ?? plain;
  let title = first.replace(/[.!? ]+$/, '');
  if (title.length > 90) title = title.slice(0, 90).replace(/\s+\S*$/, '') + '...';
  return title ? title[0].toUpperCase() + title.slice(1) : 'A request with no words';
}

const COMMON = new Set(('a an the and or but if so to of in on at for from with by as is are was were be been it its this that these those there here i me my we us our you your they them their he she '
  + 'can could should would will do does did have has had not no yes please want wants wanted like need needs make makes making add adds added get gets let lets more really very just also some any when where what which '
  + 'how game games thing things maybe think good great cool nice better um uh hey ok okay able way lot bit kind sort im id ive dont doesnt isnt cant wont thats theres its removed put see have having').split(' '));
const stem = (w) => (w.length > 4 ? w.replace(/(?:ings?|ers?|ed|es|s|ly)$/, '') : w.replace(/s$/, '')).replace(/(.)\1$/, '$1').replace(/e$/, '');

/** The words that carry a request's meaning, each once. */
export function keyWords(text) {
  return new Set(plainWords(text).toLowerCase().replace(/'/g, '').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 && !COMMON.has(w)).map(stem));
}

/** How alike two requests are, 0 to 1: shared key words over all key words, but a short one inside a long one counts too. */
export function likeness(a, b) {
  const x = keyWords(a), y = keyWords(b);
  if (!x.size || !y.size) return 0;
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  const all = shared / (x.size + y.size - shared), inside = shared >= 3 ? shared / Math.min(x.size, y.size) : 0;
  return Math.max(all, inside * .9);
}
export const SAME = .6;
