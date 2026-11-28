"""Generate the bell cues, paper foley and short game cues as local WAV files."""
import argparse
import math
import random
import struct
import wave
from pathlib import Path

RATE = 44100
DURATION = 0.40
OUT = Path(__file__).resolve().parent.parent / 'assets' / 'sfx'

# Distinct pitches keep role cues recognizable while sharing one bell sound.
FREQUENCIES = {
    'shuffle': 659.25, 'deal': 783.99, 'flip': 880.00,
    'night': 493.88, 'wolf': 523.25, 'guard': 698.46,
    'seer': 987.77, 'save': 1174.66, 'poison': 587.33,
    'vote': 830.61, 'exile': 622.25, 'hunter': 739.99,
    'good-win': 1046.50, 'wolf-win': 554.37,
}


def bell_samples(frequency):
    samples = []
    total = int(RATE * DURATION)
    for i in range(total):
        t = i / RATE
        attack = min(1.0, t / 0.004)
        fade = min(1.0, (DURATION - t) / 0.055)
        tone = (math.sin(2 * math.pi * frequency * t) * math.exp(-7 * t)
                + 0.30 * math.sin(2 * math.pi * frequency * 2.76 * t) * math.exp(-15 * t)
                + 0.12 * math.sin(2 * math.pi * frequency * 5.40 * t) * math.exp(-24 * t))
        samples.append(tone * attack * fade)
    scale = 0.55 * 32767 / max(abs(sample) for sample in samples)
    return b''.join(struct.pack('<h', round(sample * scale)) for sample in samples)

def strike_samples(length, strikes, rng):
    """Render short resonant strikes with a filtered paper/noise transient."""
    samples = []
    noise_state = 0.0
    for i in range(round(RATE * length)):
        t = i / RATE
        sample = 0.0
        for start, frequency, decay, level, ratio, drop, noise in strikes:
            elapsed = t - start
            if elapsed < 0:
                continue
            phase = 2 * math.pi * frequency * (
                elapsed + drop * .018 * (1 - math.exp(-elapsed / .018))
            )
            attack = min(1, elapsed / .0018)
            noise_state = rng.uniform(-1, 1) if noise else noise_state
            sample += level * attack * (
                math.exp(-elapsed / decay) * math.sin(phase)
                + .41 * math.exp(-2 * elapsed / decay) * math.sin(ratio * phase)
                + noise * math.exp(-elapsed / .005) * noise_state
            )
        samples.append(sample * min(1, (length - t) / .013))
    return samples


def pcm(samples, peak):
    gain = peak * 32767 / max(abs(sample) for sample in samples)
    return [round(sample * gain) for sample in samples]


def paper_samples(length, brushes, taps, peak, rng):
    """Combine band-limited paper friction with quiet card and table impacts."""
    samples = strike_samples(length, taps, rng)
    for start, width, level in brushes:
        low = mid = 0.0
        for i in range(round(width * RATE)):
            white = rng.uniform(-1, 1)
            low += .035 * (white - low)
            mid += .50 * (white - mid)
            sweep = math.sin(math.pi * i / (width * RATE)) ** 1.4
            samples[round(start * RATE) + i] += level * sweep * (mid - low)
    return pcm(samples, peak)


def write_wav(path, frames):
    with wave.open(str(path), 'wb') as wav:
        wav.setparams((1, 2, RATE, 0, 'NONE', 'not compressed'))
        wav.writeframes(frames)


def wav_bytes(samples):
    return struct.pack(f'<{len(samples)}h', *samples)


