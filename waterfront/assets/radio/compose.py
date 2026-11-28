"""Render three original Bay FM instrumentals. Requires Python, NumPy and FFmpeg.
Usage: python waterfront/assets/radio/compose.py <output-directory>
All pitched instruments and percussion are synthesized here at 44.1 kHz.
"""
import argparse
from pathlib import Path
import subprocess

import numpy as np

RATE = 44100
TAU = 2 * np.pi
# Each chart includes its own tempo, four-bar harmony, hook, bass rhythm and drummer.
CHARTS = [
    dict(slug="marina-afterglow", title="Marina Afterglow", bpm=118, seed=417, style="wave",
         chords=[(42, 49, 57, 61, 64), (38, 45, 54, 57, 61), (45, 52, 59, 61, 64), (40, 47, 56, 59, 66)],
         hook=[(0,73,.42),(.75,76,.18),(1,78,.82),(2,81,.34),(2.75,78,.40),(3.50,76,.30),
               (4,73,.68),(5,74,.32),(5.50,73,.34),(6.25,69,1.10)],
         bass=[(0,0,.72),(1,12,.34),(1.75,0,.22),(2,0,.7),(3,7,.36),(3.62,12,.32)]),
    dict(slug="scott-street-strut", title="Scott Street Strut", bpm=109, seed=292, style="funk",
         chords=[(41,48,55,56,63), (46,53,56,62,65), (44,51,55,60,63), (43,50,53,59,65)],
         hook=[(.25,72,.16),(.75,75,.35),(1.50,72,.17),(1.75,70,.23),(2.50,68,.27),(3.25,70,.47),
               (4.25,72,.18),(4.75,77,.35),(5.50,75,.21),(6,72,.28),(6.75,70,.21),(7.50,68,.25)],
         bass=[(0,0,.42),(.72,12,.20),(1.22,7,.18),(1.75,10,.25),(2,0,.47),(2.75,12,.19),(3.25,7,.20),(3.72,10,.20)]),
    dict(slug="fort-point-frequency", title="Fort Point Frequency", bpm=128, seed=306, style="house",
         chords=[(38,45,53,60,64), (41,48,52,57,62), (36,43,52,55,62), (43,50,53,58,62)],
         hook=[(.50,74,.23),(.875,77,.20),(1.25,81,.54),(2.50,77,.38),(3.25,74,.46),
               (4.50,72,.24),(4.875,76,.20),(5.25,77,.55),(6.50,81,.41),(7.25,79,.42)],
         bass=[(.50,0,.44),(1.5,7,.33),(1.86,12,.14),(2.5,0,.45),(3.5,12,.35)]),
]


def frequency(note):
    return 440 * 2 ** ((note - 69) / 12)


def tone(kind, note, length):
    release = {"pad": .46, "keys": .23, "hook": .16, "bass": .07, "pluck": .10, "brass": .11, "guitar": .035, "organ": .12, "bell": .25}[kind]
    t = np.arange(int((length + release) * RATE)) / RATE
    attack = {"pad": .15, "keys": .008, "hook": .022, "bass": .006, "pluck": .004, "brass": .027, "guitar": .004, "organ": .008, "bell": .004}[kind]
    env = np.minimum(t / attack, 1) * np.exp(-np.maximum(t - length, 0) * 5 / release)
    phase = TAU * frequency(note) * t
    if kind == "keys":
        # FM tine with a bright initial strike and a rounded electric-piano body.
        signal = np.sin(phase + (1.36 * np.exp(-t * 5) + .18) * np.sin(phase * 2))
        signal += .26 * np.sin(phase * 2.004) * np.exp(-2 * t)
        env *= .25 + .75 * np.exp(-1.65 * t)
    elif kind == "pad":
        signal = sum((np.sin(phase * h * .9982) + np.sin(phase * h * 1.0024 + .4)) /
                     (2 * h ** 1.7) for h in range(1, 7))
        signal *= .85 + .15 * np.sin(TAU * .65 * t)
    elif kind == "hook":
        p = phase + .07 * np.minimum(1, t * 4) * np.sin(TAU * 5.3 * t)
        signal = np.sin(p + .48 * np.sin(2 * p)) + .33 * np.sin(p * 1.003 + .2)
        signal += .22 * np.sin(3 * p) * np.exp(-5 * t)
    elif kind == "brass":
        # Two detuned analog brass reeds. A short filter sweep makes each horn answer speak.
        glide = 1 - .042 * np.exp(-t * 29)
        p = phase * glide
        reed = sum(np.sin(p * n) * np.exp(-n*t*2.0) / n for n in range(1, 9))
        second = sum(np.sin(p * n * 1.003 + .37) * np.exp(-n*t*1.4) / n for n in range(1, 7))
        signal = .66 * reed + .52 * second
        env *= .83 + .17*np.exp(-5*t)
    elif kind == "organ":
        signal = np.sin(phase) + .64*np.sin(phase*2) + .31*np.sin(phase*3) + .17*np.sin(phase*4.003)
        signal *= .88+.12*np.sin(TAU*6.1*t)
    elif kind == "guitar":
        signal = sum(np.sin(phase*n) * np.cos(n*.48) * np.exp(-n*t*7) / n for n in range(1,12))
        env *= np.exp(-12*t)
    elif kind == "bell":
        signal = np.sin(phase + 2.3*np.exp(-7*t)*np.sin(phase*1.414))
        env *= np.exp(-2.5*t)
    elif kind == "bass":
        signal = np.sin(phase) + .43 * np.sin(2 * phase) + .24 * np.sin(3 * phase) * np.exp(-4 * t)
        signal += .13 * np.sin(5 * phase) * np.exp(-9 * t)
        env *= .58 + .42 * np.exp(-5 * t)
    else:
        signal = np.sin(phase + 1.8 * np.exp(-9 * t) * np.sin(phase * 3))
        env *= np.exp(-8 * t)
    return (signal * env).astype(np.float32)


