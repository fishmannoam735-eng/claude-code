#!/usr/bin/env python3
"""Writes and records the game's music into public/sound/music-*.json.

  python3 tools/bake-music.py [folder for .wav copies]

The score is below, all of it our own. It is played by the MuseScore General
SoundFont (MIT licence, parts CC0; `apt install fluidsynth
musescore-general-soundfont`), put in a hall, and levelled. Needs ffmpeg and
numpy. One melody runs through everything: a lone cello in the ruins, horns
in a fight, the choir for the Cinder Queen, whose second half (`queen2`) is a
layer that goes over the first, bar for bar.
"""
import base64, json, os, random, struct, subprocess, sys, tempfile
import numpy as np
from concurrent.futures import ThreadPoolExecutor

RATE = 44100
FONT = '/usr/share/sounds/sf3/MuseScore_General_Full.sf3'
STEP = dict(C=0, D=2, E=4, F=5, G=7, A=9, B=11)

def n(name):
    """'Eb3' -> 51."""
    k = STEP[name[0]] + name.count('#') - name.count('b')
    return k + 12 * (int(name[-1]) + 1)

class Score:
    """Notes in beats. The same small unevenness every time it is played."""
    def __init__(self, bpm, seed):
        self.bpm, self.ev, self.notes, self.ch, self.r = bpm, [], [], {}, random.Random(seed)

    def add(self, name, program, volume, pan=0.0):
        c = len(self.ch)
        self.ch[name] = c + (c >= 9)  # (Channel 9 is the drum kit.)
        c = self.ch[name]
        self.ev += [(-1, 0, bytes([0xC0 | c, program])), (-1, 0, bytes([0xB0 | c, 7, volume])), (-1, 0, bytes([0xB0 | c, 10, int(64 + 60 * pan)])),
                    (-1, 0, bytes([0xB0 | c, 91, 0])), (-1, 0, bytes([0xB0 | c, 93, 0]))]

    def note(self, who, at, dur, pitch, vel, loose=0.012):
        c, p = self.ch[who], n(pitch) if isinstance(pitch, str) else pitch
        at = max(0, at + self.r.uniform(0, loose) * self.bpm / 60)
        # (The cello's recordings of these are louder than their neighbours.)
        if who == 'cello' and 61 <= p <= 64:
            vel *= 0.8
        v = max(1, min(127, round(vel + self.r.uniform(-5, 5))))
        self.notes.append([at, at + dur, c, p, v])

    def swell(self, who, at, dur, a, b):
        """Louder or softer, from a to b (0..127)."""
        k = max(2, int(dur * 4))
        for i in range(k + 1):
            self.ev.append((at + dur * i / k, 1.5, bytes([0xB0 | self.ch[who], 11, round(a + (b - a) * i / k)])))

    def midi(self, beats, times):
        out, last = b'', 0
        # A string already sounding that is struck again: the first note ends
        # just before, or its end would silence the second.
        now, all = {}, []
        for a, z, c, p, v in sorted([a + beats * k, z + beats * k, c, p, v] for k in range(times) for a, z, c, p, v in self.notes):
            if (c, p) in now and now[c, p][1] > a - 0.01:
                now[c, p][1] = max(now[c, p][0] + 0.01, a - 0.01)
            now[c, p] = [a, z, c, p, v]
            all.append(now[c, p])
        ev = [(a, 2, bytes([0x90 | c, p, v])) for a, z, c, p, v in all] + [(z, 1, bytes([0x80 | c, p, 0])) for a, z, c, p, v in all]
        ev += [(0 if t < 0 else t + beats * k, o - (t < 0), m) for k in range(times) for t, o, m in self.ev if t >= 0 or k == 0]
        for t, _, m in sorted(ev, key=lambda e: (e[0], e[1])):
            tick = round(t * 480)
            d, last = tick - last, tick
            v = bytes([d & 127])
            while d := d >> 7:
                v = bytes([d & 127 | 128]) + v
            out += v + m
        out = b'\0\xff\x51\x03' + struct.pack('>I', round(6e7 / self.bpm))[1:] + out + b'\x81\x70\xff\x2f\0'
        return b'MThd' + struct.pack('>IHHH', 6, 0, 1, 480) + b'MTrk' + struct.pack('>I', len(out)) + out

