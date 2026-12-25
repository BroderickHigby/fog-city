// The way over both pieces of the street: from the Ferry Building to the Marina, on to the Golden Gate Bridge, and back again. Each
// piece is a page of its own (build.mjs --tour), and a phone holds the street of one of them only. After a race one button starts the
// next: in this page, or in the other one, which opens behind its loading picture and races at once.
const KEY = 'fogcity.phone.tour', FRESH_MS = 60_000; // (a note is for the page that opens now)
const ORDER = [['piers', false], ['gate', false], ['gate', true], ['piers', true]]; // [piece, the way back]

/**
 * here: the piece of this page. pages: { piece: address } of all pieces, or null for a build with this one alone. store: sessionStorage, or null.
 */
export function createTour({ here, pages = null, store = null, clock = () => Date.now() }) {
  const races = ORDER.filter(([piece]) => (pages ? pages[piece] : piece === here));
  return {
    /** The race after one that went this way: { piece, back, page: the address of its page or null for this one, words: what the button says }. */
    after(back) {
      const at = races.findIndex(([piece, turned]) => piece === here && turned === back), [piece, turned] = races[(at + 1) % races.length];
      return { piece, back: turned, page: piece === here ? null : pages[piece], words: piece !== here ? 'Next race' : turned ? 'Race back' : 'Race again' };
    },
    /** This page ends, and the page of the race `to` opens: `more` is what it should know. */
    leave({ piece, back }, more = {}) {
      try { store?.setItem(KEY, JSON.stringify({ piece, at: clock(), told: { back, ...more } })); } catch { /* storage is optional: the next page opens on its first picture */ }
    },
    /** What the page before this one told, once: { back, ... }, or null. */
    arrive() {
      try {
        const note = JSON.parse(store?.getItem(KEY) ?? 'null'); store?.removeItem(KEY);
        return note?.piece === here && Math.abs(clock() - note.at) < FRESH_MS ? note.told : null;
      } catch { return null; }
    },
  };
}
