#!/usr/bin/env python3
"""Trims, cleans and levels the game's recordings into public/sound/sounds.json.

  python3 tools/bake-sounds.py <game-sound-effects package> <media-cut-workbench-sounds-sfx package>

Both are npm packages (`npm pack game-sound-effects@0.2`, `npm pack
media-cut-workbench-sounds-sfx`) of CC0 recordings: Kenney (kenney.nl),
authors on OpenGameArt, and Freesound authors through FSD50K. Needs ffmpeg
and numpy. Every sound comes out mono, at the same loudness; how loud each is
in the game is src/sound.ts's business.
"""
import base64, glob, json, os, subprocess, sys
import numpy as np

GSE, MC = sys.argv[1], sys.argv[2]
RATE = 44100
I, O, R, F = 'impact-sounds/', 'opengameart/', 'rpg-audio/', 'freesound/'

# name: [(file, from, length, extra ffmpeg filters)]
def many(names, start=0, length=9, fx=''):
    return [(n, start, length, fx) for n in names]

BANK = {
    # Steel on steel: hard, bright and short; and the long ring of a good blow.
    'steel': many([O + f'hammer-{i}' for i in (3, 4, 5)] + [O + 'clang-4'], fx='highpass=f=250'),
    'ring': many([O + f'clang-{i}' for i in (1, 2, 3)], length=1.4),
    # Armour: plates knocked together, and mail shifting.
    'plate': many([I + f'impactMetal_medium_00{i}' for i in range(5)], fx='highpass=f=120'),
    'mail': many([O + 'chain-2', O + 'chain-4', R + 'beltHandle1', R + 'beltHandle2'], length=0.45, fx='lowpass=f=9000'),
    'rattle': many([R + 'metalPot3', R + 'metalPot2'], length=0.8),
    # Weight.
    'thump': many([I + f'impactPunch_heavy_00{i}' for i in range(5)], fx='highpass=f=38'),
    'fist': many([I + f'impactPunch_medium_00{i}' for i in range(5)], fx='highpass=f=70'),
    'slam': many([O + f'ground_slam-{i}' for i in (1, 2, 3, 4)], fx='highpass=f=38'),
    # What gives way: flesh and cloth, dry bone, wood.
    'flesh': many([F + 'chop_food-4', F + 'chop_food-5'], length=0.3, fx='lowpass=f=5000') + [(O + 'chop_food-3', 0, 9, '')],
    'slice': many([R + 'knifeSlice', R + 'knifeSlice2'], length=0.5),
    'bone': [(O + 'twig_snap-1', 0, 9, 'lowpass=f=8000'), (O + 'twig_snap-2', 0.36, 0.3, 'lowpass=f=8000'), (R + 'chop', 0, 9, '')],
    'wood': many([O + f'wood_chop-{i}' for i in (2, 3, 4)]) + many([I + f'impactWood_heavy_00{i}' for i in (1, 3)], fx='highpass=f=60'),
    # Air.
    'swing': many(['@001-whoosh-fast', '@002-whoosh-fast', '@009-swish', '@010-swish', '@004-whoosh-fast']),
    'heave': many(['@006-whoosh-slow', '@007-whoosh-slow'], start=0.12, length=0.8),
    # Feet, cloth, the ground.
    'step': many([I + f'footstep_snow_00{i}' for i in range(5)], fx='highpass=f=50'),
    'boot': many([R + f'footstep0{i}' for i in (0, 1, 4, 5, 7, 8)], fx='highpass=f=50'),
    'cloth': many([R + f'cloth{i}' for i in (1, 2, 4)]),
    'dirt': [(O + 'dig-1', 0, 9, 'highpass=f=60,lowpass=f=7000')],
    # The sword and the flask.
    'draw': many([R + 'drawKnife1', R + 'drawKnife2']),
    'latch': many([R + 'metalLatch']),
    'gulp': many([O + 'drink-4', O + 'drink-5']),
    # Voices.
    'breath': many([O + 'breath-1', O + 'breath-2']),
    'dead': many([O + f'zombie-{i}' for i in (3, 4, 5)]),
    'deadlong': many([O + 'zombie-1', O + 'zombie-2']),
    'man': many([O + 'roar-4', O + 'roar-5'], fx='highpass=f=70'),
    'queen': many([O + 'roar-1', O + 'roar-2', O + 'roar-3'], length=2.6, fx='highpass=f=45'),
    # Fire, and things far off.
    'flare': many([F + 'matchstick-1', F + 'matchstick-4']),
    'blast': [('@033-explosion', 0, 1.6, 'highpass=f=30')],
    'thunder': [(O + 'thunder-1', 0.5, 3.5, '')],
    'crow': [(O + 'crow-1', 0, 9, '')],
    'wolf': many([F + 'wolf_howl-1', F + 'wolf_howl-2']),
    'chains': many([O + 'chain-1', O + 'chain-3'], fx='lowpass=f=8000'),
}
BLOWS = {'steel', 'ring', 'plate', 'thump', 'fist', 'slam', 'flesh', 'bone', 'wood', 'step', 'boot', 'latch'}
# Going round for ever: (file, length, filters).
LOOPS = {
    'wind': (O + 'wind-4', 11, 'highpass=f=70'),
    'fire': (O + 'campfire-1', 11, 'highpass=f=180'),
}

