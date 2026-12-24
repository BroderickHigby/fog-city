// The rules for online play, and the player's "I agree". App Review asks an app whose players see each
// other's words (here: driver names) to make each player agree to terms that say there is no tolerance
// for offensive content or abusive players, before they play online (App Store Review Guideline 1.2).
// Inside the Mac, iPhone and iPad apps the game makes no online account and joins no lobby until the
// player agrees (multiplayer/index.js, profile/api.mjs); the question is asked in the Multiplayer and
// Leaderboard panels (online-safety/ask.js askRules). On the website the rules are on the support page
// and nothing is asked; ?rules=1 asks there too (tests). No DOM: storage is localStorage when the page
// has one.
import { inApp } from './accounts.mjs';

/**
 * The rules that the player agrees to, by version. Never edit a published version: add a new one and point
 * RULES_VERSION at it. A player who agreed to an older version is asked again. Keep the words in step with
 * the support page (waterfront/support/index.html, "What are the rules for online play?").
 */
export const RULES_TEXTS = Object.freeze({
  '2026-12-15': 'Other players see your driver name and your car. Choose a name that is not offensive and is not your real name. Do not cheat, and do not spoil the game for other drivers. We have no tolerance for offensive names or abuse: we reset a name that breaks these rules, and we close the account of a player who abuses others. You can report and hide any driver.',
});
export const RULES_VERSION = '2026-12-15';
/** All the rules, on the support page (the apps open it in the browser, the website in a new tab). */
export const RULES_PAGE = 'https://fogcity.fun/support/#rules';
const KEY = 'fogcity.rules.v1'; // { version, at }: the rules this device agreed to, and when

let storage; // (undefined until first used: localStorage, or what useRulesStorage was given)
let agreedHere = false; // (a page with no storage, such as private mode: the answer lasts this page)
const listeners = new Set();

function store() {
  if (storage === undefined) { try { storage = globalThis.localStorage ?? null; } catch { storage = null; } }
  return storage;
}
/** Tests: keep the answer in `s` (null: nowhere), starting with no answer on this page. */
export function useRulesStorage(s) { storage = s; agreedHere = false; }

/** Whether this page asks for the rules before online play: inside the apps always, elsewhere with ?rules=1. */
export function rulesAsked({ app = inApp(), search = globalThis.location?.search ?? '' } = {}) {
  return app || new URLSearchParams(search).get('rules') === '1';
}
/** Whether the player agreed to the rules of RULES_VERSION on this device. */
export function rulesAgreed() {
  if (agreedHere) return true;
  try { return JSON.parse(store()?.getItem(KEY) ?? 'null')?.version === RULES_VERSION; } catch { return false; }
}
/** Whether online play waits for the player's "I agree": the game makes no online account until then. */
export const needsRules = (options) => rulesAsked(options) && !rulesAgreed();

/** The player chose "Agree and play online": kept on this device with the version and the time. */
export function agreeToRules(now = Date.now()) {
  agreedHere = true;
  try { store()?.setItem(KEY, JSON.stringify({ version: RULES_VERSION, at: new Date(now).toISOString() })); } catch { /* private mode: this page only */ }
  for (const fn of [...listeners]) { try { fn(); } catch (error) { console.warn('online rules:', error); } }
}
/** fn() runs when the player agrees, in any panel. Returns the function that stops it. */
export function onRulesAgreed(fn) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
