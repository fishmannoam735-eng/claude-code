"""Prepare Poly Haven's photo-scanned surfaces and sky (all CC0) for the game.

    python3 tools/bake-photos.py <folder>

<folder>/src holds <asset>_{diff,nor,arm,ao,rough,disp}.jpg at 1k and <folder>/hdr
the skies as 4k .hdr. Needs opencv-python-headless and numpy. Writes
public/photo/<name>_{c,n,o}.jpg: colour, normal (OpenGL), and one packed map
(red: occlusion, green: roughness, blue: height, or metalness for metal), and
public/photo/sky.jpg, with a half-size set in public/photo/s for phones.
"""
import os
import sys
import cv2
import numpy as np

src = sys.argv[1]
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../public/photo')
os.makedirs(out + '/s', exist_ok=True)

# name: asset, how much of its colour to keep, brightness, contrast, blue channel
SURFACES = {
    'ash': ('burned_ground_01', 0.45, 0.95, 1.0, 'disp'),
    'path': ('rocky_trail', 0.35, 0.62, 1.1, 'disp'),
    'rock': ('rock_face_03', 0.3, 0.8, 1.35, 'disp'),
    'block': ('medieval_blocks_03', 0.6, 1.05, 1.1, 'disp'),
    'wall': ('castle_wall_slates', 0.4, 0.85, 1.0, 'disp'),
    'bark': ('bark_willow', 0.5, 1.0, 1.1, 'disp'),
    'rust': ('rusty_metal_04', 0.75, 0.7, 1.05, 'metal'),
}


def read(asset, kind, grey=True):
    p = f'{src}/src/{asset}_{kind}.jpg'
    return cv2.imread(p, cv2.IMREAD_GRAYSCALE if grey else cv2.IMREAD_COLOR) if os.path.exists(p) else None


def save(name, im, quality, big=1024, small=512):
    for folder, size, q in (('', big, quality), ('/s', small, quality)):
        cv2.imwrite(f'{out}{folder}/{name}.jpg', cv2.resize(im, (size, size), interpolation=cv2.INTER_AREA), [cv2.IMWRITE_JPEG_QUALITY, q, cv2.IMWRITE_JPEG_PROGRESSIVE, 1])


for name, (asset, keep, bright, contrast, blue) in SURFACES.items():
    c = read(asset, 'diff', False).astype(np.float32) / 255
    grey = (c @ np.float32([0.0722, 0.7152, 0.2126]))[..., None]
    c = grey + (c - grey) * keep
    mean = c.mean()
    c = ((c - mean) * contrast + mean) * bright
    save(name + '_c', (np.clip(c, 0, 1) * 255).astype(np.uint8), 80)
    save(name + '_n', read(asset, 'nor', False), 84)
    arm = read(asset, 'arm', False)  # as BGR: metal, roughness, occlusion
    disp = read(asset, 'disp')
    # Heights spread over the whole range, so layers mix the same everywhere.
    lo, hi = np.percentile(disp, [1, 99])
    height = (np.clip((disp.astype(np.float32) - lo) / max(hi - lo, 1), 0, 1) * 255).astype(np.uint8)
    save(name + '_o', np.dstack([arm[..., 0] if blue == 'metal' else height, arm[..., 1], arm[..., 2]]), 82, 512, 256)

# The sky: only what is above the horizon (and a little below), its light
# squeezed into a JPEG by a square root of brightness over SKY_MAX.
SKY_MAX = 6.0
sky = 'belfast_sunset_puresky'
h = cv2.imread(f'{src}/hdr/{sky}.hdr', cv2.IMREAD_UNCHANGED)
H, W = h.shape[:2]
sx = 2620  # where the glare is, turned to the middle of the picture
h = np.roll(h, W // 2 - sx, axis=1)
h = h[: int(H * 0.53)]
print(sky, 'sun at', sx, 'of', W, 'mean', h.mean(axis=(0, 1))[::-1], 'p99.9', np.percentile(h, 99.9))
h = h / np.percentile(h.max(axis=2), 50) * 0.18
e = (np.sqrt(np.clip(h / SKY_MAX, 0, 1)) * 255).astype(np.uint8)
for folder, w in (('', 4096), ('/s', 2048)):
    cv2.imwrite(f'{out}{folder}/sky.jpg', cv2.resize(e, (w, w // 4), interpolation=cv2.INTER_AREA), [cv2.IMWRITE_JPEG_QUALITY, 90, cv2.IMWRITE_JPEG_PROGRESSIVE, 1])
