"""Render original zodiac cues and a local audition. Python 3, standard library only."""
import math
import random
import struct
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RATE = 44100
TAU = math.tau
clips = {}


def begin(seconds):
    global samples
    samples = [0.] * round(RATE * seconds)


def voice(at, duration, hz, end, gain, attack=.005, decay=3., noise=False, vibrato=0):
    """Continuous pitch envelope or low-passed wind with a soft attack and tail."""
    rng = random.Random(len(clips) * 997 + round(at * 1000) + int(hz))
    phase = filtered = 0.
    offset = round(at * RATE)
    for i in range(min(len(samples) - offset, round(duration * RATE))):
        t = i / RATE
        x = t / duration
        pitch = hz + (end - hz) * (1 - (1-x)**3)
        pitch *= 1 + vibrato * math.sin(TAU * (4*t + .4*t*t))
        envelope = min(1., t / attack, (1-x) * 5) * math.exp(-decay*x)
        if noise:
            filtered += (rng.uniform(-1, 1) - filtered) * (1 - math.exp(-TAU*pitch/RATE))
            sample = filtered
        else:
            phase += TAU * pitch / RATE
            sample = math.sin(phase)
        samples[offset+i] += gain * envelope * sample


def chime(at, hz, length, gain=1.):
    for ratio, level, decay in [(1, 1, 3.3), (2.006, .31, 5), (3.99, .10, 8)]:
        voice(at, length, hz*ratio, hz*ratio, gain*level, .009, decay)


def drum(at, root, gain=1.):
    voice(at, .45, root * 2.35, root, gain, .003, 6)
    voice(at, .22, 3100, 420, gain*.72, .002, 9, True)
    voice(at, .38, root*3, root*1.92, gain*.33, .003, 7)


def save(name, peak=.46):
    scale = peak / max(map(abs, samples))
    clips[name] = [s*scale*min(1., (len(samples)-i-1)/450) for i, s in enumerate(samples)]


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), 'wb') as out:
        out.setparams((1, 2, RATE, 0, 'NONE', 'not compressed'))
        out.writeframes(struct.pack(f'<{len(data)}h', *(round(s*32767) for s in data)))


begin(1.95)
for i, note in enumerate([293.66, 440, 659.25, 880, 1174.66, 1318.51]):
    chime(i*.153, note, 1.15, 1-i*.09)
voice(0, 1.8, 146.83, 146.83, .38, .65, .8)
save('orbit')
begin(1.08)
voice(0, .99, 235, 57, 1., .21, .75)
voice(.05, .86, 2100, 120, .8, .34, .8, True)
drum(.55, 62, .8)
save('eclipse', .55)
begin(.85)
voice(0, .83, 440, 4900, 1, .32, 1, True)
voice(0, .75, 587, 1175, .12, .3, 2)
save('comet', .32)
for i, name in enumerate(['land', 'land-alt', 'turn', 'ballot', 'ballot-alt']):
    begin([.18, .18, .085, .14, .14][i])
    voice(0, .065, 5800, 790, .9, .004, 3.5, True)
    voice(.018, .052, 2100, 3900, .5, .003, 4, True)
    if i < 2:
        chime(.012, [880, 1174.66][i], .16, .32)
    elif i > 2:
        drum(.003, [149, 185][i-3], .6)
    save(name, [.26, .25, .21, .34, .32][i])
begin(.71)
chime(0, 587.33, .65)
chime(.055, 880, .65, .7)
drum(0, 90, .5)
save('seal', .38)
begin(1.78)
voice(0, 1.72, 480, 1520, .88, .34, 1.3, True)
chime(.18, 146.83, 1.55)
chime(.19, 220.4, 1.48, .45)
save('night')
begin(1.74)
for k in [1, 2, 3, 4]:
    amp = [0, .8, .4, .14, .07][k]
    voice(0, 1.63, 260*k, 418*k, amp, .54, .9, vibrato=.014)
    voice(.38, 1.34, 358*k, 271*k, amp*.46, .56, .65, vibrato=.012)
voice(0, 1.7, 113, 65, 1, .24, 1.6)
save('wolf')
for name, notes in [('guard', [196, 294, 392]), ('seer', [880, 1318.51, 1760]),
                    ('dawn', [392, 493.88, 587.33, 880])]:
    begin(1.24)
    for i, note in enumerate(notes):
        chime(i*.115, note, .89, 1-i*.12)
        chime(i*.115+.07, note*1.004, .73, .23)
    save(name, .39)
for name, pitch in [('save', 700), ('poison', 200)]:
    begin(1.09)
    for i, at in enumerate([0, .162, .27, .45]):
        f = pitch * [1, 1.25, .85, 1.5][i]
        voice(at, .155, f*.53, f*1.52, 1, .009, 5)
        voice(at, .1, 1550, 550, .75, .012, 3, True)
    if name == 'save':
        chime(.33, 1174.66, .74, .44)
    else:
        voice(.18, .9, 146, 57, .62, .23, 1.6)
    save(name, .43)
for name, hits in [('vote', [125, 96]), ('pk', [124, 156, 92]), ('exile', [70])]:
    begin(.97)
    for i, root in enumerate(hits):
        drum(i*.2, root)
    if name == 'exile':
        voice(.05, .89, 125, 73, .8, .01, 4)
        chime(.03, 220, .88, .46)
    save(name, .52)
for name, notes in [('good-win', [293.66, 369.99, 440, 587.33, 739.99, 880]),
                    ('wolf-win', [293.66, 220, 174.61, 155.56, 146.83, 73.42])]:
    begin(3.15)
    for i, note in enumerate(notes):
        chime(i*.19, note, 2.1, .82)
        voice(i*.19, 2.13, note*.499, note*.5, .35, .27, 1.55)
    drum(.94, 73)
    save(name, .56)

for key, data in clips.items():
    write(ROOT/'assets'/'sfx'/f'zodiac-{key}-v1.wav', data)

# Audition follows the in-game opening timeline then leaves space between events.
begin(25.6)
def mix(at, key):
    for i, s in enumerate(clips[key]):
        samples[round(at*RATE)+i] += s

for at, key in [(0, 'orbit'), (1.2, 'eclipse'), (2, 'comet'), (4.5, 'seal'), (5, 'night'),
                (7, 'wolf'), (9, 'guard'), (10.4, 'seer'), (11.8, 'save'), (13, 'poison'),
                (14.2, 'dawn'), (15.6, 'vote'), (16.5, 'ballot'), (16.83, 'ballot-alt'),
                (17.15, 'pk'), (18.1, 'exile'), (19.1, 'good-win'), (22.3, 'wolf-win')]:
    mix(at, key)
for i in range(12):
    mix(2.62 + i*.069, 'land-alt' if i%2 else 'land')
    mix(3.4 + i*.077, 'turn')
save('audition', .88)
write(ROOT/'output'/'sfx-audition'/'zodiac.wav', clips['audition'])
