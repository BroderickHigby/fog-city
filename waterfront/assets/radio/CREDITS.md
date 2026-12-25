# Bay FM

Bay FM opens with All I Want Is Tonight by Broderick Higby. The radio edit of Love is the Funk trims 1.27 seconds of silence. Foolish Game has the first 28.37 seconds of the instrumental introduction trimmed. Both songs are loudness-matched and encoded as stereo MP3. The city guide plays on a separate channel.

## Guest music

| Recording | Artist | License |
| --- | --- | --- |
| [Love is the Funk](https://ccmixter.org/files/Reiswerk/52967) | reiswerk featuring [Duco (vocals)](https://ccmixter.org/files/Duco/52945) | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| [Foolish Game (Levihica Remix)](https://ccmixter.org/files/Levihica/47591) | Attic Ella featuring snowflake | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |

## Songs of the App Store apps

The Mac, iPhone and iPad apps from the App Store play four songs with Creative Commons licenses in place of the website's list: Foolish Game above and the three below. They have no retro synth or 8-bit songs (owner, 2026-12-24). The build option `--app-store` makes the swap ([edition.mjs](../../app-store/edition.mjs), [playlist-app-store.js](../../bay-fm/playlist-app-store.js)), and the apps show [their own credits page](./credits-app-store.html). All were matched in loudness and encoded again as MP3.

| Recording | Artist | License |
| --- | --- | --- |
| [This Beat](https://ccmixter.org/files/AlexBeroza/41314) | Alex (AlexBeroza) featuring [Donnie Ozone (vocals)](https://ccmixter.org/files/donnieozone/41083) | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| [Funkorama](https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100474) | Kevin MacLeod | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| [Origami](https://www.scottbuckley.com.au/library/origami/) | Scott Buckley | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |

## Broadcast voice

Bay FM is the city guide. When the cab drives into a place, the host tells one checked fact about what is right there; short general lines fill long stretches with no sight. The script, the fact behind each line and its source link are in [the guide script](../../bay-fm/guide-lines.json). Most facts were checked against the English Wikipedia article linked on each line.

Two hosts can be picked in the menu. Host A (Ray) is Adam – Radio Announcer, and host B (Mack) is Steve – Australian Male: both ElevenLabs voice-library voices, recorded on a paid ElevenLabs Creator plan with the eleven_v4 model (2026-12-04). Recordings are made at build time with `node scripts/audio/generate-bayfm-guide.mjs --generate` and stored in `assets/radio/guide/<host>/`; the game needs no runtime API or credentials. A line with no recording appears as a caption only: the browser's built-in voice is not used (owner, 2026-11-30), except with `?robotVoice=1` for testing. Every spoken line in the game and whether it is recorded: [VOICES.md](../../voices/VOICES.md). Recorded lines are machine-generated speech. [ElevenLabs publishing terms](https://help.elevenlabs.io/hc/en-us/articles/13313564601361-Can-I-publish-the-content-I-generate-on-the-platform)

The earlier station breaks and artwork cues (`host/`) are no longer played.

## Fog City Music

- **Feel The Boom** · ATNY
- **Dancing All Night** · ATNY
- **Me vs Suno** · BEXMAXX
- **Come On Now** · ATNY
- **Ficus** · Claho
- **SHOW ME** · ATNY
- **Real Friends** · ATNY
- **Lost in the Music** · ATNY
- **Thinkin of U** · ATNY
- **All I Want Is Tonight** · Broderick Higby (original audio, cover and private metadata removed)
- **Dream Killer** · ATNY
- **Just Not The Same** · ATNY
- **Born a Long Time Ago** · AI Daily Song
- **Never Be the Same** · ATNY

These 14 Suno recordings are distributed in the game and repository with the project owner’s permission. Artist names come from the source files. The stereo MP3s in [suno](./suno/) are level-matched for in-game playback. The radio edits of SHOW ME and Me vs Suno shorten explicit passages.

## Bay FM originals

These four tracks were generated with Suno v6.1 and downloaded on a paid Pro plan on December 24, 2026. The account holder authorized their use in Fog City. The stereo game versions are level-matched MP3s. See the [Suno terms](https://suno.com/terms) and [commercial game use guidance](https://help.suno.com/en/articles/9601665-what-rights-do-i-have-with-a-paid-subscription).

- [Every Light Turned Green](suno/every-light-turned-green.mp3) · [Suno source](https://suno.com/song/9cff1fcd-cb4a-4f03-a5bf-f541306260ab) · SHA-256 `3ae7022cc4f839d65d590665472e42cea20f4cd13b23a5a843c7274e7f686e46`
- [Take the Long Way Down Geary](suno/take-the-long-way-down-geary.mp3) · [Suno source](https://suno.com/song/ee197601-ead0-484f-9289-17e08a0e36e6) · SHA-256 `d187e61d2e28e554ece73d695a97ca4433b14eb1229c2ca71f6b9eafa8357827`
- [Last Patch of Sun](suno/last-patch-of-sun.mp3) · [Suno source](https://suno.com/song/21f6a52e-00f4-4daf-bb72-57a47091ae8f) · SHA-256 `28067e3e132fc7fa916db7acb5a693c3524bd4d7bd43e521aa9c278ff6876c4d`
- [There You Are](suno/there-you-are.mp3) · [Suno source](https://suno.com/song/006808aa-cf5d-4954-a571-769205d614e4) · SHA-256 `c8cee54f06b5ac5e40ce61f31a2f038b9c466740570a687d810764158c6cd540`
