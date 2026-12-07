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
# deepen the ink so the drawings read from the player's eye height: values under the
# paper level are pushed down (curve f(x) = p * (x / p) ** 1.9), the paper keeps its tone
lum = bg.mean(axis=2, keepdims=True); paper = np.percentile(lum, 70)
k = np.where(lum < paper, (np.clip(lum, 1, 255) / paper) ** 0.9, 1.0)
bg = np.clip(bg * k, 0, 255).astype(np.uint8)
webp('pf-background.webp', bg, 86)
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