# ---------------------------------------------------------------- the melody
# Bar by bar: the chord (bass, then the voices over it) and the tune.
CH = {
    'Dm': ('D2', 'A2 F3 A3 D4'), 'Bb': ('Bb1', 'Bb2 F3 Bb3 D4'), 'Gm': ('G1', 'G2 D3 Bb3 D4'), 'Asus': ('A1', 'A2 E3 A3 D4'),
    'A': ('A1', 'A2 E3 A3 C#4'), 'F': ('F1', 'A2 F3 C4 F4'), 'Eb': ('Eb2', 'Bb2 G3 Bb3 Eb4'), 'C': ('C2', 'G2 E3 C4 E4'),
}
THEME = [
    ('Dm', 'D4 E4'), ('Dm', 'F4 E4 D4'), ('Bb', 'D4 C4'), ('Bb', 'Bb3'), ('Gm', 'Bb3 C4 D4'), ('Gm', 'G4 F4'), ('Asus', 'E4'), ('A', 'C#4'),
    ('Dm', 'A4 G4'), ('F', 'F4 G4 A4'), ('Gm', 'Bb4 A4'), ('Eb', 'G4'), ('Dm', 'F4 E4 D4'), ('Eb', 'Eb4 D4'), ('A', 'C#4 E4*'), ('Dm', 'D4'),
]
def tune(bar, six=False):
    """(where, how long, pitch) for one bar of the melody, in four or in six."""
    p = THEME[bar][1].split()
    if p[-1].endswith('*'):
        d = [3, 3] if six else [2, 2]
    else:
        d = {1: [6] if six else [4], 2: [4, 2] if six else [3, 1], 3: [3, 2, 1] if six else [2, 1, 1]}[len(p)]
    at = 0
    for x, k in zip(p, d):
        yield at, k, n(x.rstrip('*'))
        at += k

def pad(s, who, at, dur, chord, vel, octave=0, voices=slice(None)):
    for p in CH[chord][1].split()[voices]:
        s.note(who, at, dur * 1.01, n(p) + 12 * octave, vel)

# ---------------------------------------------------------------- the pieces

def ruins():
    """Alone. Low strings, a harp here and there, a cello; then far voices."""
    s = Score(56, 1)
    s.add('low', 49, 92); s.add('bass', 43, 88, 0.2); s.add('cello', 42, 116, -0.12); s.add('harp', 46, 96, 0.4)
    s.add('voices', 53, 92, 0.0); s.add('high', 49, 66, -0.4); s.add('drum', 47, 64, 0.2)
    bars = [('Dm', None), ('Dm', None), ('Eb', None), ('Dm', None)] + [(c, i) for i, (c, _) in enumerate(THEME)]
    for b, (c, i) in enumerate(bars):
        at = b * 4
        root = CH[c][0]
        s.note('bass', at, 4.05, root, 62)
        pad(s, 'low', at, 4, c, 58, 0, slice(0, 3))
        s.swell('low', at, 2, 78, 104); s.swell('low', at + 2, 2, 104, 78)
        v = [n(p) for p in CH[c][1].split()]
        if b % 2 == 0 or b > 11:
            for k, p in enumerate([v[0], v[1], v[2], v[3] + 12] if b % 4 else [v[1], v[3], v[2] + 12]):
                s.note('harp', at + 0.5 + k * 0.5, 3, p, 50 - 3 * k, 0.03)
        if i is None:
            if b == 0:
                s.note('drum', 0, 3, 'D2', 46)
            continue
        for a, d, p in tune(i):
            s.note('cello', at + a, d * 1.03, p, 78 if i < 8 else 86, 0.025)
        s.swell('cello', at, 2, 88, 116); s.swell('cello', at + 2, 2, 116, 90)
        if i >= 8:
            pad(s, 'voices', at, 4, c, 62, 0, slice(1, 4))
            s.swell('voices', at, 2, 70, 104); s.swell('voices', at + 2, 2, 104, 72)
            s.note('high', at, 4.03, v[3] + 12, 50)
        if i in (8, 15):
            s.note('drum', at, 3, root, 50)
    return s, len(bars) * 4

