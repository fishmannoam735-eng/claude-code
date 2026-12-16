// Particle sparks/steam/bubbles (one Points system), floor shockwave rings and
// flickering arc-lightning lines. Everything lives in the tilted table group.
import * as THREE from 'three';

const N = 1400;

export class FX {
  constructor(parent, dotTex) {
    this.parent = parent;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(N * 3);
    this.col = new Float32Array(N * 4);
    this.size = new Float32Array(N);
    this.vel = new Float32Array(N * 3);
    this.life = new Float32Array(N);
    this.max = new Float32Array(N);
    this.grav = new Float32Array(N);
    this.drag = new Float32Array(N);
    this.base = new Float32Array(N * 4);
    this.grow = new Float32Array(N);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('col', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.uniforms = { map: { value: dotTex }, scale: { value: 600 } };
    const m = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: `attribute float size; attribute vec4 col; varying vec4 vCol; uniform float scale;
        void main(){ vCol = col; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * scale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D map; varying vec4 vCol; void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(vCol.rgb * t.a * vCol.a, 0.0); }`,
      // the colour is already multiplied by alpha: blend it as premultiplied (ONE, ONE). Plain additive
      // blending (SRC_ALPHA, ONE) would multiply it by the 0 alpha above and draw nothing.
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, premultipliedAlpha: true,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    parent.add(this.points);
    this.next = 0;

    // shockwave rings
    this.rings = [];
    const rg = new THREE.RingGeometry(0.78, 1, 48).rotateX(-Math.PI / 2);
    for (let i = 0; i < 10; i++) {
      const mesh = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ color: 0x88ccff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      mesh.visible = false; mesh.renderOrder = 4; parent.add(mesh);
      this.rings.push({ mesh, t: 1, dur: 0.4, r0: 10, r1: 60 });
    }
    // arcs
    this.arcs = [];
    for (let i = 0; i < 8; i++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(14 * 3), 3));
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xaaddff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      line.visible = false; line.frustumCulled = false; line.renderOrder = 6; parent.add(line);
      this.arcs.push({ line, t: 0, a: new THREE.Vector3(), b: new THREE.Vector3(), amp: 8 });
    }
  }

  setScale(s) { this.uniforms.scale.value = s; }

  // p: Vector3 in table-group space.
  emit(p, o = {}) {
    const n = o.n ?? 12;
    const c = new THREE.Color(o.color ?? 0xffd080);
    for (let k = 0; k < n; k++) {
      const i = this.next; this.next = (this.next + 1) % N;
      const sp = (o.speed ?? 300) * (0.4 + Math.random() * 0.6);
      const th = Math.random() * Math.PI * 2;
      const up = o.up ?? 0.6;
      const hz = Math.sqrt(Math.max(0, 1 - up * up));
      const dir = o.dir;
      let vx = Math.cos(th) * hz, vy = up + (Math.random() - 0.5) * 0.3, vz = Math.sin(th) * hz;
      if (dir) { vx = dir.x + (Math.random() - 0.5) * (o.spread ?? 0.6); vy = dir.y + (Math.random() - 0.5) * (o.spread ?? 0.6); vz = dir.z + (Math.random() - 0.5) * (o.spread ?? 0.6); }
      this.pos[i * 3] = p.x + (Math.random() - 0.5) * (o.jitter ?? 4);
      this.pos[i * 3 + 1] = p.y + (Math.random() - 0.5) * (o.jitter ?? 4);
      this.pos[i * 3 + 2] = p.z + (Math.random() - 0.5) * (o.jitter ?? 4);
      this.vel[i * 3] = vx * sp; this.vel[i * 3 + 1] = vy * sp; this.vel[i * 3 + 2] = vz * sp;
      this.life[i] = this.max[i] = (o.life ?? 0.6) * (0.6 + Math.random() * 0.6);
      this.grav[i] = o.gravity ?? -900;
      this.drag[i] = o.drag ?? 1.5;
      this.base[i * 4] = c.r; this.base[i * 4 + 1] = c.g; this.base[i * 4 + 2] = c.b; this.base[i * 4 + 3] = o.alpha ?? 1;
      this.size[i] = o.size ?? 6;
      this.grow[i] = o.grow ?? 0;
    }
  }

  shockwave(p, color = 0x88ccff, r1 = 60, dur = 0.4) {
    const r = this.rings.find((q) => q.t >= 1) ?? this.rings[0];
    r.t = 0; r.dur = dur; r.r1 = r1;
    r.mesh.position.copy(p); r.mesh.material.color.set(color); r.mesh.visible = true;
  }

  arc(a, b, color = 0xaaddff, life = 0.25, amp = 8) {
    const z = this.arcs.find((q) => q.t <= 0) ?? this.arcs[0];
    z.t = life; z.a.copy(a); z.b.copy(b); z.amp = amp;
    z.line.material.color.set(color); z.line.visible = true;
  }

  update(dt) {
    for (let i = 0; i < N; i++) {
      if (this.life[i] <= 0) { this.col[i * 4 + 3] = 0; continue; }
      this.life[i] -= dt;
      const k = Math.max(0, this.life[i] / this.max[i]);
      const dr = Math.exp(-this.drag[i] * dt);
      this.vel[i * 3] *= dr; this.vel[i * 3 + 2] *= dr;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * dr + this.grav[i] * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      if (this.pos[i * 3 + 1] < 0.5 && this.grav[i] < 0) { this.pos[i * 3 + 1] = 0.5; this.vel[i * 3 + 1] *= -0.3; }
      this.size[i] += this.grow[i] * dt;
      this.col[i * 4] = this.base[i * 4]; this.col[i * 4 + 1] = this.base[i * 4 + 1]; this.col[i * 4 + 2] = this.base[i * 4 + 2];
      this.col[i * 4 + 3] = this.base[i * 4 + 3] * k;
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true; g.attributes.col.needsUpdate = true; g.attributes.size.needsUpdate = true;

    for (const r of this.rings) {
      if (r.t >= 1) { r.mesh.visible = false; continue; }
      r.t += dt / r.dur;
      const s = r.r0 + (r.r1 - r.r0) * Math.min(1, r.t);
      r.mesh.scale.set(s, 1, s);
      r.mesh.material.opacity = Math.max(0, 1 - r.t) * 0.9;
    }
    for (const z of this.arcs) {
      if (z.t <= 0) { z.line.visible = false; continue; }
      z.t -= dt;
      const p = z.line.geometry.attributes.position.array;
      for (let k = 0; k < 14; k++) {
        const f = k / 13, j = Math.sin(f * Math.PI) * z.amp;
        p[k * 3] = z.a.x + (z.b.x - z.a.x) * f + (Math.random() - 0.5) * j;
        p[k * 3 + 1] = z.a.y + (z.b.y - z.a.y) * f + (Math.random() - 0.5) * j;
        p[k * 3 + 2] = z.a.z + (z.b.z - z.a.z) * f + (Math.random() - 0.5) * j;
      }
      z.line.geometry.attributes.position.needsUpdate = true;
      z.line.material.opacity = Math.random() < 0.25 ? 0.2 : 1;
    }
  }
}
