# The small phone race

One race through the real San Francisco, from the Ferry Building to Marina Boulevard (3 miles), and the way back as the next one. It is a game of its own, made for a phone: the [iPhone and iPad app](../../ios/README.md) carries it, and fogcity.fun/race/ serves it. The full city needs about 2 GB there, and iOS stops such a page. This race holds about 750 MB on an iPad Pro of 2018 and draws 60 frames a second there.

The street has a second piece, from the Marina along Crissy Field to the Golden Gate Bridge (2.5 miles). With it there are four races in a row, to the bridge and back. The normal build does not have it yet: it needs ten good minutes on a real iPhone first.

The streets, houses, cars, rivals, engine sounds and handling are the full game's own. What is different: all of it loads before the start, only what one can see from the course is there, and the street comes from two packed files.

## How it plays

- **Two thumbs.** The left one steers. The right one has Gas, Brake with Drift, Boost and, while one is loaded, Rocket as one joined control and slides between them without lifting. Brake pressed before a corner slows the car to the corner's speed and slides it round. "Automatic gas" in the pause gives the gas and the brakes to the car.
- **$1,000 a race.** The race costs $1,000 of game money and the winner gets $2,000 back. Somebody without money races for free. It is never real money.
- **One race after the other.** The next one begins some seconds after the finish, the other way along the street and with other drivers. A touch stops it, and Menu is always there.
- **Rivals who fight.** One at a time comes beside the player, leans away as a sign, and slams. Who brakes or boosts away is not hit. An attack never ends the player's race. The levels aim at one win in four races for a new player, and each win makes the next race harder.
- **A rocket launcher.** It stands on the rear deck. One tap fires, nobody has to aim: the rocket takes the nearest car ahead and follows the bends of the street. The car that it hits flies up out of a ball of fire, rolls, stands up and drives on some seconds later. Only cars are thrown, nobody is hurt.
- **Hard crashes.** From 36 mph on a hit throws the car off the road: it rolls over in the air, bangs down, slides and drives on after about two seconds with a weak engine. The dent stays until the race is over. Nobody is ever hurt.

## Build and look

```sh
node waterfront/phone-race/build.mjs EMPTY_DIR          # as the app carries it, about 50 MB
node waterfront/phone-race/build.mjs EMPTY_DIR --web    # as the website serves it: the street in two parts, the start's files first
node waterfront/phone-race/build.mjs EMPTY_DIR --tour   # both pieces of the street, about 67 MB: index.html and gate.html (with --web too)
python3 -m http.server 4180 --bind 127.0.0.1 -d EMPTY_DIR
```

`FC_PROFILE_BUILD=1` keeps the names in the program. `FC_PHONE_STREET=DIR` takes other street files than `street/`, `FC_PHONE_STREET_GATE=DIR` than `gate/street/`. `FC_COURSE=gate` builds the second piece alone. The options for tests, for example `?drive=1&minutes=10` (the race drives by itself), are at the top of [main.js](main.js).

## Rules that keep it alive on a phone

Each of them was a crash, a stop or a slow picture on a real device first.

- **Everything loads before the race.** Nothing loads and no program compiles while somebody drives ([warm.js](warm.js)).
- **Page and graphics together stay under 900 MB.** Pictures cost most: a small thing gets a tone for each corner instead.
- **Few draws.** Each one costs the page and then WebKit's graphics process time, one after the other. Parts without a picture are one shape ([one-shape.js](one-shape.js)): a rival is 4 draws, all people are 3.
- **A shader with `discard` is drawn last.** Apple's chip cannot skip what lies behind it.
- **Never write to a paused sound engine.** WebKit keeps every value. Change a sound only through [glide.ts](../../src/audio/glide.ts).
- **After one failure the page says so and waits.** It never starts again by itself.
- The picture's size follows the frame rate, one size for the start line and one for the road, kept for each build ([governor.mjs](governor.mjs)).

## What is where

