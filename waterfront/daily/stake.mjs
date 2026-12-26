// S3, the daily shift's race against Dax: its $1,000 stake in words. Pure: no DOM.
// The day's race is a staked race (race/settle.mjs): the wallet wins or loses $1,000 against Dax. The daily
// total (fares and purse) leaves the stake out, so both cards say it (owner, 2026-12-14: keep the stake, show it).
export const STAKE_DOLLARS = 1000;

/** The start card's line about the race. */
export const STAKE_WARNING = 'The race is against Dax for $1,000: win it or lose it.';

/** The end card's line for the stake the race settled (cents: +100000, -100000, or 0 for none). */
export function stakeText(cents) {
  if (!Number.isFinite(cents) || cents === 0) return null;
  const dollars = Math.round(Math.abs(cents) / 100).toLocaleString('en-US');
  return 'Race vs Dax: ' + (cents > 0 ? '+' : '-') + '$' + dollars;
}

/** The stake a finished daily race settled (race.info().deltaCents), or 0 when it settled none. */
export const settledStake = (info) => (Number.isFinite(info?.deltaCents) ? info.deltaCents : 0);
