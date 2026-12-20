import * as THREE from 'three';
import { Noise2D, clamp, smoothstep } from './noise';

// Every surface is painted in code: a height field, colours from that height,
// and a normal map derived from it. No downloads, and the size follows the
// quality tier.

export interface MaterialMaps {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
}

type RGB = [number, number, number];

interface PaintSpec {
  size: number;
  /** Height in 0..1 at texel (x, y) of a size×size tile. */
  height: (x: number, y: number, size: number) => number;
  /** Colour (0..255) and roughness (0..1) from height and position. */
  shade: (h: number, x: number, y: number, size: number) => { c: RGB; r: number };
  normalStrength: number;
  repeat: number;
}

function toTexture(canvas: HTMLCanvasElement, repeat: number, srgb: boolean): THREE.Texture {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 8;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

function paint(spec: PaintSpec): MaterialMaps {
  const { size } = spec;
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) h[y * size + x] = spec.height(x, y, size);

  const mk = () => {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d')!;
    return { c, ctx, img: ctx.createImageData(size, size) };
  };
  const albedo = mk();
  const normal = mk();
  const rough = mk();
  const at = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const hv = h[y * size + x];
      const { c, r } = spec.shade(hv, x, y, size);
      albedo.img.data[i] = c[0];
      albedo.img.data[i + 1] = c[1];
      albedo.img.data[i + 2] = c[2];
      albedo.img.data[i + 3] = 255;

      const dx = (at(x + 1, y) - at(x - 1, y)) * spec.normalStrength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * spec.normalStrength;
      const len = Math.hypot(dx, dy, 1);
      normal.img.data[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      normal.img.data[i + 1] = ((dy / len) * 0.5 + 0.5) * 255;
      normal.img.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      normal.img.data[i + 3] = 255;

      const rv = clamp(r, 0, 1) * 255;
      rough.img.data[i] = rv;
      rough.img.data[i + 1] = rv;
      rough.img.data[i + 2] = rv;
      rough.img.data[i + 3] = 255;
    }
  }
  albedo.ctx.putImageData(albedo.img, 0, 0);
  normal.ctx.putImageData(normal.img, 0, 0);
  rough.ctx.putImageData(rough.img, 0, 0);
  return {
    map: toTexture(albedo.c, spec.repeat, true),
    normalMap: toTexture(normal.c, spec.repeat, false),
    roughnessMap: toTexture(rough.c, spec.repeat, false),
  };
}

const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** Cracked ash and mud. */
export function groundMaps(size: number): MaterialMaps {
  const n = new Noise2D(11);
  const m = new Noise2D(12);
  const P = 8; // noise period across the tile
  return paint({
    size,
    repeat: 1,
    normalStrength: size / 48,
    height: (x, y, s) => {
      const u = (x / s) * P;
      const v = (y / s) * P;
      const base = n.tiled(u, v, P, 5) * 0.5 + 0.5;
      // Cracks: thin valleys where ridged noise peaks.
      const cr = 1 - Math.abs(m.tiled(u * 0.9, v * 0.9, P * 0.9, 3));
      const crack = smoothstep(0.93, 0.99, cr);
      const pebbles = smoothstep(0.55, 0.8, n.tiled(u * 3, v * 3, P * 3, 2) * 0.5 + 0.5) * 0.25;
      return clamp(base * 0.7 + pebbles - crack * 0.5, 0, 1);
    },
    shade: (h, x, y, s) => {
      const u = (x / s) * P;
      const v = (y / s) * P;
      const patch = m.tiled(u * 0.5 + 3, v * 0.5 + 7, P * 0.5, 3) * 0.5 + 0.5;
      const ash: RGB = [92, 88, 84];
      const mud: RGB = [58, 49, 42];
      const rust: RGB = [84, 60, 44];
      let c = mix(mud, ash, smoothstep(0.3, 0.7, patch));
      c = mix(c, rust, smoothstep(0.62, 0.8, patch) * 0.35);
      const shade = 0.55 + h * 0.6;
      c = [c[0] * shade, c[1] * shade, c[2] * shade];
      return { c, r: 0.82 + (1 - h) * 0.15 };
    },
  });
}

/** Weathered stone blocks with mortar, for walls, towers and bridges. */
export function stoneMaps(size: number): MaterialMaps {
  const n = new Noise2D(21);
  const rows = 4;
  const cols = 2;
  const P = 6;
  const block = (x: number, y: number, s: number) => {
    const bh = s / rows;
    const row = Math.floor(y / bh);
    const off = row % 2 ? s / cols / 2 : 0;
    const bw = s / cols;
    const bx = ((x + off) % s) / bw;
    const by = (y % bh) / bh;
    const id = row * 7 + Math.floor(bx);
    return { fx: bx - Math.floor(bx), fy: by, id };
  };
  return paint({
    size,
    repeat: 1,
    normalStrength: size / 24,
    height: (x, y, s) => {
      const b = block(x, y, s);
      const edge = Math.min(b.fx, 1 - b.fx, b.fy * (rows / cols), (1 - b.fy) * (rows / cols));
      const bevel = smoothstep(0.0, 0.06, edge);
      const u = (x / s) * P;
      const v = (y / s) * P;
      const surf = n.tiled(u, v, P, 5) * 0.5 + 0.5;
      const chip = smoothstep(0.7, 0.85, n.tiled(u * 2 + 5, v * 2, P * 2, 3) * 0.5 + 0.5);
      return clamp(bevel * (0.55 + surf * 0.45) - chip * 0.3 * bevel, 0, 1);
    },
    shade: (h, x, y, s) => {
      const b = block(x, y, s);
      const tint = ((b.id * 9301 + 49297) % 233280) / 233280;
      const u = (x / s) * P;
      const v = (y / s) * P;
      const grime = n.tiled(u * 0.7 + 9, v * 0.7, P * 0.7, 3) * 0.5 + 0.5;
      let c: RGB = mix([96, 92, 86], [120, 114, 104], tint);
      c = mix(c, [52, 50, 47], smoothstep(0.45, 0.8, grime) * 0.7);
      // Soot running down from the top of each block.
      c = mix(c, [40, 38, 36], (1 - b.fy) * 0.25 * grime);
      const ao = 0.35 + h * 0.75;
      return { c: [c[0] * ao, c[1] * ao, c[2] * ao], r: 0.88 };
    },
  });
}

