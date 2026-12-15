"""Cut the Noam Productions logo artwork into flying pieces.

Run: python3 build/make_pieces.py   (from brand/noam-intro, needs opencv-python-headless, numpy)
Reads  noam-logo.jpg (2000x1125)
Writes noam-plate.jpg   the artwork with the logo removed (empty background)
       noam-pieces.webp all pieces packed in one atlas, with alpha
       noam-pieces.json where each piece sits in the atlas and in the artwork
       build/debug-*.jpg  checks: piece outlines, and plate + pieces reassembled
"""
import json, math, os, sys
import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
im = cv2.imread(os.path.join(ROOT, 'noam-logo.jpg'))
H, W = im.shape[:2]

# ---------- 1. logo mask: brass emblem + lettering, without the sky ----------
hsv = cv2.cvtColor(im, cv2.COLOR_BGR2HSV).astype(np.float32)
s, v = hsv[..., 1] / 255, hsv[..., 2] / 255
b, g, r = [im[..., i].astype(np.float32) for i in range(3)]
warm = r - b
yy, xx = np.mgrid[0:H, 0:W]

emb = (yy >= 135) & (yy < 780) & (xx >= 680) & (xx < 1325)
txt = (yy >= 775) & (yy < 1075) & (xx >= 560) & (xx < 1360)
m_emb = ((warm > 18) & (v > .12)) | ((v > .55) & (warm > 0))
# light glowing between the ring's teeth at the far sides is background, not brass
side = (xx < 716) | (xx > 1286)
m_emb &= ~(side & ((s < .45) | (v > .85)))
refl = txt & (yy >= 985)          # the mirrored PRODUCTIONS under the wordmark
# shadows between the brass parts belong to the metal: close small gaps, then
# give back only what is clearly blue sky
m_emb = cv2.morphologyEx((m_emb & emb).astype(np.uint8), cv2.MORPH_CLOSE,
                         cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (25, 25))) > 0
sky = (b - r > 6) & (v < .6)
m_emb &= ~sky & emb
mask = (m_emb | ((v > .28) & txt & ~refl) | ((v > .13) & refl)).astype(np.uint8) * 255
mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3)))
n, lab, stats, _ = cv2.connectedComponentsWithStats(mask)
big = np.zeros_like(mask)
for i in range(1, n):
    if stats[i, cv2.CC_STAT_AREA] > 150:
        big[lab == i] = 255
mask = big

# ---------- 2. empty background plate ----------
hole = cv2.dilate(mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))
# fill the hole with a smooth wash of the surrounding sky (normalized blur)
known = (hole == 0).astype(np.float32)
fill = None
for sigma in (160, 60, 20):        # wide first, then sharper where there is enough sky nearby
    num = cv2.GaussianBlur(im.astype(np.float32) * known[..., None], (0, 0), sigma)
    den = cv2.GaussianBlur(known, (0, 0), sigma)[..., None]
    est = num / np.maximum(den, 1e-6)
    wgt = np.clip(den / .25, 0, 1)
    fill = est if fill is None else fill * (1 - wgt) + est * wgt
fill = fill.clip(0, 255).astype(np.uint8)
plate = im.copy()
plate[hole > 0] = fill[hole > 0]
cv2.imwrite(os.path.join(ROOT, 'noam-plate.jpg'), plate, [cv2.IMWRITE_JPEG_QUALITY, 84])

# ---------- 3. piece regions, in priority order (first claim wins) ----------
def circle(cx, cy, rad, inner=0):
    d = np.hypot(xx - cx, yy - cy)
    return (d < rad) & (d >= inner)

def poly(*pts):
    m = np.zeros((H, W), np.uint8)
    cv2.fillPoly(m, [np.array(pts, np.int32)], 1)
    return m > 0

def rect(x0, y0, x1, y1):
    return (xx >= x0) & (xx < x1) & (yy >= y0) & (yy < y1)

def band(ax, ay, bx, by, half):
    dx, dy = bx - ax, by - ay
    L = math.hypot(dx, dy); nx, ny = -dy / L * half, dx / L * half
    return poly((ax + nx, ay + ny), (bx + nx, by + ny), (bx - nx, by - ny), (ax - nx, ay - ny))

RING_C = (1000, 468)
# kind: gear pieces turn around their centre once the logo is built
P = [
    # name,        region,                                     kind,   centre
    ('clock_core', circle(822, 257, 56),                       'gear', (822, 257), -1.0),
    ('gear_br',    circle(1182, 661, 95),                      'gear', (1182, 661), 0.8),
    ('gear_bl',    circle(809, 661, 73),                       'gear', (809, 661), -1.1),
    ('gear_sl',    circle(852, 545, 31),                       'gear', (852, 545), 2.4),
    ('gear_sr',    circle(1142, 355, 35),                      'gear', (1142, 355), -2.2),
    ('gear_hub',   circle(999, 460, 31),                       'gear', (999, 460), 2.8),
    ('clock_ring', circle(822, 257, 104),                      'part', (822, 257), 0),
    ('gear_tr',    circle(1190, 247, 68),                      'part', (1190, 247), 0),
    ('tube',       band(905, 205, 1135, 690, 70),              'part', None, 0),
    ('cap_tl',     rect(690, 150, 930, 225),                   'part', None, 0),
    ('cap_tr',     rect(1070, 150, 1320, 225),                 'part', None, 0),
    ('foot_bl',    rect(690, 700, 930, 780),                   'part', None, 0),
    ('foot_br',    rect(1070, 700, 1320, 780),                 'part', None, 0),
    ('pillar_l',   rect(728, 225, 885, 700),                   'part', None, 0),
    ('pillar_r',   rect(1112, 225, 1272, 700),                 'part', None, 0),
    ('ring',       circle(*RING_C, 340, 262),                  'part', RING_C, 0),
    ('inner',      rect(680, 150, 1325, 780),                  'part', RING_C, 0),
]
# lettering: split NOAM by the gaps between letters
row = mask[790:915, :].sum(0)
cols = [x for x in range(560, 1360) if row[x] > 0]
runs, start = [], cols[0]
for a, b2 in zip(cols, cols[1:]):
    if b2 - a > 4:
        runs.append((start, a)); start = b2