def short_cues():
    # The first five cues reproduce the approved audition in its original render order.
    rng = random.Random(731)
    specs = {
        'vote-tap': (.14, [
            (0, 565, .018, .95, 2.63, .35, .42), (.020, 290, .019, .46, 2.31, .35, .16),
        ]),
        'pk-duel': (.34, [
            (0, 430, .029, .84, 1.47, .08, .14), (.118, 585, .041, 1, 1.48, .09, .20),
        ]),
        'dawn': (.46, [
            (0, 660, .055, .66, 2.01, 0, .012), (.08, 880, .06, .8, 2.01, 0, .01),
            (.17, 1108, .065, .88, 2.01, 0, .01),
        ]),
        'exile-seal': (.30, [
            (0, 760, .016, .4, 2.8, .4, .4), (.054, 156, .054, 1, 2.33, .83, .65),
            (.056, 382, .026, .41, 2.8, .44, .28),
        ]),
        'no-exile': (.32, [
            (0, 494, .040, .74, 2, 0, .06), (.12, 370, .047, .69, 2, 0, .05),
        ]),
        'last-words': (.22, [(0, 305, .033, 1, 1.81, .18, .14)]),
        'no-winner': (.35, [
            (0, 439, .023, .60, 2.4, .25, 1.4), (.067, 192, .046, 1, 2.72, .38, .78),
        ]),
    }
    cues = {
        name: pcm(strike_samples(length, strikes, rng), .30 if name == 'last-words' else .50)
        for name, (length, strikes) in specs.items()
    }
    paper_rng = random.Random(19)
    cues['shuffle-paper'] = paper_samples(
        .32, [(0, .078, .82), (.054, .11, 1), (.132, .102, .92), (.209, .089, .67)],
        [(.244, 242, .021, .20, 3.2, .15, .35)], .43, paper_rng,
    )
    cues['deal-paper'] = paper_samples(
        .08, [(0, .063, .67)], [(.012, 270, .013, .31, 3, .37, .13)], .32, paper_rng,
    )
    cues['deal-paper-alt'] = paper_samples(
        .08, [(0, .058, .71)], [(.012, 296, .012, .28, 2.8, .21, .15)], .30, paper_rng,
    )
    cues['flip-paper'] = paper_samples(
        .065, [(0, .044, .51)], [(0, 490, .013, .43, 2.38, .26, .26)], .37, paper_rng,
    )
    cues['flip-paper-last'] = paper_samples(
        .11, [(0, .052, .43)],
        [(0, 472, .016, .43, 2.38, .28, .22), (.010, 256, .026, .28, 2.4, .22, .15)],
        .45, paper_rng,
    )
    return cues


def deal_comparisons(bells, cues):
    preview_dir = OUT.parent.parent / 'output' / 'sfx-audition'
    preview_dir.mkdir(parents=True, exist_ok=True)
    for seats, duration in ((6, 1.6), (12, 2.2)):
        take_length = duration + .1 + (seats - 1) * .13 + .85
        new_take = .15 + take_length + .65
        track = [0.0] * round((new_take + take_length + .15) * RATE)

        def mix(start, clip):
            offset = round(start * RATE)
            for i, sample in enumerate(clip):
                track[offset + i] += sample * .48

        mix(.15, bells['shuffle'])
        mix(new_take, cues['shuffle-paper'])
        for i in range(seats):
            mix(.15 + (i + 1) * duration / seats, bells['deal'])
            mix(new_take + .7 + i * .11, cues['deal-paper-alt' if i % 2 else 'deal-paper'])
            flip_at = duration + .1 + i * .13
            mix(.15 + flip_at, bells['flip'])
            mix(new_take + flip_at, cues['flip-paper-last' if i == seats - 1 else 'flip-paper'])
        write_wav(preview_dir / f'deal-{seats}-comparison.wav', wav_bytes(list(map(round, track))))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--deal-comparisons', action='store_true')
    args = parser.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    bells = {name: bell_samples(frequency) for name, frequency in FREQUENCIES.items()}
    for name, frames in bells.items():
        write_wav(OUT / (name + '-bell-v1.wav'), frames)
    cues = short_cues()
    for name, samples in cues.items():
        write_wav(OUT / (name + '-short-v1.wav'), wav_bytes(samples))
    if args.deal_comparisons:
        deal_comparisons({
            name: struct.unpack(f'<{len(frames) // 2}h', frames) for name, frames in bells.items()
        }, cues)
    print(f'Generated {len(bells)} versioned bell cues and {len(cues)} short cues')


if __name__ == '__main__':
    main()
