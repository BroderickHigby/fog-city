# Daily shift: the day, the seed and the streak

Pure modules, no server: no DOM, no clock of their own, no `Math.random`, no import from another game file.

- `dayKey(date)`: the San Francisco calendar day of a `Date` or epoch ms, as `YYYY-MM-DD`. Never the device's day. Helpers: `isDayKey`, `addDays`, `daysBetween`.
- `endsAt(day)`: epoch ms of the next San Francisco midnight (the day is 23 h or 25 h long on the clock changes).
- `seedFor(day, dataVersion)`: the day's 32-bit seed. Change `dataVersion` whenever the fares or races change.
- `makeRng(seed)`: mulberry32 with `next()` (0 up to 1), `int(n)` (0 to n - 1) and `pick(list)`.
- `pickSorted(list, rng, count, keyOf)`: `count` different items; the list is sorted by key first, so load order does not matter.
- `createStreak({ storage, now })`: `finish({ total, rank, serverDay })`, `reset()`, and `state({ serverDay })` for `{ day, streak, longest, todayBest, history }`.
- Stores: `fog-city-daily.v1` (days, streak, longest, claimed rewards) and `fog-city-unlocks.v1` (append-only `{ kind, id, source }`). Rewards: `STREAK_REWARDS` (first values, yours to set).

```js
const day = dayKey(Date.now()), rng = makeRng(seedFor(day, DATA_VERSION)); // the same for every player
const fares = pickSorted(allFares, rng, 5, (fare) => fare.id);              // always draw in the same order: fares, then races
const race = pickSorted(allRaces, rng, 1, (race) => race.id)[0];
const streak = createStreak({ storage: store, now: Date.now });             // `store` as in main.js; null keeps the streak in memory
const done = streak.finish({ total: shiftCents });                          // at the end of the shift; add `rank` or `serverDay` when known
if (done.reward) await meter.adjust('daily-streak:' + done.reward.day, done.bonusCents);
```
