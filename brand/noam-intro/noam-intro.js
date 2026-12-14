/*!
 * Noam Productions — animated logo intro.
 * The logo artwork is on screen from the first frame and comes to life:
 * its gears start turning, blue energy runs along its circuits, the filament
 * ignites in a burst of sparks, and a shine sweeps across the lettering.
 * Drop-in, no dependencies. Usage:
 *
 *   <script src="noam-intro.js"></script>
 *   <script>
 *     NoamIntro.play({ logo: 'noam-logo.jpg', sound: false, onDone: startApp });
 *   </script>
 *
 * Options
 *   logo      URL of the logo image (the 2000×1125 artwork).  default 'noam-logo.jpg'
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
    gears: .7, energy: .5, charge: 1.6, ignite: 2.35,
    shine: 2.9, fade: 4.8, end: 5.4
  };
  var BG = '#070c16';

  // Gears in the artwork that can turn on their own (centre, radius, spin).
  // Gears with a bar through the centre are left still.
  var GEARS = [
    { x: 822, y: 257, r: 54, speed: -40 },   // clock hands and inner wheel
    { x: 1182, y: 661, r: 92, speed: 32 },   // large bottom right
    { x: 809, y: 661, r: 70, speed: -42 },   // bottom left
    { x: 852, y: 545, r: 30, speed: 95 },    // small left
    { x: 1142, y: 355, r: 34, speed: -85 },  // small right
    { x: 999, y: 460, r: 31, speed: 110 }    // hub on the filament tube
  ];
  var TUBE = { ax: 915, ay: 320, bx: 1100, by: 585 }; // filament tube ends

  var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  var prog = function (t, a, b) { return clamp((t - a) / (b - a), 0, 1); };
  var easeOut = function (p) { return 1 - Math.pow(1 - p, 3); };
  var easeIn = function (p) { return p * p * p; };
  var easeInOut = function (p) { return p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2; };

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
      '-webkit-tap-highlight-color:transparent;user-select:none}' +
    '.ni-stage{position:absolute;left:50%;top:50%}' +
    '.ni-art{position:absolute;inset:0;will-change:transform,filter;' +
      '-webkit-mask:radial-gradient(50% 50% at 50% 50%,#000 72%,transparent 100%);' +
      'mask:radial-gradient(50% 50% at 50% 50%,#000 72%,transparent 100%)}' +
    '.ni-art>div{position:absolute;background-repeat:no-repeat}' +
    '.ni-base{inset:0;background-size:100% 100%}' +
    '.ni-g{border-radius:50%;-webkit-mask:radial-gradient(closest-side,#000 86%,transparent 100%);' +
      'mask:radial-gradient(closest-side,#000 86%,transparent 100%)}' +
    '.ni-fx{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none}' +
    '.ni-dodge{mix-blend-mode:color-dodge}.ni-screen{mix-blend-mode:screen}' +
    '.ni-canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}' +
    '.ni-flash{position:absolute;inset:0;opacity:0;mix-blend-mode:screen;pointer-events:none;' +
      'background:radial-gradient(circle at 50% 45%,#fff 0,#ffe2a8 16%,rgba(255,170,60,.45) 38%,transparent 68%)}' +
    '.ni-skip{position:absolute;right:18px;bottom:16px;font:500 12px/1 system-ui,sans-serif;letter-spacing:.04em;' +
      'color:rgba(220,200,160,.55);opacity:0;transition:opacity .4s}';

  // ---------- sound (Web Audio, synthesized) ----------
  function makeSound() {
    var AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    var ac;
    try { ac = new AC(); } catch (e) { return null; }
    if (ac.state === 'suspended' && ac.resume) ac.resume();
    var master = ac.createGain(); master.gain.value = .8; master.connect(ac.destination);
    var buf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), nd = buf.getChannelData(0);
    for (var i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    var t0 = ac.currentTime + .05;

    function noise(at, dur, type, f, q, g, fEnd, gEnd) {
      var s = ac.createBufferSource(); s.buffer = buf;
      var fl = ac.createBiquadFilter(); fl.type = type; fl.Q.value = q;
      fl.frequency.setValueAtTime(f, at);
      if (fEnd) fl.frequency.exponentialRampToValueAtTime(fEnd, at + dur);
      var gn = ac.createGain(); gn.gain.setValueAtTime(g, at);
      gn.gain.exponentialRampToValueAtTime(gEnd || 0.0001, at + dur);
      s.connect(fl); fl.connect(gn); gn.connect(master);
      s.start(at); s.stop(at + dur + .05);
    }
    function tone(at, f, dur, g, type, fEnd, attack) {
      var o = ac.createOscillator(); o.type = type || 'sine';
      o.frequency.setValueAtTime(f, at);
      if (fEnd) o.frequency.exponentialRampToValueAtTime(fEnd, at + dur);
      var gn = ac.createGain();
      gn.gain.setValueAtTime(0.0001, at);
      gn.gain.exponentialRampToValueAtTime(g, at + (attack || .01));
      gn.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      o.connect(gn); gn.connect(master); o.start(at); o.stop(at + dur + .05);
    }

    // low swell as the logo appears
    tone(t0, 55, 2.2, .12, 'sine', 62, .8);
    // electric hum as energy runs along the circuits
    tone(t0 + T.energy, 110, 1.9, .04, 'sawtooth', 118, .3);
    // clockwork ticks, speeding up
    for (var k = 0, t = T.gears; t < T.ignite - .05; k++, t += Math.max(.07, .2 - k * .011))
      noise(t0 + t, .035, 'bandpass', k % 2 ? 3300 : 2300, 9, .45);
    // charge riser
    noise(t0 + T.charge, T.ignite - T.charge, 'bandpass', 400, 3, .02, 5200, .35);
    tone(t0 + T.charge, 180, T.ignite - T.charge, .06, 'triangle', 760, .4);
    // ignition impact + brass shimmer
    var F = t0 + T.ignite;
    tone(F, 72, 2.2, .9, 'sine', 32);
    noise(F, .9, 'lowpass', 2400, 1, .55, 200);
    [523.3, 784, 1046.5, 1568, 2093].forEach(function (f, j) {
      tone(F + .02 + j * .03, f, 2.6 - j * .3, .07 / (1 + j * .4), 'sine');
    });
    for (var c = 0; c < 26; c++) {
      var at = F + Math.random() * 1.4;
      noise(at, .02, 'highpass', 5000, 1, .12 * Math.random() + .001);
    }
    // soft whoosh under the shine
    noise(t0 + T.shine, 1.1, 'bandpass', 900, 1.5, .06, 3000);
    return {
      stop: function () {
        try { master.gain.setTargetAtTime(0, ac.currentTime, .08); setTimeout(function () { ac.close(); }, 600); }
        catch (e) { /* ignore */ }
      }
    };
  }

  // ---------- main ----------
  function play(opts) {
    opts = opts || {};
    var logo = opts.logo || 'noam-logo.jpg';
    var frozen = opts.at != null;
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

    var url = 'url("' + logo.replace(/"/g, '%22') + '")';
    var rootEl = document.createElement('div');
    rootEl.className = 'ni-root';
    rootEl.setAttribute('role', 'img');
    rootEl.setAttribute('aria-label', 'Noam Productions');

    // light rays behind the emblem
    var rr = rng(3), rays = '';
    for (var i = 0; i < 14; i++) {
      var a = i / 14 * Math.PI * 2 + rr() * .2, w = .03 + rr() * .05, L = 1500;
      rays += '<path d="M' + EM.x + ' ' + EM.y +
        'L' + (EM.x + Math.cos(a - w) * L).toFixed(0) + ' ' + (EM.y + Math.sin(a - w) * L).toFixed(0) +
        'L' + (EM.x + Math.cos(a + w) * L).toFixed(0) + ' ' + (EM.y + Math.sin(a + w) * L).toFixed(0) +
        'Z" fill="#ffcf7a" opacity="' + (.12 + rr() * .2).toFixed(2) + '"/>';
    }
    var tubeLen = Math.hypot(TUBE.bx - TUBE.ax, TUBE.by - TUBE.ay);
    var tubeAng = Math.atan2(TUBE.by - TUBE.ay, TUBE.bx - TUBE.ax) * 180 / Math.PI;

    rootEl.innerHTML =
      '<div class="ni-stage">' +
        '<div class="ni-art"><div class="ni-base"></div>' +
          GEARS.map(function () { return '<div class="ni-g"></div>'; }).join('') + '</div>' +
        // screen layer: rays, filament glow
        '<svg class="ni-fx ni-screen" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true">' +
          '<defs><filter id="niSoft"><feGaussianBlur stdDeviation="4"/></filter>' +
          '<filter id="niBlur"><feGaussianBlur stdDeviation="22"/></filter>' +
          '<radialGradient id="niCore"><stop offset="0" stop-color="#fff3cf"/><stop offset=".35" stop-color="#ffae45" stop-opacity=".7"/>' +
            '<stop offset="1" stop-color="#ff7a00" stop-opacity="0"/></radialGradient>' +
          // keep only the blue circuit lines of the artwork, as glowing cyan
          '<filter id="niTrace" x="0" y="0" width="100%" height="100%"><feColorMatrix type="matrix" values="' +
            '0 0 0 0 .55  0 0 0 0 .85  0 0 0 0 1  -5 0 5 0 -.25"/><feGaussianBlur stdDeviation="1.2"/>' +
            '<feMerge><feMergeNode/><feMergeNode/></feMerge></filter>' +
          '<linearGradient id="niE" x1="0" x2="1"><stop offset="0" stop-color="#000"/><stop offset=".5" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient>' +
          '<mask id="niEM" maskUnits="userSpaceOnUse" x="0" y="0" width="' + W + '" height="' + H + '">' +
            '<rect class="ni-eL" y="0" width="300" height="' + H + '" fill="url(#niE)"/>' +
            '<rect class="ni-eR" y="0" width="300" height="' + H + '" fill="url(#niE)"/></mask></defs>' +
          '<g class="ni-energy" mask="url(#niEM)" opacity="0"><image href="' + logo.replace(/"/g, '&quot;') + '" width="' + W + '" height="' + H +
            '" preserveAspectRatio="none" filter="url(#niTrace)"/></g>' +
          '<g class="ni-rays" filter="url(#niSoft)" opacity="0">' + rays + '</g>' +
          '<circle class="ni-core" cx="' + EM.x + '" cy="' + EM.y + '" r="420" fill="url(#niCore)" opacity="0"/>' +
          '<rect class="ni-tube" x="' + TUBE.ax + '" y="' + (TUBE.ay - 34) + '" width="' + tubeLen.toFixed(0) + '" height="68" rx="34"' +
            ' transform="rotate(' + tubeAng.toFixed(2) + ' ' + TUBE.ax + ' ' + TUBE.ay + ')" fill="#ffb040" filter="url(#niBlur)" opacity="0"/>' +
        '</svg>' +
        // dodge layer: blue energy along the circuits, gold shine across the metal
        '<svg class="ni-fx ni-dodge" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true">' +
          '<defs>' +
          '<linearGradient id="niS" x1="0" x2="1"><stop offset="0" stop-color="#000"/><stop offset=".3" stop-color="#140e05"/>' +
            '<stop offset=".5" stop-color="#7a5c2a"/><stop offset=".7" stop-color="#140e05"/><stop offset="1" stop-color="#000"/></linearGradient>' +
          '<radialGradient id="niV"><stop offset="0" stop-color="#fff"/><stop offset=".65" stop-color="#fff"/><stop offset="1" stop-color="#000"/></radialGradient>' +
          '<mask id="niLogoArea"><rect x="560" y="120" width="880" height="900" fill="url(#niV)"/></mask>' +
          '</defs>' +
          '<g mask="url(#niLogoArea)"><rect class="ni-band" x="0" y="0" width="600" height="' + H + '" fill="url(#niS)" transform="skewX(-14)" opacity="0"/></g>' +
        '</svg>' +
      '</div>' +
      '<canvas class="ni-canvas"></canvas>' +
      '<div class="ni-flash"></div>' +
      (opts.skippable === false ? '' : '<div class="ni-skip">Tap to skip</div>');
    document.body.appendChild(rootEl);

    var q = function (s) { return rootEl.querySelector(s); };
    var stage = q('.ni-stage'), art = q('.ni-art'), base = q('.ni-base'),
        gearEls = Array.prototype.slice.call(rootEl.querySelectorAll('.ni-g')),
        rayG = q('.ni-rays'), core = q('.ni-core'), tube = q('.ni-tube'),
        eL = q('.ni-eL'), eR = q('.ni-eR'), energy = q('.ni-energy'), band = q('.ni-band'),
        flash = q('.ni-flash'), skipEl = q('.ni-skip'),
        canvas = q('.ni-canvas'), ctx = canvas.getContext('2d');
    base.style.backgroundImage = url;

    // layout: the stage keeps the artwork's 16:9 shape; on tall phones it
    // overflows sideways so the emblem and wordmark stay large.
    var box = { x: 0, y: 0, s: 1 }, dpr = 1;
    function layout() {
      var vw = rootEl.clientWidth, vh = rootEl.clientHeight;
      var sw = Math.min(vw * 2, vh * W / H);
      if (sw < vw && vh * W / H > vw) sw = vw;
      var sh = sw * H / W, s = sw / W;
      stage.style.width = sw + 'px'; stage.style.height = sh + 'px';
      stage.style.marginLeft = -sw / 2 + 'px'; stage.style.marginTop = -sh / 2 + 'px';
      GEARS.forEach(function (g, i) {
        var el = gearEls[i], d = 2 * g.r * s;
        el.style.left = (g.x - g.r) * s + 'px'; el.style.top = (g.y - g.r) * s + 'px';
        el.style.width = d + 'px'; el.style.height = d + 'px';
        el.style.backgroundImage = url;
        el.style.backgroundSize = sw + 'px ' + sh + 'px';
        el.style.backgroundPosition = -(g.x - g.r) * s + 'px ' + -(g.y - g.r) * s + 'px';
      });
      box = { x: (vw - sw) / 2, y: (vh - sh) / 2, s: s };
      dpr = Math.min(root.devicePixelRatio || 1, 2);
      canvas.width = vw * dpr; canvas.height = vh * dpr;
    }
    layout();
    root.addEventListener('resize', layout);

    // particles, in artwork coordinates
    var parts = [], pr = rng(11);
    function spawn(n, x, y, speed, life, hot) {
      for (var i = 0; i < n; i++) {
        var a = pr() * Math.PI * 2, v = speed * (.25 + pr() * .9);
        parts.push({ x: x, y: y, px: x, py: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * .8 - (hot ? 60 : 0),
          life: life * (.5 + pr() * .7), age: 0, hot: hot, w: 1 + pr() * 2.2 });
      }
    }
    function ember() {
      var x = 560 + pr() * 880, y = 880 + pr() * 180;
      parts.push({ x: x, y: y, px: x, py: y, vx: (pr() - .5) * 40, vy: -60 - pr() * 80,
        life: 2 + pr(), age: 0, hot: false, w: 1.2 + pr() * 1.5, ember: true });
    }
    function stepParts(dt) {
      for (var i = parts.length - 1; i >= 0; i--) {
        var p = parts[i];
        p.age += dt;
        if (p.age > p.life) { parts.splice(i, 1); continue; }
        p.px = p.x; p.py = p.y;
        var drag = Math.pow(p.ember ? .8 : .18, dt);
        p.vx *= drag; p.vy = p.vy * drag + (p.hot ? 420 : -20) * dt;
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
        ctx.strokeStyle = p.ember ? 'rgba(255,190,110,' + (k * .7) + ')' :
          p.hot ? 'rgba(255,' + (150 + 90 * k | 0) + ',' + (60 * k | 0) + ',' + k + ')' : 'rgba(150,200,255,' + k * .8 + ')';
        ctx.lineWidth = p.w * Math.max(box.s * 2, .8);
        ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(x + .01, y); ctx.stroke();
      }
    }

    // gear angle: integral of a speed that ramps up to the ignition, then settles
    function gearTurn(t, speed) {
      if (t <= T.gears) return 0;
      var a = 0, s0 = T.gears, ramp = T.ignite - s0;
      var u = Math.min(t, T.ignite) - s0;
      a += speed * (u * u * u) / (3 * ramp * ramp) * 2.2;        // speeds up (cubic)
      if (t > T.ignite) {
        var v = speed * 2.2, d = t - T.ignite;                   // then eases to a calm turn
        a += speed * .6 * d + (v - speed * .6) * (1 - Math.exp(-d * 2.5)) / 2.5;
      }
      return a;
    }

    var sound = opts.sound && !reduce ? makeSound() : null;
    var start = 0, raf = 0, skipped = false, ended = false, burst = false, lastT = 0;
    var endAt = T.end;

    function frame(now) {
      var t = frozen ? opts.at : (now - start) / 1000;
      var dt = Math.min(.05, Math.max(0, t - lastT)); lastT = t;

      // the artwork: fades in dim, powers up, flares at ignition, settles
      var appear = easeOut(prog(t, 0, .9));
      var power = .55 + .3 * easeIn(prog(t, T.energy, T.ignite)) +
        .55 * Math.exp(-Math.max(0, t - T.ignite) * 3.5) * (t >= T.ignite ? 1 : 0);
      power = t >= T.ignite ? Math.max(power, 1) : power;
      var sat = .7 + .3 * prog(t, T.charge, T.ignite + .3);
      art.style.opacity = appear.toFixed(3);
      art.style.filter = 'brightness(' + power.toFixed(3) + ') saturate(' + sat.toFixed(3) + ')';
      var zoom = 1.1 - .1 * easeOut(prog(t, 0, T.fade + .6));
      var kick = t >= T.ignite ? .018 * Math.exp(-(t - T.ignite) * 5) : 0;
      stage.style.transform = 'scale(' + (zoom + kick).toFixed(4) + ')';

      // gears turn
      GEARS.forEach(function (g, i) {
        gearEls[i].style.transform = 'rotate(' + gearTurn(t, g.speed).toFixed(2) + 'deg)';
      });

      // blue energy runs in along the circuits from both sides (twice)
      [0, .55].forEach(function (off, n) {
        var e = prog(t, T.energy + off, T.energy + off + 1.1);
        var o = Math.sin(e * Math.PI) * (n ? .8 : 1);
        if (n === 0) { eL.__o = o; eR.__o = o; eL.__x = e; } else if (o > (eL.__o || 0)) { eL.__o = o; eR.__o = o; eL.__x = e; }
      });
      var ex = easeInOut(eL.__x || 0);
      eL.setAttribute('x', (0 + ex * 600).toFixed(0)); eR.setAttribute('x', (1700 - ex * 600).toFixed(0));
      energy.setAttribute('opacity', Math.min(1, (eL.__o || 0) * 1.4).toFixed(3));

      // filament flickers on, then ignites
      var flick = Math.sin(t * 53) * Math.sin(t * 17.3) > -.2 ? 1 : .25;
      var tubeK = prog(t, T.charge - .2, T.ignite) * (t < T.ignite ? flick : 1);
      var after = t >= T.ignite ? Math.exp(-(t - T.ignite) * 1.4) : 0;
      tube.setAttribute('opacity', (Math.max(tubeK * .7, after) * .9 + (t > T.ignite ? .25 : 0)).toFixed(3));
      var coreK = prog(t, T.charge, T.ignite) * .45 * flick + after;
      core.setAttribute('opacity', Math.min(1, coreK).toFixed(3));
      core.setAttribute('r', (260 + after * 260).toFixed(0));

      if (!frozen && t > T.charge && t < T.ignite && pr() < .5) {
        var f = pr();
        spawn(2, TUBE.ax + (TUBE.bx - TUBE.ax) * f, TUBE.ay + (TUBE.by - TUBE.ay) * f, 520, .6, true);
      }

      // ignition: flash, spark burst, light rays
      flash.style.opacity = (prog(t, T.ignite - .07, T.ignite) * (1 - easeOut(prog(t, T.ignite, T.ignite + .6))) * .9).toFixed(3);
      if (!burst && t >= T.ignite) {
        burst = true;
        spawn(240, EM.x, EM.y, 1700, 1.6, true);
        spawn(50, EM.x, EM.y, 1100, 1.2, false);
        if (frozen) for (var s = 0; s < t - T.ignite; s += 1 / 60) stepParts(1 / 60);
      }
      var rk = easeOut(prog(t, T.ignite - .05, T.ignite + .4)) * (1 - prog(t, T.ignite + .6, T.fade));
      rayG.setAttribute('opacity', (rk * .85).toFixed(3));
      rayG.setAttribute('transform', 'rotate(' + (t * 6).toFixed(2) + ' ' + EM.x + ' ' + EM.y + ')');

      if (!frozen && t > T.ignite + .3 && t < T.fade && pr() < .3) ember();

      // metallic shine sweeps across emblem and wordmark
      var sk = easeInOut(prog(t, T.shine, T.shine + 1.15));
      band.setAttribute('x', (100 + sk * 2100).toFixed(0));
      band.setAttribute('opacity', sk > 0 && sk < 1 ? 1 : 0);

      if (skipEl) skipEl.style.opacity = t > .8 && t < T.fade ? 1 : 0;

      rootEl.style.opacity = (1 - easeInOut(prog(t, T.fade, endAt))).toFixed(3);

      stepParts(frozen ? 0 : dt);
      drawParts();

      if (!frozen && t >= endAt) return finish();
      raf = requestAnimationFrame(frame);
    }

    function finish() {
      if (ended) return; ended = true;
      cancelAnimationFrame(raf);
      root.removeEventListener('resize', layout);
      root.removeEventListener('keydown', skip);
      if (sound) sound.stop();
      if (rootEl.parentNode) rootEl.parentNode.removeChild(rootEl);
      if (opts.onDone) opts.onDone();
      resolveDone();
    }

    function skip() {
      if (skipped || ended) return; skipped = true;
      var now = (performance.now() - start) / 1000;
      if (now < T.fade) { start -= (T.fade - now) * 1000; endAt = T.fade + .45; }
      if (sound) { sound.stop(); sound = null; }
    }
    if (opts.skippable !== false) {
      rootEl.addEventListener('click', skip);
      root.addEventListener('keydown', skip);
    }

    function go() {
      // reduced motion: skip straight to the settled logo, then fade
      start = performance.now() - (reduce ? (T.shine + 1.2) * 1000 : 0);
      raf = requestAnimationFrame(frame);
    }
    // Wait for the artwork (max 1.5s) so the intro never opens on an empty frame.
    var image = new Image(), started = false;
    var begin = function () { if (!started) { started = true; go(); } };
    image.onload = image.onerror = begin;
    image.src = logo;
    if (image.complete) begin();
    setTimeout(begin, 1500);

    return { skip: skip, done: done };
  }

  root.NoamIntro = { play: play, duration: T.end };
})(window);
