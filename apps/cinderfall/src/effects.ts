import * as THREE from 'three';
import { softDot, smokePuff } from './textures';
import { heightAt } from './terrain';
import { mulberry32 } from './noise';
import type { QualitySettings } from './quality';

// Falling ash around the camera, and columns of smoke rising from fires in
// the distance, as in the title art.

export interface Effects {
  group: THREE.Group;
  update(dt: number, time: number, camera: THREE.Camera): void;
}

/** Specks right in front of the camera would be great blurred blobs: they fade out as they come close. */
export function fadeNear(m: THREE.PointsMaterial) {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vNear;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvNear = smoothstep(1.0, 2.5, -mvPosition.z);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vNear;')
      .replace('#include <alphatest_fragment>', 'diffuseColor.a *= vNear;\n#include <alphatest_fragment>');
  };
  m.customProgramCacheKey = () => 'fadeNear';
}

export function buildEffects(q: QualitySettings): Effects {
  const group = new THREE.Group();
  const rnd = mulberry32(99);

  // ---- ash: points in a box that follows the camera, wrapped at its edges.
  const BOX = 40;
  const ashPos = new Float32Array(q.ashCount * 3);
  const ashSeed = new Float32Array(q.ashCount);
  for (let i = 0; i < q.ashCount; i++) {
    ashPos[i * 3] = (rnd() - 0.5) * BOX;
    ashPos[i * 3 + 1] = rnd() * 20;
    ashPos[i * 3 + 2] = (rnd() - 0.5) * BOX;
    ashSeed[i] = rnd();
  }
  const ashGeo = new THREE.BufferGeometry();
  ashGeo.setAttribute('position', new THREE.BufferAttribute(ashPos, 3));
  const ashMat = new THREE.PointsMaterial({
    map: softDot(32),
    color: 0xb8b0a8,
    size: 0.09,
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
    sizeAttenuation: true,
  });
  fadeNear(ashMat);
  const ash = new THREE.Points(ashGeo, ashMat);
  ash.frustumCulled = false;
  group.add(ash);

  // ---- smoke columns: billboards rising and fading, recycled.
  const fires: THREE.Vector3[] = [
    new THREE.Vector3(-70, 0, -190),
    new THREE.Vector3(40, 0, -230),
    new THREE.Vector3(130, 0, -110),
    new THREE.Vector3(-150, 0, -100),
    new THREE.Vector3(95, 0, -175),
    new THREE.Vector3(-30, 0, -150),
  ].map((v) => v.setY(heightAt(v.x, v.z)));

  const puffTex = smokePuff(128);
  const perFire = Math.max(3, Math.floor(q.smokeCount));
  interface Puff {
    sprite: THREE.Sprite;
    fire: THREE.Vector3;
    age: number;
    life: number;
    drift: number;
  }
  const puffs: Puff[] = [];
  for (const fire of fires) {
    for (let i = 0; i < perFire; i++) {
      const mat = new THREE.SpriteMaterial({
        map: puffTex,
        color: 0x2a2726,
        transparent: true,
        depthWrite: false,
        opacity: 0,
        rotation: rnd() * Math.PI * 2,
      });
      const sprite = new THREE.Sprite(mat);
      group.add(sprite);
      puffs.push({ sprite, fire, age: (i / perFire) * 30, life: 30, drift: rnd() });
    }
    // Ember glow at the base: an additive sprite, no real light (cheap).
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: softDot(64),
        color: 0xc2501e,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        opacity: 0.55,
      }),
    );
    glow.position.copy(fire).add(new THREE.Vector3(0, 0.8, 0));
    glow.scale.setScalar(5);
    group.add(glow);
  }

  const wind = new THREE.Vector3(1.2, 0, 0.4);

  return {
    group,
    update(dt, time, camera) {
      // Ash.
      const cx = camera.position.x;
      const cy = camera.position.y;
      const cz = camera.position.z;
      const p = ashGeo.attributes.position as THREE.BufferAttribute;
      const arr = p.array as Float32Array;
      for (let i = 0; i < q.ashCount; i++) {
        const s = ashSeed[i];
        let x = arr[i * 3] + (wind.x * 0.4 + Math.sin(time * 0.7 + s * 30) * 0.3) * dt;
        let y = arr[i * 3 + 1] - (0.35 + s * 0.4) * dt;
        let z = arr[i * 3 + 2] + (wind.z * 0.4 + Math.cos(time * 0.5 + s * 20) * 0.3) * dt;
        // Wrap into the box around the camera.
        const half = BOX / 2;
        if (x - cx > half) x -= BOX;
        if (x - cx < -half) x += BOX;
        if (z - cz > half) z -= BOX;
        if (z - cz < -half) z += BOX;
        if (y < cy - 8) y += 20;
        if (y > cy + 12) y -= 20;
        arr[i * 3] = x;
        arr[i * 3 + 1] = y;
        arr[i * 3 + 2] = z;
      }
      p.needsUpdate = true;

      // Smoke.
      for (const puff of puffs) {
        puff.age += dt;
        if (puff.age > puff.life) puff.age -= puff.life;
        const t = puff.age / puff.life;
        const rise = t * 90;
        puff.sprite.position.set(
          puff.fire.x + wind.x * rise * 0.45 + Math.sin(puff.drift * 10 + t * 3) * 3,
          puff.fire.y + 2 + rise,
          puff.fire.z + wind.z * rise * 0.45,
        );
        const size = 8 + t * 38;
        puff.sprite.scale.set(size, size, 1);
        const m = puff.sprite.material;
        m.opacity = Math.min(t * 6, 1) * (1 - t) * 0.75;
        m.rotation += dt * 0.05 * (puff.drift - 0.5);
      }
    },
  };
}
