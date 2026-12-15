/*!
 * Noam Productions — animated logo intro ("Overload").
 * Empty sky → the logo's pieces bomb themselves into place in sparks, electric
 * arcs and lightning → the machine jams and overloads → it breaks free, spins
 * up and the logo blazes with light. About 6 seconds. No dependencies.
 *
 *   <script src="noam-intro.js"></script>
 *   <script>NoamIntro.play({ base: 'intro/', once: true, onDone: startApp });</script>
 *
 * Files it loads from `base` (default: same folder as the page):
 *   noam-plate.jpg, noam-pieces.webp, noam-pieces.json  (made by build/make_pieces.py)
 *   sfx/impact.mp3, sfx/thunder.mp3, sfx/overload.mp3, sfx/blast.mp3, sfx/rumble.mp3
 *   (optional: any missing sound is synthesized instead)
 *
 * Options
 *   base      folder of the files above, ending in '/'.            default ''
 *   sound     play sound. Browsers only allow audio after a tap or click,
 *             so pass true from a click handler.                   default false
 *   skippable click / tap / any key skips to the end.               default true
 *   once      play once per browser session (sessionStorage).      default false
 *   onDone    called after the intro has faded out.
 *   at        freeze at this many seconds (for testing).
 *
 * Returns { skip(), done: Promise }.
 */
