import * as THREE from 'three';

// Photo-scanned surfaces and sky from Poly Haven (public domain, CC0), made
// ready by tools/bake-photos.py. Each surface has a colour, a normal map and
// one packed map: occlusion, roughness, and height (or metalness for metal).

export type Surface = 'ash' | 'path' | 'rock' | 'block' | 'wall' | 'bark' | 'rust';
export interface Photo {
  c: THREE.Texture;
  n: THREE.Texture;
  o: THREE.Texture;
}

const SURFACES: Surface[] = ['ash', 'path', 'rock', 'block', 'wall', 'bark', 'rust'];
export const photos = {} as Record<Surface, Photo>;
export let skyPhoto: THREE.Texture;

const loader = new THREE.TextureLoader();
/** A picture, tried a few times over; failing that a plain colour, so the game still starts. */
async function picture(url: string, plain: [number, number, number]): Promise<THREE.Texture> {
  for (let n = 0; n < 3; n++) {
    try {
      return await loader.loadAsync(url);
    } catch {
      await new Promise((r) => setTimeout(r, 500 * (n + 1)));
    }
  }
  console.warn('Missing picture', url);
  const t = new THREE.DataTexture(new Uint8Array([...plain, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
}

export async function loadPhotos(small: boolean, anisotropy: number, progress: (f: number) => void) {
  const base = new URL(small ? 'photo/s/' : 'photo/', location.href).href;
  let done = 0;
  const step = () => progress(++done / (SURFACES.length * 3 + 1));
  const get = async (name: string, plain: [number, number, number], colour: boolean) => {
    const t = await picture(base + name + '.jpg', plain);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = anisotropy;
    step();
    return t;
  };
  await Promise.all([
    ...SURFACES.map(async (s) => {
      const [c, n, o] = await Promise.all([get(s + '_c', [70, 66, 62], true), get(s + '_n', [128, 128, 255], false), get(s + '_o', [255, 220, s === 'rust' ? 0 : 128], false)]);
      photos[s] = { c, n, o };
    }),
    picture(base + 'sky.jpg', [44, 42, 40]).then((t) => {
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
