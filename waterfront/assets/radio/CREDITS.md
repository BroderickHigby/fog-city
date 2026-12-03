# Bay FM

The public Bay FM rotation opens with This Beat and includes 18 recordings. Spoken breaks play on a separate channel. Guest tracks were loudness-matched and encoded as stereo MP3 for the game.

## Original music

- **Marina Afterglow** · 118 BPM synth-pop with a two-bar lead, electric piano and a returning octave refrain. [Score and synthesizer](./compose.py)
- **Scott Street Strut** · 109 BPM electro-funk with swung percussion, muted guitar and a synth horn section. [Score and synthesizer](./compose.py)
- **Fort Point Frequency** · 128 BPM piano house with offbeat bass, organ and a sixteenth-note drum build. [Score and synthesizer](./compose.py)

## Guest music

| Recording | Artist | License |
| --- | --- | --- |
| [This Beat](https://ccmixter.org/files/AlexBeroza/41314) | Alex (AlexBeroza) featuring [Donnie Ozone (vocals)](https://ccmixter.org/files/donnieozone/41083) | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| [Love is the Funk](https://ccmixter.org/files/Reiswerk/52967) | reiswerk featuring [Duco (vocals)](https://ccmixter.org/files/Duco/52945) | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| [Funkorama](https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100474) | Kevin MacLeod | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| [Origami](https://www.scottbuckley.com.au/library/origami/) | Scott Buckley | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| [80’s Synth Wave](https://opengameart.org/content/80s-synth-wave) | Alex McCulloch | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
| [Night Life](https://opengameart.org/content/retro-wave-collection) | Holizna | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
| [Day Dreams](https://opengameart.org/content/retro-wave-collection) | Holizna | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
| [We Used to Dance](https://opengameart.org/content/retro-wave-collection) | Holizna | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
| [Machines With Feelings](https://opengameart.org/content/retro-wave-collection) | Holizna | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
| [Fires Uptown](https://opengameart.org/content/retro-wave-collection) | Holizna | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
| [Lost in the Jungle](https://opengameart.org/content/retro-wave-collection) | Holizna | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
| [Mutant Club](https://opengameart.org/content/retro-wave-collection) | Holizna | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
| [50 Over the Speed Limit](https://opengameart.org/content/retro-wave-collection) | Holizna | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
| [Dear Mr Super Computer](https://opengameart.org/content/retro-wave-collection) | Holizna | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |

[Foolish Game (Levihica Remix)](https://ccmixter.org/files/Levihica/47591) · Attic Ella featuring snowflake · [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Loudness-matched and re-encoded.

## Broadcast voice

Bay FM is the city guide. When the cab drives into a place, the host tells one checked fact about what is right there; short general lines fill long stretches with no sight. The script, the fact behind each line and its source link are in [the guide script](../../bay-fm/guide-lines.json). Most facts were checked against the English Wikipedia article linked on each line.

Two hosts can be picked in the menu. Host A is planned for Terri – Conversational Australian, a catalog voice on a paid ElevenLabs Creator plan (the voice of the earlier station breaks). Host B is a trial male host planned for Darian – Warm Grounded Storyteller, the ElevenLabs voice that replaces its default voice Roger. Recordings are made at build time with `node scripts/audio/generate-bayfm-guide.mjs --generate` and stored in `assets/radio/guide/<host>/`; the game needs no runtime API or credentials. A line with no recording appears as a caption only: the browser's built-in voice is not used (owner, 2026-11-30), except with `?robotVoice=1` for testing. Every spoken line in the game and whether it is recorded: [VOICES.md](../../voices/VOICES.md). Recorded lines are machine-generated speech. [ElevenLabs publishing terms](https://help.elevenlabs.io/hc/en-us/articles/13313564601361-Can-I-publish-the-content-I-generate-on-the-platform)

The earlier station breaks and artwork cues (`host/`) are no longer played.

## Optional local Fog City Music recordings

- **Feel The Boom** · ATNY
- **Dancing All Night** · ATNY
- **Me vs Suno** · BEXMAXX
- **Come On Now** · ATNY
- **Ficus** · Claho
- **SHOW ME** · ATNY
- **Real Friends** · ATNY
- **Lost in the Music** · ATNY
- **Thinkin of U** · ATNY
- **Dream Killer** · ATNY
- **Just Not The Same** · ATNY
- **Born a Long Time Ago** · AI Daily Song
- **Never Be the Same** · ATNY

The project owner supplied these recordings for local listening. To restore them in their original playlist positions, place the matching MP3 files in the adjacent ignored `fog-city-music/` directory and rebuild locally. The full local rotation opens with Feel The Boom. Artist names come from the source files.