| File | What it does |
|---|---|
| [main.js](main.js) | The start, the screens and one frame |
| [race.mjs](race.mjs) | The race without a picture: the player, the rivals, who waits and who fights, the finish. Node runs it in the tests |
| [gaps.mjs](gaps.mjs), [results.mjs](results.mjs) | Gaps in seconds of a timetable; the ten levels and the best times |
| [rough.mjs](rough.mjs), [drivers.mjs](drivers.mjs) | Who goes for the player, when and how; who drives in each race, and how quick on the straights |
| [purse.mjs](purse.mjs), [board.mjs](board.mjs), [next.mjs](next.mjs) | The game money; the board with the best times; the wait for the next race |
| [crash.mjs](crash.mjs), [dents.js](dents.js), [crash-view.js](crash-view.js) | What a hit does: which part of the car bends, what falls off, sparks, dust and sounds (no picture, Node runs it in the tests); the same drawn, with two more draws |
| [rockets.mjs](rockets.mjs), [rocket-fire.mjs](rocket-fire.mjs), [rocket-view.js](rocket-view.js) | When the launcher is loaded, how a rocket flies and whom it hits; the pieces of its fire and smoke (both without a picture, Node runs them in the tests); all of it drawn, with two more draws and no file |
| [way-back.mjs](way-back.mjs) | The same street the other way round |
| [easy-line.mjs](easy-line.mjs), [rails.mjs](rails.mjs), [help.mjs](help.mjs) | The smooth line the cars follow, the soft rails beside it, and the brake help for a thumb |
| [pedals.mjs](pedals.mjs), [controls.js](controls.js) | What the joined control does with Gas, Brake, Drift, Boost and Rocket; touch, keys and controller |
| [hud.js](hud.js), [buzz.mjs](buzz.mjs) | What one reads on the screen; the knock in the hand |
| [sound.js](sound.js), [songs.mjs](songs.mjs), [radio-watch.mjs](radio-watch.mjs) | Engine and radio; all songs as one file; each start begins with another song; a player that stands still is woken |
| [street.js](street.js), [stretches.mjs](stretches.mjs), [scene.js](scene.js) | The packed street, drawn by pieces; light, shadow and sky |
| [tour.mjs](tour.mjs), [gate/](gate/) | The way over both pieces. Each piece is a page of its own, because a phone has room for one street: the page gives everything back behind the next one's loading picture. `gate/` has the files of the second piece in the same places as this folder (`gate/looks/people.json` stands in for `looks/people.json`); what is not there is the first one's |
| [looks/](looks/) | Everything made from photos of the real street: road, walls, palms, people, parked cars, barriers, the finish. One module each: `build({ scene, … })` gives `{ update }` |
| [trace.js](trace.js), [cost.js](cost.js) | One line a second about the game (the app keeps it), and what each part of the street costs |
| [ahead.mjs](ahead.mjs), [visitors.mjs](visitors.mjs) | The website only: files asked for early, and anonymous counts |

## The files of the street

`street/` holds the baked street: `street-list.json`, `street-shapes.bin` and `street-pictures.bin`. [scripts/assets/phone-street](../../scripts/assets/phone-street/README.md) says how to make them again. `data/` holds the course and the part of the city's map that the cars need, made by [phone-route.mjs](../../scripts/assets/phone-route.mjs): run it again when the map changes, a test compares them. `looks/*.json` say where people, parked cars and other things stand.

When the start line looks different, take the loading pictures anew: serve a build and run [phone-cover.mjs](../../scripts/assets/phone-cover.mjs) (for the second piece: a build of it alone, and `FC_COURSE=gate`).

## Tests

`pnpm test:waterfront` runs every `*.spec-node.mjs`: whole races with test drivers, the course, the places of all things, the files. [thumbs.mjs](thumbs.mjs) has test players from new to very good: they show how hard the races are. [phone-visit.mjs](../../scripts/qa/waterfront/phone-visit.mjs) opens a built race in a browser and drives it.
