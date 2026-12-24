"""Make Poly Haven's scanned models (all CC0) light enough for the game.

    python3 tools/bake-scans.py <folder>

<folder>/<asset>/ holds each model's 1k glTF as downloaded. Needs Pillow, numpy
and node. Writes public/models/scans.json (light meshes, two weights of each)
and public/photo/scans_{c,n}.jpg: one sheet of colours and one of normals for
all of them, with half-size copies in public/photo/s for phones.
"""
import json
import os
import subprocess
import sys
import tempfile
import numpy as np
from PIL import Image

src = os.path.abspath(sys.argv[1])
here = os.path.dirname(os.path.abspath(__file__))
photo = os.path.join(here, '../public/photo')
ATLAS = 2048


def item(asset, tex, size, x, y, keep, bright, parts, views=False):
    return dict(asset=asset, tex=tex, size=size, x=x, y=y, keep=keep, bright=bright, folder=src, tile=tex, views=views,
                parts=[dict(name=n, nodes=nodes, tris=tris) for n, nodes, tris in parts])


A = ['*']
W = 'wooden_barrels_01_'
B = 'dry_branches_medium_01'
ITEMS = [
    item('namaqualand_cliff_01', 'namaqualand_cliff_01', 1024, 0, 0, .3, .95, [('bank', A, [2600, 700])]),
    item('rock_face_01', 'rock_face_01', 1024, 1024, 0, .22, .72, [('cliff', A, [2200, 600])]),
    item('boulder_01', 'boulder_01', 512, 0, 1024, .3, .85, [('jagged', A, [900, 260])], views=True),
    item('namaqualand_boulder_02', 'namaqualand_boulder_02', 512, 512, 1024, .28, .85, [('pile', A, [1100, 600])]),
    item('namaqualand_boulder_03', 'namaqualand_boulder_03', 512, 1024, 1024, .25, .72, [('block', A, [600, 150])]),
    item('dead_tree_trunk_02', 'dead_tree_trunk_02', 512, 1536, 1024, .5, .8, [('trunk', A, [1100, 500])]),
    item('wooden_barrels_01', W + 'barrel01', 512, 0, 1536, .5, .95, [('barrel', [W + 'barrel01'], [2000, 1100])]),
    item('gothic_statue', 'gothic_statue', 512, 512, 1536, .3, 1.05, [('statue', A, [4500, 1500])]),
    item('large_castle_door', 'large_castle_door', 512, 1024, 1536, .5, 1.0, [('door', A, [2600, 1500])]),
    item('namaqualand_boulder_05', 'namaqualand_boulder_05', 256, 1536, 1536, .25, .68, [('flat', A, [420, 110])]),
    item(B, B, 256, 1792, 1536, .45, .85, [('branch' + k.upper(), [f'{B}_{k}'], [320, 110]) for k in 'abc']),
    item('kite_shield', 'kite_shield_body', 256, 1536, 1792, .6, .6, [('shield', ['kite_shield_body'], [420, 160])]),
    item('wooden_barrels_01', W + 'pieces', 256, 1792, 1792, .5, .95,
         [('staves', [W + 'piece01'], [700, 450]), ('lid', [W + 'piece02'], [350, 240]), ('hoop', [W + 'piece03'], [350, 240]),
          ('plankA', [W + 'piece04'], [120, 90]), ('plankB', [W + 'piece07'], [120, 80])]),
]


def tex(it, kind):
    t = Image.open(f"{src}/{it['asset']}/textures/{it['tex']}_{kind}_1k.jpg").convert('RGB')
    return np.asarray(t.resize((it['size'],) * 2, Image.LANCZOS))


def colour_of(it):
    c = tex(it, 'diff').astype(np.float32) / 255
    ao = tex(it, 'arm')[..., :1].astype(np.float32) / 255
    if ao.mean() < 0.3:  # no occlusion in this one
        ao[:] = 1
    grey = (c @ np.float32([.2126, .7152, .0722]))[..., None]
    c = (grey + (c - grey) * it['keep']) * (0.25 + 0.75 * ao)
    return np.clip(c * it['bright'] * 255, 0, 255).astype(np.uint8)


def spread(im, known, times, rest):
    """Colour the empty parts round the edges, so that small mip levels do not bleed."""
    im = im.astype(np.float32)
    for _ in range(times):
        if known.all():
            break
        s = np.zeros_like(im)
        n = np.zeros(known.shape, np.float32)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            k = np.roll(known, (dy, dx), (0, 1))
            s += np.roll(im, (dy, dx), (0, 1)) * k[..., None]
            n += k
        new = ~known & (n > 0)
        im[new] = s[new] / n[new][:, None]
        known = known | new
    im[~known] = rest
    return im


with tempfile.TemporaryDirectory() as work:
    json.dump(dict(atlas=ATLAS, items=ITEMS), open(work + '/plan.json', 'w'))
    for it in ITEMS:
        tex(it, 'nor_gl').tofile(f"{work}/{it['tile']}.nor")
        colour_of(it).tofile(f"{work}/{it['tile']}.col")
    subprocess.run(['node', here + '/bake-scans.mjs', work, os.path.join(here, '../public/models/scans.json')], check=True)
    colour = np.zeros((ATLAS, ATLAS, 3), np.uint8)
    normal = np.full((ATLAS, ATLAS, 3), (128, 128, 255), np.uint8)
    for it in ITEMS:
        n, x, y = it['size'], it['x'], it['y']
        c = colour_of(it)
        if it['views']:
            c = np.fromfile(f"{work}/{it['tile']}.colout", np.uint8).reshape(n, n, 3)
            seen = c[..., 0] > 0
            c = spread(c, seen, 24, c[seen].mean(0))
        colour[y:y + n, x:x + n] = c
        m = np.fromfile(f"{work}/{it['tile']}.out", np.uint8).reshape(n, n, 3)
        normal[y:y + n, x:x + n] = spread(m, m[..., 0] > 0, 12, (128, 128, 255))
        print(it['tile'].ljust(30), 'mean colour', (colour[y:y + n, x:x + n].mean((0, 1))).round())
    for name, im, q in (('scans_c', colour, 82), ('scans_n', normal, 86)):
        for folder, size in (('', ATLAS), ('/s', ATLAS // 2)):
            p = f'{photo}{folder}/{name}.jpg'
            Image.fromarray(im).resize((size, size), Image.LANCZOS).save(p, quality=q, progressive=True)
            print(p[len(photo):], os.path.getsize(p) // 1024, 'KB')
