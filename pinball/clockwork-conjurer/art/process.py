# Stage 3 art kit -> game assets (src/assets). Run: python3 art/process.py
# Emblems are cut from the 2x2 sheet, cropped square around their glow, and given an
# alpha channel (glow ink: alpha = brightness; brass frame: alpha = mask with soft edge).
import cv2, numpy as np, json, os
A = os.path.dirname(__file__); OUT = os.path.join(A, '..', 'src', 'assets')
def webp(name, img, q=88): cv2.imwrite(os.path.join(OUT, name), img, [cv2.IMWRITE_WEBP_QUALITY, q])

sheet = cv2.imread(os.path.join(A, 'gemini-emblems.jpg'))
H, W = sheet.shape[:2]; h2, w2 = H // 2, W // 2
quads = {'magic': sheet[:h2, :w2], 'reactor': sheet[:h2, w2:], 'nest': sheet[h2:, :w2], 'cartouche': sheet[h2:, w2:]}
meta = {}
for name, q in quads.items():
    m = q.max(axis=2)
    ys, xs = np.where(m > 28)
    x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
    if name != 'cartouche':  # square around the circle's centre
        cx, cy, r = (x0 + x1) / 2, (y0 + y1) / 2, max(x1 - x0, y1 - y0) / 2 + 6
        x0, x1, y0, y1 = int(cx - r), int(cx + r), int(cy - r), int(cy + r)
    else:
        x0, y0, x1, y1 = max(0, x0 - 6), max(0, y0 - 6), min(q.shape[1], x1 + 6), min(q.shape[0], y1 + 6)
    crop = q[max(0, y0):y1, max(0, x0):x1].astype(np.float32)
    mx = crop.max(axis=2)
    if name == 'cartouche':
        a = np.clip((mx - 18) / 40, 0, 1)
        rgb = crop
    else:
        a = np.clip((mx - 10) / 200, 0, 1) ** 0.8
        rgb = np.clip(crop / np.maximum(mx[..., None], 1) * 255, 0, 255)  # full-brightness ink colour
    out = np.dstack([rgb, a * 255]).astype(np.uint8)
    size = 900 if name != 'cartouche' else None
    if size: out = cv2.resize(out, (size, size), interpolation=cv2.INTER_AREA)
    webp(f'emblem-{name}.webp', out, 90)
    meta[name] = {'w': out.shape[1], 'h': out.shape[0]}

bg = cv2.imread(os.path.join(A, 'gemini-background.jpg')).astype(np.float32)
# Night blueprint: the parchment turns nearly black and its ink drawings turn into faint
# tarnished-gold linework. The paper tone is estimated locally (max filter + blur), so the
# ink mask is clean everywhere and the old stains survive as subtle variation in the dark.
lum = bg.mean(axis=2)
paper = cv2.GaussianBlur(cv2.dilate(lum, np.ones((15, 15), np.uint8)), (0, 0), 6)
ink = np.clip((paper - lum) / np.maximum(paper, 1) * 2.2, 0, 1) ** 0.85
stain = np.clip((paper - np.percentile(paper, 50)) / 40, -1, 1)  # -1 dark stain .. 1 clean paper
base = np.array([22, 15, 12], np.float32) + np.array([10, 9, 8], np.float32) * stain[..., None]  # BGR deep umber
gold = np.array([70, 128, 168], np.float32)  # BGR tarnished brass
dark = base * (1 - ink[..., None]) + gold * ink[..., None] * 0.8
webp('pf-background.webp', np.clip(dark, 0, 255).astype(np.uint8), 86)
# glow layer: the same linework as light (warm amber), for the emissive map
glow = (np.dstack([ink * 70, ink * 170, ink * 255])).astype(np.uint8)
webp('pf-inkglow.webp', cv2.resize(glow, (glow.shape[1] * 3 // 4, glow.shape[0] * 3 // 4), interpolation=cv2.INTER_AREA), 80)
ann = cv2.imread(os.path.join(A, 'gemini-annex.jpg'))
ann = cv2.resize(ann, (1400, 1400), interpolation=cv2.INTER_AREA)
webp('annex.webp', ann, 86)
# annex glow: the turquoise ink only (blue/green high, red low)
f = ann.astype(np.float32); b, g, r = f[..., 0], f[..., 1], f[..., 2]
glow = np.clip((np.minimum(g, b) - r - 15) / 45, 0, 1)
glow = cv2.GaussianBlur(glow, (0, 0), 1.2)
gimg = (np.dstack([b, g, r]) * glow[..., None]).astype(np.uint8)
webp('annex-glow.webp', cv2.resize(gimg, (700, 700), interpolation=cv2.INTER_AREA), 80)
json.dump(meta, open(os.path.join(OUT, 'emblems.json'), 'w'))
print(meta, {n: os.path.getsize(os.path.join(OUT, n)) // 1024 for n in os.listdir(OUT)})
