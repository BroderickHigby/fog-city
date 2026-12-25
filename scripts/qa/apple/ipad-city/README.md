# How far does the full city get on a real iPad or iPhone?

A test build for one's own device, never for players: the app keeps its own game (the small race) behind its icon, and
beside it lie copies of the full city that only a test opens.

```sh
node waterfront/phone-race/build.mjs SMALL --tour           # the app's own game
node waterfront/build.mjs --public-release CITY             # the full city
node scripts/qa/apple/ipad-city/make.mjs OUT --app SMALL --city today=CITY --revision HASH
```

`OUT` is then the game folder of the app (`FOG_CITY_SITE_DIR`, `ios/README.md`), built for a device with the usual
development signing. It is an update of the app that is there: the saved game stays, and the test writes nothing into it.

Start a test with the app's launch option `--game-query`:

| Options | What happens |
|---|---|
| `city=today&probe=tour&minutes=10&perf=1&mute=1&mp=0&board=0` | the city drives itself, silent |
| the same with `probe=race` | one race after the other, the car drives itself |
| the same with `probe=still` | only the menu |
| `city=today&limit=page` | how much plain memory a page may hold before the system stops it |
| `city=today&limit=graphics` | the same for pictures on the graphics chip |
| `city=today&limit=stairs` | both, in use all the time, 100 MB more every 15 seconds |

Each second a line goes into the app's own log (`Documents/trace.jsonl`): frames, longest frame, place, speed, draws,
shapes, pictures, files; in a memory test the MB that are held. The last line before a stop says how far it got. The size of
the processes at a stop is in the device's own `JetsamEvent` report. A touch on the screen ends the test and opens the app's
own game.
