# Recorded engine loops

The player car's engine from real recordings (`src/audio/sample-engine.ts`, chosen per car in
`waterfront/car-sound.mjs`). `prepare.mjs` builds the loop sets in `public/audio/engine/` from the
CC0 recordings below. Every source is a Freesound public HQ MP3 preview (lossy), fetched from the
preview URL on its sound page with no account and no API key. `manifest.json` records each file's
URL, SHA-256, author, licence and the SHA-256 of the captured sound page the licence was read from.
`raw/` (the downloads and page captures) is not in git.

| Set | Recording | Author | Licence | Source page |
|---|---|---|---|---|
| `four` | 2.3 litre inline four on a dynamometer: steady clips at about 1,000, 1,300, 2,500 and 6,200 rpm at full load and at no load (two microphones: one foot behind the exhaust, and in the engine bay), and a loaded deceleration sweep on each microphone | Chippy569 | CC0 1.0 | https://freesound.org/people/Chippy569/sounds/162506/ https://freesound.org/people/Chippy569/sounds/162507/ https://freesound.org/people/Chippy569/sounds/162509/ https://freesound.org/people/Chippy569/sounds/162510/ https://freesound.org/people/Chippy569/sounds/162512/ https://freesound.org/people/Chippy569/sounds/162513/ https://freesound.org/people/Chippy569/sounds/162515/ https://freesound.org/people/Chippy569/sounds/162516/ https://freesound.org/people/Chippy569/sounds/162518/ https://freesound.org/people/Chippy569/sounds/162519/ https://freesound.org/people/Chippy569/sounds/162521/ https://freesound.org/people/Chippy569/sounds/162522/ https://freesound.org/people/Chippy569/sounds/162502/ https://freesound.org/people/Chippy569/sounds/162504/ |
| `v8` | 3.6 litre flat-plane V8, standing, recorder above the engine: idle, slow revs, blips to about 4,400 rpm | PritzProductions | CC0 1.0 | https://freesound.org/people/PritzProductions/sounds/241083/ |

The pack page of the dynamometer recordings: https://freesound.org/people/Chippy569/packs/9658/.

## Method (prepare.mjs, lib.mjs)

1. Decode at 48 kHz mono. Two microphones of one take are mixed at equal K-weighted loudness.
2. Measure the engine speed over the chosen window: the waveform's own repetition at the 720 degree
   cycle, one turn and one firing (autocorrelation, `trackCycle`), or a harmonic line followed
   through a sweep (`followLine`).
3. Warp the window so the firing phase advances at one constant rate: the loop holds one exact
   engine speed.
4. Cut a whole number of engine cycles. The overhang after the loop is crossfaded into its head
   (the law blends linear and equal power by the correlation), so the wrap is continuous.
5. A loop from one microphone is tone-matched (a linear-phase FIR, applied circularly) to the
   two-microphone loops of its set at its engine speed.
6. Closed-throttle loops where no recording holds that speed (marked `derived` in the manifest) are
   the pulling loop tone-matched to the set's real closed-throttle loops.
7. Level by K-weighted loudness: louder with engine speed, closed throttle 7 dB down; -1 dBFS ceiling.
8. Check each loop played round and round: clicks (the engine-sound judge's rule), the jump across
   the wrap against the loop's own 99th-percentile step, the 4 to 16 kHz level across the wrap,
   and the true engine speed measured on the finished loop.
9. Encode Ogg Opus (56 kb/s) and MP3 (80 kb/s), each with 60 ms of the loop's tail before it and
   its head after it, so a decoder's start delay never breaks the loop (`loopStartS..loopEndS` is
   always one seamless turn).

Run: `node assets/imports/engine-samples/prepare.mjs --raw <folder with fs-<id>/preview-hq.mp3>`.

## Limits

- The previews are lossy MP3s, not the original uploads (those need a Freesound login).
- The `v8` recording reaches about 4,400 rpm. The sports cars rev to 6,600 and 9,000:
  `sample-engine.ts` maps their speed onto the set's range (`mapRpm`), so they sound like a V8
  revving to about 5,000. No free recording of a V8 holding steady speeds or slow sweeps to
  9,000 rpm close to the exhaust was found, and no free cross-plane V8 of that quality.
- The `v8` set's pulling loops come from free revs (open throttle, no road load).
- Nobody has listened to these loops: the checks are measurements.
