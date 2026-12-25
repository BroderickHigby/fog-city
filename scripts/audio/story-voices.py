"""Records the story's lines (waterfront/story-voices/lines.json) as waterfront/assets/story-voices/<speaker>/<line id>.mp3, and
the short lines, which the game finds by their words, as waterfront/assets/voices/<voice>/<line id>.mp3: what is said in the missions
(waterfront/missions/lines.mjs) and what a rider shouts when the player bumps into a car (waterfront/bumps/lines.mjs).

    python3 scripts/audio/story-voices.py --model DIR            every line that has no file yet
    python3 scripts/audio/story-voices.py --model DIR --only getaway-01-good-news-san-francisco announcer/ram-it-c9fb97d7
    python3 scripts/audio/story-voices.py --takes DIR            better takes: DIR/<line id of lines.json>.wav or .mp3, DIR/<voice>/<line id>.wav or .mp3
    python3 scripts/audio/story-voices.py --check                every line has its file, and all are equally loud

The voice is Kokoro (an open AI voice, Apache 2.0, runs on a CPU): pip install kokoro-onnx soundfile; DIR holds
kokoro-v1.0.onnx and voices-v1.0.bin of the kokoro-onnx release "model-files-v1.0". Takes from another voice go through the
same steps (telephone sound, one loudness), so a line can be replaced at any time. Needs ffmpeg.
A line with new words gets a new file name; the old file is removed.
"""
import argparse, json, pathlib, re, subprocess, tempfile

ROOT = pathlib.Path(__file__).resolve().parents[2] / 'waterfront'
OUT = ROOT / 'assets' / 'story-voices'
SHORT = ROOT / 'assets' / 'voices'
# voice, speed, pitch (1 = as recorded), how it is heard: '', PHONE or ROBOT
PHONE = 'highpass=f=260,lowpass=f=5200,equalizer=f=1900:t=q:w=1:g=3'
ROBOT = 'aecho=0.9:0.8:7|11:0.4|0.25'
CAST = {
    'dax': ('am_fenrir', 1.08, 1, PHONE),
    'engineer': ('af_heart', 1.1, 1, PHONE),
    'bayfm': ('af_nova', 1.07, 1, ''),
    'rider-1': ('af_kore', 1.0, 0.92, ''),
    'rider-2': ('am_puck', 1.06, 1.04, ''),
    'rider-3': ('bf_emma', 1.1, 1.03, ''),
    # The missions. The passenger of the getaway is the engineer herself, out of breath.
    'announcer': ('af_sarah', 1.12, 1, ''),
    'robotaxi': ('am_michael', 1.0, 1, ROBOT),
    'getaway passenger': ('af_heart', 1.15, 1, ''),
    'bomb passenger': ('am_puck', 1.15, 1, ''),
}
# Lines that are heard as other words at the voice's own speed, with the speed at which they are clear.
SPEED = {
    'Watch it, dear!': 0.92, 'Ooh! Do it again!': 0.95, 'Whoa! My oat milk!': 0.95, 'Easy! Easy! Easy!': 1.0, 'Woo-hoo! Ship it!': 0.95,
    'Yes! Break more things!': 0.98, 'Woo! One more, please!': 1.0,
    'Best demo day ever!': 0.98, 'I signed nothing! Faster!': 1.0, 'This is a getaway, not a meeting!': 1.02,
}
# Lines that the voice says clearly only when they are written another way.
SAY = {'Rerouting. Rerouting!': 'Re-routing. Re-routing!'}
TRIM = ('silenceremove=start_periods=1:start_threshold=-60dB:start_silence=0.03,areverse,'
        'silenceremove=start_periods=1:start_threshold=-60dB:start_silence=0.06,areverse')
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


def loudness(source, steps=''):
    heard = subprocess.run(['ffmpeg', '-hide_banner', '-i', str(source), '-af', steps + 'ebur128', '-f', 'null', '-'],
                           capture_output=True, text=True, check=True).stderr
    return float(re.findall(r'I:\s+(-?[\d.]+) LUFS', heard)[-1])