def fight():
    """Blades out. Strings digging in, great drums in three-three-two, horns."""
    s = Score(112, 2)
    s.add('dig', 48, 112, -0.3); s.add('digb', 43, 116, 0.25); s.add('drum', 116, 112); s.add('kettle', 47, 108, 0.2)
    s.add('horn', 60, 112, 0.3); s.add('bone', 57, 84, -0.2); s.add('trem', 44, 78, -0.45); s.add('voices', 52, 80)
    bars = [('Dm', None)] * 4 + [('Bb', None)] * 2 + [('Eb', None), ('A', None)] + [(c, i) for i, (c, _) in enumerate(THEME)]
    for b, (c, i) in enumerate(bars):
        at = b * 4
        r = n(CH[c][0]) + 12
        third = n(CH[c][1].split()[1]) % 12
        # Root, root, fifth, root, the note that rubs, root, fifth, third.
        up = (third - r) % 12
        for k, p in enumerate([0, 0, 7, 0, 1 if c != 'A' else 4, 0, 7, up]):
            s.note('dig', at + k / 2, 0.24, r + p + (12 if k in (2, 6) else 0), 104 if k in (0, 3, 6) else 80, 0.006)
            s.note('digb', at + k / 2, 0.24, r - (12 if r > 40 else 0), 104 if k in (0, 3, 6) else 78, 0.006)
        hits = [(0, 112), (1.5, 96), (3, 102)] + ([(2, 60), (2.5, 66), (3.5, 82)] if b % 2 else [(0.5, 50), (2, 56)])
        if b % 8 == 7:
            hits += [(2.25, 74), (2.75, 84), (3.25, 94), (3.75, 104)]
        for a, v in hits:
            s.note('drum', at + a, 0.5, 45 if v > 90 else 52, v, 0.006)
        s.note('kettle', at, 1, r if r < 48 else r - 12, 96)
        if b % 2:
            s.note('kettle', at + 3, 0.5, r if r < 48 else r - 12, 74); s.note('kettle', at + 3.5, 0.5, r if r < 48 else r - 12, 88)
        if i is None:
            if b >= 4:
                pad(s, 'bone', at, 3.6, c, 74, 0, slice(0, 2))
                s.swell('bone', at, 3.5, 60, 122)
            continue
        for a, d, p in tune(i):
            s.note('horn', at + a, d, p - 12 if i < 8 else p, 100)
            if i >= 8:
                s.note('horn', at + a, d, p - 12, 92)
        pad(s, 'bone', at, 0.6, c, 92, 0, slice(0, 2))
        pad(s, 'bone', at + 3, 0.4, c, 80, 0, slice(0, 2))
        pad(s, 'trem', at, 4, c, 66 if i < 8 else 80, 1, slice(1, 4))
        if i >= 8:
            pad(s, 'voices', at, 4, c, 84, 0, slice(1, 4))
    return s, len(bars) * 4

