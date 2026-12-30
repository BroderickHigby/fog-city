// A player's spoken or typed request, made safe to keep and to show in public, and grouped with
// requests that ask for the same thing. Shared by the game (it shows the player what will be
// removed before they send) and by the feedback server (which checks again: the game can be
// bypassed). Plain functions, no DOM, no network.

export const LIMITS = Object.freeze({ minChars: 3, maxChars: 600, maxSeconds: 30 });
export const REMOVED = '[removed]';

// Order matters: an email holds an @handle and a link holds digits, so the wider ones go first.
const PERSONAL = [
  /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g,                                                  // email
  /\b(?:https?:\/\/|www\.)\S+/gi,                                                   // link
  /\b[\w-]+\.(?:com|net|org|io|gg|tv|me|co|app|dev|fun|xyz|us|uk|ca)(?:\/\S*)?\b/gi, // bare domain
  /(?:\+|\()?(?:\d[\s().-]*){7,}/g,                                                        // phone or a long digit run (cards, ids)
  /(?<![\w@])@[a-z0-9_.]{2,}/gi,                                                    // @handle
  // a numbered street address: "1234 Main Street", "55 Oak Ave", "12 W. 3rd St"
  /\b\d{1,6}\s+(?:[nsew]\.?\s+)?(?:(?!(?:on|in|at|to|of|for|and|the|from|near|down|up|by)\b)[a-z0-9']+\s+){0,3}(?:street|st|avenue|ave|road|rd|boulevard|blvd|lane|ln|drive|dr|court|ct|way|place|pl|terrace|ter)\b\.?/gi,
];

/** The text with personal details replaced by "[removed]", and how many were removed. */
export function scrubPersonal(text) {
  let out = String(text ?? '');
  let removed = 0;
  for (const pattern of PERSONAL) {
    out = out.replace(pattern, (match) => {
      // (a short number such as "a 2 lane road" or "60 mph" is not a phone number)
      if (/^[\s\d().+-]+$/.test(match) && match.replace(/\D/g, '').length < 7) return match;
      removed++;
      return REMOVED + (/\s+$/.exec(match)?.[0] ?? ''); // (the space after it stays)
    });
  }
  return { text: out, removed };
}

/** Control characters, direction overrides and runs of spaces out; trimmed. */
export function tidy(text) {
  return String(text ?? '')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Whether a request can be sent: null when it can, else a short reason the card shows.
 * The text is checked after tidy() and scrubPersonal().
 */
export function checkRequest(text) {
  const t = tidy(text);
  if (t.length < LIMITS.minChars) return 'Say a little more about what you would like to see.';
  if (t.length > LIMITS.maxChars) return `Please keep it under ${LIMITS.maxChars} characters.`;
  const letters = t.toLowerCase().replace(/[^a-z\p{L}]/gu, '');
  if (letters.length < 2) return 'Say a little more about what you would like to see.';
  const counts = new Map();
  for (const ch of letters) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  if (letters.length >= 8 && Math.max(...counts.values()) / letters.length > 0.6) return 'That looks like a test or a slip. Try again in your own words.';
  const words = t.toLowerCase().split(/[^\p{L}\p{N}']+/u).filter(Boolean);
  if (words.length >= 4) {
    const top = Math.max(...[...words.reduce((m, w) => m.set(w, (m.get(w) ?? 0) + 1), new Map()).values()]);
    if (top / words.length > 0.5) return 'That looks like a test or a slip. Try again in your own words.';
  }
  if (t.replaceAll(REMOVED, '').replace(/[^\p{L}]/gu, '').length < 3) return 'Say a little more about what you would like to see.';
  return null;
}

// ------------------------------------------------------------------------------------- grouping
// Words that say nothing about what is wanted ("please add a", "can we", "in the game").
const STOP = new Set(`a an the and or but if so to of in on at by for with from into onto about as is are was were be been
being it its this that these those there here i me my we us our you your he she they them their his her
can could would should will shall may might must do does did done have has had please pls plz add adding
added make making made put want wanted wants wish like love need needs get got let lets more some any
very really just also too game games fog city waterfront thing things stuff way able be ride riding drive
driving use using see seen there's it's i'd i'm we'd you'd what how when where why who which not no yes
im id email mail phone call text number contact cool fun awesome nice great good new lot lots maybe think thanks thank hey hi hello`.split(/\s+/));

// Same thing, other words: the first word of each set stands for the rest.
const SAME = [
  ['motorcycle', 'motorbike', 'moto', 'dirtbike'],
  ['car', 'cars', 'vehicle', 'automobile', 'auto'],
  ['music', 'song', 'songs', 'soundtrack', 'radio'],
  ['loud', 'louder', 'loudness'],
  ['quiet', 'quieter', 'soft', 'softer'],
  ['multiplayer', 'online', 'coop', 'friends'],
  ['police', 'cop', 'cops'],
  ['plane', 'airplane', 'aeroplane', 'jet'],
  ['boat', 'boats', 'ship', 'ferry'],
  ['crash', 'crashes', 'crashing', 'freeze', 'freezes', 'frozen', 'lag', 'laggy', 'stutter'],
];
const CANON = new Map();
for (const set of SAME) for (const w of set) CANON.set(w, set[0]);

function stem(word) {
  if (CANON.has(word)) return CANON.get(word);
  let w = word;
  if (w.length > 4 && w.endsWith('ies')) w = w.slice(0, -3) + 'y';
  else if (w.length > 3 && w.endsWith('es') && /(?:ch|sh|x|z|ss)es$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  return CANON.get(w) ?? w;
}

/** The words of a request that say what is wanted, stemmed and folded together, sorted. */
export function topicWords(text) {
  const words = tidy(text).toLowerCase().replaceAll(REMOVED, ' ').split(/[^\p{L}\p{N}']+/u)
    .map((w) => w.replace(/^'+|'+$/g, ''))
    .filter((w) => w.length > 1 && !STOP.has(w));
  return [...new Set(words.map(stem).filter((w) => !STOP.has(w)))].sort();
}

/** How alike two sets of topic words are, 0 to 1 (Jaccard). */
export function likeness(a, b) {
  if (!a.length || !b.length) return 0;
  const B = new Set(b);
  const both = a.filter((w) => B.has(w)).length;
  return both / (a.length + b.length - both);
}

export const SAME_GROUP = 0.5;

/**
 * The group a request belongs to: the most alike of `groups` ({ id, words }) at SAME_GROUP or above,
 * else null (it starts a group of its own).
 */
export function pickGroup(words, groups) {
  let best = null, bestScore = SAME_GROUP - 1e-9;
  for (const g of groups) {
    const s = likeness(words, g.words);
    if (s > bestScore) { best = g; bestScore = s; }
  }
  return best;
}

// ------------------------------------------------------------------------------- public quoting
/**
 * A request as it may appear in a public GitHub issue: plain text, quoted, with nothing that
 * pings, links or formats. Strangers write it, so it is never trusted as Markdown.
 */
export function publicQuote(text) {
  const plain = scrubPersonal(tidy(text)).text
    .replace(/@/g, '@\u200b')                       // no @mention reaches anyone
    .replace(/#(?=\d)/g, '#\u200b')                 // no issue cross-reference
    .replace(/:\/\//g, ':\u200b//')                 // no live link
    .replace(/[\\`*_{}[\]()<>|~!]/g, (c) => '\\' + c); // no Markdown or HTML
  return plain.split('\n').map((line) => '> ' + line).join('\n');
}

// ------------------------------------------------------------------------------- spoken kind
const SPOKEN_KIND = [
  ['bug', /^\s*(?:(?:i (?:want|have|need) to )?(?:report a |submit a )?bug(?: report| fix)?|there(?:'s| is) a bug)\b[\s,.:;!-]*/i],
  ['feature', /^\s*(?:(?:i (?:want|have) a )?(?:feature(?: request| idea)?|idea|request)|i have an idea)\b[\s,.:;!-]*/i],
  ['question', /^\s*(?:(?:i have a |quick )?question)\b[\s,.:;!-]*/i],
];

/**
 * A player may start by saying what it is ("feature request, add boats"). Returns the kind they named
 * (or null) and the words after it.
 */
export function kindFromSpeech(text) {
  for (const [kind, pattern] of SPOKEN_KIND) {
    const m = pattern.exec(text);
    if (m && m[0].trim()) {
      const rest = text.slice(m[0].length).trim();
      return { kind, text: rest ? rest[0].toUpperCase() + rest.slice(1) : '' };
    }
  }
  return { kind: null, text };
}
