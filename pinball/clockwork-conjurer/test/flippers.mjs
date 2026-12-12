// Browser test of every flipper input combination. Builds nothing: run `node build.mjs`
// first. Usage: node test/flippers.mjs
// Each step dispatches real KeyboardEvents / CDP touches, then advances the physics
// 60 steps (50 ms) and checks both the held state and the actual flipper angles.
// Two keyboard models: 'clean' (Mac/Linux) and 'windows' (second key of a Shift/Ctrl
// pair arrives flagged as a repeat, and releasing the first of a held pair sends no keyup).
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const url = new URL('../dist/index.html', import.meta.url).href;
const KL = ['KeyZ', 'ShiftLeft', 'ControlLeft'], KR = ['Slash', 'ShiftRight', 'KeyM', 'ControlRight'];
const fam = (c) => (c.startsWith('Shift') ? 'shift' : c.startsWith('Control') ? 'ctrl' : null);
const sideOf = (c) => (KL.includes(c) ? 'left' : 'right');

const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await b.newContext({ viewport: { width: 420, height: 860 }, hasTouch: true });
const p = await ctx.newPage();
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto(url); await p.waitForTimeout(2500);
await p.evaluate(() => { __pin.startGame(); __pin.setMode('play'); });

let fails = 0, checks = 0;
async function check(label, want) {
  const got = await p.evaluate(() => {
    for (let i = 0; i < 60; i++) __pin.T.step();
    const at = (id) => { const f = __pin.T.main.flippers.find((q) => q.id === id); return f.ang === f.up ? 'up' : f.ang === f.rest ? 'rest' : 'moving'; };
    return { keys: { ...__pin.T.flipKeys }, L: at('L'), R: at('R'), G: at('G') };
  });
  checks++;
  const ok = got.keys.left === want.left && got.keys.right === want.right && got.L === (want.left ? 'up' : 'rest') && got.R === (want.right ? 'up' : 'rest') && got.G === (want.right ? 'up' : 'rest');
  if (!ok) { fails++; if (fails <= 15) console.log('FAIL', label, 'want', JSON.stringify(want), 'got', JSON.stringify(got)); }
}

// keyboard model: tracks physically held keys and emits what the OS/browser would
function keyboard(os) {
  const down = new Set();
  const flags = () => ({ shiftKey: [...down].some((c) => fam(c) === 'shift'), ctrlKey: [...down].some((c) => fam(c) === 'ctrl') });
  const send = (type, code, extra = {}) => p.evaluate(([type, code, o]) => window.dispatchEvent(new KeyboardEvent(type, { code, key: code.startsWith('Shift') ? 'Shift' : code.startsWith('Control') ? 'Control' : code, cancelable: true, ...o })), [type, code, extra]);
  return {
    down,
    async press(code) {
      const repeat = os === 'windows' && fam(code) && [...down].some((c) => fam(c) === fam(code));
      down.add(code);
      await send('keydown', code, { ...flags(), repeat });
    },
    async release(code) {
      down.delete(code);
      const pairStillHeld = fam(code) && [...down].some((c) => fam(c) === fam(code));
      if (os === 'windows' && pairStillHeld) return;       // the lost keyup
      await send('keyup', code, flags());
    },
    async autorepeat() { for (const c of down) await send('keydown', c, { ...flags(), repeat: true }); },
  };
}
const want = (kb) => ({ left: [...kb.down].some((c) => sideOf(c) === 'left'), right: [...kb.down].some((c) => sideOf(c) === 'right') });

for (const os of ['clean', 'windows']) {
  // singles
  for (const c of [...KL, ...KR]) {
    const kb = keyboard(os);
    await kb.press(c); await check(`${os} ${c} down`, want(kb));
    await kb.autorepeat(); await check(`${os} ${c} held+repeat`, want(kb));
    await kb.release(c); await check(`${os} ${c} up`, { left: false, right: false });
  }
  // every left/right pair, every press order x release order
  for (const l of KL) for (const r of KR) for (const first of ['L', 'R']) for (const relFirst of ['L', 'R']) {
    const kb = keyboard(os), A = first === 'L' ? l : r, B = first === 'L' ? r : l;
    const tag = `${os} ${l}+${r} press ${first}-first release ${relFirst}-first`;
    await kb.press(A); await check(tag + ' #1', want(kb));
    await kb.press(B); await check(tag + ' #2', want(kb));
    await kb.autorepeat(); await check(tag + ' repeat', want(kb));
    const X = relFirst === 'L' ? l : r, Y = relFirst === 'L' ? r : l;
    await kb.release(X);
    // with the Windows lost keyup the pair-member stays logically held until the other goes
    const lost = os === 'windows' && fam(X) && fam(X) === fam(Y);
    await check(tag + ' rel #1', lost ? { left: true, right: true } : want(kb));
    await kb.release(Y); await check(tag + ' rel #2', { left: false, right: false });
  }
  // two keys on the same side: releasing one keeps the flipper up
  for (const [a, c] of [['KeyZ', 'ShiftLeft'], ['Slash', 'KeyM'], ['ShiftRight', 'Slash']]) {
    const kb = keyboard(os);
    await kb.press(a); await kb.press(c); await kb.release(a); await check(`${os} same-side ${a}+${c} release ${a}`, want(kb));
    await kb.release(c); await check(`${os} same-side ${a}+${c} all up`, { left: false, right: false });
  }
  // rapid alternation (flutter)
  { const kb = keyboard(os);
    for (let i = 0; i < 6; i++) { await kb.press('KeyZ'); await kb.press('Slash'); await kb.release('KeyZ'); await kb.release('Slash'); }
    await check(`${os} flutter end`, { left: false, right: false }); }
}

// focus loss while holding both
{ const kb = keyboard('clean'); await kb.press('KeyZ'); await kb.press('Slash');
  await p.evaluate(() => window.dispatchEvent(new Event('blur'))); await check('blur while holding', { left: false, right: false }); }

// touches: halves, both orders (CDP touchEnd lists the points being lifted)
const cdp = await ctx.newCDPSession(p);
const T = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
const Lp = { x: 100, y: 500, id: 1 }, Rp = { x: 330, y: 500, id: 2 };
await T('touchStart', [Lp]); await check('touch L', { left: true, right: false });
await T('touchStart', [Lp, Rp]); await check('touch L+R', { left: true, right: true });
await T('touchEnd', [Rp]); await check('touch lift R (L still down)', { left: true, right: false });
await T('touchEnd', []); await check('touch none', { left: false, right: false });
await T('touchStart', [Rp]); await T('touchStart', [Rp, Lp]); await check('touch R then L', { left: true, right: true });
await T('touchEnd', [Lp]); await check('touch lift L (R still down)', { left: false, right: true });
await T('touchEnd', []); await check('touch none 2', { left: false, right: false });
// touch + key together
{ const kb = keyboard('clean'); await T('touchStart', [Rp]); await kb.press('KeyZ'); await check('touch R + key Z', { left: true, right: true });
  await T('touchEnd', []); await check('touch R lifted, Z held', { left: true, right: false }); await kb.release('KeyZ'); await check('all released', { left: false, right: false }); }

console.log(`${checks - fails}/${checks} checks passed`, errs.length ? errs : '');
await b.close();
process.exit(fails ? 1 : 0);