/** Dead bark. */
export function barkMaps(size: number): MaterialMaps {
  const n = new Noise2D(31);
  const P = 4;
  return paint({
    size,
    repeat: 1,
    normalStrength: size / 20,
    height: (x, y, s) => {
      const u = (x / s) * P;
      const v = (y / s) * P;
      const grain = 1 - Math.abs(n.tiled(u * 3, v * 0.35, P * 3, 4));
      return clamp(Math.pow(grain, 3), 0, 1);
    },
    shade: (h) => {
      const c = mix([22, 19, 17], [70, 63, 56], h);
      return { c, r: 0.92 };
    },
  });
}

/** Rusted iron, for chains and the old metal structures. */
export function rustMaps(size: number): MaterialMaps {
  const n = new Noise2D(41);
  const P = 5;
  return paint({
    size,
    repeat: 1,
    normalStrength: size / 40,
    height: (x, y, s) => {
      const u = (x / s) * P;
      const v = (y / s) * P;
      return n.tiled(u * 2, v * 2, P * 2, 5) * 0.5 + 0.5;
    },
    shade: (h, x, y, s) => {
      const u = (x / s) * P;
      const v = (y / s) * P;
      const r = smoothstep(0.35, 0.65, n.tiled(u + 4, v + 4, P, 4) * 0.5 + 0.5);
      const c = mix([62, 60, 58], mix([96, 52, 30], [60, 34, 22], h), r);
      return { c, r: 0.5 + r * 0.45 };
    },
  });
}

/** Worn sword steel: brushed lengthwise, scratched, with rust freckles. */
export function steelMaps(size: number): MaterialMaps {
  const n = new Noise2D(51);
  const P = 6;
  return paint({
    size,
    repeat: 1,
    normalStrength: size / 90,
    height: (x, y, s) => {
      const u = (x / s) * P;
      const v = (y / s) * P;
      const brushed = n.tiled(u * 0.2, v * 12, P * 0.2, 2) * 0.5 + 0.5;
      const scratch = smoothstep(0.96, 1, 1 - Math.abs(n.tiled(u * 3 + v, v * 0.3, P * 3, 2)));
      return clamp(brushed * 0.6 - scratch * 0.4 + 0.3, 0, 1);
    },
    shade: (h, x, y, s) => {
      const u = (x / s) * P;
      const v = (y / s) * P;
      const rust = smoothstep(0.62, 0.8, n.tiled(u + 2, v + 9, P, 4) * 0.5 + 0.5);
      const c = mix(mix([150, 150, 148], [190, 188, 184], h), [110, 62, 40], rust * 0.8);
      return { c, r: 0.28 + rust * 0.55 + (1 - h) * 0.1 };
    },
  });
}

/** Wrapped leather for the sword grip. */
export function leatherMaps(size: number): MaterialMaps {
  const n = new Noise2D(61);
  const P = 4;
  return paint({
    size,
    repeat: 1,
    normalStrength: size / 14,
    height: (x, y, s) => {
      const wraps = 10;
      const band = ((y / s) * wraps + (x / s) * 0.6) % 1;
      const ridge = Math.sin(band * Math.PI);
      const grain = n.tiled((x / s) * P * 4, (y / s) * P * 4, P * 4, 3) * 0.1;
      return clamp(ridge * 0.85 + grain, 0, 1);
    },
    shade: (h) => ({ c: mix([28, 18, 12], [92, 60, 38], h), r: 0.7 }),
  });
}

export function makeMaterial(maps: MaterialMaps, opts: THREE.MeshStandardMaterialParameters = {}) {
  return new THREE.MeshStandardMaterial({
    map: maps.map,
    normalMap: maps.normalMap,
    roughnessMap: maps.roughnessMap,
    roughness: 1,
    metalness: 0,
    ...opts,
  });
}

/** A soft round sprite, used for smoke and ash. */
export function softDot(size = 64): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.5)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A billowing smoke puff: soft blob broken up by noise. */
export function smokePuff(size = 128): THREE.Texture {
  const n = new Noise2D(71);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x / size - 0.5;
      const dy = y / size - 0.5;
      const d = Math.hypot(dx, dy) * 2;
      const f = n.fbm(x / 22, y / 22, 4) * 0.5 + 0.5;
      const a = clamp((1 - d) * 1.6 * f, 0, 1);
      const i = (y * size + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = a * a * 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