def read(name, fx):
    f = glob.glob(f'{MC}/**/{name[1:]}.wav', recursive=True)[0] if name[0] == '@' else f'{GSE}/public/sounds/{name}.mp3'
    # (The highpass also takes out the constant offset some of these have.)
    r = subprocess.run(['ffmpeg', '-v', 'error', '-i', f, '-af', f'highpass=f=28{"," + fx if fx else ""}', '-ac', '1', '-ar', str(RATE), '-f', 'f32le', '-'], capture_output=True, check=True)
    return np.frombuffer(r.stdout, np.float32).copy()

def level(x, target=0.2):
    """The loudest twentieth of a second at `target`; peaks rounded off, not clipped."""
    n = RATE // 20
    p = np.convolve(x ** 2, np.ones(n) / n, 'same')
    x = x * target / np.sqrt(p.max() + 1e-12)
    return np.where(np.abs(x) > 0.6, np.sign(x) * (0.6 + 0.35 * np.tanh((np.abs(x) - 0.6) / 0.35)), x)

def pack(x, rate='64k'):
    r = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'f32le', '-ar', str(RATE), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', rate, '-f', 'mp3', '-'], input=x.astype(np.float32).tobytes(), capture_output=True, check=True)
    return base64.b64encode(r.stdout).decode()

out = {'one': {}, 'loop': {}}
for name, takes in BANK.items():
    out['one'][name] = []
    for f, start, length, fx in takes:
        x = read(f, fx)[int(start * RATE):]
        loud = np.flatnonzero(np.abs(x) > np.abs(x).max() * 0.02)
        # A blow lands at once: whatever rustles before it is left out.
        first = np.flatnonzero(np.abs(x) > np.abs(x).max() * 0.35)[0] - RATE // 200 if name in BLOWS else loud[0] - 40
        x = x[max(0, first):loud[-1]][:int(length * RATE)]
        fade = min(len(x) // 3, int(RATE * (0.5 if length < 9 and len(x) > RATE * 0.9 else 0.06)))
        x[-fade:] *= np.linspace(1, 0, fade) ** 2
        x[:30] *= np.linspace(0, 1, 30)
        out['one'][name].append(pack(level(x)))
for name, (f, length, fx) in LOOPS.items():
    x = read(f, fx)
    n, over = int(length * RATE), RATE * 2
    a, k = x[:n].copy(), np.linspace(0, 1, over)
    # Its end melts into its own beginning; the first moments come again after
    # the end, so that the game can go round anywhere inside.
    a[:over] = a[:over] * np.sqrt(k) + x[n:n + over] * np.sqrt(1 - k)
    out['loop'][name] = [length, pack(level(np.concatenate([a, a[:RATE // 2]]), 0.12), '56k')]

os.makedirs('public/sound', exist_ok=True)
json.dump(out, open('public/sound/sounds.json', 'w'), separators=(',', ':'))
print(sum(map(len, out['one'].values())), 'sounds,', os.path.getsize('public/sound/sounds.json') // 1024, 'KB')
