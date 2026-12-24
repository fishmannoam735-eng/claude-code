import * as THREE from 'three';
import { picture } from './photos';

// Photo-scanned rocks, dead wood, barrels, a statue, a shield and a door from
// Poly Haven (public domain, CC0), made light by tools/bake-scans.py. They all
// share one picture, so they are drawn together.

export type Scan =
  | 'bank' | 'cliff' | 'jagged' | 'pile' | 'block' | 'flat' | 'trunk' | 'branchA' | 'branchB' | 'branchC'
  | 'barrel' | 'staves' | 'lid' | 'hoop' | 'plankA' | 'plankB' | 'statue' | 'shield' | 'door';

interface Lod { n: number; tris: number; pos: number; nor: number; uv: number; idx: number }
interface Entry { size: [number, number, number]; reach: number; lods: Lod[] }

let entries: Partial<Record<Scan, Entry>> = {};
let data: ArrayBuffer;
let lightest = false;
const made = new Map<string, THREE.BufferGeometry>();
export let scanMat: THREE.MeshStandardMaterial;

export async function loadScans(small: boolean, anisotropy: number) {
  const base = new URL('.', location.href).href;
  lightest = small;
  const shapes = async () => {
    for (let n = 0; n < 3; n++) {
      try {
        const r = await fetch(base + 'models/scans.json');
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as { meshes: Record<Scan, Entry>; data: string };
        const s = atob(j.data);
        const b = new Uint8Array(s.length);
        for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
        data = b.buffer;
        entries = j.meshes;
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 500 * (n + 1)));
      }
    }
    console.warn('Missing models/scans.json: plain stones instead');
  };
  const sheet = async (name: string, plain: [number, number, number], colour: boolean) => {
    const t = await picture(`${base}photo/${small ? 's/' : ''}${name}.jpg`, plain);
    t.flipY = false;
    t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = anisotropy;
    t.needsUpdate = true;
    return t;
  };
  const [, map, normalMap] = await Promise.all([shapes(), sheet('scans_c', [62, 58, 54], true), sheet('scans_n', [128, 128, 255], false)]);
  scanMat = new THREE.MeshStandardMaterial({ map, normalMap, color: new THREE.Color(1.45, 1.42, 1.38), roughness: 0.96 });
}

/** Width, height and depth in metres. */
export const scanSize = (name: Scan): [number, number, number] => entries[name]?.size ?? [1.5, 1, 1.5];

/** The shape, standing on its middle. `light`: the lighter of the two (always so on Low). */
export function scanGeo(name: Scan, light = false): THREE.BufferGeometry {
  const lod = light || lightest ? 1 : 0;
  const key = name + lod;
  let g = made.get(key);
  if (g) return g;
  const e = entries[name];
  if (!e) {
    g = new THREE.IcosahedronGeometry(0.7, 1).translate(0, 0.45, 0);
    // Joined with the others, so it must be put together the same way.
    g.setIndex([...Array(g.attributes.position.count).keys()]);
  } else {
    const l = e.lods[lod];
    g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(new Int16Array(data, l.pos, l.n * 3), (v) => (v / 32767) * e.reach), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(Float32Array.from(new Int8Array(data, l.nor, l.n * 3), (v) => v / 127), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(Float32Array.from(new Uint16Array(data, l.uv, l.n * 2), (v) => v / 65535), 2));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(data, l.idx, l.tris * 3).slice(), 1));
  }
  made.set(key, g);
  return g;
}

/** One of them, as a mesh of its own (its shape is a copy: the props are merged and thrown away). */
export function scanMesh(name: Scan, light = false) {
  const m = new THREE.Mesh(scanGeo(name, light).clone(), scanMat);
  m.castShadow = m.receiveShadow = true;
  return m;
}