runs.append((start, cols[-1]))
runs = [r for r in runs if r[1] - r[0] > 40]
if len(runs) != 4:
    sys.exit('expected 4 letters in NOAM, found %d: %s' % (len(runs), runs))
for name, (x0, x1) in zip('NOAM', runs):
    P.append(('letter_' + name, rect(x0 - 3, 775, x1 + 4, 918), 'part', None, 0))
P.append(('productions', rect(560, 918, 1360, 1075), 'part', None, 0))

# ---------- 4. cut, pack, write ----------
alpha_full = cv2.GaussianBlur(mask, (0, 0), .8)
claimed = np.zeros((H, W), bool)
pieces = []
for name, reg, kind, centre, spin in P:
    reg = reg & ~claimed & (mask > 0)
    claimed |= reg
    if reg.sum() < 50:
        sys.exit('piece %s is empty' % name)
    ys, xs = np.nonzero(reg)
    x0, y0, x1, y1 = xs.min() - 2, ys.min() - 2, xs.max() + 3, ys.max() + 3
    soft = cv2.dilate(reg.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
    a = np.where(soft, alpha_full, 0)[y0:y1, x0:x1]
    a = np.minimum(a, (cv2.GaussianBlur(reg.astype(np.float32), (0, 0), .7)[y0:y1, x0:x1] * 255 * 1.6).clip(0, 255).astype(np.uint8))
    rgba = np.dstack([im[y0:y1, x0:x1], a])
    pieces.append(dict(name=name, kind=kind, x=int(x0), y=int(y0), w=int(x1 - x0), h=int(y1 - y0),
                       cx=centre[0] if centre else int((x0 + x1) / 2), cy=centre[1] if centre else int((y0 + y1) / 2),
                       spin=spin, img=rgba))
left = (mask > 0) & ~claimed
print('unclaimed logo pixels:', int(left.sum()))

# shelf packing
AW, pad = 1024, 2
order = sorted(range(len(pieces)), key=lambda i: -pieces[i]['h'])
x = y = shelf = 0
for i in order:
    p = pieces[i]
    if x + p['w'] > AW:
        x, y, shelf = 0, y + shelf + pad, 0
    p['ax'], p['ay'] = x, y
    x += p['w'] + pad; shelf = max(shelf, p['h'])
AH = y + shelf
atlas = np.zeros((AH, AW, 4), np.uint8)
for p in pieces:
    atlas[p['ay']:p['ay'] + p['h'], p['ax']:p['ax'] + p['w']] = p['img']
rgba_atlas = cv2.cvtColor(atlas, cv2.COLOR_BGRA2RGBA)
from PIL import Image
Image.fromarray(rgba_atlas).save(os.path.join(ROOT, 'noam-pieces.webp'), quality=90, method=6)
meta = [{k: p[k] for k in ('name', 'kind', 'x', 'y', 'w', 'h', 'ax', 'ay', 'cx', 'cy', 'spin')} for p in pieces]
json.dump({'w': W, 'h': H, 'atlas': [AW, AH], 'pieces': meta}, open(os.path.join(ROOT, 'noam-pieces.json'), 'w'), separators=(',', ':'))

# ---------- 5. checks ----------
dbg = (im * .45).astype(np.uint8)
rng = np.random.default_rng(1)
for p in pieces:
    c = [int(v) for v in rng.integers(80, 255, 3)]
    a = p['img'][..., 3] > 128
    sub = dbg[p['y']:p['y'] + p['h'], p['x']:p['x'] + p['w']]
    sub[a] = (sub[a] * .5 + np.array(c) * .5).astype(np.uint8)
    cv2.putText(dbg, p['name'], (p['cx'] - 30, p['cy']), cv2.FONT_HERSHEY_SIMPLEX, .45, (255, 255, 255), 1, cv2.LINE_AA)
cv2.imwrite(os.path.join(HERE, 'debug-pieces.jpg'), dbg[140:1080, 540:1380])
re = plate.astype(np.float32)
for p in pieces:
    a = p['img'][..., 3:4].astype(np.float32) / 255
    sub = re[p['y']:p['y'] + p['h'], p['x']:p['x'] + p['w']]
    sub[:] = sub * (1 - a) + p['img'][..., :3] * a
diff = np.abs(re - im).mean()
print('atlas %dx%d, %d pieces, mean reassembly error %.2f' % (AW, AH, len(pieces), diff))
side_by_side = np.hstack([plate, re.astype(np.uint8)])[140:1080]
cv2.imwrite(os.path.join(HERE, 'debug-plate-reassembled.jpg'), cv2.resize(side_by_side, None, fx=.5, fy=.5))
