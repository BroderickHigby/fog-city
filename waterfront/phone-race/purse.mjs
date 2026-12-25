// The game money: an entry of $1,000 for every race, and first place gets it back with $1,000 more. It is only a number in this
// game: nobody can buy it or get anything for it. Who has less than the entry races for free. Pure: no DOM, no clock.
//
//   purse.enter();  const won = purse.settle(place);   // won: 1000 or -1000; purse.money
const KEY = 'fogcity.phone.purse';
export const PURSE = Object.freeze({ start: 5000, entry: 1000, prize: 1000 });

/** $12,000; with `sign` as a change: +$1,000 or −$1,000. */
export const dollars = (n, sign = false) => `${n < 0 ? '−' : sign && n > 0 ? '+' : ''}$${Math.abs(n).toLocaleString('en-US')}`;

/** `storage`: localStorage, or null for a race that must not be remembered. */
export function createPurse(storage = null) {
  let money = PURSE.start, stake = null; // (stake: what this race can cost; null: no race is open)
  try { const kept = JSON.parse(storage?.getItem(KEY) ?? 'null')?.money; if (Number.isInteger(kept) && kept >= 0) money = kept; } catch { /* storage is optional */ }
  /** The race is over: only now anything is written, so one that the game itself broke off costs nothing. */
  function close(change) {
    stake = null; money += change;
    try { storage?.setItem(KEY, JSON.stringify({ money })); } catch { /* storage is optional */ }
    return change;
  }
  return {
    get money() { return money; },
    /** What the next race costs. */
    get entry() { return money < PURSE.entry ? 0 : PURSE.entry; },
    /** What the race that runs now costs whoever does not win it. */
    get atStake() { return stake ?? 0; },
    /** Go. */
    enter() { stake = money < PURSE.entry ? 0 : PURSE.entry; },
    /** The player is in at `place`. Returns what it changed. */
    settle(place) { return stake === null ? 0 : close(place === 1 ? PURSE.prize : -stake || 0); },
    /** The player gives the race up. */
    leave() { return stake === null ? 0 : close(-stake || 0); },
    /** This race does not count. */
    void() { stake = null; },
  };
}
