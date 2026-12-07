# Stage 4 art -> game assets. Run: python3 art/process4.py
# Material photos -> tileable surface textures (the shader also reads bumps from them),
# workshop panorama -> environment map, slingshot plate art -> plate + glow textures.
import cv2, numpy as np, os
A = os.path.join(os.path.dirname(__file__), 'stage4'); OUT = os.path.join(os.path.dirname(__file__), '..', 'src', 'assets')
def webp(name, img, q=84): cv2.imwrite(os.path.join(OUT, name), img, [cv2.IMWRITE_WEBP_QUALITY, q])

def seamless(img):
    # blend with a half-offset copy across the edges so the tiles never show a seam
    h, w = img.shape[:2]; f = img.astype(np.float32); s = np.roll(f, (h // 2, w // 2), (0, 1))
    y, x = np.mgrid[0:h, 0:w]; d = np.minimum.reduce([x, w - 1 - x, y, h - 1 - y]).astype(np.float32)
    m = np.clip(d / (0.12 * w), 0, 1)[..., None]
    return (f * m + s * (1 - m)).astype(np.uint8)

for src, name, size in [('a1-brass', 'brass', 1024), ('a2-copper', 'copper', 1024), ('a3-walnut', 'walnut', 1024), ('a4-iron', 'iron', 768), ('a5-leather', 'leather', 768)]:
    im = cv2.imread(os.path.join(A, src + '.jpg'))
    im = cv2.resize(seamless(im), (size, size), interpolation=cv2.INTER_AREA)
    webp(f'mat-{name}.webp', im)

pano = cv2.imread(os.path.join(A, 'b1-panorama.jpg'))
webp('env-workshop.webp', cv2.resize(pano, (1024, 512), interpolation=cv2.INTER_AREA), 80)

sl = cv2.imread(os.path.join(A, 'd1-sling.jpg'))
sl = cv2.resize(sl, (1024, 1024), interpolation=cv2.INTER_AREA)
webp('sling-art.webp', sl, 86)
f = sl.astype(np.float32); b, g, r = f[..., 0], f[..., 1], f[..., 2]
glow = np.clip((np.minimum(g, b) - r - 20) / 60, 0, 1) * np.clip((b - 120) / 80, 0, 1)
webp('sling-glow.webp', (f * glow[..., None]).astype(np.uint8), 80)
print({n: os.path.getsize(os.path.join(OUT, n)) // 1024 for n in sorted(os.listdir(OUT)) if n.startswith(('mat-', 'env-', 'sling-'))})
