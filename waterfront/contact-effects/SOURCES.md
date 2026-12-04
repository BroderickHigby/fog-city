# Sources: recorded kerb sounds

The clips in `public/audio/kerb-*.{ogg,mp3}` and `public/audio/underbody-scrape.{ogg,mp3}` are cut, pitched,
mixed and looped from these Freesound recordings (the 128 kbps previews, downloaded 2026-11-30). The builder is
`ai-output/fog-city-asset-pass-claude-2026-11-27/work/race-start-sound/build-clips.py`. The game credits
(`waterfront/credits/credits-data.mjs`, Sound) name each one.

| Recording | Author | Licence | Used for |
|---|---|---|---|
| [Punching rubber tire](https://freesound.org/people/DDT197/sounds/445781/) (445781) | DDT197 | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | the tyre strike in every kerb clip, pitched to 0.78 |
| [Car Accident Steering Wheel Impact Body Movement Interior Night, 2015 Mazda CX-5](https://freesound.org/people/tickle_feet_frida/sounds/848307/) (848307) | tickle_feet_frida | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | the suspension clunk (`kerb-climb-1`, `kerb-climb-2`, `kerb-clunk`) |
| [Car Land/Hit](https://freesound.org/people/JustInvoke/sounds/446135/) (446135) | JustInvoke | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | the landing in `kerb-drop`, pitched to 0.9 |
| [230104-021 normalized and low pass inside car scrape](https://freesound.org/people/mmmtoop/sounds/674024/) (674024) | mmmtoop | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | `underbody-scrape`, 11.3 to 14.3 s, a 2.7 s seamless loop |

Changes to the CC BY recording: cut to 0.42 s, pitched down, high-passed at 30 Hz, mixed with a tyre strike.

# Sources: recorded crash sounds

The clips in `public/audio/crash-*.{ogg,mp3}` (crash-sounds.mjs) are cut and mixed by
`scripts/audio/build-crash-clips.mjs` from the CC0 Freesound previews kept in `scripts/audio/crash-sources/`
(downloaded 2026-12-04; `SOURCES.md` there has each recording's page, author and what is heard). Used:
346299 (PauliusI: a real car hitting a real car), 329516 (LPA134: a car hood slammed), 675475 (craigsmith: car
metal crunching), 321482 (dslrguide: a sheet-metal hit), 385940 (Pól: a plastic barrier struck) and 806423
(Sanderboah: glass breaking). The game credits name each one.