(function (root) {
  'use strict';

  var W = 2000, H = 1125;
  var EM = { x: 1000, y: 468 };
  var TUBE = [915, 320, 1100, 585];
  // 1) bombardment 0–1.5s  2) ignition attempt 1.5–3s  3) rolling and lighting up 3–6s
  var T = { overload: 1.5, burst: 3.0, shine: 3.7, fade: 5.4, end: 6.0 };
  var BG = '#05080f';
  var FLASH_GAP = .34;
  // where the turning gears grind against the frame and the tube: x, y, turn, rim angle
  var CONTACTS = [[1112, 597, 1, -2.4], [861, 611, -1, -.75], [892, 327, -1, .8],
    [1029, 450, 1, -.3], [1112, 370, -1, 2.7], [877, 563, 1, .6], [1240, 720, 1, .9], [760, 610, -1, -2.3]];               // full-screen flashes stay under 3 a second

  // name, landing time, comes from, big hit, lightning strike
  var ORDER = [
    ['ring', .22, 'zoom', 1, 1], ['inner', .36, 'down', 1, 0],
    ['pillar_l', .48, 'left', 0, 1], ['pillar_r', .56, 'right', 0, 0],
    ['tube', .66, 'diag', 1, 1], ['cap_tl', .74, 'up', 0, 0], ['cap_tr', .80, 'up', 0, 1],
    ['foot_bl', .86, 'down', 0, 0], ['foot_br', .91, 'down', 0, 0],
    ['clock_ring', .97, 'left', 0, 1], ['clock_core', 1.02, 'zoom', 0, 0],
    ['gear_tr', 1.07, 'right', 0, 0], ['gear_br', 1.12, 'zoom', 1, 1],
    ['gear_bl', 1.17, 'left', 0, 0], ['gear_sr', 1.21, 'up', 0, 0],
    ['gear_sl', 1.25, 'down', 0, 0], ['gear_hub', 1.29, 'zoom', 0, 1],
    ['letter_N', 1.33, 'up', 0, 1], ['letter_O', 1.37, 'up', 0, 0],
    ['letter_A', 1.41, 'up', 0, 0], ['letter_M', 1.45, 'up', 1, 1],
    ['productions', 1.49, 'right', 1, 0]
  ];

  var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  var prog = function (t, a, b) { return clamp((t - a) / (b - a), 0, 1); };
  var easeOut = function (p) { return 1 - Math.pow(1 - p, 3); };
  var easeInOut = function (p) { return p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2; };
  function rng(seed) {
    return function () {
      seed = (seed + 0x6D2B79F5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------------- sound ----------------
  var SFX = ['impact', 'thunder', 'overload', 'blast', 'rumble'];
  function makeAudio(base) {
    var AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    var ac;
    try { ac = new AC(); } catch (e) { return null; }
    if (ac.state === 'suspended' && ac.resume) ac.resume();
    var master = ac.createGain(); master.gain.value = .9;
    var comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 6;
    master.connect(comp); comp.connect(ac.destination);
    var buf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), nd = buf.getChannelData(0);
    for (var i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    var files = {};
    var loaded = Promise.all(SFX.map(function (n) {
      return fetch(base + 'sfx/' + n + '.mp3').then(function (r) {
        if (!r.ok) throw 0; return r.arrayBuffer();
      }).then(function (a) {
        return new Promise(function (res, rej) { ac.decodeAudioData(a, res, rej); });
      }).then(function (b) { files[n] = b; }, function () { /* synthesize instead */ });
    }));

    function noise(at, dur, type, f, q, g, fEnd) {
      var s = ac.createBufferSource(); s.buffer = buf; s.loop = true;
      var fl = ac.createBiquadFilter(); fl.type = type; fl.Q.value = q;
      fl.frequency.setValueAtTime(f, at);
      if (fEnd) fl.frequency.exponentialRampToValueAtTime(fEnd, at + dur);
      var gn = ac.createGain(); gn.gain.setValueAtTime(g, at);
      gn.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      s.connect(fl); fl.connect(gn); gn.connect(master); s.start(at); s.stop(at + dur + .05);
    }
    function tone(at, f, dur, g, type, fEnd, attack) {
      var o = ac.createOscillator(); o.type = type || 'sine';
      o.frequency.setValueAtTime(f, at);
      if (fEnd) o.frequency.exponentialRampToValueAtTime(fEnd, at + dur);
      var gn = ac.createGain(); gn.gain.setValueAtTime(0.0001, at);
      gn.gain.exponentialRampToValueAtTime(g, at + (attack || .005));
      gn.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      o.connect(gn); gn.connect(master); o.start(at); o.stop(at + dur + .05);
    }
    function file(n, at, gain, rate, offset, dur) {
      var s = ac.createBufferSource(); s.buffer = files[n]; s.playbackRate.value = rate || 1;
      var g = ac.createGain(); g.gain.setValueAtTime(gain, at);
      if (dur) { g.gain.setValueAtTime(gain, at + dur - .06); g.gain.linearRampToValueAtTime(0, at + dur); }
      s.connect(g); g.connect(master);
      s.start(at, offset || 0); if (dur) s.stop(at + dur + .02);
    }
    // how each generated file is used: [gain, start offset in the file, length]
    var USE = {
      impact: function (big) { return [big ? 1.5 : .8, 0, 0, big ? .85 : 1 + Math.random() * .3]; },
      thunder: function (big) { return big ? [.85, 1.0, 1.35] : [.8, 0, .38]; },   // boom / crack
      overload: function () { return [1.9, 0, T.burst - T.overload + .04]; },
      blast: function () { return [1.1, .08, 0]; },
      rumble: function () { return [1.3, 0, 0]; }
    };
    var synth = {
      impact: function (at, big) {
        tone(at, big ? 90 : 130, big ? .9 : .45, big ? .9 : .55, 'sine', 38);
        noise(at, .25, 'bandpass', 1800 + Math.random() * 1500, 4, .5);       // clang
        tone(at, 420 + Math.random() * 300, .35, .12, 'square', 300);
        noise(at + .01, .12, 'highpass', 4500, 1, .35);                        // zap
      },
      thunder: function (at) {
        noise(at, .08, 'highpass', 2500, 1, .7);
        noise(at, 1.6, 'lowpass', 900, 1, .6, 120);
      },
      overload: function (at, dur) {
        var o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(48, at);
        o.frequency.linearRampToValueAtTime(95, at + dur);
        var lfo = ac.createOscillator(); lfo.frequency.value = 23;
        var lg = ac.createGain(); lg.gain.value = 18; lfo.connect(lg); lg.connect(o.frequency);
        var g = ac.createGain(); g.gain.setValueAtTime(.0001, at);
        g.gain.exponentialRampToValueAtTime(.28, at + .15); g.gain.setValueAtTime(.28, at + dur - .05);
        g.gain.exponentialRampToValueAtTime(.0001, at + dur);
        o.connect(g); g.connect(master); o.start(at); lfo.start(at); o.stop(at + dur); lfo.stop(at + dur);
        for (var k = 0; k < 9; k++) noise(at + k * dur / 9, .06, 'bandpass', 2500 + k * 300, 6, .3);
        noise(at, dur, 'bandpass', 300, 2, .25, 3000);
      },
      blast: function (at) {
        tone(at, 65, 2.4, 1, 'sine', 30);
        noise(at, 1.4, 'lowpass', 3000, 1, .7, 150);
        [523.3, 784, 1046.5, 1568, 2093].forEach(function (f, j) {
          tone(at + .03 + j * .03, f, 2.6 - j * .3, .08 / (1 + j * .4), 'sine');
        });
      },
      rumble: function (at) { tone(at, 42, 1.4, .45, 'sine', 55, .5); noise(at, 1.2, 'lowpass', 260, 1, .3); }
    };
    var t0 = 0, thunderAt = -1;
    return {
      ready: loaded,
      start: function () { t0 = ac.currentTime + .03; },
      // t = timeline seconds
      play: function (n, t, big, dur) {
        if (n === 'thunder') { if (t - thunderAt < .25) return; thunderAt = t; }
        var at = t0 + t;
        if (files[n]) { var u = USE[n](big); file(n, at, u[0], u[3], u[1], u[2]); }
        else synth[n](at, big, dur);
      },
      stop: function () {
        try { master.gain.setTargetAtTime(0, ac.currentTime, .06); setTimeout(function () { ac.close(); }, 500); }
        catch (e) { /* ignore */ }
      }
    };
  }

  // ---------------- lightning ----------------
  function boltPath(r, x0, y0, x1, y1, disp) {
    var pts = [[x0, y0], [x1, y1]];
    for (var d = 0; d < 6; d++) {
      var nx = [pts[0]];
      for (var i = 1; i < pts.length; i++) {
        var a = pts[i - 1], b = pts[i];
        nx.push([(a[0] + b[0]) / 2 + (r() - .5) * disp, (a[1] + b[1]) / 2 + (r() - .5) * disp], b);
      }
      pts = nx; disp *= .55;
    }
    return pts;
  }
  function makeBolt(r, x0, y0, x1, y1, t, life, width, branches) {
    var len = Math.hypot(x1 - x0, y1 - y0);
    var paths = [boltPath(r, x0, y0, x1, y1, len * .35)];
    for (var b = 0; b < branches; b++) {
      var main = paths[0], s = main[(r() * main.length * .8) | 0];
      var ang = Math.atan2(y1 - y0, x1 - x0) + (r() - .5) * 1.8, bl = len * (.15 + r() * .25);
      paths.push(boltPath(r, s[0], s[1], s[0] + Math.cos(ang) * bl, s[1] + Math.sin(ang) * bl, bl * .4));
    }
    return { paths: paths, born: t, life: life, w: width };
  }

  // ---------------- main ----------------
  function play(opts) {
    opts = opts || {};
    var base = opts.base || '';
    var frozen = opts.at != null;
    var reduce = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var resolveDone, done = new Promise(function (r) { resolveDone = r; });
    var api = { skip: function () {}, done: done };

    if (opts.once) {
      try {
        if (sessionStorage.getItem('noam-intro-seen')) { if (opts.onDone) opts.onDone(); resolveDone(); return api; }
        sessionStorage.setItem('noam-intro-seen', '1');
      } catch (e) { /* storage blocked: just play */ }
    }

    var rootEl = document.createElement('div');
    rootEl.setAttribute('role', 'img');
    rootEl.setAttribute('aria-label', 'Noam Productions');
    rootEl.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:' + BG +
      ';overflow:hidden;cursor:pointer;-webkit-tap-highlight-color:transparent;user-select:none';
    var canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    rootEl.appendChild(canvas);
    var skipEl = document.createElement('div');
    skipEl.textContent = 'Tap to skip';
    skipEl.style.cssText = 'position:absolute;right:18px;bottom:16px;font:500 12px/1 system-ui,sans-serif;' +
      'color:rgba(220,200,160,.55);opacity:0;transition:opacity .4s';
    if (opts.skippable !== false) rootEl.appendChild(skipEl);
    document.body.appendChild(rootEl);

    var ctx = canvas.getContext('2d');
    var logoC = document.createElement('canvas'), lctx = logoC.getContext('2d');
    var bandC = document.createElement('canvas'), bctx = bandC.getContext('2d');

    var audio = opts.sound && !reduce ? makeAudio(base) : null;

    // ----- layout -----
    var vw = 0, vh = 0, dpr = 1, box = { x: 0, y: 0, s: 1 };
    function layout() {
      vw = rootEl.clientWidth; vh = rootEl.clientHeight;
      var sw = Math.min(vw * 2, vh * W / H);
      if (sw < vw && vh * W / H > vw) sw = vw;
      box = { x: (vw - sw) / 2, y: (vh - sw * H / W) / 2, s: sw / W };
      dpr = Math.min(root.devicePixelRatio || 1, 2);
      [canvas, logoC, bandC].forEach(function (c) { c.width = Math.round(vw * dpr); c.height = Math.round(vh * dpr); });
    }
    layout();
    root.addEventListener('resize', layout);

    // ----- assets -----
    function loadImg(src) {
      return new Promise(function (res) { var i = new Image(); i.onload = function () { res(i); }; i.onerror = function () { res(null); }; i.src = src; });
    }
    var plate, atlas, pieces = [], byName = {};

    // ----- simulation state -----
    var R = rng(17), parts = [], bolts = [], rings = [];
    var shake = 0, flash = 0, lastFlash = -9, sky = 0, simT = 0;
    var gearSteps = [];
    (function () { var r = rng(5), cum = 0; for (var i = 0; i < 40; i++) { var d = (i % 4 === 3 ? -6 : 10 + r() * 8); gearSteps.push([cum, d]); cum += d; } })();

    function spark(x, y, n, speed, hot, spread) {
      for (var i = 0; i < n; i++) {
        var a = R() * Math.PI * 2, v = speed * (.3 + R() * .9);
        var sx = x + (R() - .5) * (spread || 0), sy = y + (R() - .5) * (spread || 0);
        parts.push({ x: sx, y: sy, px: sx, py: sy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - (hot ? 150 : 0),
          life: (hot ? .5 : .25) + R() * (hot ? .7 : .3), age: 0, k: hot ? 0 : 1, w: hot ? 2 + R() * 2.5 : 1.5 + R() * 1.5 });
      }
    }
    function bigFlash(t, v) {
      if (t - lastFlash >= FLASH_GAP) { flash = Math.max(flash, v); lastFlash = t; }
      else flash = Math.max(flash, .07);
    }
    function impact(p, t) {
      var o = p.order, big = o.big, sz = Math.max(p.w, p.h);
      shake = Math.max(shake, big ? 38 : 18);
      spark(p.cx, p.cy, big ? 110 : 45, big ? 1900 : 1300, true, sz * .5);
      spark(p.cx, p.cy, big ? 40 : 18, big ? 1500 : 1000, false, sz * .4);
      rings.push({ x: p.cx, y: p.cy, r0: sz * .35, born: t, life: big ? .45 : .3, big: big });
      for (var a = 0; a < (big ? 5 : 3); a++) {
        var ang = R() * Math.PI * 2, d = sz * (.4 + R() * .5);
        bolts.push(makeBolt(R, p.cx, p.cy, p.cx + Math.cos(ang) * d, p.cy + Math.sin(ang) * d, t, .12 + R() * .08, 3, 1));
      }
      if (o.bolt) {
        bolts.push(makeBolt(R, p.cx + (R() - .5) * 500, -80, p.cx, p.cy, t, .24, big ? 9 : 6, 4));
        sky = Math.max(sky, big ? .8 : .4);
        if (audio && !frozen) audio.play('thunder', t, big);
      }
      if (big) bigFlash(t, .45); else flash = Math.max(flash, .04);
      p.hot = t;
      if (audio && !frozen) audio.play('impact', t, big);
    }

    // gear angle (degrees) at time t
    function gearAngle(p, t) {
      if (t < T.overload) return 0;
      var s = p.spin, u = Math.min(t, T.burst) - T.overload, step = .085;
      var k = Math.min((u / step) | 0, gearSteps.length - 1), f = (u - k * step) / step;
      var st = gearSteps[k], jerk = f < .35 ? easeOut(f / .35) : 1;
      var a = (st[0] + st[1] * jerk) * Math.abs(s) * .8 * Math.sign(s);
      if (t > T.burst) {
        var d = t - T.burst;
        a += s * (900 * (1 - Math.exp(-2.2 * d)) / 2.2 + 140 * d);
      }
      return a;
    }

    // where a piece is at time t
    function pose(p, t) {
      var o = p.order, dur = o.big ? .26 : .18, t0 = o.land - dur;
      var q = { x: p.cx, y: p.cy, rot: 0, sc: 1, a: 1, flying: false, f: 1 };
      if (t < t0) { q.a = 0; return q; }
      if (t < o.land) {
        var f = Math.pow((t - t0) / dur, 2.2), inv = 1 - f;   // accelerates into the slam
        q.flying = true; q.f = f;
        var d = o.dir;
        if (o.from === 'zoom') { q.sc = 1 + 3.2 * inv; q.a = clamp(f * 2.5, 0, 1); q.rot = o.spinIn * inv; }
        else { q.x += d[0] * 1700 * inv; q.y += d[1] * 1700 * inv; q.sc = 1 + .35 * inv; q.rot = o.spinIn * inv; }
        return q;
      }
      var since = t - o.land;
      q.sc = 1 + .05 * Math.exp(-since * 22);
      if (p.kind === 'gear') q.rot = gearAngle(p, t);
      if (t > T.overload && t < T.burst + .15) {                 // machine shaking itself apart
        var amp = 1.5 + 5 * prog(t, T.overload, T.burst);
        q.x += Math.sin(t * 91 + p.i * 7.1) * amp; q.y += Math.sin(t * 83 + p.i * 3.7) * amp;
      }
      return q;
    }

    function step(t0, t1) {
      var dt = t1 - t0;
      if (dt <= 0) return;
      pieces.forEach(function (p) { if (!p.landed && t1 >= p.order.land) { p.landed = true; impact(p, p.order.land); } });

      // distant lightning before the first piece arrives
      [.04, .16].forEach(function (tt, i) {
        if (t0 < tt && t1 >= tt) {
          var x = i ? 1650 : 300;
          bolts.push(makeBolt(R, x + (R() - .5) * 200, -60, x + (R() - .5) * 300, 380 + R() * 150, tt, .3, 5, 3));
          sky = Math.max(sky, .55);
          if (audio && !frozen) audio.play('thunder', tt, i === 1);
        }
      });
      if (t0 < .02 && audio && !frozen) audio.play('rumble', 0);

      // overload: sparks from the gears, arcs between parts
      if (t1 > T.overload && t1 < T.burst) {
        var gears = pieces.filter(function (p) { return p.kind === 'gear' || p.name === 'gear_tr' || p.name === 'clock_ring'; });
        var u = prog(t1, T.overload, T.burst);
        var n = Math.round((220 + 1000 * u) * dt + R());
        for (var i = 0; i < n; i++) {
          // grinding fountains where gears bite into the frame and the tube
          var g = gears[(R() * gears.length) | 0], cp = CONTACTS[(R() * CONTACTS.length) | 0];
          var gx = cp ? cp[0] : 0, gy = cp ? cp[1] : 0, gs = cp ? cp[2] : 1;
          if (R() < .3) { var a = R() * Math.PI * 2, r = Math.max(g.w, g.h) * .48; gx = g.cx + Math.cos(a) * r; gy = g.cy + Math.sin(a) * r; gs = g.spin < 0 ? -1 : 1; cp = [gx, gy, gs, a]; }
          var ta = cp[3] + gs * Math.PI / 2 + (R() - .5) * 1.1, sp = 450 + R() * (600 + 900 * u);
          parts.push({ x: gx, y: gy, px: gx, py: gy, vx: Math.cos(ta) * sp, vy: Math.sin(ta) * sp - 150,
            life: .3 + R() * .5, age: 0, k: R() < .85 ? 0 : 1, tr: 3.5 });
        }
        if (R() < dt * (16 + 40 * u)) {
          var A = gears[(R() * gears.length) | 0], B = gears[(R() * gears.length) | 0];
          if (A !== B) bolts.push(makeBolt(R, A.cx, A.cy, B.cx, B.cy, t1, .08 + R() * .06, 3.5, 2));
        }
        shake = Math.max(shake, 5 + 16 * u);
        if (t0 < T.overload && audio && !frozen) audio.play('overload', T.overload, false, T.burst - T.overload);
      }
      // breakthrough
      if (t0 < T.burst && t1 >= T.burst) {
        bigFlash(T.burst, .8);
        shake = 46;
        spark(EM.x, EM.y, 320, 2300, true, 300);
        spark(EM.x, EM.y, 80, 1800, false, 200);
        rings.push({ x: EM.x, y: EM.y, r0: 200, born: T.burst, life: .7, big: true });
        for (var b = 0; b < 3; b++) bolts.push(makeBolt(R, 400 + b * 600 + (R() - .5) * 200, -80, EM.x + (R() - .5) * 200, EM.y, T.burst, .3, 9, 4));
        sky = 1;
        if (audio && !frozen) { audio.play('blast', T.burst); audio.play('thunder', T.burst + .05, true); }
      }
      // machine running: a few sparks and embers
      if (t1 > T.burst && t1 < T.fade) {
        if (R() < dt * 40) { var gg = byName.gear_br; spark(gg.cx + (R() - .5) * 150, gg.cy - 80, 2, 700, true, 0); }
        if (R() < dt * 18) { var ex = 600 + R() * 800, ey = 880 + R() * 180;
          parts.push({ x: ex, y: ey, px: ex, py: ey, vx: (R() - .5) * 40, vy: -70 - R() * 80, life: 2 + R(), age: 0, k: 2, w: 2 + R() * 2 }); }
      }

      for (var j = parts.length - 1; j >= 0; j--) {
        var p = parts[j];
        p.age += dt;
        if (p.age > p.life) { parts.splice(j, 1); continue; }
        p.px = p.x; p.py = p.y;
        var drag = Math.pow(p.k === 2 ? .8 : .12, dt);
        p.vx *= drag; p.vy = p.vy * drag + (p.k === 0 ? 1100 : p.k === 1 ? 200 : -20) * dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
      }
      bolts = bolts.filter(function (b) { return t1 - b.born < b.life; });
      rings = rings.filter(function (r) { return t1 - r.born < r.life; });
      shake *= Math.exp(-dt * 11);
      flash *= Math.exp(-dt * 12);
      sky *= Math.exp(-dt * 7);
    }

    // ----- drawing -----
    function toArt(c, z, ox, oy) {
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.translate(vw / 2 + ox, vh / 2 + oy);
      c.scale(z, z);
      c.translate(-vw / 2 + box.x, -vh / 2 + box.y);
      c.scale(box.s, box.s);
    }
    function drawPiece(c, p, q, alpha) {
      c.save();
      c.globalAlpha = q.a * alpha;
      c.translate(q.x, q.y); c.rotate(q.rot * Math.PI / 180); c.scale(q.sc, q.sc);
      c.drawImage(atlas, p.ax, p.ay, p.w, p.h, p.x - p.cx, p.y - p.cy, p.w, p.h);
      c.restore();
    }
    function drawLogo(c, t) {
      pieces.forEach(function (p) {
        var q = pose(p, t);
        if (!q.flying && q.a > 0) drawPiece(c, p, q, 1);
      });
    }

    function render(t) {
      var c = ctx;
      var z = 1.04 - .04 * easeOut(prog(t, 0, T.fade)) + (t > T.burst ? .035 * Math.exp(-(t - T.burst) * 6) : 0);
      var sh = shake * box.s, ox = (R() - .5) * 2 * sh, oy = (R() - .5) * 2 * sh;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
      c.fillStyle = BG; c.fillRect(0, 0, canvas.width, canvas.height);
      toArt(c, z, ox, oy);

      // sky, darkened until the machine breaks free
      c.drawImage(plate, 0, 0, W, H);
      var dark = 1 - easeOut(prog(t, T.burst, T.burst + .6));
      if (dark > 0) {
        c.globalCompositeOperation = 'multiply';
        var g = c.createRadialGradient(EM.x, EM.y + 40, 60, EM.x, EM.y + 40, 1100);
        var lo = Math.round(255 * (1 - .78 * dark)), hi = Math.round(255 * (1 - .45 * dark));
        g.addColorStop(0, 'rgb(' + lo + ',' + lo + ',' + lo + ')'); g.addColorStop(1, 'rgb(' + hi + ',' + hi + ',' + hi + ')');
        c.fillStyle = g; c.fillRect(-50, -50, W + 100, H + 100);
        c.globalCompositeOperation = 'source-over';
      }
      // blend the plate's edges into the page
      edges(c);

      if (sky > .01) {
        c.globalCompositeOperation = 'lighter';
        c.fillStyle = 'rgba(110,140,255,' + (sky * .07).toFixed(3) + ')';
        c.setTransform(1, 0, 0, 1, 0, 0); c.fillRect(0, 0, canvas.width, canvas.height); toArt(c, z, ox, oy);
      }

      // pieces: landed, then flying on top with a motion trail
      c.globalCompositeOperation = 'source-over';
      var flying = [];
      pieces.forEach(function (p) {
        var q = pose(p, t);
        if (q.a <= 0) return;
        if (q.flying) flying.push([p, q]); else drawPiece(c, p, q, 1);
      });
      flying.forEach(function (pq) {
        var p = pq[0];
        c.globalCompositeOperation = 'lighter';
        [.05, .1].forEach(function (back, i) {
          var tq = pose(p, t - back);
          if (tq.a > 0 && tq.flying) drawPiece(c, p, tq, .3 - i * .12);
        });
        c.globalCompositeOperation = 'source-over';
        drawPiece(c, p, pq[1], 1);
      });
      // freshly landed pieces glow white-hot
      c.globalCompositeOperation = 'lighter';
      pieces.forEach(function (p) {
        if (p.hot == null) return;
        var k = 1 - (t - p.hot) / .3;
        if (k > 0) drawPiece(c, p, pose(p, t), k * .8);
      });

      // overall power level: dim while building, flickering in overload
      var power = .62 + .18 * prog(t, 0, T.overload);
      if (t > T.overload && t < T.burst) { var fl = Math.sin(t * 37) * Math.sin(t * 11.3) + .3 * Math.sin(t * 71); power *= fl > .25 ? 1.12 : fl > -.35 ? .9 : .55; }
      if (t >= T.burst) power = 1;
      if (power < 1) {
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.globalCompositeOperation = 'multiply';
        var pv = Math.round(255 * power);
        c.fillStyle = 'rgb(' + pv + ',' + pv + ',' + pv + ')'; c.fillRect(0, 0, canvas.width, canvas.height);
        toArt(c, z, ox, oy);
      }
      c.globalCompositeOperation = 'lighter';

      // overload heat and the filament
      var heat = prog(t, T.overload, T.burst) * (t < T.burst ? 1 : Math.exp(-(t - T.burst) * 3));
      if (heat > .01) {
        var hg = c.createRadialGradient(EM.x, EM.y, 0, EM.x, EM.y, 460);
        hg.addColorStop(0, 'rgba(255,90,20,' + (heat * .45).toFixed(3) + ')'); hg.addColorStop(1, 'rgba(255,40,0,0)');
        c.fillStyle = hg; c.fillRect(EM.x - 470, EM.y - 470, 940, 940);
      }
      var fil = 0;
      if (byName.tube && pose(byName.tube, t).a > 0 && !pose(byName.tube, t).flying) {
        if (t < T.overload) fil = .15;
        else if (t < T.burst) fil = .3 + .7 * prog(t, T.overload, T.burst) * (R() < .55 ? 1 : .2);
        else fil = .55 + .45 * Math.exp(-(t - T.burst) * 2);
      }
      if (fil > .01) {
        c.lineCap = 'round';
        [[80, 'rgba(255,140,30,', .3], [30, 'rgba(255,200,110,', .6], [9, 'rgba(255,250,225,', 1]].forEach(function (L) {
          c.strokeStyle = L[1] + (fil * L[2]).toFixed(3) + ')'; c.lineWidth = L[0];
          c.beginPath(); c.moveTo(TUBE[0], TUBE[1]); c.lineTo(TUBE[2], TUBE[3]); c.stroke();
        });
      }

      // after the breakthrough: light rays, the logo blazing, the shine
      if (t > T.burst - .05) {
        var rk = easeOut(prog(t, T.burst - .05, T.burst + .3)) * (1 - .4 * prog(t, T.shine + 1, T.fade) - .6 * prog(t, T.fade, T.end));
        if (rk > .01) rays(c, t, rk);
        lctx.setTransform(1, 0, 0, 1, 0, 0); lctx.clearRect(0, 0, logoC.width, logoC.height);
        toArt(lctx, z, ox, oy); drawLogo(lctx, t);
        var glow = .6 * Math.exp(-(t - T.burst) * 2.2) + .16 * prog(t, T.burst, T.burst + .6) * (1 - prog(t, T.fade - .2, T.fade + .4));
        c.setTransform(1, 0, 0, 1, 0, 0);
        if (glow > .01) { c.globalAlpha = glow; c.drawImage(logoC, 0, 0); c.globalAlpha = 1; }
        var sk = prog(t, T.shine, T.shine + 1.1);
        if (sk > 0 && sk < 1) {
          bctx.setTransform(1, 0, 0, 1, 0, 0); bctx.clearRect(0, 0, bandC.width, bandC.height);
          bctx.globalCompositeOperation = 'source-over'; bctx.drawImage(logoC, 0, 0);
          bctx.globalCompositeOperation = 'source-in';
          toArt(bctx, z, ox, oy);
          var bx = 300 + easeInOut(sk) * 1500;
          var bg = bctx.createLinearGradient(bx - 220, 0, bx + 220, 0);
          bg.addColorStop(0, 'rgba(255,220,150,0)'); bg.addColorStop(.5, 'rgba(255,235,190,1)'); bg.addColorStop(1, 'rgba(255,220,150,0)');
          bctx.fillStyle = bg; bctx.save(); bctx.transform(1, 0, -.3, 1, 140, 0); bctx.fillRect(bx - 400, 0, 800, H); bctx.restore();
          c.globalAlpha = .5; c.drawImage(bandC, 0, 0); c.globalAlpha = 1;
        }
        toArt(c, z, ox, oy);
      }

      // shockwaves
      rings.forEach(function (r) {
        var k = (t - r.born) / r.life; if (k < 0 || k > 1) return;
        c.strokeStyle = 'rgba(170,200,255,' + (Math.pow(1 - k, 2) * (r.big ? .35 : .2)).toFixed(3) + ')';
        c.lineWidth = (r.big ? 30 : 16) * (1 - k) + 2;
        c.beginPath(); c.ellipse(r.x, r.y, r.r0 + k * (r.big ? 700 : 320), (r.r0 + k * (r.big ? 700 : 320)) * .55, 0, 0, Math.PI * 2); c.stroke();
      });

      // lightning
      c.lineCap = 'round'; c.lineJoin = 'round';
      bolts.forEach(function (b) {
        var age = t - b.born; if (age < 0) return;
        var on = ((age * 40) | 0) % 3 !== 1 ? 1 : .25, k = (1 - age / b.life) * on;
        [[b.w * 4, 'rgba(80,130,255,', .22], [b.w * 1.8, 'rgba(150,195,255,', .6], [b.w * .6, 'rgba(255,255,255,', 1]].forEach(function (L) {
          c.strokeStyle = L[1] + (k * L[2]).toFixed(3) + ')'; c.lineWidth = L[0];
          b.paths.forEach(function (pts, pi) {
            if (pi && L[0] > b.w * 3) return;
            c.beginPath(); c.moveTo(pts[0][0], pts[0][1]);
            for (var i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
            c.stroke();
          });
        });
      });

      // sparks, batched by colour
      // each spark: a coloured glow and a white-hot core, so it reads on bright brass too
      var buckets = {};
      parts.forEach(function (p) {
        var q = Math.ceil((1 - p.age / p.life) * 5) / 5;
        var key = p.k + '|' + q;
        (buckets[key] = buckets[key] || []).push(p);
      });
      Object.keys(buckets).forEach(function (key) {
        var list = buckets[key], kind = +key.split('|')[0], q = +key.split('|')[1];
        var glow = kind === 0 ? 'rgba(255,' + (110 + 100 * q | 0) + ',30,' : kind === 1 ? 'rgba(110,160,255,' : 'rgba(255,170,80,';
        var core = kind === 1 ? 'rgba(235,245,255,' : 'rgba(255,' + (215 + 40 * q | 0) + ',' + (150 + 100 * q | 0) + ',';
        var mul = kind === 2 ? .6 : 1;
        c.beginPath();
        list.forEach(function (p) { var tr = (p.tr || 2) / 60; c.moveTo(p.x - p.vx * tr, p.y - p.vy * tr); c.lineTo(p.x + .1, p.y); });
        c.strokeStyle = glow + (q * .45 * mul).toFixed(2) + ')'; c.lineWidth = 6; c.stroke();
        c.strokeStyle = core + (q * mul).toFixed(2) + ')'; c.lineWidth = 2.2; c.stroke();
      });

      // full-screen flash
      if (flash > .01) {
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.fillStyle = 'rgba(255,244,225,' + Math.min(1, flash).toFixed(3) + ')';
        c.fillRect(0, 0, canvas.width, canvas.height);
      }
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 1;
    }

    function edges(c) {
      var F = 280, g;
      g = c.createLinearGradient(0, 0, 0, F); g.addColorStop(0, BG); g.addColorStop(1, 'rgba(5,8,15,0)');
      c.fillStyle = g; c.fillRect(-W, 0, 3 * W, F);
      g = c.createLinearGradient(0, H - F, 0, H); g.addColorStop(0, 'rgba(5,8,15,0)'); g.addColorStop(1, BG);
      c.fillStyle = g; c.fillRect(-W, H - F, 3 * W, F);
      g = c.createLinearGradient(0, 0, F, 0); g.addColorStop(0, BG); g.addColorStop(1, 'rgba(5,8,15,0)');
      c.fillStyle = g; c.fillRect(0, 0, F, H);
      g = c.createLinearGradient(W - F, 0, W, 0); g.addColorStop(0, 'rgba(5,8,15,0)'); g.addColorStop(1, BG);
      c.fillStyle = g; c.fillRect(W - F, 0, F, H);
      c.fillStyle = BG;
      c.fillRect(-W, -H, 3 * W, H); c.fillRect(-W, H, 3 * W, H); c.fillRect(-W, 0, W, H); c.fillRect(W, 0, W, H);
    }

    function rays(c, t, k) {
      var r = rng(3), L = 1500;
      c.save(); c.translate(EM.x, EM.y); c.rotate(t * .12);
      var g = c.createRadialGradient(0, 0, 0, 0, 0, L);
      g.addColorStop(0, 'rgba(255,225,160,' + (.5 * k).toFixed(3) + ')'); g.addColorStop(1, 'rgba(255,200,120,0)');
      c.fillStyle = g; c.beginPath();
      for (var i = 0; i < 16; i++) {
        var a = i / 16 * Math.PI * 2 + r() * .2, w = .025 + r() * .045;
        c.moveTo(0, 0); c.lineTo(Math.cos(a - w) * L, Math.sin(a - w) * L); c.lineTo(Math.cos(a + w) * L, Math.sin(a + w) * L); c.closePath();
      }
      c.fill(); c.restore();
    }

    // ----- run -----
    var start = 0, raf = 0, ended = false, skipped = false, endAt = T.end;
    function frame(now) {
      var t = frozen ? opts.at : (now - start) / 1000;
      if (!frozen) {
        var from = simT;
        while (simT < t) { var nt = Math.min(t, simT + 1 / 60); step(simT, nt); simT = nt; }
        if (from === simT && t < simT) simT = t;
      }
      render(t);
      if (skipEl) skipEl.style.opacity = t > .8 && t < T.fade ? 1 : 0;
      rootEl.style.opacity = (1 - easeInOut(prog(t, T.fade, endAt))).toFixed(3);
      if (!frozen && t >= endAt) return finish();
      if (!frozen) raf = requestAnimationFrame(frame);
    }
    function finish() {
      if (ended) return; ended = true;
      cancelAnimationFrame(raf);
      root.removeEventListener('resize', layout);
      root.removeEventListener('keydown', skip);
      if (audio) audio.stop();
      if (rootEl.parentNode) rootEl.parentNode.removeChild(rootEl);
      if (opts.onDone) opts.onDone();
      resolveDone();
    }
    function skip() {
      if (skipped || ended) return; skipped = true;
      if (!start) return finish();
      var now = (performance.now() - start) / 1000;
      if (audio) { audio.stop(); audio = null; }
      if (now < T.fade) {
        // jump to the finished logo, then fade
        var jump = T.shine + .95 - now;
        if (jump > 0) { start -= jump * 1000; simT = T.shine + .95; parts = []; bolts = []; rings = []; shake = 0; flash = 0; sky = 0;
          pieces.forEach(function (p) { p.landed = true; p.hot = null; }); }
        endAt = (performance.now() - start) / 1000 + .5;
      }
    }
    api.skip = skip;
    if (opts.skippable !== false) { rootEl.addEventListener('click', skip); root.addEventListener('keydown', skip); }

    var meta = fetch(base + 'noam-pieces.json').then(function (r) { return r.json(); });
    var timeout = new Promise(function (res) { setTimeout(res, 4000, 'timeout'); });
    Promise.race([Promise.all([loadImg(base + 'noam-plate.jpg'), loadImg(base + 'noam-pieces.webp'), meta,
      audio ? Promise.race([audio.ready, new Promise(function (r) { setTimeout(r, 1500); })]) : null]), timeout])
      .then(function (res) {
        if (res === 'timeout' || !res[0] || !res[1]) return finish();   // never block the app
        plate = res[0]; atlas = res[1];
        var ord = {};
        ORDER.forEach(function (o, i) { ord[o[0]] = { land: o[1], from: o[2], big: !!o[3], bolt: !!o[4], i: i }; });
        var r = rng(9);
        pieces = res[2].pieces.map(function (p, i) {
          var o = ord[p.name] || { land: 2.9, from: 'zoom', big: false, bolt: false, i: 99 };
          var dx = p.cx - EM.x, dy = p.cy - EM.y;
          o.dir = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0], diag: [-.7, -.7] }[o.from] ||
            [dx / (Math.hypot(dx, dy) || 1), dy / (Math.hypot(dx, dy) || 1)];
          var heavy = p.kind === 'gear' || /gear|clock/.test(p.name);
          o.spinIn = (r() < .5 ? -1 : 1) * (heavy ? 200 + r() * 260 : 20 + r() * 50);
          p.order = o; p.i = i; p.landed = false; p.hot = null;
          byName[p.name] = p;
          return p;
        });
        // draw order: back to front
        var rank = function (p) { return p.name === 'ring' ? 0 : p.name === 'inner' ? 1 : p.kind === 'gear' ? 3 : 2; };
        pieces.sort(function (a, b) { return rank(a) - rank(b) || a.order.i - b.order.i; });
        if (frozen) {
          for (var s = 0; s < opts.at; s += 1 / 60) step(s, Math.min(opts.at, s + 1 / 60));
          simT = opts.at;
        }
        if (reduce) {
          pieces.forEach(function (p) { p.landed = true; });
          simT = T.shine + .95; start = performance.now() - simT * 1000;
          endAt = simT + 1.6;
        } else start = performance.now();
        if (audio) audio.start();
        raf = requestAnimationFrame(frame);
      });

    return api;
  }

  root.NoamIntro = { play: play, duration: T.end };
})(window);
