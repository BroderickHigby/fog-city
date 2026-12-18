# Overheard in San Francisco

The [script](./lines.json) and [50 sound bites](./clips/) were made for Fog City.
The characters are fictional. All speech was synthesized offline from these lines using
stock voice blends. No real person was requested or imitated, and no model, runtime,
reference recording or external audio service ships with the game.

## Sources and rendering

- [Kokoro-82M v1.0 by hexgrad](https://huggingface.co/hexgrad/Kokoro-82M)
  provides the Apache-2.0 model and [American English voices](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md).
  The [model card](https://huggingface.co/hexgrad/Kokoro-82M#creative-commons-attribution)
  lists the training data credits.
- [kokoro-onnx 0.4.9](https://pypi.org/project/kokoro-onnx/0.4.9/) ran on CPU
  with the [v1.0 model and voices](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0).
  The table gives the stock voice arrays mixed 75% and 25%, in that order.

| Index | f | m | Speed |
| --- | --- | --- | --- |
| 0 | af_heart + af_sarah | am_michael + am_fenrir | 1.02 |
| 1 | af_bella + af_heart | am_puck + am_michael | 1.055 |
| 2 | af_sarah + af_kore | am_fenrir + am_puck | 1.0 |

The index is the sum of the group and line positions in the script, starting at zero,
plus one for a reply, modulo three. Each turn was synthesized independently with
`lang="en-us"`, then filtered and encoded with FFmpeg.

```sh
ffmpeg -i turn.wav -af 'highpass=f=95,lowpass=f=9200,loudnorm=I=-18:TP=-2:LRA=9' \
  -ar 24000 -ac 1 -c:a libmp3lame -b:a 64k -map_metadata -1 turn.mp3
```

## In the game

The [loader](./entry.js) runs only when walking with sound enabled. The
[ambient mixer](./overheard.mjs) picks a nearby rendered pedestrian within 5.5 metres.
Market customers can answer their seller, and chatting companions can answer each other. It follows both positions
individually, fades away by 7 metres and waits 22–36 seconds between encounters.
The last four people stay quiet, so standing next to a vendor won't loop a sales pitch.
On returning to the cab, muting or opening the menu, the conversation fades out.
The radio host, race calls and street reactions keep their existing rules.
