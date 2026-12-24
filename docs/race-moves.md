# Race moves: what we took from the best arcade racers

Written 2026-12-23. The code is `waterfront/race/moves.mjs`. The numbers are at the top of that file.

## What the sources say

- **Reckless driving pays in boost.** In Burnout 3, drifts, near misses and oncoming lanes earn boost, and
  knocking out a rival is the quickest way to fill the meter.
  ([Wikipedia](https://en.wikipedia.org/wiki/Burnout_3:_Takedown))
- **Boost chains reward clean driving.** Burnout Dominator pays a player who drains a full meter without a
  stop ([Wikipedia](https://en.wikipedia.org/wiki/Burnout_Dominator)). In Dangerous Driving, chained boosts
  raise the top speed until the player crashes
  ([PlayStation Blog](https://blog.playstation.com/2019/04/04/dangerous-driving-10-ways-the-creators-of-burnout-are-enhancing-arcade-racers/)).
- **A slipstream ends in a burst of speed.** In most Mario Kart games, a driver who follows a kart for some
  time gets a speed boost to pass it. ([Super Mario Wiki](https://www.mariowiki.com/Slipstream))
- **Close races are exciting, but the lead must stay fun.** Rubber-banding keeps a race close. It fails when
  the leader cannot use the best part of the game.
  ([Game Developer](https://www.gamedeveloper.com/design/rubber-banding-as-a-design-requirement))

## What Fog City already had

Three drift levels with an exit push, a four-pip NOS meter, NOS for a drift, a draft, a near miss and a good
launch, rivals that can be spun, and a rubber band.

## What this adds

| Move | How | What it pays |
|---|---|---|
| Slingshot | Follow a car closely for 1.2 s, then pull out | A free push of 2 m/s, for the rivals too |
| Spinout | Hit a rival behind its rear axle so that it spins or rolls | One NOS pip (25) |
| Full burn | Four bursts end to end with no crash | One NOS pip (25) |
| Big air | 0.55 s or more off the ground and a clean landing | 5 to 10 NOS |
| Pass | Stay ahead of a rival for 1 s | The callout only |
| Photo finish | A rival within 0.3 s at the line | The margin in the result |

Each move also works for the leader, except the slingshot and the pass.

## Balance

The first version paid NOS for each pass and a 3 m/s slingshot, for the player only. Races got too easy: on
the main course Dax beat the test driver in 2 of 12 races, against 6 of 12 before. So a pass now pays no
NOS, the slingshot is 2 m/s, and the seven rivals have the same slingshot (`rival-driver.mjs`). The headless races
(`field-race.mjs`, `duel.mjs`) step the same moves as the game, so `field-table.mjs` and `duel-table.mjs`
measure them.

The field also drives 1% faster (`FIELD_PACE`), and the opening race and the main course have a small pace of
their own, because the test driver still got a little more from the moves than the rivals did. A rival holds its
slingshot back when a corner is close, or it runs wide at the Lombard hilltop.

Result over 144 races on 11 courses (`field-table.mjs`, the test driver's average place): 2.5 before, 2.6 after.
It wins 38% before and 40% after; Dax beats it in 45% before and 42% after. One on one (`duel-table.mjs`, 20
races), Dax wins 13; he won 7 before. The opening race: average place 2.0 before, 1.8 after, 4 wins of 12 in both.
