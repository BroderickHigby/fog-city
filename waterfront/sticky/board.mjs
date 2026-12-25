// The leaderboard at the opening race's finish: a local stand-in with the interface the shared
// board will fill later (owner, 2026-11-29: a shared leaderboard, an automatic two-word username).
// The leaderboard client (waterfront/profile/, another build) can take over by exposing
//   globalThis.__fogProfile = { name(): string, board: { submit(entry): Promise, top(course, n): Promise<rows> } }
// before the finish. Until then the board lists this browser's own runs, stored locally.
// A row: { name, seconds, place, you (true for this player's runs), at (ms) }.
import { OPENING_COURSE } from './opening-course.mjs';

// The gameplay ID still selects the opening race. The hosted board and older
// saves use that ID for Pier 39 → Ferry Building, the opposite direction.
export const OPENING_RECORD = Object.freeze({ id: 'opening-ferry-marina-v3', shared: false });
export function courseRecord(id) {
  if (id === OPENING_COURSE.id) return OPENING_RECORD;
  // (an opening race away from the Ferry Building, race/opening-race.mjs: its field is a new player's, so its times stay on this device)
  return { id, shared: !String(id).startsWith(OPENING_COURSE.id + '-') };
}

const ADJECTIVES = ['Foggy', 'Salty', 'Golden', 'Breezy', 'Misty', 'Sunny', 'Hilly', 'Speedy', 'Mellow', 'Rolling', 'Bright', 'Windy'];
const ANIMALS = ['Otter', 'Sea Lion', 'Pelican', 'Parrot', 'Gull', 'Crab', 'Heron', 'Seal', 'Coyote', 'Raccoon', 'Hawk', 'Whale'];

/** An invented two-word name with a number, "Foggy Otter 42", from a 32-bit seed. */
export function autoName(seed) {
  const n = seed >>> 0;
  return ADJECTIVES[n % ADJECTIVES.length] + ' ' + ANIMALS[Math.floor(n / 12) % ANIMALS.length] + ' ' + (10 + Math.floor(n / 144) % 90);
}
/** A name the player typed: 3 to 20 letters, digits, spaces, dots, dashes; else null. */
export function cleanName(text) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  return /^[\p{L}\p{N} .'-]{3,20}$/u.test(t) ? t : null;
}

export const BOARD_KEY = 'fog-city-board.v1';
/** The local board: submit() keeps the best 10 runs of each course in storage; top() reads them. */
export function createLocalBoard(storage = null) {
  const read = () => { try { return JSON.parse(storage?.getItem(BOARD_KEY) ?? '{}') ?? {}; } catch { return {}; } };
  return {
    shared: false,
    async submit({ course, name, seconds, place }) {
      const all = read(), rows = [...(all[course] ?? []), { name, seconds, place, you: true, at: Date.now() }];
      all[course] = rows.sort((a, b) => a.seconds - b.seconds).slice(0, 10);
      try { storage?.setItem(BOARD_KEY, JSON.stringify(all)); } catch { /* optional */ }
      return all[course];
    },
    async top(course, n = 5) { return (read()[course] ?? []).slice(0, n); },
  };
}
/** The board to use: the profile client's shared board when it is there, else the local one. */
export function pickBoard(storage = null, profile = globalThis.__fogProfile) {
  return profile?.board ? { shared: true, submit: (e) => profile.board.submit(e), top: (c, n) => profile.board.top(c, n) } : createLocalBoard(storage);
}