def drum(kind, rng):
    duration = {"kick":.38,"snare":.26,"hat":.075,"open":.23,"clap":.17,"tom":.30}[kind]
    t = np.arange(round(duration * RATE)) / RATE
    noise = rng.standard_normal(len(t))
    bright = np.diff(noise, prepend=0)
    if kind == "kick":
        signal = np.sin(TAU * (46*t + 2.7*(1-np.exp(-t*39)))) * np.exp(-11*t)
        signal += .10 * bright * np.exp(-280*t)
    elif kind == "snare":
        signal = (.62*noise + .23*bright) * np.exp(-23*t)
        signal += .57*np.sin(TAU*(178*t+.6*(1-np.exp(-t*26)))) * np.exp(-27*t)
    elif kind == "clap":
        env = .34*np.exp(-25*t)
        for offset in (0,.012,.027):
            env += np.where(t>=offset,np.exp(-np.maximum(t-offset,0)*150),0)*.52
        signal = bright*env
    elif kind == "tom":
        signal = np.sin(TAU*(107*t + 1.3*(1-np.exp(-t*24)))) * np.exp(-14*t)
    else:
        metal = np.prod([np.sign(np.sin(TAU*f*t)) for f in (332,521,777)],axis=0)
        signal = (.6*bright+.25*metal)*np.exp(-t*(58 if kind=="hat" else 18))
    return (signal * np.minimum(1, t*2200)).astype(np.float32)


