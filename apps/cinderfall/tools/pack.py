"""Make what the other tools baked small enough to load quickly on a phone.

    python3 tools/pack.py

Run it after any of them. In public/ it turns photo/**/*.jpg into WebP, packs
models/*.gltf.json (numbers stored no finer than the eye can tell, pictures as
WebP) and squeezes the other large .json files. What is packed already is left
alone. src/net.ts and src/unpack.ts read the result. Needs Pillow and numpy.
"""
import base64
import glob
import io
import json
import os
import struct
import zlib
import numpy as np
from PIL import Image

pub = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../public')
KB = lambda n: f'{n / 1024:.0f} KB'


def webp(im, quality):
    b = io.BytesIO()
    im.convert('RGB').save(b, 'webp', quality=quality, method=6, use_sharp_yuv=True)
    return b.getvalue()


def squeeze(raw):
    c = zlib.compressobj(9, zlib.DEFLATED, -15)
    return base64.b64encode(c.compress(raw) + c.flush()).decode()


def planes(a):
    """Each number as the step from the one before, then all the low bytes, then the high ones."""
    a = np.diff(a, axis=0, prepend=np.zeros((1, a.shape[1]), a.dtype))
    return a.T.astype(a.dtype.newbyteorder('<')).copy().view(np.uint8).reshape(-1, a.itemsize).T.tobytes()


TYPES = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
WIDE = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def model(j):
    data = base64.b64decode(j['buffers'][0]['uri'].split(',')[1])
    views = j['bufferViews']
    out = bytearray()

    def put(b):
        at = len(out)
        out.extend(b)
        return at

    # How fine each kind of number needs to be: (least, most, steps), or steps over its own range.
    fine = {}
    for m in j['meshes']:
        for p in m['primitives']:
            assert 'targets' not in p
            for k, a in p['attributes'].items():
                fine[a] = {'NORMAL': (-1, 1, 1022), 'TANGENT': (-1, 1, 254), 'WEIGHTS_0': (0, 1, 1023)}.get(k, 65535)
    for an in j.get('animations', []):
        for c in an['channels']:
            fine[an['samplers'][c['sampler']]['output']] = (-1, 1, 65534) if c['target']['path'] == 'rotation' else 65535
    packs = []
    for i, a in enumerate(j['accessors']):
        assert 'sparse' not in a
        v = views[a['bufferView']]
        t = np.dtype(TYPES[a['componentType']])
        c = WIDE[a['type']]
        at = v.get('byteOffset', 0) + a.get('byteOffset', 0)
        step = v.get('byteStride') or t.itemsize * c
        rows = np.ndarray((a['count'], c), t, data, at, (step, t.itemsize)).copy()
        e = dict(c=c)
        if t == np.float32 and i in fine:
            f = fine[i]
            lo, hi, steps = f if isinstance(f, tuple) else (rows.min(0), rows.max(0), f)
            lo = np.broadcast_to(np.float64(lo), (c,))
            k = np.maximum((np.broadcast_to(np.float64(hi), (c,)) - lo) / steps, 1e-12)
            q = np.clip(np.round((rows - lo) / k), 0, 65535).astype(np.uint16)
            e.update(lo=[float(x) for x in lo], k=[float(x) for x in k])
            rows = q
        elif t == np.float32:
            rows = rows.view(np.uint32)
        e.update(w=rows.itemsize, at=put(planes(rows)))
        packs.append(e)
        a.pop('bufferView')
        a.pop('byteOffset', None)
    for im in j.get('images', []):
        v = views[im.pop('bufferView')]
        at = v.get('byteOffset', 0)
        b = data[at:at + v['byteLength']]
        # (The knight's came as WebP already.)
        if im['mimeType'] == 'image/jpeg':
            b = webp(Image.open(io.BytesIO(b)), 78)
            im['mimeType'] = 'image/webp'
        im['pack'] = [put(b), len(b)]
    for t in j.get('textures', []):
        if 'source' in t:
            t.setdefault('extensions', {})['EXT_texture_webp'] = {'source': t.pop('source')}
    if j.get('textures'):
        j['extensionsUsed'] = sorted({*j.get('extensionsUsed', []), 'EXT_texture_webp'})
    del j['buffers'], j['bufferViews']
    j['packs'] = packs
    head = json.dumps(j, separators=(',', ':')).encode()
    return struct.pack('<I', len(head)) + head + bytes(out)


for p in sorted(glob.glob(pub + '/photo/**/*.jpg', recursive=True)):
    name = os.path.basename(p)[:-4]
    b = webp(Image.open(p), 90 if name == 'sky' else 78 if name.endswith('_n') else 74)
    open(p[:-4] + '.webp', 'wb').write(b)
    print(os.path.relpath(p, pub), KB(os.path.getsize(p)), '->', KB(len(b)))
    os.remove(p)
for p in sorted(glob.glob(pub + '/models/*.json') + glob.glob(pub + '/anim/*.json')):
    raw = open(p, 'rb').read()
    j = json.loads(raw)
    if 'z' in j:
        continue
    body = model(j) if 'accessors' in j else raw
    s = json.dumps(dict(z=squeeze(body)))
    open(p, 'w').write(s)
    print(os.path.relpath(p, pub), KB(len(raw)), '->', KB(len(s)))
