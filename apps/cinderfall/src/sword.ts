import * as THREE from 'three';
import { leatherMaps, steelMaps } from './textures';

// The sword from your reference picture, built in code: a straight double-
// edged blade with a fuller, a crossguard flared at the tips, a leather-wrapped
// grip and a wheel pommel. Origin is the middle of the grip (where the hand
// holds it); the blade points along +Y.

export const BLADE_LEN = 0.78;
const BLADE_W = 0.056;
const BLADE_T = 0.009;
// A hand-and-a-half grip: the sword hand closes right under the crossguard,
// leaving room for the other hand below it on two-handed swings. The knight's
// gauntlets are big (about 16 cm across the fist), so the grip is long enough
// for two of them.
export const GRIP_LEN = 0.34;
/** Where the fist closes, from the middle of the grip, if the hand's size is not known. */
export const HAND_AT = 0.078;
/** The underside of the crossguard, from the middle of the grip (the fist stops just short of it). */
export const GUARD_UNDER = GRIP_LEN / 2 + 0.008 - 0.013;
export const GRIP_R = 0.015;

function bladeGeometry(): THREE.BufferGeometry {
  // Cross-section: a flattened hexagon (two edges, a fuller down the middle).
  // Built as rings along the length, narrowing to the point.
  const rings = 24;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const section = (w: number, t: number, fuller: number) => [
    [-w, 0],
    [-w * 0.45, t],
    [0, t * (1 - fuller * 0.6)],
    [w * 0.45, t],
    [w, 0],
    [w * 0.45, -t],
    [0, -t * (1 - fuller * 0.6)],
    [-w * 0.45, -t],
  ];
  const per = 8;
  for (let i = 0; i <= rings; i++) {
    const v = i / rings;
    const y = v * BLADE_LEN;
    // Gentle taper, then the point over the last 14%.
    const taper = v < 0.86 ? 1 - v * 0.28 : (1 - 0.86 * 0.28) * (1 - (v - 0.86) / 0.14);
    const w = (BLADE_W / 2) * Math.max(taper, 0.0005);
    const t = (BLADE_T / 2) * Math.max(taper, 0.05);
    const fuller = v < 0.7 ? 1 : Math.max(0, 1 - (v - 0.7) / 0.1);
    const s = section(w, t, fuller);
    for (let k = 0; k < per; k++) {
      pos.push(s[k][0], y, s[k][1]);
      uv.push(k / per, v);
    }
  }
  for (let i = 0; i < rings; i++)
    for (let k = 0; k < per; k++) {
      const a = i * per + k;
      const b = i * per + ((k + 1) % per);
      const c = a + per;
      const d = b + per;
      idx.push(a, b, d, a, d, c);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  // Flat-ish shading reads as forged facets.
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

function guardGeometry(): THREE.BufferGeometry {
  // A bar 0.22 m wide, thicker in the middle, tips flared and bent towards the blade.
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.115, 0.022, 0),
    new THREE.Vector3(-0.08, 0.004, 0),
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.08, 0.004, 0),
    new THREE.Vector3(0.115, 0.022, 0),
  ]);
  const g = new THREE.TubeGeometry(curve, 24, 0.013, 6, false);
  // Square it off a little and flare the ends.
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const flare = 1 + Math.pow(Math.abs(x) / 0.115, 4) * 0.7;
    p.setZ(i, p.getZ(i) * 1.3 * flare);
  }
  g.computeVertexNormals();
  return g;
}

export function buildSword(textureSize: number): THREE.Group {
  const steel = steelMaps(Math.min(textureSize, 512));
  const leather = leatherMaps(Math.min(textureSize, 256));
  const steelMat = new THREE.MeshStandardMaterial({
    map: steel.map,
    normalMap: steel.normalMap,
    roughnessMap: steel.roughnessMap,
    metalness: 1,
    roughness: 1,
  });
  const ironMat = steelMat.clone();
  ironMat.color = new THREE.Color(0x8d8a86);
  const leatherMat = new THREE.MeshStandardMaterial({
    map: leather.map,
    normalMap: leather.normalMap,
    roughness: 0.75,
    metalness: 0,
    color: 0xc79a6a,
  });

  const sword = new THREE.Group();
  sword.name = 'sword';
  // The hero's gauntlets are large; at true size the hilt vanishes inside them.
  sword.scale.setScalar(1.15);

  const blade = new THREE.Mesh(bladeGeometry(), steelMat);
  blade.position.y = GRIP_LEN / 2 + 0.018;
  sword.add(blade);

  const guard = new THREE.Mesh(guardGeometry(), ironMat);
  guard.position.y = GRIP_LEN / 2 + 0.008;
  sword.add(guard);

  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.0135, 0.015, GRIP_LEN, 12, 1), leatherMat);
  sword.add(grip);
  // Thin wire bands round the leather so the grip catches the light.
  for (let i = 1; i <= 5; i++) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.0148, 0.0022, 6, 16), ironMat);
    band.rotation.x = Math.PI / 2;
    band.position.y = -GRIP_LEN / 2 + (GRIP_LEN * i) / 6;
    sword.add(band);
  }
  // Metal collars at both ends of the grip.
  for (const y of [GRIP_LEN / 2 - 0.004, -GRIP_LEN / 2 + 0.004]) {
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.012, 12), ironMat);
    collar.position.y = y;
    sword.add(collar);
  }

  // Wheel pommel: a disc seen face-on from the side, with a raised centre.
  const pommel = new THREE.Group();
  const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.022, 20), ironMat);
  wheel.rotation.z = Math.PI / 2;
  const boss = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.03, 16), ironMat);
  boss.rotation.z = Math.PI / 2;
  const peen = new THREE.Mesh(new THREE.SphereGeometry(0.006, 8, 6), ironMat);
  peen.position.y = -0.033;
  pommel.add(wheel, boss, peen);
  pommel.position.y = -GRIP_LEN / 2 - 0.03;
  pommel.rotation.y = Math.PI / 2;
  sword.add(pommel);

  sword.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });
  return sword;
}
