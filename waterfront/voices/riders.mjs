// The three voices of the taxi's riders. A rider keeps one voice for the whole ride: a story line (story/voices.js) and a shout when
// the player bumps into a car (bumps/lines.mjs) come from the same mouth. Pure.
export const RIDERS = Object.freeze(['rider-1', 'rider-2', 'rider-3']);
export const riderOf = (tripId) => { let h = 7; for (const c of String(tripId ?? '')) h = (h * 31 + c.charCodeAt(0)) >>> 0; return RIDERS[h % RIDERS.length]; };