def finish(source, target, speaker):
    _, _, pitch, sound = CAST[speaker]
    phone = sound == PHONE
    steps = [f'aresample={RATE}']
    if pitch != 1:
        steps += [f'asetrate={RATE}*{pitch}', f'aresample={RATE}', f'atempo={1 / pitch:.5f}']
    steps += [TRIM] + ([sound] if sound else []) + [SQUEEZE, 'aformat=channel_layouts=mono']
    # (measured first and then set with one gain: loudnorm in one pass misses by up to 7 LU on a line this short)
    gain = LOUDNESS - loudness(source, ','.join(steps) + ',')
    steps += [f'volume={gain:.2f}dB', f'aresample={4 * RATE}', 'alimiter=limit=0.84:level=0:attack=2:release=60', f'aresample={RATE}']
    graph = f"[0:a]{','.join(steps)}[v]"
    if phone:
        graph += f';{RING}[r];[r][v]concat=n=2:v=0:a=1[o]'
    target.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', str(source), '-filter_complex', graph, '-map', '[o]' if phone else '[v]',
                    '-map_metadata', '-1', '-ar', str(RATE), '-ac', '1', '-b:a', '64k', str(target)], check=True)


def every_line():
    """[(id, who of CAST, text, file)]"""
    story = json.loads((ROOT / 'story-voices' / 'lines.json').read_text())
    lines = [(l['id'], l['speaker'], l['text'], OUT / l['speaker'] / (line_id(l['text']) + '.mp3')) for l in story]
    ask = ("const m = await import('./missions/lines.mjs'), b = await import('./bumps/lines.mjs');"
           "console.log(JSON.stringify([...m.missionLines(), ...b.riderLines()]))")
    short = json.loads(subprocess.run(['node', '--input-type=module', '-e', ask], cwd=ROOT, capture_output=True, text=True, check=True).stdout)
    for l in short:
        # (the station's two hosts are one voice here; a passenger is another person in each mission)
        for voice in [l['voice']] if l['voice'] else ['bayfm-a', 'bayfm-b']:
            who = 'bayfm' if voice.startswith('bayfm') else f"{l['mission']} passenger" if voice == 'passenger' else voice
            lines.append((f"{voice}/{line_id(l['text'])}", who, l['text'], SHORT / voice / (line_id(l['text']) + '.mp3')))
    return lines


def check(lines):
    wrong = 0
    for name, _, text, file in lines:
        level = loudness(file) if file.exists() else None
        bad = level is None or abs(level - LOUDNESS) > 2
        wrong += bad
        print('WRONG' if bad else 'ok   ', 'no file' if level is None else f'{level:6.1f} LUFS', name, '|', text)
    raise SystemExit(f'{wrong} of {len(lines)} lines are missing or not as loud as the others' if wrong else 0)


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--model')
    p.add_argument('--takes')
    p.add_argument('--only', nargs='*')
    p.add_argument('--again', action='store_true', help='record lines that have a file too')
    p.add_argument('--check', action='store_true')
    a = p.parse_args()
    lines = every_line()
    if a.check:
        check(lines)
    # (lines that are no longer said, in the folders that only this script fills)
    wanted = {file for _, _, _, file in lines}
    for old in [f for folder in {file.parent for file in wanted if 'bayfm-' not in file.parent.name} for f in folder.glob('*.mp3')]:
        if old not in wanted:
            old.unlink()
    voice = None
    for name, who, text, target in lines:
        if a.only and name not in a.only:
            continue
        if a.takes:
            take = next((f for f in pathlib.Path(a.takes).glob(name + '.*') if f.suffix in ('.wav', '.mp3')), None)
            if take:
                finish(take, target, who)
                print('take', name)
            continue
        if target.exists() and not (a.only or a.again):
            continue
        if voice is None:
            import soundfile
            from kokoro_onnx import Kokoro
            voice = Kokoro(f'{a.model}/kokoro-v1.0.onnx', f'{a.model}/voices-v1.0.bin')
        words, (speaks, speed, _, _) = straight(text), CAST[who]
        sound, rate = voice.create(SAY.get(words, words), voice=speaks, speed=SPEED.get(words, speed), lang='en-gb' if speaks[0] == 'b' else 'en-us', trim=False)
        with tempfile.NamedTemporaryFile(suffix='.wav') as f:
            soundfile.write(f.name, sound, rate)
            finish(f.name, target, who)
        print('recorded', name, flush=True)


if __name__ == '__main__':
    main()