def queen(second):
    """Nightshade: a black waltz in six. `second`: what joins once her fire bursts out."""
    s = Score(228, 4 if second else 3)  # (In eighths.)
    if second:
        s.add('brass', 61, 104, 0.2); s.add('bone', 57, 104, -0.25); s.add('drum', 116, 116); s.add('trem', 44, 88, -0.4); s.add('voices', 52, 108); s.add('bell', 14, 84, 0.4)
    else:
        s.add('wheel', 48, 108, -0.3); s.add('bass', 43, 112, 0.2); s.add('kettle', 47, 104, 0.15); s.add('voices', 52, 106)
        s.add('organ', 19, 66); s.add('bell', 14, 92, 0.35); s.add('strings', 49, 92, -0.2)
    plain = [('Dm', None)] * 4 + [('Bb', None)] * 2 + [('Asus', None), ('A', None)]
    bridge = [('Eb', None)] * 2 + [('Dm', None)] * 2 + [('Gm', None), ('Bb', None), ('Asus', None), ('A', None)]
    theme = [(c, i) for i, (c, _) in enumerate(THEME)]
    bars = plain + theme + bridge + theme
    for b, (c, i) in enumerate(bars):
        at, part = b * 6, 0 if b < 8 else 1 if b < 24 else 2 if b < 32 else 3
        root = n(CH[c][0])
        v = [n(p) for p in CH[c][1].split()]
        if second:
            for a, x in [(0, 116), (3, 98), (5, 86)] + ([(1, 60), (2, 72), (4, 78)] if b % 2 else []) + ([(4.5, 90), (5.5, 104)] if b % 8 == 7 else []):
                s.note('drum', at + a, 1, 45 if x > 95 else 52, x, 0.006)
            pad(s, 'bone', at, 2.2, c, 100, 0, slice(0, 2)); pad(s, 'bone', at + 3, 1.6, c, 88, 0, slice(0, 2))
            pad(s, 'trem', at, 6, c, 84, 1, slice(1, 4))
            if i is None:
                pad(s, 'brass', at, 5.6, c, 84, 0, slice(1, 4)); s.swell('brass', at, 5.5, 64, 120)
            else:
                s.swell('brass', at, 0.5, 118, 118)
                for a, d, p in tune(i, True):
                    s.note('brass', at + a, d, p, 104); s.note('brass', at + a, d, p - 12, 100)
                    s.note('voices', at + a, d * 1.02, p + (12 if p < 68 else 0), 104)
            if b % 4 == 0:
                s.note('bell', at, 12, 'D4' if c != 'Eb' else 'Eb4', 96)
            continue
        # The wheel: up the chord and down again, always turning.
        for k, x in enumerate([0, 2, 3, 2, 1, 2]):
            s.note('wheel', at + k, 0.8, v[x] + (12 if part == 3 else 0), 96 if k in (0, 3) else 76, 0.006)
        s.note('bass', at, 2.6, root, 104); s.note('bass', at + 3, 2.6, root, 84)
        k = root if root >= 36 else root + 12
        s.note('kettle', at, 2, k, 100 if b % 2 == 0 else 78)
        if b % 4 == 3:
            for q, x in ((3, 66), (4, 78), (5, 92)):
                s.note('kettle', at + q, 1, k, x)
        if b % 8 == 0:
            s.note('bell', at, 12, 'D4' if c != 'Eb' else 'Eb4', 92)
        if part in (0, 2):
            pad(s, 'organ', at, 6, c, 78, 0, slice(0, 4)); s.note('organ', at, 6, root, 80)
            if part == 2 or b >= 4:
                pad(s, 'voices', at, 6, c, 84, 0, slice(1, 4)); s.swell('voices', at, 3, 70, 108); s.swell('voices', at + 3, 3, 108, 80)
        else:
            s.swell('voices', at, 0.5, 112, 112)
            for a, d, p in tune(i, True):
                s.note('voices', at + a, d * 1.02, p, 100)
                s.note('strings', at + a, d * 1.02, p + (12 if part == 3 else 0), 88)
            if part == 3:
                pad(s, 'organ', at, 6, c, 80, 0, slice(0, 3)); s.note('organ', at, 6, root, 84)
    return s, len(bars) * 6

def won():
    """She is dead. The melody's last bars, and for once a major chord."""
    s = Score(60, 5)
    s.add('low', 49, 100); s.add('voices', 52, 96); s.add('bass', 43, 96); s.add('cello', 42, 112, -0.15); s.add('harp', 46, 96, 0.35); s.add('bell', 14, 72, 0.3)
    CH['D'] = ('D2', 'A2 F#3 A3 D4')
    for k, (c, d) in enumerate([('Gm', 3), ('A', 3), ('D', 7)]):
        at = k * 3
        s.note('bass', at, d, CH[c][0], 76); pad(s, 'low', at, d, c, 74); pad(s, 'voices', at, d, c, 76, 0, slice(1, 4))
        for j, p in enumerate(CH[c][1].split()):
            s.note('harp', at + j * 0.25, 4, n(p) + 12, 62, 0.02)
    for at, d, p in ((0, 2, 'Bb3'), (2, 1, 'D4'), (3, 2, 'E4'), (5, 1, 'C#4'), (6, 7, 'D4')):
        s.note('cello', at, d, p, 88)
    s.note('bell', 6, 6, 'D4', 84)
    for w in ('low', 'voices', 'bass', 'cello'):
        s.swell(w, 0, 6, 70, 112); s.swell(w, 8, 5, 112, 30)
    return s, 17

# ---------------------------------------------------------------- the recording

def fold(x, h):
    m = 1 << int(np.ceil(np.log2(len(x) + len(h))))
    return np.fft.irfft(np.fft.rfft(x, m) * np.fft.rfft(h, m), m)[:len(x)]

