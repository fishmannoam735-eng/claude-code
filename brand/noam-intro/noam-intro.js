/*!
 * Noam Productions — animated logo intro.
 * Drop-in, no dependencies. Usage:
 *
 *   <script src="noam-intro.js"></script>
 *   <script>
 *     NoamIntro.play({ logo: 'noam-logo.jpg', sound: false, onDone: startApp });
 *   </script>
 *
 * Options
 *   logo      URL of the logo image (2000×1125 artwork).      default 'noam-logo.jpg'
 *   sound     synthesized clockwork + impact sound. Browsers only allow
 *             audio after a tap or click, so pass true from a click handler.
 *   skippable click / tap / any key skips to the end.          default true
 *   once      play once per browser session (sessionStorage). default false
 *   onDone    called after the intro has faded out.
 *   at        freeze the animation at this many seconds (for testing).
 *
 * Returns { skip(), done: Promise }.
 */
(function (root) {
  'use strict';

  var W = 2000, H = 1125;              // artwork coordinate space
  var EM = { x: 1000, y: 455 };        // emblem centre in the artwork
  var T = {                            // timeline, seconds
    circuits: 0.25, gears: 0.85, charge: 1.7, flash: 2.55,
    shine: 3.15, fade: 4.9, end: 5.5
  };
  var BG = '#070c16';

  var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  var prog = function (t, a, b) { return clamp((t - a) / (b - a), 0, 1); };
  var easeOut = function (p) { return 1 - Math.pow(1 - p, 3); };
  var easeInOut = function (p) { return p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2; };
  var backOut = function (p) { var c = 1.7; return 1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2); };

  // Seeded random so every play looks the same.
  function rng(seed) {
    return function () {
      seed = (seed + 0x6D2B79F5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  var CSS = '' +
    '.ni-root{position:fixed;inset:0;z-index:2147483000;background:' + BG + ';overflow:hidden;cursor:pointer;' +
      'opacity:1;-webkit-tap-highlight-color:transparent;user-select:none}' +
    '.ni-neb{position:absolute;inset:-10%;background:' +
      'radial-gradient(40% 30% at 18% 45%,rgba(60,110,190,.22),transparent 70%),' +
      'radial-gradient(35% 28% at 84% 40%,rgba(70,120,200,.2),transparent 70%),' +
      'radial-gradient(50% 45% at 50% 42%,rgba(255,170,70,.10),transparent 70%);opacity:0}' +
    '.ni-stage{position:absolute;left:50%;top:50%}' +
    '.ni-stage>*{position:absolute;inset:0;width:100%;height:100%}' +
    '.ni-img{opacity:0;background-size:100% 100%;' +
      '-webkit-mask:radial-gradient(50% 50% at 50% 50%,#000 72%,transparent 100%);' +
      'mask:radial-gradient(50% 50% at 50% 50%,#000 72%,transparent 100%)}' +
    '.ni-svg{overflow:visible}' +
    '.ni-shine{mix-blend-mode:color-dodge}' +
    '.ni-canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}' +
    '.ni-flash{position:absolute;inset:0;background:radial-gradient(circle at 50% 42%,#fff 0,#ffe2a8 18%,rgba(255,170,60,.5) 40%,transparent 70%);opacity:0;mix-blend-mode:screen}' +
    '.ni-skip{position:absolute;right:18px;bottom:16px;font:500 12px/1 system-ui,sans-serif;letter-spacing:.04em;color:rgba(220,200,160,.55);opacity:0;transition:opacity .4s}';

  function gearPath(cx, cy, teeth, r, depth) {
    var d = '', step = Math.PI * 2 / teeth, ri = r - depth;
    for (var i = 0; i < teeth; i++) {
      var a = i * step;
      var pts = [[ri, a], [r, a + step * .18], [r, a + step * .45], [ri, a + step * .63]];
      for (var j = 0; j < 4; j++) {
        var x = cx + Math.cos(pts[j][1]) * pts[j][0], y = cy + Math.sin(pts[j][1]) * pts[j][0];
        d += (i === 0 && j === 0 ? 'M' : 'L') + x.toFixed(1) + ' ' + y.toFixed(1);
      }
    }
    return d + 'Z';
  }

  function gearSVG(g) {
    var s = '<g class="ni-gear" data-i="' + g.i + '">';
    var hole = g.r * .7, c = g.x, cy = g.y;
    var ring = gearPath(g.x, g.y, g.teeth, g.r, g.r * .12) +
      'M' + (c + hole) + ' ' + cy + 'A' + hole + ' ' + hole + ' 0 1 0 ' + (c - hole) + ' ' + cy +
      'A' + hole + ' ' + hole + ' 0 1 0 ' + (c + hole) + ' ' + cy + 'Z';
    s += '<path d="' + ring + '" fill="url(#niBrass)" fill-rule="evenodd" stroke="#3b2609" stroke-width="3"/>';
    s += '<circle cx="' + g.x + '" cy="' + g.y + '" r="' + (g.r * .7) + '" fill="rgba(20,12,2,.35)" stroke="#d9b468" stroke-width="2" opacity=".8"/>';
    var spokes = g.spokes || 6;
    for (var k = 0; k < spokes; k++) {
      var a = k / spokes * Math.PI * 2;
      s += '<line x1="' + g.x + '" y1="' + g.y + '" x2="' + (g.x + Math.cos(a) * g.r * .74).toFixed(1) +
        '" y2="' + (g.y + Math.sin(a) * g.r * .74).toFixed(1) + '" stroke="url(#niBrassD)" stroke-width="' + (g.r * .09).toFixed(1) + '" stroke-linecap="round"/>';
    }
    s += '<circle cx="' + g.x + '" cy="' + g.y + '" r="' + (g.r * .2) + '" fill="url(#niBrass)" stroke="#2c1c06" stroke-width="3"/>';
    s += '<circle cx="' + g.x + '" cy="' + g.y + '" r="' + (g.r * .07) + '" fill="#2c1c06"/>';
    if (g.clock) {
      for (var h = 0; h < 12; h++) {
        var b = h / 12 * Math.PI * 2;
        s += '<line x1="' + (g.x + Math.cos(b) * g.r * .5).toFixed(1) + '" y1="' + (g.y + Math.sin(b) * g.r * .5).toFixed(1) +
          '" x2="' + (g.x + Math.cos(b) * g.r * .64).toFixed(1) + '" y2="' + (g.y + Math.sin(b) * g.r * .64).toFixed(1) +
          '" stroke="#2c1c06" stroke-width="5"/>';
      }
    }
    return s + '</g>';
  }

  // Gears placed over the emblem in the artwork, so they dissolve into it.
  var GEARS = [
    { x: 1000, y: 455, r: 300, teeth: 40, spokes: 8, dir: 1, speed: .35, delay: 0 },
    { x: 795, y: 245, r: 92, teeth: 16, dir: -1, speed: 1.1, delay: .12, clock: true },
    { x: 1200, y: 240, r: 70, teeth: 14, dir: 1, speed: 1.4, delay: .2 },
    { x: 805, y: 650, r: 78, teeth: 14, dir: 1, speed: 1.3, delay: .28 },
    { x: 1180, y: 640, r: 100, teeth: 18, dir: -1, speed: 1, delay: .16 },
    { x: 1215, y: 430, r: 52, teeth: 11, dir: -1, speed: 1.9, delay: .34 },
    { x: 790, y: 450, r: 48, teeth: 10, dir: 1, speed: 2, delay: .4 },
    { x: 1000, y: 455, r: 60, teeth: 12, dir: -1, speed: 1.7, delay: .45 }
  ];
  GEARS.forEach(function (g, i) { g.i = i; });

  function circuits() {
    var r = rng(7), out = [];
    [-1, 1].forEach(function (side) {
      for (var i = 0; i < 9; i++) {
        var y0 = 280 + i * 36 + r() * 10;
        var xEnd = side < 0 ? 700 : 1300;
        var x0 = side < 0 ? 40 + r() * 280 : 1960 - r() * 280;
        var bend = side < 0 ? 380 + r() * 160 : 1620 - r() * 160;
        var dy = (EM.y - y0) * (.35 + r() * .3);
        var bend2 = bend + side * -Math.abs(dy);
        var y1 = y0 + dy;
        out.push({
          d: 'M' + x0.toFixed(0) + ' ' + y0.toFixed(0) + 'L' + bend.toFixed(0) + ' ' + y0.toFixed(0) +
             'L' + bend2.toFixed(0) + ' ' + y1.toFixed(0) + 'L' + xEnd + ' ' + y1.toFixed(0),
          x0: x0, y0: y0, delay: r() * .5
        });
      }
    });
    return out;
  }

  // ---------- sound (Web Audio, synthesized) ----------
  function makeSound() {
    var AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    var ac;
    try { ac = new AC(); } catch (e) { return null; }
    if (ac.state === 'suspended' && ac.resume) ac.resume();
    var master = ac.createGain(); master.gain.value = .8; master.connect(ac.destination);
    var noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    var nd = noiseBuf.getChannelData(0);
    for (var i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    var t0 = ac.currentTime + .05;

    function noise(at, dur, type, f, q, g, fEnd) {
      var s = ac.createBufferSource(); s.buffer = noiseBuf;
      var fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.setValueAtTime(f, at); fl.Q.value = q;
      if (fEnd) fl.frequency.exponentialRampToValueAtTime(fEnd, at + dur);
      var gn = ac.createGain(); gn.gain.setValueAtTime(0.0001, at);
      s.connect(fl); fl.connect(gn); gn.connect(master);
      s.start(at); s.stop(at + dur + .05);
      return gn.gain.setValueAtTime(g, at), gn;
    }
    function tone(at, f, dur, g, type, fEnd) {
      var o = ac.createOscillator(); o.type = type || 'sine';
      o.frequency.setValueAtTime(f, at);
      if (fEnd) o.frequency.exponentialRampToValueAtTime(fEnd, at + dur);
      var gn = ac.createGain();
      gn.gain.setValueAtTime(0.0001, at);
      gn.gain.exponentialRampToValueAtTime(g, at + .01);
      gn.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      o.connect(gn); gn.connect(master); o.start(at); o.stop(at + dur + .05);
    }

    // electric hum as circuits draw
    tone(t0 + T.circuits, 110, 1.6, .05, 'sawtooth', 120);
    // clockwork ticks
    for (var k = 0, t = T.gears; t < T.flash - .05; k++, t += .16 - k * .004) {
      var g = noise(t0 + t, .04, 'bandpass', k % 2 ? 3200 : 2300, 8, .5);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + t + .04);
    }
    // charge riser
    var rz = noise(t0 + T.charge, T.flash - T.charge, 'bandpass', 400, 3, .02, 5000);
    rz.gain.exponentialRampToValueAtTime(.35, t0 + T.flash - .02);
    tone(t0 + T.charge, 180, T.flash - T.charge, .06, 'triangle', 720);
    // impact
    var F = t0 + T.flash;
    tone(F, 70, 2.2, .9, 'sine', 32);
    var hit = noise(F, .9, 'lowpass', 2400, 1, .6, 200);
    hit.gain.exponentialRampToValueAtTime(0.0001, F + .9);
    // brass shimmer
    [523.3, 784, 1046.5, 1568, 2093].forEach(function (f, j) {
      tone(F + .02 + j * .03, f, 2.6 - j * .3, .07 / (1 + j * .4), 'sine');
    });
    // sparkle crackle
    for (var c = 0; c < 26; c++) {
      var at = F + Math.random() * 1.4;
      var cg = noise(at, .02, 'highpass', 5000, 1, .12 * Math.random());
      cg.gain.exponentialRampToValueAtTime(0.0001, at + .02);
    }
    return {
      stop: function () {
        try {
          master.gain.setTargetAtTime(0, ac.currentTime, .08);
          setTimeout(function () { ac.close(); }, 600);
        } catch (e) { /* ignore */ }
      }
    };
  }

  // ---------- main ----------
  function play(opts) {
    opts = opts || {};
    var logo = opts.logo || 'noam-logo.jpg';
    var reduce = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var resolveDone, done = new Promise(function (r) { resolveDone = r; });

    if (opts.once) {
      try {
        if (sessionStorage.getItem('noam-intro-seen')) {
          if (opts.onDone) opts.onDone();
          resolveDone(); return { skip: function () {}, done: done };
        }
        sessionStorage.setItem('noam-intro-seen', '1');
      } catch (e) { /* storage blocked: just play */ }
    }

    if (!document.getElementById('ni-style')) {
      var st = document.createElement('style'); st.id = 'ni-style'; st.textContent = CSS;
      document.head.appendChild(st);
    }

    var circ = circuits();
    var rootEl = document.createElement('div');
    rootEl.className = 'ni-root';
    rootEl.setAttribute('role', 'img');
    rootEl.setAttribute('aria-label', 'Noam Productions');

    var svg = '<svg class="ni-svg" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true">' +
      '<defs>' +
      '<linearGradient id="niBrass" x1="0" y1="0" x2="1" y2="1">' +
        '<stop offset="0" stop-color="#f6dc93"/><stop offset=".45" stop-color="#b8863a"/><stop offset="1" stop-color="#5b3b12"/></linearGradient>' +
      '<linearGradient id="niBrassD" x1="0" y1="0" x2="1" y2="1">' +
        '<stop offset="0" stop-color="#c99a4c"/><stop offset="1" stop-color="#4d320e"/></linearGradient>' +
      '<filter id="niGlow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6" result="b"/>' +
        '<feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>' +
      '<filter id="niSoft"><feGaussianBlur stdDeviation="3"/></filter>' +
      '<radialGradient id="niCore"><stop offset="0" stop-color="#fff6d8"/><stop offset=".3" stop-color="#ffb347" stop-opacity=".8"/><stop offset="1" stop-color="#ff7a00" stop-opacity="0"/></radialGradient>' +
      '<linearGradient id="niShine" x1="0" y1="0" x2="1" y2="0">' +
        '<stop offset="0" stop-color="#000"/><stop offset=".3" stop-color="#1c1407"/><stop offset=".5" stop-color="#8a6a32"/><stop offset=".7" stop-color="#1c1407"/><stop offset="1" stop-color="#000"/></linearGradient>' +
      '</defs>' +
      '<g class="ni-rays" style="mix-blend-mode:screen" opacity="0"></g>' +
      '<g class="ni-circ" fill="none" stroke="#5fb4ff" stroke-width="3" stroke-linecap="round" filter="url(#niGlow)">' +
        circ.map(function (c) { return '<path d="' + c.d + '"/>'; }).join('') + '</g>' +
      '<g class="ni-nodes" fill="#9fd6ff" filter="url(#niGlow)">' +
        circ.map(function (c) { return '<circle cx="' + c.x0.toFixed(0) + '" cy="' + c.y0.toFixed(0) + '" r="7"/>'; }).join('') + '</g>' +
      '<g class="ni-pulses" fill="#e8f6ff" filter="url(#niGlow)">' +
        circ.map(function () { return '<circle r="6"/>'; }).join('') + '</g>' +
      '<circle class="ni-core" cx="' + EM.x + '" cy="' + EM.y + '" r="380" fill="url(#niCore)" opacity="0"/>' +
      '<g class="ni-gears">' + GEARS.map(gearSVG).join('') + '</g>' +
      '<g class="ni-fil" opacity="0" filter="url(#niGlow)">' +
        '<line x1="860" y1="300" x2="1140" y2="620" stroke="#6b4a18" stroke-width="44" stroke-linecap="round" opacity=".6"/>' +
        '<path class="ni-zig" fill="none" stroke="#ffd27a" stroke-width="9" stroke-linejoin="round"/>' +
      '</g>' +
      '</svg>';
    var shineSvg = '<svg class="ni-shine" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true">' +
      '<rect class="ni-band" x="0" y="0" width="700" height="' + H + '" fill="url(#niShine)" transform="skewX(-14)"/></svg>';

    rootEl.innerHTML =
      '<div class="ni-neb"></div>' +
      '<div class="ni-stage"><div class="ni-img"></div>' + svg + shineSvg + '</div>' +
      '<canvas class="ni-canvas"></canvas>' +
      '<div class="ni-flash"></div>' +
      (opts.skippable === false ? '' : '<div class="ni-skip">Tap to skip</div>');
    document.body.appendChild(rootEl);

    var q = function (s) { return rootEl.querySelector(s); };
    var qa = function (s) { return Array.prototype.slice.call(rootEl.querySelectorAll(s)); };
    var neb = q('.ni-neb'), stage = q('.ni-stage'), img = q('.ni-img'), flash = q('.ni-flash'),
        skipEl = q('.ni-skip'), canvas = q('.ni-canvas'), ctx = canvas.getContext('2d');
    var circPaths = qa('.ni-circ path'), nodes = qa('.ni-nodes circle'), pulses = qa('.ni-pulses circle');
    var gearEls = qa('.ni-gear'), gearsG = q('.ni-gears'), fil = q('.ni-fil'), zig = q('.ni-zig');
    var core = q('.ni-core'), rays = q('.ni-rays'), band = q('.ni-band'), shineEl = q('.ni-shine');
    var lens = circPaths.map(function (p) { var l = p.getTotalLength(); p.style.strokeDasharray = l; p.style.strokeDashoffset = l; return l; });

    // light rays
    var rr = rng(3), raysHtml = '';
    for (var i = 0; i < 14; i++) {
      var a = i / 14 * Math.PI * 2 + rr() * .2, w = .03 + rr() * .05, L = 1400;
      raysHtml += '<path d="M' + EM.x + ' ' + EM.y +
        'L' + (EM.x + Math.cos(a - w) * L).toFixed(0) + ' ' + (EM.y + Math.sin(a - w) * L).toFixed(0) +
        'L' + (EM.x + Math.cos(a + w) * L).toFixed(0) + ' ' + (EM.y + Math.sin(a + w) * L).toFixed(0) + 'Z" fill="#ffcf7a" opacity="' + (.12 + rr() * .2).toFixed(2) + '"/>';
    }
    rays.innerHTML = raysHtml;
    rays.setAttribute('filter', 'url(#niSoft)');

    var image = new Image();
    image.src = logo;
    img.style.backgroundImage = 'url("' + logo.replace(/"/g, '%22') + '")';

    // layout
    var box = { x: 0, y: 0, s: 1 }, dpr = 1;
    function layout() {
      var vw = rootEl.clientWidth, vh = rootEl.clientHeight;
      var sw = Math.min(vw * 2, vh * W / H);
      if (sw < vw && vh * W / H > vw) sw = vw;
      var sh = sw * H / W;
      stage.style.width = sw + 'px'; stage.style.height = sh + 'px';
      stage.style.marginLeft = -sw / 2 + 'px'; stage.style.marginTop = -sh / 2 + 'px';
      box = { x: (vw - sw) / 2, y: (vh - sh) / 2, s: sw / W };
      dpr = Math.min(root.devicePixelRatio || 1, 2);
      canvas.width = vw * dpr; canvas.height = vh * dpr;
    }
    layout();
    root.addEventListener('resize', layout);

    // particles (artwork coordinates)
    var parts = [], pr = rng(11), burstDone = false, lastT = 0;
    function spawn(n, x, y, speed, life, hot) {
      for (var i = 0; i < n; i++) {
        var a = pr() * Math.PI * 2, v = speed * (.25 + pr() * .9);
        parts.push({ x: x, y: y, px: x, py: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * .8 - (hot ? 60 : 0),
          life: life * (.5 + pr() * .7), age: 0, hot: hot, w: 1 + pr() * 2.2 });
      }
    }
    function stepParts(dt) {
      for (var i = parts.length - 1; i >= 0; i--) {
        var p = parts[i];
        p.age += dt;
        if (p.age > p.life) { parts.splice(i, 1); continue; }
        p.px = p.x; p.py = p.y;
        var drag = Math.pow(.18, dt);
        p.vx *= drag; p.vy = p.vy * drag + (p.hot ? 420 : -30) * dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
      }
    }
    function drawParts() {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      for (var i = 0; i < parts.length; i++) {
        var p = parts[i], k = 1 - p.age / p.life;
        var x = box.x + p.x * box.s, y = box.y + p.y * box.s;
        var tx = box.x + (p.x - (p.x - p.px) * 3) * box.s, ty = box.y + (p.y - (p.y - p.py) * 3) * box.s;
        ctx.strokeStyle = p.hot ? 'rgba(255,' + (150 + 90 * k | 0) + ',' + (60 * k | 0) + ',' + k + ')' : 'rgba(150,200,255,' + k * .8 + ')';
        ctx.lineWidth = p.w * Math.max(box.s * 2, .8);
        ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(x, y); ctx.stroke();
      }
    }

    function zigPath(t) {
      var d = '', n = 14, ax = 870, ay = 312, bx = 1130, by = 608;
      var dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy), nx = -dy / len, ny = dx / len;
      for (var i = 0; i <= n; i++) {
        var f = i / n, amp = (i === 0 || i === n) ? 0 : 26 * Math.sin(i * Math.PI / 1 + t * 30) * (i % 2 ? 1 : -1);
        d += (i ? 'L' : 'M') + (ax + dx * f + nx * amp).toFixed(1) + ' ' + (ay + dy * f + ny * amp).toFixed(1);
      }
      return d;
    }

    var sound = opts.sound ? makeSound() : null;
    var start = performance.now(), raf = 0, skipped = false, ended = false;
    var endAt = T.end;
    if (reduce) { start -= T.flash * 1000 + 600; }

    function frame(now) {
      var t = opts.at != null ? opts.at : (now - start) / 1000;
      var dt = Math.min(.05, Math.max(0, t - lastT)); lastT = t;

      neb.style.opacity = (easeOut(prog(t, 0, 1.2)) * (1 - prog(t, T.flash, T.flash + .4) * .6)).toFixed(3);

      // circuits draw in, then hand over to the artwork's own traces
      var circFade = 1 - prog(t, T.flash + .1, T.flash + .8);
      circPaths.forEach(function (p, i) {
        var c = circ[i], k = easeInOut(prog(t, T.circuits + c.delay, T.circuits + c.delay + .9));
        p.style.strokeDashoffset = (lens[i] * (1 - k)).toFixed(1);
        p.style.opacity = (circFade * .85).toFixed(3);
        nodes[i].style.opacity = (prog(t, T.circuits + c.delay, T.circuits + c.delay + .15) * circFade).toFixed(3);
        var pk = ((t - T.circuits - c.delay) * .9) % 1;
        if (t > T.circuits + c.delay + .3 && pk >= 0) {
          var pt = p.getPointAtLength(lens[i] * pk);
          pulses[i].setAttribute('cx', pt.x.toFixed(1)); pulses[i].setAttribute('cy', pt.y.toFixed(1));
          pulses[i].style.opacity = (Math.sin(pk * Math.PI) * circFade).toFixed(3);
        } else pulses[i].style.opacity = 0;
      });

      // gears assemble and spin
      var gearsOut = 1 - prog(t, T.flash, T.flash + .7);
      gearsG.style.opacity = gearsOut.toFixed(3);
      gearEls.forEach(function (el, i) {
        var g = GEARS[i], k = backOut(prog(t, T.gears + g.delay, T.gears + g.delay + .55));
        var spin = g.dir * g.speed * (t - T.gears) * 60 * (1 + prog(t, T.charge, T.flash) * 2.5);
        var inA = (1 - prog(t, T.gears + g.delay, T.gears + g.delay + .55)) * -120 * g.dir;
        el.setAttribute('transform', 'translate(' + g.x + ' ' + g.y + ') rotate(' + (spin + inA).toFixed(2) +
          ') scale(' + Math.max(k, 0.0001).toFixed(4) + ') translate(' + -g.x + ' ' + -g.y + ')');
        el.style.opacity = prog(t, T.gears + g.delay, T.gears + g.delay + .2).toFixed(3);
      });

      // filament charges
      var fk = prog(t, T.charge - .3, T.charge + .2) * gearsOut;
      var flick = .75 + .25 * Math.sin(t * 47) * Math.sin(t * 13);
      fil.setAttribute('opacity', (fk * flick).toFixed(3));
      if (fk > 0) zig.setAttribute('d', zigPath(t));
      var coreK = prog(t, T.charge, T.flash) * (1 - prog(t, T.flash, T.flash + 1.2));
      core.setAttribute('opacity', (coreK * (.6 + .4 * flick)).toFixed(3));
      core.setAttribute('r', (200 + coreK * 260).toFixed(0));

      // small sparks while charging
      if (t > T.charge && t < T.flash && opts.at == null && pr() < .7) spawn(2, 870 + pr() * 260, 312 + pr() * 296, 520, .6, true);

      // flash + reveal
      var fl = prog(t, T.flash - .08, T.flash) * (1 - easeOut(prog(t, T.flash, T.flash + .7)));
      flash.style.opacity = fl.toFixed(3);
      if (!burstDone && t >= T.flash) {
        burstDone = true;
        spawn(260, EM.x, EM.y, 1700, 1.6, true);
        spawn(60, EM.x, EM.y, 1100, 1.2, false);
      }
      var rk = easeOut(prog(t, T.flash - .05, T.flash + .4));
      var ik = rk;
      img.style.opacity = ik.toFixed(3);
      var sc = 1.07 - .07 * easeOut(prog(t, T.flash, T.fade + .4));
      img.style.transform = 'scale(' + sc.toFixed(4) + ')';
      rays.setAttribute('opacity', (rk * (1 - prog(t, T.flash + .6, T.fade)) * .9).toFixed(3));
      rays.setAttribute('transform', 'rotate(' + (t * 6).toFixed(2) + ' ' + EM.x + ' ' + EM.y + ')');

      // embers drifting up after the burst
      if (t > T.flash + .3 && t < T.fade && opts.at == null && pr() < .35)
        parts.push({ x: 600 + pr() * 800, y: 900 + pr() * 150, px: 0, py: 0, vx: (pr() - .5) * 40, vy: -60 - pr() * 80,
          life: 2 + pr(), age: 0, hot: false, w: 1.2 + pr() * 1.5 }), parts[parts.length - 1].px = parts[parts.length - 1].x, parts[parts.length - 1].py = parts[parts.length - 1].y;

      // metallic shine sweeps across emblem and wordmark
      var sk = easeInOut(prog(t, T.shine, T.shine + 1.1));
      band.setAttribute('x', (100 + sk * 2100).toFixed(0));
      shineEl.style.opacity = (sk > 0 && sk < 1 ? 1 : 0);

      if (skipEl) skipEl.style.opacity = t > .6 && t < T.fade ? 1 : 0;

      // fade out
      var out = prog(t, T.fade, endAt);
      rootEl.style.opacity = (1 - easeInOut(out)).toFixed(3);

      stepParts(opts.at != null ? 0 : dt);
      if (opts.at != null && !burstDone) { /* frozen pre-burst */ }
      drawParts();

      if (opts.at == null && t >= endAt) return finish();
      raf = requestAnimationFrame(frame);
    }

    function finish() {
      if (ended) return; ended = true;
      cancelAnimationFrame(raf);
      root.removeEventListener('resize', layout);
      if (sound) sound.stop();
      if (rootEl.parentNode) rootEl.parentNode.removeChild(rootEl);
      if (opts.onDone) opts.onDone();
      resolveDone();
    }

    function skip() {
      if (skipped || ended) return; skipped = true;
      var now = (performance.now() - start) / 1000;
      if (now < T.fade) { start -= (T.fade - now) * 1000; endAt = T.fade + .45; }
      if (sound) sound.stop(), sound = null;
    }
    if (opts.skippable !== false) {
      rootEl.addEventListener('click', skip);
      root.addEventListener('keydown', function onKey() { root.removeEventListener('keydown', onKey); skip(); });
    }

    // For frozen test frames, fire the burst particles as if time had passed.
    if (opts.at != null && opts.at >= T.flash) {
      burstDone = true;
      spawn(260, EM.x, EM.y, 1700, 1.6, true);
      var simT = opts.at - T.flash;
      for (var s = 0; s < simT; s += 1 / 60) stepParts(1 / 60);
    }

    function go() { start = performance.now() - (reduce ? (T.flash * 1000 + 600) : 0); raf = requestAnimationFrame(frame); }
    // Wait for the artwork (max 1.5s) so the reveal never shows an empty frame.
    var waited = false, wait = setTimeout(function () { waited = true; go(); }, 1500);
    if (image.complete) { clearTimeout(wait); go(); }
    else image.onload = image.onerror = function () { if (!waited) { clearTimeout(wait); go(); } };

    return { skip: skip, done: done };
  }

  root.NoamIntro = { play: play, duration: T.end };
})(window);