def render(chart, output):
    beat = 60 / chart["bpm"]
    bars = 48
    length = int((bars*4*beat + 2)*RATE)
    dry = np.zeros((length,2), dtype=np.float32)
    send = np.zeros_like(dry)
    rng = np.random.default_rng(chart["seed"])
    drums = {name: [drum(name,rng) for _ in range(4)] for name in ("kick","snare","hat","open","clap","tom")}
    style = chart["style"]

    def add(at, wave, level, pan=0, fx=.0):
        start = round(at*beat*RATE)
        size = min(len(wave),length-start)
        if size <= 0:
            return
        stereo = (wave[:size]*level)[:,None]*np.sqrt([(1-pan)/2,(1+pan)/2])
        dry[start:start+size] += stereo
        if fx:
            send[start:start+size] += stereo*fx

    def hit(at, kind, level, pan=0, fx=0):
        add(at,drums[kind][rng.integers(4)],level,pan,fx)

    for bar in range(bars):
        at = bar*4
        chord = chart["chords"][bar%4]
        intro, breakdown, outro = bar<4, 24<=bar<28, bar>=44
        chorus = 12<=bar<20 or 32<=bar<44
        for i, note in enumerate(chord[1:]):
            pan = (-.61,.32,-.24,.58)[i]
            if style=="wave" or breakdown or outro:
                add(at, tone("pad", note, 3.72*beat), .073, pan, .21)
            accents = ([.48,1.76,2.50,3.76] if style=="funk" else
                       [.48,1.48,2.48,3.48] if style=="house" else [0,2.75])
            for k, accent in enumerate(accents):
                if outro and k>1: continue
                add(at+accent+i*.012,tone("keys",note,(.30 if style!="wave" else .88)*beat),
                    (.093 if style=="funk" else .078)*(1 if k%2==0 else .8),pan,.32)
        if not breakdown and bar<47:
            for off, interval, dur in chart["bass"]:
                if intro and bar<2 and off>1: continue
                add(at+off,tone("bass",chord[0]+interval,dur*beat),.45)
            kicks = [0,1,2,3] if style=="house" else [0,1.75,2.50] if style=="funk" else [0,2,3.5]
            for off in kicks:
                if not outro or off==0: hit(at+off,"kick",.75 if off%1==0 else .54)
            for off in [1,3]:
                if bar>=2: hit(at+off,"snare",.45, -.06, .23)
                if chorus or style=="house": hit(at+off+.018,"clap",.17,.22,.31)
        if bar<47:
            for eighth in range(8):
                swing = .066 if style=="funk" and eighth%2 else 0
                off = eighth/2+swing
                kind = "open" if eighth%4==3 and (chorus or style=="house") else "hat"
                hit(at+off,kind,(.19 if eighth%2 else .11)*(1 if not breakdown else .47),.27)
        # The first bar previews the signature phrase. Verses leave space for the bass,
        # the instrumental bridge answers it, and the last chorus doubles the melody.
        phrase_bar = (bar % 4) % 2
        for off, note, dur in chart["hook"]:
            if int(off // 4) != phrase_bar:
                continue
            onset = off % 4
            if breakdown and bar != 27:
                continue
            if intro and (bar % 2 or onset > 1.65):
                continue
            if not chorus and not intro and bar % 4 == 3 and onset >= 2:
                continue
            lead = {"wave":"hook","funk":"brass","house":"organ"}[style]
            if breakdown:
                lead = "bell"
            pitch = note + (12 if style=="wave" and bar in (19,43) else 0)
            level = .29 if chorus else .22 if intro else .18
            if outro:
                if onset >= 2 or bar >= 46:
                    continue
                level *= .63
            add(at+onset,tone(lead,pitch,dur*beat),level,-.12,.35)
            if chorus and bar>=32:
                color = "brass" if style=="funk" else "bell"
                harmony = chord[2]+12 if style=="funk" else pitch+12
                add(at+onset+.016,tone(color,harmony,dur*beat*.78),.078,.50,.40)
        if style=="wave" and 4<=bar<44 and not breakdown:
            # Bright running sixteenths appear and disappear between vocal breaks.
            for step in range(8):
                pitch = chord[1+(step+bar%2)%4]+12
                add(at+step*.5,tone("pluck",pitch,.20*beat),.091 if chorus else .051,(-1)**step*.46,.30)
        if style=="funk" and not breakdown:
            for off in (.5,.875,1.5,2.25,2.875,3.50):
                if bar%2 and off==2.25:
                    continue
                for voice, pitch in enumerate(chord[2:]):
                    add(at+off+voice*.018,tone("guitar",pitch+12,.115*beat),.10,.42,.15)
        if style=="house" and chorus:
            for off in (0,1.75,3):
                for voice,pitch in enumerate(chord[2:]):
                    add(at+off,tone("organ",pitch+12,.18*beat),.063,-.55+.27*voice,.35)
        # A distinctive turnaround for each groove, with a short build at the end of the bridge.
        if bar%8==7 and bar<44:
            for i,off in enumerate([3,3.50,3.75]):
                hit(at+off,"tom" if i<2 else "snare",.31+i*.06,(i-1)*.35,.27)
        if bar in (11,27,31,43):
            for step in range(6):
                hit(at+2.5+step*.25, "snare" if style=="house" else "clap",
                    .09+.034*step, (step-2.5)*.10, .24)
        if breakdown and bar%2==0:
            for i,pitch in enumerate(chord[1:]):
                add(at+.125*i,tone("bell",pitch+12,1.4*beat),.105, -.55+i*.32,.53)
    # Tempo-locked stereo echo and short early reflections, leaving kick and bass centered/dry.
    for delay, amount in ((.093,.21),(.137,.15),(beat*.75,.42),(beat*1.50,.21),(beat*2.25,.09)):
        offset=round(delay*RATE)
        dry[offset:] += send[:-offset,::-1]*amount
    fade = int(4*beat*RATE)
    dry[-fade:] *= np.linspace(1,0,fade)[:,None]
    stereo = np.tanh(dry*1.3)
    stereo *= .91 / np.max(np.abs(stereo))
    path = output / (chart["slug"]+".wav")
    subprocess.run(["ffmpeg","-nostdin","-v","error","-y","-f","f32le","-ar",str(RATE),"-ac","2",
                    "-i","pipe:0","-c:a","pcm_s24le",str(path)],input=stereo.astype("<f4").tobytes(),check=True)
    print(chart["title"], chart["bpm"], round(length/RATE,1),"seconds",flush=True)


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    args=parser.parse_args()
    args.output.mkdir(parents=True,exist_ok=True)
    for chart in CHARTS:
        render(chart,args.output)