def hall():
    """A big ruined nave: 2.8 seconds, the highs gone first; different left and right."""
    r, t = np.random.default_rng(7), np.arange(int(2.8 * RATE)) / RATE
    out = []
    for _ in range(2):
        w = np.fft.rfft(r.standard_normal(len(t)))
        f = np.fft.rfftfreq(len(t), 1 / RATE)
        dark = np.fft.irfft(w * (f > 120) / (1 + (f / 1400) ** 2), len(t)) * np.exp(-t * 2.4)
        light = np.fft.irfft(w * (f > 400) / (1 + (f / 5000) ** 2), len(t)) * np.exp(-t * 5.5)
        h = dark / np.sqrt((dark ** 2).sum()) + 0.6 * light / np.sqrt((light ** 2).sum())
        h[:int(0.022 * RATE)] = 0
        out.append(h * 0.75)
    return out
HALL = hall()

def record(s, beats, loop):
    with tempfile.TemporaryDirectory() as d:
        open(d + '/a.mid', 'wb').write(s.midi(beats, 2 if loop else 1))
        subprocess.run(['fluidsynth', '-ni', '-q', '-g', '0.4', '-R', '0', '-C', '0', '-o', 'synth.polyphony=1024', '-r', str(RATE), '-O', 'float', '-T', 'wav', '-F', d + '/a.wav', FONT, d + '/a.mid'], check=True, capture_output=True)
        r = subprocess.run(['ffmpeg', '-v', 'error', '-i', d + '/a.wav', '-af', 'highpass=f=38,equalizer=f=260:t=q:w=0.9:g=-2.5,treble=f=3200:g=6', '-ac', '2', '-f', 'f32le', '-'], capture_output=True, check=True)
    x = np.frombuffer(r.stdout, np.float32).reshape(-1, 2).astype(np.float64)
    long = int(round(beats * 60 / s.bpm * RATE))
    x = np.pad(x, ((0, max(0, long * (2 if loop else 1) - len(x))), (0, 0)))
    x = np.stack([x[:, c] + 0.42 * fold(x[:, c], HALL[c]) for c in (0, 1)], 1)
    if not loop:
        return x[:long], long / RATE
    # Its second time round, so that what still rang from the end is there at
    # the start; its last moment melts into what came before that start.
    y, m = x[long:2 * long].copy(), RATE // 20
    k = np.linspace(0, 1, m)[:, None]
    y[-m:] = y[-m:] * (1 - k) + x[long - m:long] * k
    return y, long / RATE

def level(x, target):
    g = target / np.sqrt((x ** 2).mean())
    x = x * g
    return np.where(np.abs(x) > 0.6, np.sign(x) * (0.6 + 0.36 * np.tanh((np.abs(x) - 0.6) / 0.36)), x), g

os.makedirs('public/sound', exist_ok=True)
PIECES = {'ruins': (ruins(), True, 0.1), 'fight': (fight(), True, 0.13), 'queen': (queen(False), True, 0.13), 'queen2': (queen(True), True, 0.13), 'won': (won(), False, 0.11)}
def bake(name):
    piece, loop, loud = PIECES[name]
    x, period = record(*piece, loop)
    x, g = level(x, loud)
    if loop:
        x = np.concatenate([x, x[:RATE // 2]])
    else:
        x[-RATE:] *= np.linspace(1, 0, RATE)[:, None] ** 2
    raw = x.astype(np.float32).tobytes()
    ff = ['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '2', '-i', '-']
    mp3 = subprocess.run(ff + ['-c:a', 'libmp3lame', '-b:a', '96k', '-f', 'mp3', '-'], input=raw, capture_output=True, check=True).stdout
    json.dump({'period': period, 'mp3': base64.b64encode(mp3).decode()}, open(f'public/sound/music-{name}.json', 'w'), separators=(',', ':'))
    if len(sys.argv) > 1:
        subprocess.run(ff + [f'{sys.argv[1]}/{name}.wav'], input=raw, check=True)
    print(f'{name}: {period:.1f} s, {len(mp3) // 1024} KB, peak {np.abs(x).max():.2f}, gain {g:.2f}')

with ThreadPoolExecutor(3) as pool:
    list(pool.map(bake, PIECES))
