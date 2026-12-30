import * as THREE from 'three';

// Photo-scanned surfaces and sky from Poly Haven (public domain, CC0), made
// ready by tools/bake-photos.py. Each surface has a colour, a normal map and
// one packed map: occlusion, roughness, and height (or metalness for metal).

export type Surface = 'ash' | 'path' | 'rock' | 'block' | 'bark' | 'rust';
export interface Photo {
  c: THREE.Texture;
  n: THREE.Texture;
  o: THREE.Texture;
}

const SURFACES: Surface[] = ['ash', 'path', 'rock', 'block', 'bark', 'rust'];
export const photos = {} as Record<Surface, Photo>;
export let skyPhoto: THREE.Texture;

const loader = new THREE.TextureLoader();
// Unpacked in the background where the browser can (older Safaris and Firefoxes
// get it wrong): otherwise it happens as the picture is first drawn, and
// everything waits.
const agent = navigator.userAgent;
const older = (name: RegExp, than: number) => Number(agent.match(name)?.[1] ?? 999) < than;
const background = 'createImageBitmap' in window && !(/Safari/.test(agent) && !/Chrom|Android/.test(agent) && older(/Version\/(\d+)/, 17)) && !older(/Firefox\/(\d+)/, 98);
async function fetchPicture(url: string, flip: boolean): Promise<THREE.Texture> {
  if (background) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const t = new THREE.Texture(await createImageBitmap(await r.blob(), { imageOrientation: flip ? 'flipY' : 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
    t.flipY = false;
    t.needsUpdate = true;
    return t;
  }
  const t = await loader.loadAsync(url);
  t.flipY = flip;
  return t;
}
/** A picture, tried a few times over; failing that a plain colour, so the game still starts. */
export async function picture(url: string, plain: [number, number, number], flip = true): Promise<THREE.Texture> {
  for (let n = 0; n < 3; n++) {
    try {
      return await fetchPicture(url, flip);
    } catch {
      await new Promise((r) => setTimeout(r, 500 * (n + 1)));
    }
  }
  console.warn('Missing picture', url);
  const t = new THREE.DataTexture(new Uint8Array([...plain, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
}

export async function loadPhotos(small: boolean, smallGround: boolean, anisotropy: number, progress: (f: number) => void) {
  const folder = (s: boolean) => new URL(s ? 'photo/s/' : 'photo/', location.href).href;
  const base = folder(small);
  // The ground fills half the picture, close by: it is the last to be made smaller.
  const ground = folder(smallGround);
  let done = 0;
  const step = () => progress(++done / (SURFACES.length * 3 + 1));
  const get = async (name: string, plain: [number, number, number], colour: boolean, sharp = 1) => {
    const t = await picture((/^(ash|path)_/.test(name) ? ground : base) + name + '.webp', plain);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = sharp;
    step();
    return t;
  };
  await Promise.all([
    ...SURFACES.map(async (s) => {
      const [c, n, o] = await Promise.all([get(s + '_c', [70, 66, 62], true, anisotropy), get(s + '_n', [128, 128, 255], false, Math.max(1, anisotropy / 2)), get(s + '_o', [255, 220, s === 'rust' ? 0 : 128], false)]);
      photos[s] = { c, n, o };
    }),
    picture(base + 'sky.webp', [44, 42, 40]).then((t) => {
      t.wrapS = THREE.RepeatWrapping;
      t.colorSpace = THREE.NoColorSpace;
      t.generateMipmaps = false;
      t.minFilter = THREE.LinearFilter;
      skyPhoto = t;
      step();
    }),
  ]);
}

/** A material of one scanned surface. */
export function photoMaterial(s: Surface, opts: THREE.MeshStandardMaterialParameters = {}) {
  const p = photos[s];
  return new THREE.MeshStandardMaterial({
    map: p.c,
    normalMap: p.n,
    roughnessMap: p.o,
    aoMap: p.o,
    metalnessMap: s === 'rust' ? p.o : null,
    roughness: 1,
    metalness: s === 'rust' ? 1 : 0,
    ...opts,
  });
}
