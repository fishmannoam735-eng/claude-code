// Speed test (?bench): measures, on the player's own machine, what each part of the picture
// costs. The same frame is drawn again and again, uncapped by the screen's refresh, with one
// feature off at a time; a 1-pixel read at the end waits until the graphics chip has really
// finished. Where the browser offers a GPU timer it is read as well.
import * as THREE from 'three';

const N = 24, WARM = 8;

export async function runBench({ renderer, world, renderFrame, setRatio, maxRatio, gpu }) {
  const gl = renderer.getContext(), px = new Uint8Array(4);
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const panel = document.createElement('div');
  panel.style.cssText = 'position:fixed;inset:5% 8%;z-index:99;background:#120c08ee;color:#f3dcb0;font:13px/1.45 monospace;padding:16px 20px;border:1px solid #a87a3c;border-radius:10px;overflow:auto;white-space:pre';
  document.body.append(panel);
  const frame = () => new Promise((r) => requestAnimationFrame(r));
  const finish = () => { renderer.setRenderTarget(null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };

  // the frame: a ball on the open playfield, so the mirror has something to do
  if (!world.ballMeshes.some((m) => m.visible)) {
    const m = world.ballMesh(0); m.visible = true; m.position.set(262, 13.5, -420);   // (table space: x, height, -y)
  }

  async function measure() {
    for (let i = 0; i < WARM; i++) { renderFrame(); finish(); await frame(); }   // shaders built, caches warm
    renderer.info.autoReset = false; renderer.info.reset();
    let q = null;
    if (timer) { q = gl.createQuery(); gl.beginQuery(timer.TIME_ELAPSED_EXT, q); }
    let js = 0;
    const t0 = performance.now();
    for (let i = 0; i < N; i++) { const a = performance.now(); renderFrame(); js += performance.now() - a; }
    if (q) gl.endQuery(timer.TIME_ELAPSED_EXT);
    finish();
    const total = (performance.now() - t0) / N;
    const calls = renderer.info.render.calls / N, tris = renderer.info.render.triangles / N;
    renderer.info.autoReset = true;
    let gpuMs = null;
    if (q) {
      for (let k = 0; k < 30 && !gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE); k++) await frame();
      if (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE) && !gl.getParameter(timer.GPU_DISJOINT_EXT)) gpuMs = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6 / N;
      gl.deleteQuery(q);
    }
    await frame();
    return { total, js: js / N, gpuMs, calls, tris };
  }

  // each test switches one thing off and back on
  const physical = [];
  world.tg.traverse((o) => { if (o.isMesh && o.material?.isMeshPhysicalMaterial && o.material.clearcoat) physical.push(o.material); });
  const points = [world.reactorLight, world.nestLight, world.annexLight, world.ballLight];
  const glb = [], small = [];
  const sphere = new THREE.Sphere();
  world.tg.traverse((o) => {
    if (!o.isMesh) return;
    if (o.userData.glb) glb.push(o);
    else if (o.castShadow) { if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); sphere.copy(o.geometry.boundingSphere).applyMatrix4(o.matrixWorld); if (sphere.radius < 30) small.push(o); }
  });
  const toggle = (list, key, off) => { const keep = list.map((o) => o[key]); return [() => list.forEach((o) => (o[key] = off)), () => list.forEach((o, i) => (o[key] = keep[i]))]; };
  const tests = [
    ['everything on', () => {}, () => {}],
    ['no glow (bloom)', () => (world.benchNoBloom = true), () => (world.benchNoBloom = false)],
    ['no ball mirror', () => (world.benchNoMirror = true), () => (world.benchNoMirror = false)],
    ['no lamp shadow', ...toggle([world.lampLow], 'castShadow', false)],
    ['no moon shadow', ...toggle([world.key], 'castShadow', false)],
    ['no shadows at all', ...toggle([world.lampLow, world.key], 'castShadow', false)],
    ['small parts cast no shadow', ...toggle(small, 'castShadow', false)],
    ['no 4 colour lights', ...toggle(points, 'visible', false)],
    ['no clearcoat gloss', () => physical.forEach((m) => { m.userData.cc = m.clearcoat; m.clearcoat = 0; m.needsUpdate = true; }), () => physical.forEach((m) => { m.clearcoat = m.userData.cc; m.needsUpdate = true; })],
    ['no dragon', ...toggle(world.dragon ? [world.dragon] : [], 'visible', false)],
    ['no 3D models', ...toggle(glb, 'visible', false)],
    ['resolution 1x', () => setRatio(1), () => setRatio(maxRatio)],
    ['tiny resolution (0.25x)', () => setRatio(0.25), () => setRatio(maxRatio)],
  ];
  const lines = [], head = `SPEED TEST · ${innerWidth}x${innerHeight} at ${maxRatio}x${world.lite ? ' · LITE' : ''} · ${gpu}\n` +
    `(time per frame; 16.7 ms = 60 fps. "saves" = how much faster than everything on)\n\n`;
  const fmt = (r, base) => {
    const save = base ? base.total - r.total : 0;
    return `${r.total.toFixed(1).padStart(6)} ms  ${base ? (save >= 0 ? 'saves ' : 'costs ') + Math.abs(save).toFixed(1).padStart(4) + ' ms' : '              '}` +
      `  ${r.gpuMs != null ? 'gpu ' + r.gpuMs.toFixed(1).padStart(5) + ' ms  ' : ''}js ${r.js.toFixed(1).padStart(4)} ms  ${Math.round(r.calls)} draws  ${Math.round(r.tris / 1000)}k tri`;
  };
  setRatio(maxRatio);
  let base = null;
  for (let i = 0; i < tests.length; i++) {
    const [name, on, off] = tests[i];
    panel.textContent = head + lines.join('\n') + `\n\nmeasuring ${i + 1}/${tests.length}: ${name} …`;
    on(); const r = await measure(); off();
    if (!base) base = r;
    lines.push(`${name.padEnd(28)}${fmt(r, i ? base : null)}`);
  }
  const again = await measure();   // the first test again: shows how steady the numbers are
  lines.push(`${'everything on (again)'.padEnd(28)}${fmt(again, base)}`);
  panel.textContent = head + lines.join('\n') + `\n\nGPU timer: ${timer ? 'yes' : 'not offered by this browser'}\n\nDone. Please send a screenshot of this box (Windows: Win+Shift+S). Click the box to close it.`;
  panel.style.cursor = 'pointer';
  return panel;
}
