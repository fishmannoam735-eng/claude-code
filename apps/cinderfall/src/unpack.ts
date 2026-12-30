import { getPacked } from './net';

// Models as tools/pack.py stores them: every list of numbers as steps from one
// to the next, low bytes and high bytes apart, on a scale of its own. Here
// they are put back as plain floats in a GLB, which is what the loader reads
// (and what the code that finds hands, blades and fists in a mesh expects).

interface Pack {
  c: number;
  w: 1 | 2 | 4;
  at: number;
  lo?: number[];
  k?: number[];
}
interface Gltf {
  accessors: { count: number; bufferView?: number }[];
  images?: { pack?: [number, number]; bufferView?: number }[];
  packs?: Pack[];
  bufferViews?: { buffer: number; byteOffset: number; byteLength: number }[];
  buffers?: { byteLength: number }[];
}

export async function fetchModel(url: string): Promise<ArrayBuffer> {
  return toGlb(await getPacked(url));
}

function toGlb(file: Uint8Array): ArrayBuffer {
  const headLen = new DataView(file.buffer, file.byteOffset).getUint32(0, true);
  const json = JSON.parse(new TextDecoder().decode(file.subarray(4, 4 + headLen))) as Gltf;
  const src = file.subarray(4 + headLen);
  const packs = json.packs!;
  delete json.packs;

  // Where everything will lie.
  const views: NonNullable<Gltf['bufferViews']> = [];
  let size = 0;
  const room = (n: number) => {
    views.push({ buffer: 0, byteOffset: size, byteLength: n });
    size += (n + 3) & ~3;
    return views.length - 1;
  };
  json.accessors.forEach((a, i) => (a.bufferView = room(a.count * packs[i].c * (packs[i].k ? 4 : packs[i].w))));
  const pictures = (json.images ?? []).map((im) => {
    const [at, n] = im.pack!;
    delete im.pack;
    im.bufferView = room(n);
    return { at, n, to: im.bufferView };
  });
  json.bufferViews = views;
  json.buffers = [{ byteLength: size }];

  const text = new TextEncoder().encode(JSON.stringify(json));
  const jsonLen = (text.length + 3) & ~3;
  const out = new ArrayBuffer(12 + 8 + jsonLen + 8 + size);
  const dv = new DataView(out);
  const u8 = new Uint8Array(out);
  dv.setUint32(0, 0x46546c67, true); // 'glTF'
  dv.setUint32(4, 2, true);
  dv.setUint32(8, out.byteLength, true);
  dv.setUint32(12, jsonLen, true);
  dv.setUint32(16, 0x4e4f534a, true); // 'JSON'
  u8.fill(0x20, 20, 20 + jsonLen);
  u8.set(text, 20);
  const start = 28 + jsonLen;
  dv.setUint32(start - 8, size, true);
  dv.setUint32(start - 4, 0x004e4942, true); // 'BIN'

  packs.forEach(({ c, w, at, lo, k }, i) => {
    const n = json.accessors[i].count;
    const all = n * c;
    const to = start + views[json.accessors[i].bufferView!].byteOffset;
    const put = k ? new Float32Array(out, to, all) : w === 4 ? new Uint32Array(out, to, all) : w === 2 ? new Uint16Array(out, to, all) : new Uint8Array(out, to, all);
    for (let m = 0; m < c; m++) {
      let v = 0;
      for (let r = 0, s = at + m * n; r < n; r++, s++) {
        let step = src[s];
        if (w > 1) step |= src[s + all] << 8;
        if (w > 2) step |= (src[s + all * 2] << 16) | (src[s + all * 3] << 24);
        v += step;
        if (w === 2) v &= 0xffff;
        else if (w === 4) v >>>= 0;
        else v &= 0xff;
        put[r * c + m] = k ? lo![m] + v * k[m] : v;
      }
    }
  });
  for (const { at, n, to } of pictures) u8.set(src.subarray(at, at + n), start + views[to].byteOffset);
  return out;
}
