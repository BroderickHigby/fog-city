"""Records the story's lines (waterfront/story-voices/lines.json) as waterfront/assets/story-voices/<speaker>/<line id>.mp3.

    python3 scripts/audio/story-voices.py --model DIR            every line that has no file yet
    python3 scripts/audio/story-voices.py --model DIR --only getaway-01-good-news-san-francisco
    python3 scripts/audio/story-voices.py --takes DIR            better takes: DIR/<line id of lines.json>.wav or .mp3

The voice is Kokoro (an open AI voice, Apache 2.0, runs on a CPU): pip install kokoro-onnx soundfile; DIR holds
kokoro-v1.0.onnx and voices-v1.0.bin of the kokoro-onnx release "model-files-v1.0". Takes from another voice go through the
same steps (telephone sound, one loudness), so a line can be replaced at any time. Needs ffmpeg.
A line with new words gets a new file name; the old file is removed.
"""
import argparse, json, pathlib, re, subprocess, tempfile

ROOT = pathlib.Path(__file__).resolve().parents[2] / 'waterfront'
OUT = ROOT / 'assets' / 'story-voices'
# voice, speed, pitch (1 = as recorded), telephone
CAST = {
    'dax': ('am_fenrir', 1.08, 1, True),
    'engineer': ('af_heart', 1.1, 1, True),
    'bayfm': ('af_nova', 1.07, 1, False),
    'rider-1': ('af_kore', 1.0, 0.92, False),
    'rider-2': ('am_puck', 1.06, 1.04, False),
    'rider-3': ('bf_emma', 1.1, 1.03, False),
}
TRIM = ('silenceremove=start_periods=1:start_threshold=-60dB:start_silence=0.03,areverse,'
        'silenceremove=start_periods=1:start_threshold=-60dB:start_silence=0.06,areverse')
PHONE = 'highpass=f=260,lowpass=f=5200,equalizer=f=1900:t=q:w=1:g=3'
SQUEEZE = 'acompressor=threshold=-22dB:ratio=3:attack=4:release=90:makeup=2'
LOUDNESS = -16  # LUFS
RATE = 44100
# Two short rings of the car phone before a call.
RING = ("aevalsrc='0.06*lt(mod(t,0.19),0.13)*(sin(2*PI*880*t)+sin(2*PI*1175*t))':d=0.38:s=%d,"
        "lowpass=f=6000,apad=pad_dur=0.2" % RATE)


def straight(text):
    return text.translate({0x2018: "'", 0x2019: "'", 0x201C: '"', 0x201D: '"'})


def line_id(text):
    """The same id as lineId in waterfront/voices/lines.mjs."""
    t = re.sub(r'\s+', ' ', straight(text)).strip().lower()
    h = 0x811C9DC5
    for c in t:
        h = ((h ^ ord(c)) * 0x01000193) & 0xFFFFFFFF
    words = re.sub(r'[^a-z0-9 ]', '', t).split()[:4]
    return ('-'.join(words) or 'line') + '-%08x' % h


def finish(source, target, speaker):
    _, _, pitch, phone = CAST[speaker]
    steps = [f'aresample={RATE}']
    if pitch != 1:
        steps += [f'asetrate={RATE}*{pitch}', f'aresample={RATE}', f'atempo={1 / pitch:.5f}']
    steps += [TRIM] + ([PHONE] if phone else []) + [SQUEEZE, 'aformat=channel_layouts=mono']
    # (measured first and then set with one gain: loudnorm in one pass misses by up to 7 LU on a line this short)
    heard = subprocess.run(['ffmpeg', '-hide_banner', '-i', str(source), '-af', ','.join(steps) + ',ebur128', '-f', 'null', '-'],
                           capture_output=True, text=True, check=True).stderr
    gain = LOUDNESS - float(re.findall(r'I:\s+(-?[\d.]+) LUFS', heard)[-1])
    steps += [f'volume={gain:.2f}dB', f'aresample={4 * RATE}', 'alimiter=limit=0.84:level=0:attack=2:release=60', f'aresample={RATE}']
    graph = f"[0:a]{','.join(steps)}[v]"
    if phone:
        graph += f';{RING}[r];[r][v]concat=n=2:v=0:a=1[o]'
    target.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', str(source), '-filter_complex', graph, '-map', '[o]' if phone else '[v]',
                    '-map_metadata', '-1', '-ar', str(RATE), '-ac', '1', '-b:a', '64k', str(target)], check=True)


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--model')
    p.add_argument('--takes')
    p.add_argument('--only', nargs='*')
    p.add_argument('--again', action='store_true', help='record lines that have a file too')
    a = p.parse_args()
    lines = json.loads((ROOT / 'story-voices' / 'lines.json').read_text())
    wanted = {OUT / l['speaker'] / (line_id(l['text']) + '.mp3') for l in lines}
    for old in OUT.glob('*/*.mp3'):
        if old not in wanted:
            old.unlink()
    voice = None
    for l in lines:
        target = OUT / l['speaker'] / (line_id(l['text']) + '.mp3')
        if a.only and l['id'] not in a.only:
            continue
        if a.takes:
            take = next((f for f in pathlib.Path(a.takes).glob(l['id'] + '.*') if f.suffix in ('.wav', '.mp3')), None)
            if take:
                finish(take, target, l['speaker'])
                print('take', l['id'])
            continue
        if target.exists() and not (a.only or a.again):
            continue
        if voice is None:
            import soundfile
            from kokoro_onnx import Kokoro
            voice = Kokoro(f'{a.model}/kokoro-v1.0.onnx', f'{a.model}/voices-v1.0.bin')
        name, speed, _, _ = CAST[l['speaker']]
        sound, rate = voice.create(straight(l['text']), voice=name, speed=speed, lang='en-gb' if name[0] == 'b' else 'en-us', trim=False)
        with tempfile.NamedTemporaryFile(suffix='.wav') as f:
            soundfile.write(f.name, sound, rate)
            finish(f.name, target, l['speaker'])
        print('recorded', l['id'], flush=True)


if __name__ == '__main__':
    main()
